import './setup';
import test from 'node:test';
import assert from 'node:assert/strict';
import prisma from '../src/lib/prisma';
import { processRefundTasks } from '../src/lib/refund-worker';

test('the daily job only claims refunds Razorpay already has, unless switched on', async () => {
  const queries: string[] = [];
  const client = prisma as unknown as { $transaction: unknown };
  const original = client.$transaction;
  client.$transaction = async (run: (tx: unknown) => Promise<unknown>) =>
    run({ $queryRaw: async (sql: { sql: string }) => { queries.push(sql.sql); return []; } });
  const previous = process.env.REFUNDS_AUTOMATIC;
  try {
    delete process.env.REFUNDS_AUTOMATIC;
    await processRefundTasks();
    process.env.REFUNDS_AUTOMATIC = 'true';
    await processRefundTasks();
  } finally {
    if (previous === undefined) delete process.env.REFUNDS_AUTOMATIC;
    else process.env.REFUNDS_AUTOMATIC = previous;
    client.$transaction = original;
  }
  assert.match(queries[0], /AND "providerRefundId" IS NOT NULL/);
  assert.doesNotMatch(queries[1], /"providerRefundId" IS NOT NULL/);
});
