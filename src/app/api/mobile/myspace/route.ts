export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { attendanceSummary, calculateSafeSessionMinutes } from '@/lib/attendance-summary';
import prisma from "@/lib/prisma";
import { redis } from '@/lib/redis';
import { createRequestTimer, verifyMobileToken } from '@/lib/mobile-request';

/**
 * My Space for the mobile app. Response shape is unchanged so installed app
 * versions keep working; the work behind it is much lighter:
 *  - independent queries run in parallel;
 *  - personal logs select only the three fields the summary needs;
 *  - the library leaderboard is built from ONE query (not three) and cached
 *    per library for 60 s, since every student of a library shares it;
 *  - only the latest check-ins are returned instead of a whole year.
 */

const IST_OFFSET_MS = 330 * 60_000;
const LEADERBOARD_TTL_SECONDS = 60;
const RECENT_LOGS_RETURNED = 50;

type Duration = { id: string; name: string; avatar: string | null; minutes: number };
type LeaderboardCache = { today: Duration[]; week: Duration[]; month: Duration[] };

/** Midnight IST for the given instant, as a UTC Date. */
function istStartOfDay(at: Date) {
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET_MS);
}
function istStartOfWeek(at: Date) {
  const day = istStartOfDay(at);
  const weekday = new Date(day.getTime() + IST_OFFSET_MS).getUTCDay(); // 0 = Sunday
  const sinceMonday = (weekday + 6) % 7;
  return new Date(day.getTime() - sinceMonday * 86_400_000);
}
function istStartOfMonth(at: Date) {
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST_OFFSET_MS);
}

function durationsSince(
  logs: { studentId: string; status: string; timestamp: Date; student: { name: string | null; profilePhotoUrl: string | null } }[],
  from: Date,
  now: Date,
): Duration[] {
  const open = new Map<string, Date>();
  const totals = new Map<string, Duration>();
  for (const log of logs) {
    if (log.timestamp < from) continue;
    if (!totals.has(log.studentId)) {
      totals.set(log.studentId, { id: log.studentId, name: log.student.name || 'Scholar', avatar: log.student.profilePhotoUrl, minutes: 0 });
    }
    if (log.status === 'CHECK_IN') open.set(log.studentId, log.timestamp);
    else if (log.status === 'CHECK_OUT' && open.has(log.studentId)) {
      totals.get(log.studentId)!.minutes += calculateSafeSessionMinutes(open.get(log.studentId)!, log.timestamp);
      open.delete(log.studentId);
    }
  }
  for (const [studentId, since] of open) totals.get(studentId)!.minutes += calculateSafeSessionMinutes(since, now);
  return [...totals.values()].filter((d) => d.minutes > 0).sort((a, b) => b.minutes - a.minutes);
}

async function libraryLeaderboards(libraryId: string, now: Date): Promise<LeaderboardCache> {
  const key = `mobile:leaderboard:v1:${libraryId}`;
  try {
    const cached = await redis.get<LeaderboardCache>(key);
    if (cached) return cached;
  } catch { /* cache is an optimisation only */ }

  const today = istStartOfDay(now);
  const week = istStartOfWeek(now);
  const month = istStartOfMonth(now);
  const earliest = week < month ? week : month;

  const logs = await prisma.checkinLog.findMany({
    where: { libraryId, timestamp: { gte: earliest, lte: now } },
    orderBy: { timestamp: 'asc' },
    select: { studentId: true, status: true, timestamp: true, student: { select: { name: true, profilePhotoUrl: true } } },
  });

  const boards: LeaderboardCache = {
    today: durationsSince(logs, today, now),
    week: durationsSince(logs, week, now),
    month: durationsSince(logs, month, now),
  };
  try {
    await redis.set(key, boards, { ex: LEADERBOARD_TTL_SECONDS });
  } catch { /* ignore */ }
  return boards;
}

function topFiveWithMe(durations: Duration[], userId: string) {
  const top = durations.slice(0, 5).map((d, i) => ({ ...d, rank: i + 1, isCurrentUser: d.id === userId }));
  const myIndex = durations.findIndex((d) => d.id === userId);
  if (myIndex >= 5) top.push({ ...durations[myIndex], rank: myIndex + 1, isCurrentUser: true });
  return top;
}

export async function GET(req: Request) {
  const timer = createRequestTimer(req);
  try {
    const auth = await verifyMobileToken(req);
    if (!auth.ok) return timer.apply(auth.response);
    timer.mark('auth');

    const user = await prisma.user.findUnique({ where: { authId: auth.user.uid }, select: { id: true } });
    if (!user) return timer.apply(NextResponse.json({ error: 'User not found' }, { status: 404 }));
    timer.mark('user');

    const now = new Date();
    const yearAgo = new Date(now.getTime() - 365 * 86_400_000);

    const [allBookings, recentLogs] = await Promise.all([
      prisma.booking.findMany({
        where: { studentId: user.id, OR: [{ status: "CONFIRMED", endTime: { gt: now } }, { status: "PENDING_PAYMENT" }] },
        include: {
          // Only public fields: the full record holds owner-only data (KYC, admin notes, Wi-Fi password).
          library: { select: { id: true, name: true, locality: true, city: true } },
          plan: true,
          seat: true,
          standaloneLocker: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.checkinLog.findMany({
        where: { studentId: user.id, timestamp: { gte: yearAgo } },
        orderBy: { timestamp: 'asc' },
        select: { id: true, timestamp: true, status: true, libraryId: true },
      }),
    ]);
    timer.mark('db');

    const pendingBooking = allBookings.find((b) => b.status === 'PENDING_PAYMENT');
    const activeBookings = allBookings.filter((b) => b.endTime > now && b.status === 'CONFIRMED');
    const activeLibraryId = activeBookings[0]?.libraryId;

    const leaderboards = { today: [] as unknown[], week: [] as unknown[], month: [] as unknown[] };
    if (activeLibraryId) {
      const boards = await libraryLeaderboards(activeLibraryId, now);
      leaderboards.today = topFiveWithMe(boards.today, user.id);
      leaderboards.week = topFiveWithMe(boards.week, user.id);
      leaderboards.month = topFiveWithMe(boards.month, user.id);
    }
    timer.mark('leaderboard');

    const summaryBooking = activeBookings.find((b) => b.startTime <= now);
    const summary = attendanceSummary(
      summaryBooking ? recentLogs.filter((log) => log.libraryId === summaryBooking.libraryId && log.timestamp >= summaryBooking.startTime) : recentLogs,
      now,
    );
    const lastLog = recentLogs.length > 0 ? recentLogs[recentLogs.length - 1] : null;

    return timer.apply(NextResponse.json({
      activeBookings,
      pendingBooking: pendingBooking || null,
      leaderboards,
      heatmap: summary.days,
      attendanceSummary: summary,
      // The app only needs the latest entries (current session state).
      recentLogs: recentLogs.slice(-RECENT_LOGS_RETURNED),
      isCheckedIn: lastLog ? lastLog.status === 'CHECK_IN' : false,
    }));
  } catch (error) {
    console.error("Mobile myspace fetch error:", error);
    return timer.apply(NextResponse.json({ error: "Internal server error" }, { status: 500 }));
  }
}
