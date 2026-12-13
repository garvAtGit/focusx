import { isKnownApiRoute } from '@/lib/api-route-patterns';
import { publicSlug } from '@/lib/public-seo';
import { NextResponse, type NextRequest } from 'next/server'
import { rateLimiters } from '@/lib/rate-limit';
import { checkHardwareRateLimit } from '@/lib/rate-limiter-hardware';

/**
 * Firebase UID from a mobile Bearer token, WITHOUT verifying the signature.
 * Used only to pick a rate-limit bucket; the route still verifies the token.
 * A forged token can only move a caller into another bucket, and the per-IP
 * flood guard still applies.
 */
function unverifiedFirebaseUid(request: NextRequest): string | null {
  const header = request.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) return null;
  const parts = header.slice(7).trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const json = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
    const payload = JSON.parse(json) as { user_id?: unknown; sub?: unknown };
    const uid = typeof payload.user_id === 'string' ? payload.user_id : typeof payload.sub === 'string' ? payload.sub : null;
    return uid && uid.length <= 128 ? uid : null;
  } catch {
    return null;
  }
}

function tooManyRequests(limit: number, remaining: number, reset: number) {
  const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
  return NextResponse.json(
    { error: 'Too many requests', retryAfter },
    {
      status: 429,
      headers: {
        'Retry-After': String(retryAfter),
        'X-RateLimit-Limit': String(limit),
        'X-RateLimit-Remaining': String(remaining),
        'X-RateLimit-Reset': String(reset),
      },
    },
  );
}

function getClientIp(request: NextRequest): string {
  // On Vercel, `x-real-ip` is set by the platform edge and any client-supplied
  // value is overwritten, so it cannot be spoofed. Prefer it over the raw
  // `x-forwarded-for` header (which a client can fully control off-platform).
  const realIp = request.headers.get('x-real-ip');
  if (realIp) return realIp.trim();

  // Fallback for non-Vercel hosts: the first address in x-forwarded-for is the
  // original client. We still take only the first hop to avoid per-request
  // bucket evasion via appended fake IPs.
  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }

  return '127.0.0.1';
}

// Routes authenticated by API key or gateway signature (not the session cookie).
// CSRF does not apply to these — a browser can't forge their credentials — and
// they are legitimately called cross-origin / server-to-server without an Origin.
const CSRF_EXEMPT_PREFIXES = [
  '/api/webhooks',
  '/api/relay',
  '/api/hardware',
  '/api/student/checkin',
  '/api/razorpay/callback',
  '/api/vitals',
  '/api/mobile',
  '/monitoring',
];

function getAllowedOrigins(request: NextRequest): Set<string> {
  const allowed = new Set<string>();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (appUrl) {
    try { allowed.add(new URL(appUrl).origin); } catch {}
  }
  // The deployment's own origin (covers preview/prod URLs and the embedded
  // iframe, whose document is served from this same origin).
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (host) {
    const proto = request.headers.get('x-forwarded-proto') || 'https';
    allowed.add(`${proto}://${host}`);
  }
  if (process.env.NODE_ENV !== 'production') {
    allowed.add('http://localhost:3000');
    allowed.add('http://127.0.0.1:3000');
  }
  return allowed;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith('/api/cron/')) {
    const secret = process.env.CRON_SECRET;
    if (!secret?.trim() || request.headers.get('authorization') !== 'Bearer ' + secret) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }
  // A removed endpoint must return 404 before CSRF/rate-limit handling can
  // turn it into a misleading 403/429. This manifest is rebuilt before deploy.
  if (process.env.NODE_ENV === 'production' && pathname.startsWith('/api/') && !isKnownApiRoute(pathname)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const locationRoute = pathname.match(/^\/([^/]+)\/libraries(?:\/([^/]+))?\/?$/);
  if (locationRoute) {
    try {
      const city = publicSlug(decodeURIComponent(locationRoute[1]));
      const locality = locationRoute[2] ? publicSlug(decodeURIComponent(locationRoute[2])) : null;
      const canonical = '/' + city + '/libraries' + (locality ? '/' + locality : '');
      if (decodeURIComponent(pathname) !== canonical) {
        const url = request.nextUrl.clone(); url.pathname = canonical;
        return NextResponse.redirect(url, 301);
      }
    } catch { return new NextResponse('Invalid location URL', { status: 400 }); }
  }

  // Sentry tunnel and session restore route exemptions (never block or rate-limit session restore)
  if (pathname === '/monitoring' || pathname.startsWith('/monitoring/') || pathname === '/auth/restore') {
    return NextResponse.next();
  }

  const isApi = pathname.startsWith('/api');
  // Server Actions are POSTs to page routes carrying the `Next-Action` header.
  // Without this, all mutations (bookings, admin, plans) would be unthrottled.
  const isServerAction = request.method === 'POST' && request.headers.has('next-action');

  // --- Rate Limiting ---
  const isMachineOrHardware =
    pathname.startsWith('/api/hardware') ||
    pathname.startsWith('/api/relay') ||
    pathname.startsWith('/api/student/checkin');
  const isVitals = pathname === '/api/vitals';

  // Dedicated sliding-window rate defense for hardware endpoints (Alex Xu Ch 4)
  if (isMachineOrHardware) {
    try {
      const hwId =
        request.headers.get('x-reader-id') ||
        request.headers.get('x-device-id') ||
        getClientIp(request);
      const hwLimit = await checkHardwareRateLimit(hwId, 15, 5000);
      if (!hwLimit.success) {
        return NextResponse.json(
          { error: 'Machine rate limit exceeded. Please wait a few seconds.', retryAfterMs: hwLimit.resetMs },
          {
            status: 429,
            headers: {
              'Retry-After': '5',
              'X-RateLimit-Limit': String(hwLimit.limit),
              'X-RateLimit-Remaining': '0',
            },
          }
        );
      }
    } catch (err) {
      console.warn('[middleware] Hardware rate limiter check warning (failing open):', err);
    }
  }

  // --- Mobile app API: per-user budget, per-IP flood guard ---
  const isMobileApi = pathname.startsWith('/api/mobile/');
  if (isMobileApi) {
    try {
      const ip = getClientIp(request);
      const uid = unverifiedFirebaseUid(request);
      const isPaymentWrite = request.method === 'POST' && pathname.startsWith('/api/mobile/checkout/') && !pathname.endsWith('/preview');
      const userLimiter = isPaymentWrite ? rateLimiters.mobilePayment : rateLimiters.mobileUser;
      // Both checks run concurrently so the limiter adds one Redis round trip, not two.
      const [flood, user] = await Promise.all([
        rateLimiters.mobileIp.limit(ip),
        uid ? userLimiter.limit(`uid:${uid}`) : Promise.resolve(null),
      ]);
      // Login codes: no signed-in user to count, so count the address, as /api/auth does.
      if (request.method === 'POST' && pathname.startsWith('/api/mobile/auth/')) {
        const codes = await rateLimiters.sensitive.limit(ip);
        if (!codes.success) return tooManyRequests(codes.limit, codes.remaining, codes.reset);
      }
      if (!flood.success) return tooManyRequests(flood.limit, flood.remaining, flood.reset);
      if (user && !user.success) return tooManyRequests(user.limit, user.remaining, user.reset);
    } catch (e) {
      console.error('Mobile rate limit error (Failing Open):', e);
    }
  }

  if ((isApi || isServerAction) && !isMachineOrHardware && !isVitals && !isMobileApi) {
    const isSensitive =
      pathname.startsWith('/api/auth') ||
      pathname.startsWith('/api/razorpay') ||
      pathname.startsWith('/api/kyc') ||
      pathname.startsWith('/api/checkout') ||
      pathname.startsWith('/login') ||
      pathname.startsWith('/admin/login') ||
      pathname.startsWith('/signup') ||
      pathname.startsWith('/sso');

    try {
      const ip = getClientIp(request);
      const isAvailabilityRead =
        request.method === 'GET'
        && pathname === '/api/library/dynamic-data';
      const limiter = isAvailabilityRead
        ? rateLimiters.availability
        : isSensitive
          ? rateLimiters.sensitive
          : rateLimiters.api;
      const libraryId = isAvailabilityRead
        ? request.nextUrl.searchParams.get('libraryId') ?? 'missing'
        : null;
      const rateLimitKey = isAvailabilityRead
        ? `${ip}:${libraryId}`
        : ip;
      const { success, limit, remaining, reset } =
        await limiter.limit(rateLimitKey);

      if (!success) {
        const retryAfter = Math.max(
          1,
          Math.ceil((reset - Date.now()) / 1000),
        );
        return NextResponse.json(
          { error: 'Too many requests', retryAfter },
          {
            status: 429,
            headers: {
              'Retry-After': String(retryAfter),
              'X-RateLimit-Limit': String(limit),
              'X-RateLimit-Remaining': String(remaining),
              'X-RateLimit-Reset': String(reset),
            },
          },
        );
      }
    } catch (e) {
      console.error('Rate limit error (Failing Open):', e);
      // For this deployment, failing open is preferable to locking all users
      // out of the application when the Upstash free tier limit is exceeded.
      // We log the error but allow the request to proceed.
    }
  }

  // --- CSRF defense ---
  // The session cookie is SameSite=None (required so it survives the embedded
  // iframe payment flow), which means the browser attaches it to cross-site
  // requests too. To stop cross-site forgery we require that state-changing
  // requests originate from an allowed origin. Webhook / hardware / relay routes
  // are exempt because they authenticate via API key or gateway signature.
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method);
  if ((isApi || isServerAction) && isMutation) {
    const isExempt = CSRF_EXEMPT_PREFIXES.some((p) => pathname.startsWith(p));
    if (!isExempt) {
      const origin = request.headers.get('origin');
      // Fall back to Referer's origin when Origin is absent (some browsers omit
      // it on same-origin navigations, though not on fetch/XHR).
      let sourceOrigin = origin;
      if (!sourceOrigin) {
        const referer = request.headers.get('referer');
        if (referer) {
          try { sourceOrigin = new URL(referer).origin; } catch {}
        }
      }
      const allowed = getAllowedOrigins(request);
      if (!sourceOrigin || !allowed.has(sourceOrigin)) {
        return NextResponse.json({ error: 'Cross-site request blocked' }, { status: 403 });
      }
    }
  }

  // A lightweight check in edge middleware.
  // True verification happens in getSession() using firebase-admin in Node environments.
  const session = request.cookies.get('session')?.value;

  // Protect dashboard, student, onboarding, and admin routes
  const isProtected = 
    pathname.startsWith('/dashboard') || 
    pathname.startsWith('/student') || 
    pathname.startsWith('/onboarding') ||
    pathname.startsWith('/notifications') || 
    (pathname.startsWith('/admin') && !pathname.startsWith('/admin/login'));

  const isDevAdmin = process.env.NODE_ENV === 'development' && request.cookies.get('dev_admin')?.value === 'true';

  if (isProtected) {
    if (!session && !isDevAdmin) {
      if (pathname.startsWith('/admin')) {
        return NextResponse.redirect(new URL('/admin/login', request.url));
      }
      return NextResponse.rewrite(new URL('/auth/restore', request.url));
    }
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-pathname', pathname);
  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
