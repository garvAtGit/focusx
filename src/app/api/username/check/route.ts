import { NextResponse, type NextRequest } from 'next/server';
import { getSession } from '@/app/actions/auth-actions';
import { rateLimiters } from '@/lib/rate-limit';
import { checkUsername } from '@/lib/username-service';

function getClientIp(request: Request): string {
  const xRealIp = request.headers.get('x-real-ip');
  if (xRealIp) return xRealIp.trim();
  const xff = request.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return '127.0.0.1';
}

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Rate limit: 30 requests per minute keyed by user + IP
    const clientIp = getClientIp(request);
    const rateLimitKey = `${session.userId}:${clientIp}`;

    try {
      const { success, reset } = await rateLimiters.usernameCheck.limit(rateLimitKey);
      if (!success) {
        const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
        return NextResponse.json(
          { error: 'Too many checks. Please slow down.', retryAfter },
          { status: 429, headers: { 'Retry-After': String(retryAfter) } }
        );
      }
    } catch {
      // Soft control: if rate-limiter is unavailable, proceed
    }

    const { searchParams } = new URL(request.url);
    const result = await checkUsername(session.userId, searchParams.get('username') || '');
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error('Username check error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

