import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';

// These tests create fictional fixtures only in a disposable local database.
// Auth states must belong to a dedicated Firebase test project; no auth bypass
// or test sign-in endpoint is introduced into the product.
test.describe.configure({ mode: 'serial' });
let db, fixture;

test.beforeAll(async () => {
  const database = process.env.TEST_DATABASE_URL;
  if (!database) throw new Error('TEST_DATABASE_URL is required');
  const url = new URL(database);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !/^\/focusx_(test|e2e)/.test(url.pathname)) throw new Error('Refusing E2E fixture writes outside a local test database');
  for (const key of ['E2E_STUDENT_UID', 'E2E_STAFF_UID', 'E2E_STUDENT_STATE', 'E2E_STAFF_STATE']) if (!process.env[key]) throw new Error(`${key} is required`);
  process.env.DATABASE_URL = database; process.env.DIRECT_URL = database;
  db = (await import('../src/lib/prisma.ts')).default;
  const nonce = crypto.randomUUID();
  const student = await db.user.create({ data: { authId: process.env.E2E_STUDENT_UID, name: `Release student ${nonce}`, role: 'STUDENT' } });
  const owner = await db.user.create({ data: { authId: process.env.E2E_STAFF_UID, name: `Release owner ${nonce}`, role: 'LIBRARIAN' } });
  const library = await db.library.create({ data: { name: `Release fixture ${nonce}`, address: 'Isolated test fixture', city: 'Test City', locality: 'Test Locality', librarianId: owner.id, kycStatus: 'APPROVED', photos: [], facilities: [] } });
  const plan = await db.plan.create({ data: { libraryId: library.id, name: 'Fixture monthly plan', type: 'FLEXIBLE', validityDays: 30, price: 100 } });
  fixture = { nonce, student, owner, library, plan, start: new Date(), end: new Date(Date.now() + 30 * 86400000) };
});

test.afterAll(async () => {
  if (!db) return;
  if (fixture) {
    const libraryId = fixture.library.id;
    await db.resourceLease.deleteMany({ where: { libraryId } });
    await db.refundTask.deleteMany({ where: { intent: { libraryId } } });
    await db.bookingIntent.deleteMany({ where: { libraryId } });
    await db.booking.deleteMany({ where: { libraryId } });
    await db.notification.deleteMany({ where: { studentId: fixture.student.id } });
    await db.realtimeOutbox.deleteMany({ where: { studentId: fixture.student.id } });
    await db.libraryActivityLog.deleteMany({ where: { libraryId } });
    await db.plan.deleteMany({ where: { libraryId } });
    await db.library.delete({ where: { id: libraryId } });
    await db.user.deleteMany({ where: { id: { in: [fixture.student.id, fixture.owner.id] } } });
  }
  await db.$disconnect();
});

test('search → library → plan → checkout', async ({ browser }, testInfo) => {
  const context = await browser.newContext({ storageState: process.env.E2E_STUDENT_STATE, viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  try {
    await page.goto(`/libraries?query=${encodeURIComponent(fixture.library.name)}`);
    // The random, just-created library proves this server sees the isolated DB
    // before a later test is allowed to make any product mutation.
    await page.locator(`a[href="/library/${fixture.library.id}"]`).first().click();
    await expect(page.getByText(fixture.library.name, { exact: true }).first()).toBeVisible();
    await page.getByTestId(`plan-${fixture.plan.id}`).click();
    await page.locator('#payment-section').getByRole('button', { name: /Book Now for/ }).click();
    await expect(page.getByRole('button', { name: /Pay at Reception/ })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('checkout-1440.png'), fullPage: true });
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByRole('button', { name: /Pay at Reception/ })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('checkout-375.png'), fullPage: true });
  } finally { await context.close(); }
});

test('librarian approves a counter booking', async ({ browser }) => {
  const booking = await db.booking.create({ data: { studentId: fixture.student.id, libraryId: fixture.library.id, planId: fixture.plan.id, startTime: fixture.start, endTime: fixture.end, status: 'PENDING_PAYMENT' } });
  await db.bookingIntent.create({ data: { referenceId: `counter-${fixture.nonce}`, source: 'RECEPTION', status: 'AWAITING_MANUAL_PAYMENT', studentId: fixture.student.id, libraryId: fixture.library.id, planId: fixture.plan.id, expectedAmountPaise: 10000, startsAt: fixture.start, endsAt: fixture.end, holdExpiresAt: new Date(Date.now() + 15 * 60000), bookingId: booking.id } });
  const context = await browser.newContext({ storageState: process.env.E2E_STAFF_STATE });
  const page = await context.newPage();
  try {
    await page.goto('/dashboard/approvals');
    await page.getByTestId(`booking-${booking.id}`).getByRole('button', { name: 'Approve', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('spinbutton', { name: 'Cash received in rupees' }).fill('100');
    await dialog.getByRole('spinbutton', { name: 'Online received in rupees' }).fill('0');
    const response = page.waitForResponse(response => response.url().endsWith('/api/admin/booking/approve') && response.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'Confirm & Activate' }).click();
    expect((await response).status()).toBe(200);
    await expect.poll(async () => (await db.booking.findUnique({ where: { id: booking.id } })).status).toBe('CONFIRMED');
    const recorded = await db.booking.findUnique({ where: { id: booking.id } });
    expect(recorded.amountPaidCashPaise).toBe(10000); expect(recorded.amountDuePaise).toBe(0);
  } finally { await context.close(); }
});

test('refund path moves from queued to completed and appears to the student', async ({ browser }) => {
  const referenceId = `refund-${fixture.nonce}`;
  const intent = await db.bookingIntent.create({ data: { referenceId, source: 'RAZORPAY', status: 'REFUND_PENDING', studentId: fixture.student.id, libraryId: fixture.library.id, planId: fixture.plan.id, expectedAmountPaise: 10000, startsAt: fixture.start, endsAt: fixture.end } });
  const paymentId = `pay_fixture_${fixture.nonce}`;
  const providerRefundId = `rfnd_fixture_${fixture.nonce}`;
  const task = await db.refundTask.create({ data: { paymentId, providerRefundId, amountPaise: 10000, currency: 'INR', reason: 'ISOLATED_E2E_FIXTURE', intentId: intent.id } });
  if (await db.refundTask.count({ where: { status: { in: ['PENDING', 'PROCESSING'] } } }) !== 1) throw new Error('Refund E2E requires an otherwise empty local queue');
  const context = await browser.newContext({ storageState: process.env.E2E_STUDENT_STATE });
  const page = await context.newPage();
  try {
    await page.goto(`/student/payment/${referenceId}`);
    await expect(page.getByRole('heading', { name: 'Refund initiated' })).toBeVisible();
    process.env.RAZORPAY_KEY_ID = 'rzp_test_nonfunctional_fixture'; process.env.RAZORPAY_KEY_SECRET = 'nonfunctional-test-fixture';
    const { getRazorpayClient } = await import('../src/lib/razorpay.ts');
    const provider = getRazorpayClient();
    const original = provider.refunds.fetch;
    // Only provider transport is simulated. The real refund worker, locking,
    // transaction and database status changes execute against the local DB.
    provider.refunds.fetch = async () => ({ id: providerRefundId, payment_id: paymentId, amount: 10000, currency: 'INR', status: 'processed' });
    try { await (await import('../src/lib/refund-worker.ts')).processRefundTasks(1); }
    finally { provider.refunds.fetch = original; }
    expect((await db.refundTask.findUnique({ where: { id: task.id } })).status).toBe('COMPLETED');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Refund completed' })).toBeVisible();
  } finally { await context.close(); }
});
