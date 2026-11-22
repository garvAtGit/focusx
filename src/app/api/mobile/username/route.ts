export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { rateLimiters } from '@/lib/rate-limit';
import { createRequestTimer, verifyMobileToken } from '@/lib/mobile-request';
import { checkUsername, updateUsername } from '@/lib/username-service';

/**
 * Username for the mobile app: the same rules as the website
 * (/api/username/check and /update), authenticated with the Firebase token.
 *   GET  ?username=foo  -> availability, reason, suggestions
 *   POST { username }   -> change it (max 2 changes per rolling 14 days)
 */

async function resolveUserId(req: Request) {
  const auth = await verifyMobileToken(req);
  if (!auth.ok) return { ok: false as const, response: auth.response };
  const user = await prisma.user.findUnique({ where: { authId: auth.user.uid }, select: { id: true } });
  if (!user) return { ok: false as const, response: NextResponse.json({ error: 'User not found' }, { status: 404 }) };
  return { ok: true as const, userId: user.id };
}

export async function GET(req: Request) {
  const timer = createRequestTimer(req);
  try {
    const who = await resolveUserId(req);
    if (!who.ok) return timer.apply(who.response);
    try {
      const { success, reset } = await rateLimiters.usernameCheck.limit(`mobile:${who.userId}`);
      if (!success) {
        const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
        return timer.apply(NextResponse.json({ error: 'Too many checks. Please slow down.', retryAfter }, { status: 429, headers: { 'Retry-After': String(retryAfter) } }));
      }
    } catch { /* limiter unavailable: proceed */ }
    const result = await checkUsername(who.userId, new URL(req.url).searchParams.get('username') || '');
    return timer.apply(NextResponse.json(result.body, { status: result.status }));
  } catch (error) {
    console.error('Mobile username check error:', error);
    return timer.apply(NextResponse.json({ error: 'Internal server error' }, { status: 500 }));
  }
}

export async function POST(req: Request) {
  const timer = createRequestTimer(req);
  try {
    const who = await resolveUserId(req);
    if (!who.ok) return timer.apply(who.response);
    const body = await req.json().catch(() => ({}));
    const result = await updateUsername(who.userId, body);
    return timer.apply(NextResponse.json(result.body, { status: result.status }));
  } catch (error) {
    console.error('Mobile username update error:', error);
    return timer.apply(NextResponse.json({ error: 'Failed to update username' }, { status: 500 }));
  }
}
