import { calculateSafeSessionMinutes } from '@/lib/attendance-summary';

/**
 * Study insights from check-in logs. Pure functions (no I/O) so they are easy
 * to reason about and test. All times are bucketed in IST.
 *
 * A session is a CHECK_IN followed by the next CHECK_OUT at the same library;
 * an open session (still inside) counts up to `now`.
 */

export type Log = { status: 'CHECK_IN' | 'CHECK_OUT' | string; timestamp: Date; libraryId: string };
export type Session = { start: Date; end: Date; minutes: number; libraryId: string; open: boolean };

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

const istParts = (d: Date) => {
  const t = new Date(d.getTime() + IST_OFFSET_MS);
  return { hour: t.getUTCHours(), minute: t.getUTCMinutes(), weekday: (t.getUTCDay() + 6) % 7, key: t.toISOString().slice(0, 10) };
};

export function sessionsFromLogs(logs: Log[], now: Date): Session[] {
  const sorted = [...logs].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const open = new Map<string, Date>();
  const sessions: Session[] = [];
  for (const log of sorted) {
    if (log.status === 'CHECK_IN') {
      open.set(log.libraryId, log.timestamp);
    } else if (log.status === 'CHECK_OUT') {
      const start = open.get(log.libraryId);
      if (!start) continue;
      open.delete(log.libraryId);
      const minutes = calculateSafeSessionMinutes(start, log.timestamp);
      if (minutes > 0) sessions.push({ start, end: log.timestamp, minutes, libraryId: log.libraryId, open: false });
    }
  }
  for (const [libraryId, start] of open) {
    const minutes = calculateSafeSessionMinutes(start, now);
    if (minutes > 0) sessions.push({ start, end: now, minutes, libraryId, open: true });
  }
  return sessions.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Spread a session's minutes across the IST hours it covers (for "when you focus best"). */
function addHourMinutes(hours: number[], s: Session) {
  let cursor = s.start.getTime();
  const end = s.start.getTime() + s.minutes * 60_000;
  while (cursor < end) {
    const { hour } = istParts(new Date(cursor));
    const nextHour = cursor - (cursor % 3_600_000) + 3_600_000;
    const slice = Math.min(end, nextHour) - cursor;
    hours[hour] += slice / 60_000;
    cursor += slice;
  }
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Minutes after IST midnight -> "9:40 AM". */
const clock = (minutesOfDay: number | null) => {
  if (minutesOfDay == null) return null;
  const h = Math.floor(minutesOfDay / 60) % 24;
  const m = Math.round(minutesOfDay % 60);
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`;
};

export type StudyInsights = {
  rangeDays: number;
  totals: { minutes: number; sessions: number; daysStudied: number; averageSessionMinutes: number; longestSessionMinutes: number };
  thisWeek: { minutes: number; days: number[]; changePercent: number | null; lastWeekMinutes: number };
  /** Minutes studied in each IST hour (0-23) across the range. */
  hours: number[];
  peakWindow: { startHour: number; endHour: number; label: string } | null;
  /** Minutes per weekday, Monday first. */
  weekdays: number[];
  bestWeekday: string | null;
  rhythm: { typicalArrival: string | null; typicalLeave: string | null };
  consistency: { score: number; label: string };
  streak: { current: number; longest: number };
  peers: { percentile: number | null; libraryMedianMinutes: number | null } | null;
};

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function computeInsights(sessions: Session[], now: Date, rangeDays = 28, peerTotals?: number[]): StudyInsights {
  const from = now.getTime() - rangeDays * DAY_MS;
  const inRange = sessions.filter((s) => s.start.getTime() >= from);

  const total = inRange.reduce((sum, s) => sum + s.minutes, 0);
  const dayKeys = new Set(inRange.map((s) => istParts(s.start).key));

  // This week (Monday 00:00 IST) vs last week.
  const today = istParts(now);
  const [y, mo, d] = today.key.split('-').map(Number);
  const todayStart = Date.UTC(y, mo - 1, d) - IST_OFFSET_MS; // IST midnight as UTC
  const weekStart = new Date(todayStart - today.weekday * DAY_MS);
  const lastWeekStart = new Date(weekStart.getTime() - 7 * DAY_MS);
  const days = [0, 0, 0, 0, 0, 0, 0];
  let thisWeekMinutes = 0;
  let lastWeekMinutes = 0;
  for (const s of sessions) {
    const t = s.start.getTime();
    if (t >= weekStart.getTime()) {
      thisWeekMinutes += s.minutes;
      days[istParts(s.start).weekday] += s.minutes;
    } else if (t >= lastWeekStart.getTime()) {
      lastWeekMinutes += s.minutes;
    }
  }
  // Compare like with like: last week up to the same weekday and time.
  const elapsed = now.getTime() - weekStart.getTime();
  const lastWeekSoFar = sessions
    .filter((s) => s.start.getTime() >= lastWeekStart.getTime() && s.start.getTime() < lastWeekStart.getTime() + elapsed)
    .reduce((sum, s) => sum + s.minutes, 0);
  const changePercent = lastWeekSoFar > 0 ? Math.round(((thisWeekMinutes - lastWeekSoFar) / lastWeekSoFar) * 100) : null;

  const hours = new Array(24).fill(0);
  inRange.forEach((s) => addHourMinutes(hours, s));
  // Best 3-hour window.
  let peakWindow: StudyInsights['peakWindow'] = null;
  let best = 0;
  for (let h = 0; h < 24; h++) {
    const sum = hours[h] + hours[(h + 1) % 24] + hours[(h + 2) % 24];
    if (sum > best) { best = sum; peakWindow = { startHour: h, endHour: (h + 3) % 24, label: `${clock(h * 60)} – ${clock(((h + 3) % 24) * 60)}` }; }
  }

  const weekdays = [0, 0, 0, 0, 0, 0, 0];
  inRange.forEach((s) => { weekdays[istParts(s.start).weekday] += s.minutes; });
  const maxDay = Math.max(...weekdays);
  const bestWeekday = maxDay > 0 ? WEEKDAYS[weekdays.indexOf(maxDay)] : null;

  const arrivals = inRange.map((s) => { const p = istParts(s.start); return p.hour * 60 + p.minute; });
  const leaves = inRange.filter((s) => !s.open).map((s) => { const p = istParts(s.end); return p.hour * 60 + p.minute; });

  // Consistency: share of days studied, weighted towards recent weeks.
  const score = Math.round((dayKeys.size / rangeDays) * 100);
  const label = score >= 70 ? 'Very consistent' : score >= 45 ? 'Consistent' : score >= 20 ? 'Building a habit' : 'Getting started';

  // Streaks over all sessions (IST days).
  const allDays = [...new Set(sessions.map((s) => istParts(s.start).key))].sort();
  let longest = 0;
  let run = 0;
  let prev: number | null = null;
  for (const key of allDays) {
    const t = Date.parse(`${key}T00:00:00Z`);
    run = prev != null && t - prev === DAY_MS ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = t;
  }
  const daySet = new Set(allDays);
  let current = 0;
  let cursor = Date.parse(`${today.key}T00:00:00Z`);
  if (!daySet.has(today.key)) cursor -= DAY_MS;
  while (daySet.has(new Date(cursor).toISOString().slice(0, 10))) { current += 1; cursor -= DAY_MS; }

  let peers: StudyInsights['peers'] = null;
  if (peerTotals && peerTotals.length >= 5) {
    const below = peerTotals.filter((t) => t < total).length;
    peers = { percentile: Math.round((below / peerTotals.length) * 100), libraryMedianMinutes: median(peerTotals) };
  }

  return {
    rangeDays,
    totals: {
      minutes: Math.round(total),
      sessions: inRange.length,
      daysStudied: dayKeys.size,
      averageSessionMinutes: inRange.length ? Math.round(total / inRange.length) : 0,
      longestSessionMinutes: Math.round(Math.max(0, ...inRange.map((s) => s.minutes))),
    },
    thisWeek: { minutes: Math.round(thisWeekMinutes), days: days.map(Math.round), changePercent, lastWeekMinutes: Math.round(lastWeekMinutes) },
    hours: hours.map(Math.round),
    peakWindow,
    weekdays: weekdays.map(Math.round),
    bestWeekday,
    rhythm: { typicalArrival: clock(median(arrivals)), typicalLeave: clock(median(leaves)) },
    consistency: { score, label },
    streak: { current, longest },
    peers,
  };
}
