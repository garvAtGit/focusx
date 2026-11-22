import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';

export type FinanceTotals = {
  bookedPaise: bigint; cashPaise: bigint; onlinePaise: bigint; owedPaise: bigint;
  refundsPaise: bigint; expensesPaise: bigint; unknownBookings: bigint;
};

/** A booking cohort report, not a payment-date cash ledger (legacy cash has no collection timestamp). */
export async function getFinanceReport(libraryId: string, from: Date, until: Date, page: number, expensePage = 1) {
  const started = performance.now();
  const where: Prisma.BookingWhereInput = {
    libraryId, createdAt: { gte: from, lt: until },
    status: { in: ['CONFIRMED', 'COMPLETED', 'CANCELLED'] },
  };
  // One SQL statement gives all totals the same MVCC snapshot. Currency is
  // converted to paise per expense row before summing, never after a float sum.
  const [totals] = await prisma.$queryRaw<FinanceTotals[]>(Prisma.sql`
    WITH cohort AS (
      SELECT b.*, i."expectedAmountPaise"
      FROM "Booking" b LEFT JOIN "BookingIntent" i ON i."bookingId" = b.id
      WHERE b."libraryId" = ${libraryId} AND b."createdAt" >= ${from} AND b."createdAt" < ${until}
        AND b.status IN ('CONFIRMED', 'COMPLETED', 'CANCELLED')
    ), money AS (
      SELECT
        COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN COALESCE("expectedAmountPaise",
          COALESCE("amountPaidCashPaise", 0)::bigint + COALESCE("amountPaidOnlinePaise", 0) + COALESCE("amountDuePaise", 0)) ELSE 0 END), 0)::bigint AS "bookedPaise",
        COALESCE(SUM("amountPaidCashPaise"), 0)::bigint AS "cashPaise",
        COALESCE(SUM("amountPaidOnlinePaise"), 0)::bigint AS "onlinePaise",
        COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN "amountDuePaise" ELSE 0 END), 0)::bigint AS "owedPaise",
        COUNT(*) FILTER (WHERE "amountPaidCashPaise" IS NULL AND "amountPaidOnlinePaise" IS NULL AND "amountDuePaise" IS NULL)::bigint AS "unknownBookings"
      FROM cohort
    )
    SELECT money.*,
      (SELECT COALESCE(SUM(r."amountPaise"), 0)::bigint FROM "RefundTask" r
        LEFT JOIN "BookingIntent" i ON i.id = r."intentId"
        WHERE r.status = 'COMPLETED' AND (
          r."bookingId" IN (SELECT id FROM cohort) OR i."bookingId" IN (SELECT id FROM cohort)
        )) AS "refundsPaise",
      (SELECT COALESCE(SUM(ROUND(e.amount::numeric * 100)), 0)::bigint FROM "Expense" e
        WHERE e."libraryId" = ${libraryId} AND e.date >= ${from} AND e.date < ${until}) AS "expensesPaise"
    FROM money
  `);
  const totalsMs = Math.round(performance.now() - started);
  const listStarted = performance.now();
  const [count, bookings, expenses, expenseCount, suspiciousRevocations] = await Promise.all([
    prisma.booking.count({ where }),
    prisma.booking.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * 15, take: 15,
      select: { id: true, createdAt: true, status: true, paymentRef: true, amountDuePaise: true, amountPaidCashPaise: true, amountPaidOnlinePaise: true,
        student: { select: { name: true } }, plan: { select: { name: true } },
        bookingIntent: { select: { expectedAmountPaise: true } } },
    }),
    prisma.expense.findMany({ where: { libraryId, date: { gte: from, lt: until } },
      orderBy: [{ date: 'desc' }, { id: 'desc' }], skip: (expensePage - 1) * 15, take: 15,
      select: { id: true, name: true, amount: true, date: true } }),
    prisma.expense.count({ where: { libraryId, date: { gte: from, lt: until } } }),
    prisma.$queryRaw<Array<{ id: string; createdAt: Date; updatedAt: Date; revokedReason: string | null; pricePaise: bigint; student: { name: string | null; uniqueId: string | null }; plan: { name: string } }>>(Prisma.sql`
      SELECT b.id, b."createdAt", b."updatedAt", b."revokedReason",
        COALESCE(i."expectedAmountPaise", COALESCE(b."amountPaidCashPaise", 0)::bigint + COALESCE(b."amountPaidOnlinePaise", 0) + COALESCE(b."amountDuePaise", 0))::bigint AS "pricePaise",
        jsonb_build_object('name', u.name, 'uniqueId', u."uniqueId") AS student,
        jsonb_build_object('name', p.name) AS plan
      FROM "Booking" b JOIN "User" u ON u.id = b."studentId" JOIN "Plan" p ON p.id = b."planId"
      LEFT JOIN "BookingIntent" i ON i."bookingId" = b.id
      WHERE b."libraryId" = ${libraryId} AND b.status = 'CANCELLED'
        AND b."createdAt" >= ${from} AND b."createdAt" < ${until}
        AND b."updatedAt" > b."createdAt" + INTERVAL '24 hours'
      ORDER BY b."updatedAt" DESC, b.id DESC LIMIT 15 OFFSET ${(page - 1) * 15}
    `),
  ]);
  const listMs = Math.round(performance.now() - listStarted);
  console.info('[finance-report]', { totalsMs, listMs, bookingRows: bookings.length, expenseRows: expenses.length });
  return { totals, count, bookings, expenses, expenseCount, suspiciousRevocations, timings: { totalsMs, listMs } };
}
