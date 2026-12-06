import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import prisma from '@/lib/prisma';
import { DASHBOARD_MARKER } from '@/lib/ticket-agent-bridge';

/**
 * GitHub webhook for the private tickets repository (event: issue_comment).
 * When the Claude cloud task comments on a ticket's issue, the comment is copied into
 * the dashboard ticket:
 *   - the part between <!-- librarian-reply --> and <!-- /librarian-reply --> becomes a
 *     reply the librarian sees, marked as automatic;
 *   - the rest becomes an internal note only admins see (Claude's side of the admin chat).
 * Signed with TICKET_WEBHOOK_SECRET. Only comments by GITHUB_ASSISTANT_LOGIN count.
 */
export const dynamic = 'force-dynamic';

const LIBRARIAN_BLOCK = /<!--\s*librarian-reply\s*-->([\s\S]*?)<!--\s*\/librarian-reply\s*-->/i;
const MAX = 4000;

function validSignature(raw: string, header: string | null, secret: string) {
  if (!header?.startsWith('sha256=')) return false;
  const expected = Buffer.from(crypto.createHmac('sha256', secret).update(raw).digest('hex'));
  const provided = Buffer.from(header.slice(7));
  return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}

const clip = (s: string) => (s.length > MAX ? `${s.slice(0, MAX)}…` : s);

export async function POST(req: Request) {
  const secret = process.env.TICKET_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: 'not configured' }, { status: 503 });

  const raw = await req.text();
  if (!validSignature(raw, req.headers.get('x-hub-signature-256'), secret)) {
    return NextResponse.json({ error: 'bad signature' }, { status: 401 });
  }

  const event = req.headers.get('x-github-event');
  if (event === 'ping') return NextResponse.json({ ok: true });
  if (event !== 'issue_comment') return NextResponse.json({ ignored: 'event' });

  let payload: any;
  try { payload = JSON.parse(raw); } catch { return NextResponse.json({ error: 'bad json' }, { status: 400 }); }
  if (payload?.action !== 'created') return NextResponse.json({ ignored: 'action' });

  const assistant = (process.env.GITHUB_ASSISTANT_LOGIN || 'focusxapp').toLowerCase();
  const author = String(payload?.comment?.user?.login ?? '').toLowerCase();
  const body = String(payload?.comment?.body ?? '');
  if (author !== assistant || !body.trim() || body.includes(DASHBOARD_MARKER)) {
    return NextResponse.json({ ignored: 'author' });
  }

  const m = /^FX-(\d{1,9}):/.exec(String(payload?.issue?.title ?? ''));
  if (!m) return NextResponse.json({ ignored: 'not a ticket issue' });

  const ticket = await prisma.supportTicket.findFirst({
    where: { ticketNumber: Number(m[1]) },
    select: { id: true, ticketNumber: true, title: true, creatorId: true, assignedToId: true },
  });
  if (!ticket) return NextResponse.json({ ignored: 'unknown ticket' });

  // Messages need a sender row; use the ticket's owner (or any admin) with role ASSISTANT.
  const senderId = ticket.assignedToId
    ?? (await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true }, orderBy: { createdAt: 'asc' } }))?.id;
  if (!senderId) return NextResponse.json({ error: 'no admin user' }, { status: 500 });

  const librarianPart = LIBRARIAN_BLOCK.exec(body)?.[1]?.trim() ?? '';
  const notePart = body.replace(LIBRARIAN_BLOCK, '').trim();
  const link = String(payload?.comment?.html_url ?? '');

  const since = new Date(Date.now() - 24 * 3600_000);
  const already = async (content: string) =>
    (await prisma.ticketMessage.count({ where: { ticketId: ticket.id, senderRole: 'ASSISTANT', content, createdAt: { gte: since } } })) > 0;

  let created = 0;
  if (notePart) {
    const content = clip(link ? `${notePart}\n\n(GitHub: ${link})` : notePart);
    if (!(await already(content))) {
      await prisma.ticketMessage.create({ data: { ticketId: ticket.id, senderId, senderRole: 'ASSISTANT', content, isInternalNote: true } });
      created++;
    }
  }
  if (librarianPart) {
    const content = clip(librarianPart);
    if (!(await already(content))) {
      await prisma.ticketMessage.create({ data: { ticketId: ticket.id, senderId, senderRole: 'ASSISTANT', content, isInternalNote: false } });
      created++;
      try {
        await prisma.notification.create({
          data: {
            studentId: ticket.creatorId,
            userId: ticket.creatorId,
            title: `Quick help on Ticket #FX-${ticket.ticketNumber}`,
            message: `FocusX Assistant added some steps you can try for "${ticket.title}". Our team will still follow up.`,
            type: 'SUPPORT_REPLY',
            actionLabel: 'Open Ticket',
            actionUrl: `/dashboard/tickets/${ticket.id}`,
          },
        });
      } catch (err) {
        console.warn('[github-tickets] notification failed', err);
      }
    }
  }

  if (created) {
    await prisma.supportTicket.update({ where: { id: ticket.id }, data: { updatedAt: new Date() } });
    revalidatePath(`/admin/tickets/${ticket.id}`);
    revalidatePath(`/dashboard/tickets/${ticket.id}`);
  }
  return NextResponse.json({ ok: true, created });
}
