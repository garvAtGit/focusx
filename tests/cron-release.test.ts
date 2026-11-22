import './setup';
import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

test('every cron handler rejects missing and wrong credentials before accessing its worker', async () => {
  const previous = process.env.CRON_SECRET;
  try {
    const handlers = await Promise.all([
      import('../src/app/api/cron/process-refunds/route'),
      import('../src/app/api/cron/process-outbox/route'),
      import('../src/app/api/cron/notifications/route'),
      import('../src/app/api/cron/auto-checkout/route'),
    ]);
    for (const handler of handlers) {
      process.env.CRON_SECRET = '';
      const missing = await handler.GET(new NextRequest('https://example.test/api/cron/test'));
      assert.equal(missing.status, 401);
      assert.deepEqual(await missing.json(), { error: 'Unauthorized' });
      process.env.CRON_SECRET = 'local-test-secret';
      const wrong = await handler.GET(new NextRequest('https://example.test/api/cron/test', { headers: { authorization: 'Bearer incorrect' } }));
      assert.equal(wrong.status, 401);
    }
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});
