import prisma from '@/lib/prisma';

/**
 * Escalates open tickets whose response or resolution deadline has passed:
 * marks them once, notes it in the thread, and tells the owner (or every
 * admin when nobody owns the ticket). Runs from the 15-minute queue job.
 */
export async function escalateOverdueTickets(now = new Date()) {
  const overdue = await prisma.supportTicket.findMany({
    where: {
      escalatedAt: null,
      slaPausedAt: null,
      status: { in: ['OPEN', 'IN_PROGRESS'] },
      OR: [
        { firstRespondedAt: null, firstResponseDueAt: { lt: now } },
        { resolutionDueAt: { lt: now } },
      ],
    },
    select: {
      id: true, ticketNumber: true, title: true, assignedToId: true, firstRespondedAt: true,
      firstResponseDueAt: true, library: { select: { name: true } },
    },
    take: 50,
  });
  if (overdue.length === 0) return { escalated: 0 };

  const admins = await prisma.user.findMany({ where: { role: 'ADMIN' }, select: { id: true }, take: 20 });

  for (const t of overdue) {
    const missed = !t.firstRespondedAt && t.firstResponseDueAt && t.firstResponseDueAt < now ? 'first reply' : 'resolution';
    const recipients = t.assignedToId ? [t.assignedToId] : admins.map(a => a.id);
    // Thread messages need a real sender; system notes are attributed to the owner or an admin.
    const noteSender = t.assignedToId ?? admins[0]?.id;
    await prisma.$transaction([
      prisma.supportTicket.update({ where: { id: t.id }, data: { escalatedAt: now } }),
      ...(noteSender ? [prisma.ticketMessage.create({
        data: {
          ticketId: t.id,
          senderId: noteSender,
          senderRole: 'SYSTEM',
          content: `Escalated: the ${missed} deadline has passed.`,
        },
      })] : []),
      ...recipients.map(id => prisma.notification.create({
        data: {
          studentId: id,
          userId: id,
          title: `Overdue: Ticket #FX-${t.ticketNumber}`,
          message: `${t.library.name}: the ${missed} deadline for "${t.title}" has passed.`,
          type: 'SUPPORT_TICKET',
          actionLabel: 'Open Ticket',
          actionUrl: `/admin/tickets/${t.id}`,
        },
      })),
    ]);
  }
  return { escalated: overdue.length };
}
