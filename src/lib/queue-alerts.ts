import * as Sentry from '@sentry/nextjs';
import prisma from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { legacyAgeSeconds } from '@/lib/legacy-timestamp';

export async function alertOnQueueBacklog(queue: 'refunds' | 'outbox') {
  const pending = queue === 'refunds'
    ? await prisma.refundTask.findFirst({
      where: { status: { in: ['PENDING', 'PROCESSING'] } },
      orderBy: { createdAt: 'asc' }, select: { createdAt: true },
    })
    : await prisma.realtimeOutbox.findFirst({
      where: { isPublished: false, status: { in: ['PENDING', 'PROCESSING'] } },
      orderBy: { createdAt: 'asc' }, select: { createdAt: true },
    });
  const ageSeconds = pending ? legacyAgeSeconds(pending.createdAt) : 0;
  if (ageSeconds <= 3600) return { ageSeconds, overdue: false };
  // Coalesce one alert per queue per hour; if Redis is down, still alert.
  let shouldAlert = true;
  try { shouldAlert = Boolean(await redis.set(`queue-alert:${queue}`, '1', { nx: true, ex: 3600 })); } catch {}
  if (shouldAlert) {
    Sentry.captureMessage(`FocusX ${queue} backlog exceeds one hour`, {
      level: 'error', fingerprint: ['queue-backlog', queue],
      tags: { queue, alert: 'queue_backlog' }, extra: { ageSeconds },
    });
    await Sentry.flush(2000);
  }
  return { ageSeconds, overdue: true };
}
