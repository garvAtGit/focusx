import test from 'node:test';
import assert from 'node:assert/strict';
import { clockOnStatusChange, initialDeadlines, isOverdue, slaView } from '../src/lib/support-sla';

const start = new Date('2026-11-22T06:00:00Z');
const base = () => ({
  status: 'OPEN' as const,
  createdAt: start,
  priority: 'HIGH' as const,
  firstRespondedAt: null as Date | null,
  ...initialDeadlines('HIGH', start),
  slaPausedAt: null as Date | null,
  slaPausedMinutes: 0,
  resolvedAt: null as Date | null,
  closedAt: null as Date | null,
});

test('high priority gets a 4 h reply and 24 h resolution deadline', () => {
  const t = base();
  assert.equal(t.firstResponseDueAt.toISOString(), '2026-11-22T10:00:00.000Z');
  assert.equal(t.resolutionDueAt.toISOString(), '2026-11-23T06:00:00.000Z');
});

test('a ticket past its reply deadline is overdue, and met once answered in time', () => {
  const t = base();
  assert.equal(slaView(t, new Date('2026-11-22T11:00:00Z')).response.state, 'overdue');
  assert.ok(isOverdue(slaView(t, new Date('2026-11-22T11:00:00Z'))));
  const answered = { ...t, firstRespondedAt: new Date('2026-11-22T09:00:00Z') };
  assert.equal(slaView(answered, new Date('2026-11-22T11:00:00Z')).response.state, 'met');
});

test('waiting on the library pauses the clock and pushes both deadlines back', () => {
  const t = base();
  const pauseAt = new Date('2026-11-22T07:00:00Z');
  const paused = { ...t, status: 'WAITING_ON_LIBRARIAN' as const, ...clockOnStatusChange(t, 'WAITING_ON_LIBRARIAN', pauseAt) };
  assert.equal(paused.slaPausedAt?.toISOString(), pauseAt.toISOString());
  assert.equal(slaView(paused as any, new Date('2026-11-22T12:00:00Z')).response.state, 'paused');

  const resumed = clockOnStatusChange(paused as any, 'IN_PROGRESS', new Date('2026-11-22T09:00:00Z'));
  assert.equal(resumed.slaPausedAt, null);
  assert.equal(resumed.slaPausedMinutes, 120);
  assert.equal(resumed.firstResponseDueAt?.toISOString(), '2026-11-22T12:00:00.000Z');
  assert.equal(resumed.resolutionDueAt?.toISOString(), '2026-11-23T08:00:00.000Z');
});

test('tickets raised before deadlines existed show no deadline instead of a false alarm', () => {
  const old = { ...base(), firstResponseDueAt: null, resolutionDueAt: null };
  const view = slaView(old, new Date('2026-12-01T00:00:00Z'));
  assert.equal(view.response.state, 'none');
  assert.equal(isOverdue(view), false);
});
