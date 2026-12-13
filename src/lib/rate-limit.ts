import { Ratelimit } from '@upstash/ratelimit';
import { redis } from './redis';
import { LocalLimit } from './local-limit';

// Ephemeral in-memory caches to reduce roundtrips to Upstash Redis
const availabilityCache = new Map();
const apiCache = new Map();
const sensitiveCache = new Map();
const usernameCheckCache = new Map();
const mobileUserCache = new Map();
const mobileIpCache = new Map();
const mobilePaymentCache = new Map();

/**
 * Limits always work, with or without Redis.
 * - 'shared': counted in Redis across all servers; if Redis fails, counted in this server's memory.
 * - 'local': always memory. For the busy limits, which run on every request and used up the
 *   whole Redis quota by themselves.
 */
function limiter(where: 'shared' | 'local', max: number, windowMs: number, base: Ratelimit): Ratelimit {
  const local = new LocalLimit(max, windowMs);
  const inMemory = (key: string) => ({ ...local.check(key), pending: Promise.resolve() });
  const inRedis = base.limit;
  base.limit = async (key, options) => {
    if (where === 'local') return inMemory(key);
    try {
      return await inRedis(key, options);
    } catch {
      return inMemory(key);
    }
  };
  return base;
}

export const rateLimiters = {
  // Username check: 30 requests per minute per user/IP
  usernameCheck: limiter('shared', 30, 60_000, new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(30, '1 m'),
    analytics: false,
    ephemeralCache: usernameCheckCache,
    prefix: '@upstash/ratelimit:usernameCheck',
  })),

  // Availability is intentionally isolated from the general API bucket.
  // Library pages poll this read-only endpoint while visible, and those reads
  // must not consume the same quota as checkout or dashboard operations.
  availability: limiter('local', 60, 10_000, new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(60, '10 s'),
    analytics: false,
    ephemeralCache: availabilityCache,
    prefix: '@upstash/ratelimit:availability',
  })),

  api: limiter('local', 20, 10_000, new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(20, '10 s'),
    analytics: false,
    ephemeralCache: apiCache,
    prefix: '@upstash/ratelimit:api',
  })),
  
  // Mobile app traffic is keyed by the signed-in user, not the IP address.
  // Students share IPs (library Wi-Fi, carrier-grade NAT on Jio/Airtel), so a
  // per-IP budget turns one busy library into "failed to fetch" for everyone.
  mobileUser: limiter('local', 120, 10_000, new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(120, '10 s'),
    analytics: false,
    ephemeralCache: mobileUserCache,
    prefix: '@upstash/ratelimit:mobile-user',
  })),

  // Flood guard only: a whole campus can sit behind one IP.
  mobileIp: limiter('local', 1500, 10_000, new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(1500, '10 s'),
    analytics: false,
    ephemeralCache: mobileIpCache,
    prefix: '@upstash/ratelimit:mobile-ip',
  })),

  // Payment-creating calls from the app, per user.
  mobilePayment: limiter('shared', 30, 60_000, new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(30, '1 m'),
    analytics: false,
    ephemeralCache: mobilePaymentCache,
    prefix: '@upstash/ratelimit:mobile-payment',
  })),

  sensitive: limiter('shared', 20, 60_000, new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(20, '1 m'),
    analytics: false,
    ephemeralCache: sensitiveCache,
    prefix: '@upstash/ratelimit:sensitive',
  })),
};

