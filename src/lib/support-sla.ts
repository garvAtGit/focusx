import type { TicketPriority, TicketStatus } from '@prisma/client';

/**
 * Support deadlines, in plain clock hours (support is not staffed in shifts
 * yet, so there is no business-hours calendar). The clock pauses while a
 * ticket waits on the librarian; paused time pushes both deadlines back.
 */
export const SLA_HOURS: Record<TicketPriority, { response: number; resolution: number }> = {
  URGENT: { response: 1, resolution: 8 },
  HIGH: { response: 4, resolution: 24 },
  MEDIUM: { response: 8, resolution: 48 },
  LOW: { response: 24, resolution: 72 },
};

const HOUR = 3_600_000;
const MINUTE = 60_000;

export function initialDeadlines(priority: TicketPriority, from: Date) {
  const h = SLA_HOURS[priority] ?? SLA_HOURS.MEDIUM;
  return {
    firstResponseDueAt: new Date(from.getTime() + h.response * HOUR),
    resolutionDueAt: new Date(from.getTime() + h.resolution * HOUR),
  };
}

type ClockFields = {
  status: TicketStatus;
  createdAt: Date;
  priority: TicketPriority;
  firstRespondedAt: Date | null;
  firstResponseDueAt: Date | null;
  resolutionDueAt: Date | null;
  slaPausedAt: Date | null;
  slaPausedMinutes: number;
};

/** Fields to write when a ticket's status changes, so the clock pauses and resumes. */
export function clockOnStatusChange(ticket: ClockFields, next: TicketStatus, now = new Date()) {
  const data: Partial<Pick<ClockFields, 'slaPausedAt' | 'slaPausedMinutes' | 'firstResponseDueAt' | 'resolutionDueAt'>> = {};
  const waiting = next === 'WAITING_ON_LIBRARIAN';
  if (waiting && !ticket.slaPausedAt) data.slaPausedAt = now;
  if (!waiting && ticket.slaPausedAt) {
    const pausedMs = Math.max(0, now.getTime() - ticket.slaPausedAt.getTime());
    data.slaPausedAt = null;
    data.slaPausedMinutes = ticket.slaPausedMinutes + Math.round(pausedMs / MINUTE);
    if (ticket.resolutionDueAt) data.resolutionDueAt = new Date(ticket.resolutionDueAt.getTime() + pausedMs);
    if (ticket.firstResponseDueAt && !ticket.firstRespondedAt) {
      data.firstResponseDueAt = new Date(ticket.firstResponseDueAt.getTime() + pausedMs);
    }
  }
  return data;
}

export type DeadlineState = 'met' | 'missed' | 'on-track' | 'overdue' | 'paused' | 'none';

export type SlaView = {
  response: { state: DeadlineState; dueAt: string | null; doneAt: string | null };
  resolution: { state: DeadlineState; dueAt: string | null; doneAt: string | null };
  paused: boolean;
};

/** What each deadline looks like right now, for lists, threads and escalation. */
export function slaView(t: ClockFields & { resolvedAt: Date | null; closedAt: Date | null }, now = new Date()): SlaView {
  const paused = Boolean(t.slaPausedAt);
  const done = t.status === 'RESOLVED' || t.status === 'CLOSED';
  const doneAt = t.resolvedAt ?? t.closedAt;
  const iso = (d: Date | null) => (d ? d.toISOString() : null);

  const judge = (due: Date | null, finishedAt: Date | null, finished: boolean): DeadlineState => {
    if (!due) return 'none';
    if (finished) return finishedAt && finishedAt.getTime() > due.getTime() ? 'missed' : 'met';
    if (paused) return 'paused';
    return now.getTime() > due.getTime() ? 'overdue' : 'on-track';
  };

  return {
    response: {
      state: judge(t.firstResponseDueAt, t.firstRespondedAt, Boolean(t.firstRespondedAt) || done),
      dueAt: iso(t.firstResponseDueAt),
      doneAt: iso(t.firstRespondedAt),
    },
    resolution: {
      state: judge(t.resolutionDueAt, doneAt, done),
      dueAt: iso(t.resolutionDueAt),
      doneAt: iso(doneAt),
    },
    paused,
  };
}

export function isOverdue(view: SlaView) {
  return view.response.state === 'overdue' || view.resolution.state === 'overdue';
}
