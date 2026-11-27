import { alertOnQueueBacklog } from '@/lib/queue-alerts';
import { escalateOverdueTickets } from '@/lib/support-escalation';
import { isAuthorizedCron } from '@/lib/cron-auth';
import { NextResponse } from 'next/server';
import { claimOutboxBatch, processOutboxItem } from '@/lib/realtime-publisher';

export async function GET(request: Request) {
  // Verify CRON authorization
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  await alertOnQueueBacklog('outbox');
  // Support deadlines ride on the same 15-minute job; a failure here must not stop the outbox.
  try { await escalateOverdueTickets(); } catch (error) { console.error('[cron] ticket escalation failed', error); }
  const workerId = `cron-${process.pid}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  
  // Claim up to 100 pending/expired items with PostgreSQL FOR UPDATE SKIP LOCKED
  const claimedItems = await claimOutboxBatch(100, workerId, 60);

  if (claimedItems.length === 0) {
    return NextResponse.json({ processed: 0, message: "No pending outbox events" });
  }

  // Process all claimed records concurrently
  const outcomes = await Promise.allSettled(
    claimedItems.map((item) => processOutboxItem(item, workerId, item.leaseToken || undefined))
  );

  const succeeded = outcomes.filter(o => o.status === 'fulfilled' && o.value === true).length;
  const failed = outcomes.length - succeeded;

  return NextResponse.json({
    processed: claimedItems.length,
    succeeded,
    failed,
    workerId
  });
}
