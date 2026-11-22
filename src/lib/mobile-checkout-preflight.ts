import prisma from '@/lib/prisma';
import { reconcileMobilePayment } from '@/lib/mobile-payment-recovery';
/** Resolve provider facts before releasing any expired hold for a new checkout. */
export async function reconcileStudentCheckouts(studentId: string, libraryId: string) {
  const pending = await prisma.bookingIntent.findMany({ where: { studentId, libraryId, status: { in: ['HOLDING', 'AWAITING_PAYMENT', 'AWAITING_MANUAL_PAYMENT'] } }, take: 20, orderBy: { createdAt: 'desc' } });
  // Independent intents are reconciled concurrently (a few at a time) instead of
  // one after another, so a student with old attempts is not kept waiting.
  // Safety is unchanged: if any reconciliation fails, the new checkout still
  // stops, exactly as before.
  const CONCURRENCY = 4;
  const failures: unknown[] = [];
  for (let i = 0; i < pending.length; i += CONCURRENCY) {
    const results = await Promise.allSettled(pending.slice(i, i + CONCURRENCY).map((intent) => reconcileMobilePayment(intent)));
    for (const result of results) if (result.status === 'rejected') failures.push(result.reason);
  }
  if (failures.length > 0) throw failures[0];
}
