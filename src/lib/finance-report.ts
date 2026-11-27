import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { bookingMoney, sumBookingMoney, type BookingMoney, type FinanceBookingRow, type FinanceSums } from '@/lib/finance-money';

export const FINANCE_PAGE_SIZE = 15;

export type FinanceTotals = FinanceSums & {
  refundsPaise: number;
  expensesPaise: number;
  collectedPaise: number;
  profitPaise: number;
};

export type FinanceTransaction = {
  id: string; createdAt: Date; status: string; paymentRef: string | null;
  studentName: string | null; planName: string | null; money: BookingMoney;
};

export type FinanceDay = { day: string; incomePaise: number; expensesPaise: number };

type CohortRow = FinanceBookingRow & {
  id: string; createdAt: Date; studentName: string | null; planName: string | null;
};

const istDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);

/**
 * Bookings made in the period (India time) and the money they brought in, plus
 * expenses dated in the period. Collections are dated by their booking: dues
 * settled later are not timestamped, so they count on the booking's date.
 */
export async function getFinanceReport(libraryId: string, from: Date, until: Date, page: number, expensePage = 1) {
  const started = performance.now();
  const [rows, refundRows, expenseRows, suspiciousRevocations] = await Promise.all([
    prisma.$queryRaw<CohortRow[]>(Prisma.sql`
      SELECT b.id, b."createdAt", b.status::text AS status, b."paymentRef",
        b."amountPaidCashPaise", b."amountPaidOnlinePaise", b."amountDuePaise",
        i."expectedAmountPaise", p."pricePaise" AS "planPricePaise",
        (i."providerPaidAt" IS NOT NULL) AS "gatewayPaid",
        u.name AS "studentName", p.name AS "planName"
      FROM "Booking" b
      JOIN "Plan" p ON p.id = b."planId"
      LEFT JOIN "User" u ON u.id = b."studentId"
      LEFT JOIN "BookingIntent" i ON i."bookingId" = b.id
      WHERE b."libraryId" = ${libraryId} AND b."createdAt" >= ${from} AND b."createdAt" < ${until}
        AND b.status IN ('CONFIRMED', 'COMPLETED', 'CANCELLED')
      ORDER BY b."createdAt" DESC, b.id DESC
    `),
    prisma.$queryRaw<Array<{ amountPaise: number }>>(Prisma.sql`
      SELECT r."amountPaise"
      FROM "RefundTask" r LEFT JOIN "BookingIntent" i ON i.id = r."intentId"
      JOIN "Booking" b ON b.id = COALESCE(r."bookingId", i."bookingId")
      WHERE r.status = 'COMPLETED' AND b."libraryId" = ${libraryId}
        AND b."createdAt" >= ${from} AND b."createdAt" < ${until}
    `),
    prisma.expense.findMany({
      where: { libraryId, date: { gte: from, lt: until } },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      select: { id: true, name: true, amountPaise: true, amount: true, date: true },
    }),
    prisma.$queryRaw<Array<{ id: string; createdAt: Date; updatedAt: Date; revokedReason: string | null; pricePaise: number; studentName: string | null; uniqueId: string | null; planName: string }>>(Prisma.sql`
      SELECT b.id, b."createdAt", b."updatedAt", b."revokedReason",
        COALESCE(i."expectedAmountPaise", p."pricePaise")::int AS "pricePaise",
        u.name AS "studentName", u."uniqueId", p.name AS "planName"
      FROM "Booking" b JOIN "User" u ON u.id = b."studentId" JOIN "Plan" p ON p.id = b."planId"
      LEFT JOIN "BookingIntent" i ON i."bookingId" = b.id
      WHERE b."libraryId" = ${libraryId} AND b.status = 'CANCELLED'
        AND b."createdAt" >= ${from} AND b."createdAt" < ${until}
        AND b."updatedAt" > b."createdAt" + INTERVAL '24 hours'
      ORDER BY b."updatedAt" DESC, b.id DESC LIMIT 15
    `),
  ]);

  const sums = sumBookingMoney(rows);
  const refundsPaise = refundRows.reduce((s, r) => s + Number(r.amountPaise), 0);
  // amountPaise is kept equal to amount × 100 by a trigger; fall back for rows written before it.
  const expensePaise = (e: { amountPaise: number; amount: number }) => e.amountPaise || Math.round(e.amount * 100);
  const expensesPaise = expenseRows.reduce((s, e) => s + expensePaise(e), 0);
  const collectedPaise = sums.cashPaise + sums.onlinePaise + sums.otherPaise;
  const totals: FinanceTotals = {
    ...sums, refundsPaise, expensesPaise, collectedPaise,
    profitPaise: collectedPaise - refundsPaise - expensesPaise,
  };

  const transactions: FinanceTransaction[] = rows.map((r) => ({
    id: r.id, createdAt: r.createdAt, status: r.status, paymentRef: r.paymentRef,
    studentName: r.studentName, planName: r.planName, money: bookingMoney(r),
  }));

  const days = new Map<string, FinanceDay>();
  const dayOf = (key: string) => {
    let d = days.get(key);
    if (!d) { d = { day: key, incomePaise: 0, expensesPaise: 0 }; days.set(key, d); }
    return d;
  };
  for (const t of transactions) {
    if (t.money.counted) dayOf(istDay(t.createdAt)).incomePaise += t.money.cashPaise + t.money.onlinePaise + t.money.otherPaise;
  }
  for (const e of expenseRows) dayOf(istDay(e.date)).expensesPaise += expensePaise(e);

  const start = (page - 1) * FINANCE_PAGE_SIZE;
  const expenseStart = (expensePage - 1) * FINANCE_PAGE_SIZE;
  console.info('[finance-report]', { ms: Math.round(performance.now() - started), bookingRows: rows.length, expenseRows: expenseRows.length });
  return {
    totals,
    count: transactions.length,
    transactions: transactions.slice(start, start + FINANCE_PAGE_SIZE),
    allTransactions: transactions,
    expenses: expenseRows.slice(expenseStart, expenseStart + FINANCE_PAGE_SIZE)
      .map((e) => ({ id: e.id, name: e.name, date: e.date, amountPaise: expensePaise(e) })),
    allExpenses: expenseRows.map((e) => ({ id: e.id, name: e.name, date: e.date, amountPaise: expensePaise(e) })),
    expenseCount: expenseRows.length,
    daily: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
    suspiciousRevocations,
  };
}
