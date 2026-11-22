export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { createRequestTimer, verifyMobileToken } from '@/lib/mobile-request';
import { computeInsights, sessionsFromLogs } from '@/lib/study-insights';

const RANGE_DAYS = 28;
/** Extra history so streaks and last-week comparisons see before the range. */
const LOOKBACK_DAYS = 120;
const PEERS_TTL_SECONDS = 600;

/**
 * Personal study insights for the last 28 days: totals, this week vs last week,
 * when you focus best, rhythm, consistency, streaks, and (when the library has
 * enough members) where you stand among peers. Read-only; cached per library
 * for the peer comparison.
 */
export async function GET(req: Request) {
  const timer = createRequestTimer(req);
  try {
    const auth = await verifyMobileToken(req);
    if (!auth.ok) return timer.apply(auth.response);
    const user = await prisma.user.findUnique({ where: { authId: auth.user.uid }, select: { id: true } });
    if (!user) return timer.apply(NextResponse.json({ error: 'User not found' }, { status: 404 }));

    const now = new Date();
    const since = new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000);
    const logs = await prisma.checkinLog.findMany({
      where: { studentId: user.id, timestamp: { gte: since } },
      select: { status: true, timestamp: true, libraryId: true },
      orderBy: { timestamp: 'asc' },
    });
    timer.mark('logs');
    const sessions = sessionsFromLogs(logs, now);

    // Peer comparison at the library where this member studies most.
    const byLibrary = new Map<string, number>();
    sessions.forEach((s) => byLibrary.set(s.libraryId, (byLibrary.get(s.libraryId) ?? 0) + s.minutes));
    const mainLibrary = [...byLibrary.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    let peerTotals: number[] | undefined;
    if (mainLibrary) {
      const key = `mobile:insights:peers:v1:${mainLibrary}`;
      try { peerTotals = (await redis.get<number[]>(key)) ?? undefined; } catch { /* cache optional */ }
      if (!peerTotals) {
        const rangeStart = new Date(now.getTime() - RANGE_DAYS * 86_400_000);
        const libLogs = await prisma.checkinLog.findMany({
          where: { libraryId: mainLibrary, timestamp: { gte: rangeStart } },
          select: { studentId: true, status: true, timestamp: true, libraryId: true },
          orderBy: { timestamp: 'asc' },
        });
        const perStudent = new Map<string, typeof libLogs>();
        libLogs.forEach((l) => { const arr = perStudent.get(l.studentId) ?? []; arr.push(l); perStudent.set(l.studentId, arr); });
        peerTotals = [...perStudent.values()].map((ls) => sessionsFromLogs(ls, now).reduce((sum, s) => sum + s.minutes, 0));
        try { await redis.set(key, peerTotals, { ex: PEERS_TTL_SECONDS }); } catch { /* ignore */ }
      }
      timer.mark('peers');
    }

    return timer.apply(NextResponse.json(computeInsights(sessions, now, RANGE_DAYS, peerTotals)));
  } catch (error) {
    console.error('Mobile insights error:', error);
    return timer.apply(NextResponse.json({ error: 'Internal server error' }, { status: 500 }));
  }
}
