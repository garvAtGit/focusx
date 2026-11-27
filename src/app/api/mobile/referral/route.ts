export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { createRequestTimer, verifyMobileToken } from '@/lib/mobile-request';

/** New accounts can be attributed to an inviter for this long after sign-up. */
const ATTRIBUTION_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Referrals ("who invited whom").
 *   GET  -> your invite code and how many people joined with it
 *   POST { code, source } -> record who invited you (once, new accounts only)
 * The code is the inviter's username (links look like focusx.in/invite/piyush);
 * a stored referralCode is accepted too.
 */
async function me(req: Request) {
  const auth = await verifyMobileToken(req);
  if (!auth.ok) return { ok: false as const, response: auth.response };
  const user = await prisma.user.findUnique({
    where: { authId: auth.user.uid },
    select: { id: true, username: true, referralCode: true, referredById: true, createdAt: true },
  });
  if (!user) return { ok: false as const, response: NextResponse.json({ error: 'User not found' }, { status: 404 }) };
  return { ok: true as const, user };
}

export async function GET(req: Request) {
  const timer = createRequestTimer(req);
  const who = await me(req);
  if (!who.ok) return timer.apply(who.response);
  const invited = await prisma.user.count({ where: { referredById: who.user.id } });
  return timer.apply(NextResponse.json({ code: who.user.username, invited, referred: !!who.user.referredById }));
}

export async function POST(req: Request) {
  const timer = createRequestTimer(req);
  try {
    const who = await me(req);
    if (!who.ok) return timer.apply(who.response);
    const body = await req.json().catch(() => ({}));
    const code = String(body?.code ?? '').trim().toLowerCase().replace(/^@/, '').slice(0, 64);
    const source = String(body?.source ?? 'unknown').slice(0, 32);
    if (!code) return timer.apply(NextResponse.json({ error: 'Missing code' }, { status: 400 }));

    if (who.user.referredById) return timer.apply(NextResponse.json({ recorded: false, reason: 'ALREADY_REFERRED' }));
    if (Date.now() - who.user.createdAt.getTime() > ATTRIBUTION_WINDOW_MS) {
      return timer.apply(NextResponse.json({ recorded: false, reason: 'ACCOUNT_TOO_OLD' }));
    }

    const inviter = await prisma.user.findFirst({
      where: { OR: [{ username: code }, { referralCode: code }] },
      select: { id: true },
    });
    if (!inviter) return timer.apply(NextResponse.json({ recorded: false, reason: 'UNKNOWN_CODE' }));
    if (inviter.id === who.user.id) return timer.apply(NextResponse.json({ recorded: false, reason: 'SELF' }));

    // Only set it if still empty, so two racing claims cannot overwrite each other.
    const updated = await prisma.user.updateMany({
      where: { id: who.user.id, referredById: null },
      data: { referredById: inviter.id },
    });
    console.info('[referral] recorded', { source, recorded: updated.count === 1 });
    return timer.apply(NextResponse.json({ recorded: updated.count === 1 }));
  } catch (error) {
    console.error('Mobile referral error:', error);
    return timer.apply(NextResponse.json({ error: 'Internal server error' }, { status: 500 }));
  }
}
