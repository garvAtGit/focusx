import { Redis } from '@upstash/redis';

// Create a singleton instance
const globalForRedis = global as unknown as { redis: Redis };

export const redis =
  globalForRedis.redis ||
  new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL?.startsWith('http') ? process.env.UPSTASH_REDIS_REST_URL : 'https://dummy.upstash.io',
    token: process.env.UPSTASH_REDIS_REST_TOKEN || 'dummy',
  });

if (process.env.NODE_ENV !== 'production') globalForRedis.redis = redis;

/**
 * Redis is a cache here, never something a page waits on. When it is over quota, refusing
 * us or slow, stop asking for a minute: calls fail at once and callers read the database.
 */
const REDIS_TIMEOUT_MS = 1500;
const REDIS_PAUSE_MS = 60_000;
let redisPausedUntil = 0;

/**
 * A bad command is our bug, and NOSCRIPT is how a fresh database asks for a limiter's script
 * (the library then sends it). Neither says Redis is down.
 */
const isCommandError = (error: unknown) =>
  error instanceof Error && /\b(NOSCRIPT|WRONGTYPE|syntax error|not an integer|unknown command)\b/i.test(error.message);

const transport = (redis as unknown as { client?: { request: (req: unknown) => Promise<unknown>; guarded?: true } }).client;
if (transport && !transport.guarded) {
  const send = transport.request.bind(transport);
  transport.guarded = true;
  transport.request = async (req) => {
    if (Date.now() < redisPausedUntil) throw new Error('Redis is paused after a failure');
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        send(req),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Redis timed out')), REDIS_TIMEOUT_MS); }),
      ]);
    } catch (error) {
      if (!isCommandError(error)) {
        redisPausedUntil = Date.now() + REDIS_PAUSE_MS;
        console.warn('[redis] Pausing for a minute:', error instanceof Error ? error.message.slice(0, 160) : error);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * Delete keys matching a glob pattern using SCAN (non-blocking) instead of
 * KEYS (which scans the whole keyspace and blocks Redis under load).
 */
export async function deleteByPattern(pattern: string): Promise<void> {
  let cursor = '0';
  do {
    const [next, keys] = (await redis.scan(cursor, { match: pattern, count: 200 })) as [string, string[]];
    cursor = next;
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  } while (cursor !== '0');
}
