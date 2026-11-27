import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attendanceSummary } from '../src/lib/attendance-summary';

const L = 'lib';
const at = (s: string) => new Date(s);

test('check-in left open for days, closed by a later check-out, counts only to its midnight', () => {
  const s = attendanceSummary([
    { status: 'CHECK_IN', timestamp: at('2026-11-05T11:01:00Z'), libraryId: L },   // 16:31 IST
    { status: 'CHECK_IN', timestamp: at('2026-11-22T13:06:00Z'), libraryId: L },   // 18:36 IST
    { status: 'CHECK_OUT', timestamp: at('2026-11-22T13:30:00Z'), libraryId: L },  // 19:00 IST
  ], at('2026-11-22T14:00:00Z'));
  // 5 Nov: 16:31 -> 24:00 = 449 min; 22 Nov: 24 min
  assert.equal(Math.round(s.totalMinutes), 449 + 24);
  assert.equal(s.attendedDays, 2);
});

test('normal same-day session and repeat scans', () => {
  const s = attendanceSummary([
    { status: 'CHECK_IN', timestamp: at('2026-11-20T04:30:00Z'), libraryId: L },
    { status: 'CHECK_IN', timestamp: at('2026-11-20T04:31:00Z'), libraryId: L },
    { status: 'CHECK_OUT', timestamp: at('2026-11-20T08:30:00Z'), libraryId: L },
  ], at('2026-11-22T00:00:00Z'));
  assert.equal(Math.round(s.totalMinutes), 240);
});

test('open session today is live, not counted as days', () => {
  const s = attendanceSummary([{ status: 'CHECK_IN', timestamp: at('2026-11-22T10:00:00Z'), libraryId: L }], at('2026-11-22T11:00:00Z'));
  assert.equal(s.totalMinutes, 0);
  assert.equal(Math.round(s.liveMinutes), 60);
});
