import { after, before, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { LocalLimit } from '../src/lib/local-limit';

// Redis answers as it did in production when its quota ran out.
let calls = 0;
let healthy = true;
const sent: string[] = [];
before(() => {
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.test';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test';
  mock.method(globalThis, 'fetch', async (_url: unknown, init: { body: string }) => {
    calls += 1;
    if (healthy) {
      // A new, empty database: it doesn't know the limiter's script until it is sent once.
      const body = JSON.parse(init.body) as string[] | string[][];
      const answer = (command: string[]) => {
        sent.push(command[0]);
        if (command[0] === 'evalsha') return { error: 'NOSCRIPT No matching script. Please use EVAL.' };
        if (command[0] === 'eval') return { result: [7, 20] };
        return { result: null };
      };
      const isPipeline = Array.isArray(body[0]);
      const reply = isPipeline ? (body as string[][]).map(answer) : answer(body as string[]);
      return new Response(JSON.stringify(reply), { status: !isPipeline && 'error' in reply ? 400 : 200 });
    }
    return new Response(JSON.stringify({ error: 'ERR max requests limit exceeded. Limit: 500000, Usage: 500000.' }), { status: 400 });
  });
});
after(() => mock.restoreAll());

describe('The site without Redis', () => {
  it('limits in memory, over a sliding window', () => {
    const limit = new LocalLimit(3, 1000);
    const at = (ms: number) => limit.check('a', 10_000 + ms).success;
    assert.deepEqual([at(0), at(1), at(2), at(3)], [true, true, true, false]);
    assert.equal(limit.check('b', 10_003).success, true, 'others are not affected');
    assert.equal(at(1100), false, 'most of the last window still counts');
    assert.equal(at(1900), true);
    assert.equal(at(4000), true);
  });

  it('uses a new, empty Redis without pausing it', async () => {
    const { rateLimiters } = await import('../src/lib/rate-limit');
    for (let i = 0; i < 3; i++) {
      const result = await rateLimiters.sensitive.limit('5.6.7.8');
      assert.deepEqual([result.success, result.remaining], [true, 7], 'the answer comes from Redis');
    }
    assert.deepEqual(sent, ['evalsha', 'eval', 'evalsha', 'eval', 'evalsha', 'eval']);
    const { redis } = await import('../src/lib/redis');
    assert.equal(await redis.get('anything'), null);
    healthy = false;
    calls = 0;
  });

  it('keeps login limits working, and stops asking Redis after it fails', async () => {
    const { rateLimiters } = await import('../src/lib/rate-limit');
    const results = [];
    for (let i = 0; i < 21; i++) results.push((await rateLimiters.sensitive.limit('1.2.3.4')).success);
    assert.equal(results.filter(Boolean).length, 20);
    assert.equal(results[20], false);
    const { redis } = await import('../src/lib/redis');
    const before = calls;
    await assert.rejects(redis.get('anything'));
    assert.equal(calls, before, 'paused: no network call');
    assert.ok(calls <= 2, `one failure is enough, saw ${calls} calls`);
  });

  it('never calls Redis for the busy limits', async () => {
    const { rateLimiters } = await import('../src/lib/rate-limit');
    const before = calls;
    for (const name of ['api', 'availability', 'mobileUser', 'mobileIp'] as const) assert.equal((await rateLimiters[name].limit('x')).success, true);
    assert.equal(calls, before);
  });
});
