'use server';

import prisma from '@/lib/prisma';
import { getSession } from './auth-actions';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { askClaudeAboutTicket, forwardTicketToAgent } from '@/lib/ticket-agent-bridge';
import { TicketCategory, TicketPriority, TicketStatus } from '@prisma/client';
import { clockOnStatusChange, initialDeadlines } from '@/lib/support-sla';

/** The admin with the fewest open tickets owns a new ticket. */
async function pickOwner(): Promise<string | null> {
  const admins = await prisma.user.findMany({ where: { role: 'ADMIN' }, select: { id: true }, take: 20 });
  if (admins.length === 0) return null;
  const load = await prisma.supportTicket.groupBy({
    by: ['assignedToId'],
    where: { assignedToId: { in: admins.map(a => a.id) }, status: { notIn: ['RESOLVED', 'CLOSED'] } },
    _count: { _all: true },
  });
  const counts = new Map(load.map(l => [l.assignedToId, l._count._all]));
  return admins.sort((a, b) => (counts.get(a.id) ?? 0) - (counts.get(b.id) ?? 0))[0].id;
}

export interface CreateTicketInput {
  libraryId: string;
  title: string;
  description: string;
  category: TicketCategory;
  priority?: TicketPriority;
  deviceMac?: string;
}

/**
 * Creates a new support ticket and logs its initial opening message.
 */
export async function createTicketAction(input: CreateTicketInput) {
  const session = await getSession();
  if (!session) {
    return { success: false, error: 'Unauthorized: Please log in.' };
  }

  const { libraryId, title, description, category, priority = 'MEDIUM', deviceMac } = input;

  if (!title?.trim() || !description?.trim()) {
    return { success: false, error: 'Title and description are required.' };
  }

  if (!libraryId) {
    return { success: false, error: 'Library selection is required.' };
  }

  try {
    // Verify user has access to library or is an admin
    const library = await prisma.library.findUnique({
      where: { id: libraryId },
      select: { id: true, name: true, librarianId: true },
    });

    if (!library) {
      return { success: false, error: 'Library not found.' };
    }

    const isOwner = library.librarianId === session.userId;
    const isAdmin = session.role === 'ADMIN';

    if (!isOwner && !isAdmin) {
      const staffMembership = await prisma.libraryStaff.findFirst({
        where: { libraryId, userId: session.userId, status: 'ACTIVE' },
      });
      if (!staffMembership) {
        return { success: false, error: 'You do not have permission to raise tickets for this library.' };
      }
    }

    const now = new Date();
    const ownerId = await pickOwner();
    const ticket = await prisma.supportTicket.create({
      data: {
        title: title.trim(),
        description: description.trim(),
        category,
        priority,
        status: 'OPEN',
        libraryId,
        creatorId: session.userId,
        deviceMac: deviceMac?.trim() || null,
        assignedToId: ownerId,
        ...initialDeadlines(priority, now),
        messages: {
          create: {
            senderId: session.userId,
            senderRole: isAdmin ? 'ADMIN' : 'LIBRARIAN',
            content: description.trim(),
          },
        },
      },
      include: {
        library: { select: { name: true } },
        creator: { select: { name: true, phone: true } },
      },
    });

    // Notify admins about the new support ticket
    try {
      const admins = await prisma.user.findMany({
        where: { role: 'ADMIN' },
        select: { id: true },
        take: 10,
      });

      for (const admin of admins) {
        if (admin.id !== session.userId) {
          await prisma.notification.create({
            data: {
              studentId: admin.id,
              userId: admin.id,
              title: `[Ticket #FX-${ticket.ticketNumber}] ${ticket.title}`,
              message: `${library.name} opened a ${ticket.priority} priority ${ticket.category} ticket.`,
              type: 'SUPPORT_TICKET',
              actionLabel: 'View Ticket',
              actionUrl: `/admin/tickets/${ticket.id}`,
            },
          });
        }
      }
    } catch (notifErr) {
      console.warn('[Ticket] Failed to dispatch admin notifications:', notifErr);
    }

    // Log library activity
    try {
      await prisma.libraryActivityLog.create({
        data: {
          libraryId,
          actorId: session.userId,
          actorName: session.phone || session.email || 'Staff',
          actorRole: session.role,
          actionType: 'TICKET_CREATED',
          description: `Raised support ticket #FX-${ticket.ticketNumber}: "${ticket.title}"`,
          metadata: { ticketId: ticket.id, ticketNumber: ticket.ticketNumber, category, priority },
        },
      });
    } catch {}

    // Hand the request to the Claude cloud task (private tickets repo) after responding.
    after(() => forwardTicketToAgent({
      id: ticket.id,
      ticketNumber: ticket.ticketNumber,
      title: ticket.title,
      description: ticket.description,
      category: ticket.category,
      priority: ticket.priority,
      libraryName: library.name,
    }));

    revalidatePath('/dashboard/tickets');
    revalidatePath('/admin/tickets');

    return {
      success: true,
      ticketId: ticket.id,
      ticketNumber: ticket.ticketNumber,
    };
  } catch (error: any) {
    console.error('[createTicketAction] Error:', error);
    return { success: false, error: error?.message || 'Failed to create support ticket.' };
  }
}

/**
 * Adds a new message / reply to an existing support ticket thread.
 */
export async function addTicketMessageAction(ticketId: string, content: string, isInternalNote = false) {
  const session = await getSession();
  if (!session) {
    return { success: false, error: 'Unauthorized: Please log in.' };
  }

  if (!content?.trim()) {
    return { success: false, error: 'Message cannot be empty.' };
  }

  try {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        library: { select: { id: true, name: true, librarianId: true } },
        creator: { select: { id: true, name: true } },
      },
    });

    if (!ticket) {
      return { success: false, error: 'Support ticket not found.' };
    }

    const isAdmin = session.role === 'ADMIN';
    const isOwner = ticket.library.librarianId === session.userId;
    const isCreator = ticket.creatorId === session.userId;

    if (!isAdmin && !isOwner && !isCreator) {
      const staffMembership = await prisma.libraryStaff.findFirst({
        where: { libraryId: ticket.libraryId, userId: session.userId, status: 'ACTIVE' },
      });
      if (!staffMembership) {
        return { success: false, error: 'You do not have permission to view or reply to this ticket.' };
      }
    }

    const senderRole = isAdmin ? 'SUPPORT' : 'LIBRARIAN';

    const message = await prisma.ticketMessage.create({
      data: {
        ticketId,
        senderId: session.userId,
        senderRole,
        content: content.trim(),
        isInternalNote: isAdmin ? isInternalNote : false,
      },
      include: {
        sender: {
          select: { id: true, name: true, role: true, profilePhotoUrl: true },
        },
      },
    });

    // Update ticket status intelligently based on who replied
    let nextStatus = ticket.status;
    if (!isInternalNote) {
      if (isAdmin) {
        // Support replied -> status moves to WAITING_ON_LIBRARIAN unless already closed
        if (ticket.status !== 'CLOSED' && ticket.status !== 'RESOLVED') {
          nextStatus = 'WAITING_ON_LIBRARIAN';
        }
      } else {
        // Librarian replied -> status moves to IN_PROGRESS so support knows new info arrived
        if (ticket.status === 'WAITING_ON_LIBRARIAN' || ticket.status === 'RESOLVED') {
          nextStatus = 'IN_PROGRESS';
        }
      }
    }

    const now = new Date();
    await prisma.supportTicket.update({
      where: { id: ticketId },
      data: {
        status: nextStatus,
        updatedAt: now,
        ...clockOnStatusChange(ticket, nextStatus, now),
        // The first public reply from support stops the response clock.
        ...(isAdmin && !isInternalNote && !ticket.firstRespondedAt ? { firstRespondedAt: now } : {}),
      },
    });

    // Notification dispatch:
    try {
      if (isAdmin && !isInternalNote) {
        // Support replied -> notify the ticket creator / librarian
        await prisma.notification.create({
          data: {
            studentId: ticket.creatorId,
            userId: ticket.creatorId,
            title: `Support update on Ticket #FX-${ticket.ticketNumber}`,
            message: `FocusX Support replied to "${ticket.title}". Tap to view discussion.`,
            type: 'SUPPORT_REPLY',
            actionLabel: 'Open Ticket',
            actionUrl: `/dashboard/tickets/${ticket.id}`,
          },
        });
      } else if (!isAdmin) {
        // Librarian replied -> notify admins
        const admins = await prisma.user.findMany({
          where: { role: 'ADMIN' },
          select: { id: true },
          take: 10,
        });
        for (const admin of admins) {
          await prisma.notification.create({
            data: {
              studentId: admin.id,
              userId: admin.id,
              title: `New reply on Ticket #FX-${ticket.ticketNumber}`,
              message: `${session.phone || 'Librarian'} replied to "${ticket.title}".`,
              type: 'SUPPORT_REPLY',
              actionLabel: 'View Ticket',
              actionUrl: `/admin/tickets/${ticket.id}`,
            },
          });
        }
      }
    } catch (notifErr) {
      console.warn('[Ticket] Failed to dispatch reply notification:', notifErr);
    }

    revalidatePath(`/dashboard/tickets/${ticketId}`);
    revalidatePath(`/admin/tickets/${ticketId}`);
    revalidatePath('/dashboard/tickets');
    revalidatePath('/admin/tickets');

    return { success: true, message };
  } catch (error: any) {
    console.error('[addTicketMessageAction] Error:', error);
    return { success: false, error: error?.message || 'Failed to post message.' };
  }
}

/**
 * Updates a ticket's status (OPEN, IN_PROGRESS, WAITING_ON_LIBRARIAN, RESOLVED, CLOSED).
 */
export async function updateTicketStatusAction(ticketId: string, status: TicketStatus) {
  const session = await getSession();
  if (!session) {
    return { success: false, error: 'Unauthorized: Please log in.' };
  }

  try {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        library: { select: { id: true, name: true, librarianId: true } },
      },
    });

    if (!ticket) {
      return { success: false, error: 'Support ticket not found.' };
    }

    const isAdmin = session.role === 'ADMIN';
    const isOwner = ticket.library.librarianId === session.userId;
    const isCreator = ticket.creatorId === session.userId;

    // Both admins and librarians can mark as RESOLVED or CLOSED, or reopen (OPEN)
    if (!isAdmin && !isOwner && !isCreator) {
      return { success: false, error: 'Permission denied.' };
    }

    const now = new Date();
    const data: any = {
      status,
      updatedAt: now,
      ...clockOnStatusChange(ticket, status, now),
    };

    if (status === 'RESOLVED') {
      data.resolvedAt = new Date();
    } else if (status === 'CLOSED') {
      data.closedAt = new Date();
    } else if (status === 'OPEN' || status === 'IN_PROGRESS') {
      data.closedAt = null;
    }

    const updated = await prisma.supportTicket.update({
      where: { id: ticketId },
      data,
    });

    // Add automated audit message in the thread
    await prisma.ticketMessage.create({
      data: {
        ticketId,
        senderId: session.userId,
        senderRole: 'SYSTEM',
        content: `Ticket status updated to ${status} by ${isAdmin ? 'FocusX Support' : (session.phone || 'Librarian')}.`,
        isInternalNote: false,
      },
    });

    revalidatePath(`/dashboard/tickets/${ticketId}`);
    revalidatePath(`/admin/tickets/${ticketId}`);
    revalidatePath('/dashboard/tickets');
    revalidatePath('/admin/tickets');

    return { success: true, status: updated.status };
  } catch (error: any) {
    console.error('[updateTicketStatusAction] Error:', error);
    return { success: false, error: error?.message || 'Failed to update ticket status.' };
  }
}

/**
 * Updates ticket priority.
 */
export async function updateTicketPriorityAction(ticketId: string, priority: TicketPriority) {
  const session = await getSession();
  if (!session) {
    return { success: false, error: 'Unauthorized.' };
  }

  // Priority sets the deadlines, so only FocusX support may change it.
  if (session.role !== 'ADMIN') {
    return { success: false, error: 'Only FocusX support can change priority.' };
  }

  try {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      select: { createdAt: true, slaPausedMinutes: true },
    });
    if (!ticket) return { success: false, error: 'Support ticket not found.' };

    // Recompute both deadlines from the ticket's start, keeping time already paused.
    const shift = new Date(ticket.createdAt.getTime() + ticket.slaPausedMinutes * 60_000);
    await prisma.supportTicket.update({
      where: { id: ticketId },
      data: { priority, updatedAt: new Date(), ...initialDeadlines(priority, shift) },
    });

    revalidatePath(`/dashboard/tickets/${ticketId}`);
    revalidatePath(`/admin/tickets/${ticketId}`);
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error?.message || 'Failed to update priority.' };
  }
}

/** Gives a ticket a named owner. FocusX support only. */
export async function assignTicketAction(ticketId: string, ownerId: string) {
  const session = await getSession();
  if (!session || session.role !== 'ADMIN') {
    return { success: false, error: 'Only FocusX support can assign tickets.' };
  }
  const owner = await prisma.user.findFirst({ where: { id: ownerId, role: 'ADMIN' }, select: { id: true, name: true } });
  if (!owner) return { success: false, error: 'That person is not on the support team.' };

  await prisma.$transaction([
    prisma.supportTicket.update({ where: { id: ticketId }, data: { assignedToId: owner.id, updatedAt: new Date() } }),
    prisma.ticketMessage.create({
      data: { ticketId, senderId: session.userId, senderRole: 'SYSTEM', content: `${owner.name || 'A support engineer'} now owns this ticket.` },
    }),
  ]);
  revalidatePath(`/admin/tickets/${ticketId}`);
  revalidatePath(`/dashboard/tickets/${ticketId}`);
  revalidatePath('/admin/tickets');
  return { success: true };
}

/**
 * Admin-only: sends a message to Claude about this ticket (for example "go ahead with
 * the fix"). It is kept as an internal note, which librarians never see, and the cloud
 * task is started. Claude's answer comes back as an internal note through the
 * GitHub webhook, usually within a few minutes.
 */
export async function askClaudeAction(ticketId: string, content: string, opts: { deploy?: boolean } = {}) {
  const session = await getSession();
  if (!session || session.role !== 'ADMIN') {
    return { success: false as const, error: 'Only admins can message Claude.' };
  }
  const text = content?.trim();
  if (!text) return { success: false as const, error: 'Message cannot be empty.' };
  if (text.length > 4000) return { success: false as const, error: 'Please keep it under 4000 characters.' };

  // A deploy request is the Deploy button, or a message that starts with "deploy".
  // CLAUDE_DEPLOY_ADMIN_IDS (comma-separated user ids) limits who may deploy; unset = any admin.
  const deploy = Boolean(opts.deploy) || /^deploy\b/i.test(text);
  if (deploy) {
    const allowed = (process.env.CLAUDE_DEPLOY_ADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (allowed.length && !allowed.includes(session.userId)) {
      return { success: false as const, error: 'Only the owner can ask Claude to deploy.' };
    }
  }

  const ticket = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
    include: { library: { select: { name: true } } },
  });
  if (!ticket) return { success: false as const, error: 'Support ticket not found.' };

  const admin = await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } });
  const error = await askClaudeAboutTicket(
    {
      id: ticket.id,
      ticketNumber: ticket.ticketNumber,
      title: ticket.title,
      description: ticket.description,
      category: ticket.category,
      priority: ticket.priority,
      libraryName: ticket.library.name,
    },
    admin?.name || 'Admin',
    text,
    { deploy },
  );
  if (error) return { success: false as const, error };

  const message = await prisma.ticketMessage.create({
    data: { ticketId, senderId: session.userId, senderRole: 'TO_ASSISTANT', content: text, isInternalNote: true },
    include: { sender: { select: { id: true, name: true, role: true, profilePhotoUrl: true } } },
  });
  revalidatePath(`/admin/tickets/${ticketId}`);
  return { success: true as const, message };
}
