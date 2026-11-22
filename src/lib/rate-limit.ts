import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

// Ephemeral in-memory caches to reduce roundtrips to Upstash Redis
const availabilityCache = new Map();
const apiCache = new Map();
const sensitiveCache = new Map();
const usernameCheckCache = new Map();
const mobileUserCache = new Map();
const mobileIpCache = new Map();
const mobilePaymentCache = new Map();

export const rateLimiters = {
  // Username check: 30 requests per minute per user/IP
  usernameCheck: new Ratelimit({
    redis: Redis.fromEnv(),
    limiter: Ratelimit.slidingWindow(30, '1 m'),
    analytics: false,
    ephemeralCache: usernameCheckCache,
    prefix: '@upstash/ratelimit:usernameCheck',
  }),

  // Availability is intentionally isolated from the general API bucket.
  // Library pages poll this read-only endpoint while visible, and those reads
  // must not consume the same quota as checkout or dashboard operations.
  availability: new Ratelimit({
    redis: Redis.fromEnv(),
    limiter: Ratelimit.slidingWindow(60, '10 s'),
    analytics: false,
    ephemeralCache: availabilityCache,
    prefix: '@upstash/ratelimit:availability',
  }),

  api: new Ratelimit({
    redis: Redis.fromEnv(),
    limiter: Ratelimit.slidingWindow(20, '10 s'),
    analytics: false,
    ephemeralCache: apiCache,
    prefix: '@upstash/ratelimit:api',
  }),
  
  // Mobile app traffic is keyed by the signed-in user, not the IP address.
  // Students share IPs (library Wi-Fi, carrier-grade NAT on Jio/Airtel), so a
  // per-IP budget turns one busy library into "failed to fetch" for everyone.
  mobileUser: new Ratelimit({
    redis: Redis.fromEnv(),
    limiter: Ratelimit.slidingWindow(120, '10 s'),
    analytics: false,
    ephemeralCache: mobileUserCache,
    prefix: '@upstash/ratelimit:mobile-user',
  }),

  // Flood guard only: a whole campus can sit behind one IP.
  mobileIp: new Ratelimit({
    redis: Redis.fromEnv(),
    limiter: Ratelimit.slidingWindow(1500, '10 s'),
    analytics: false,
    ephemeralCache: mobileIpCache,
    prefix: '@upstash/ratelimit:mobile-ip',
  }),

  // Payment-creating calls from the app, per user.
  mobilePayment: new Ratelimit({
    redis: Redis.fromEnv(),
    limiter: Ratelimit.slidingWindow(30, '1 m'),
    analytics: false,
    ephemeralCache: mobilePaymentCache,
    prefix: '@upstash/ratelimit:mobile-payment',
  }),

  sensitive: new Ratelimit({
    redis: Redis.fromEnv(),
    limiter: Ratelimit.slidingWindow(20, '1 m'),
    analytics: false,
    ephemeralCache: sensitiveCache,
    prefix: '@upstash/ratelimit:sensitive',
  }),
};

