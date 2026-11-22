import './setup';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PUBLIC_LIBRARY_SELECT, publicLibrary } from '../src/lib/public-library';
import { isAuthorizedCron } from '../src/lib/cron-auth';
import { formatPaise, profitPaise, reportDates, reportPage } from '../src/lib/finance-money';
import { jsonLd, libraryStructuredData, localityPath, publicSlug } from '../src/lib/public-seo';
import { legacyAgeSeconds, legacyTimestampFromUtc, utcFromLegacyTimestamp } from '../src/lib/legacy-timestamp';

const forbidden = ['wifiPassword', 'wifiSsid', 'adminNotes', 'passbookPhoto', 'paymentAccountId', 'bankAccount', 'bankAccountNumber', 'ifsc', 'payoutAccount'];

test('legacy monitoring applies the stipulated offset once instead of reporting a fresh queue as overdue', () => {
  const now = new Date('2026-11-21T22:00:00Z');
  const freshStored = legacyTimestampFromUtc(now);
  assert.equal(freshStored.toISOString(), '2026-11-21T16:30:00.000Z');
  assert.equal(utcFromLegacyTimestamp(freshStored).toISOString(), now.toISOString());
  assert.equal(legacyAgeSeconds(freshStored, now.getTime()), 0);
  assert.equal(legacyAgeSeconds(new Date(freshStored.getTime() - 61 * 60000), now.getTime()), 3660);
});
function assertPublic(value: unknown) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    assert.ok(!forbidden.includes(key), `Private field leaked: ${key}`);
    assertPublic(child);
  }
}

test('public projection removes private fields from old caches and nested relations', () => {
  const privateFields = Object.fromEntries(forbidden.map(key => [key, 'private-fixture']));
  const projected = publicLibrary({ id: 'public', name: 'Library', ...privateFields,
    plans: [{ id: 'plan', price: 1000, ...privateFields }], seats: [{ id: 'seat', ...privateFields }],
    standaloneLockers: [{ id: 'locker', ...privateFields }], photos: [{ ...privateFields }, '/real-photo.webp'],
    futurePrivateColumn: 'not in the boundary',
  });
  assertPublic(projected);
  assertPublic(PUBLIC_LIBRARY_SELECT);
  assert.deepEqual(projected.photos, ['/real-photo.webp']);
  assert.equal(projected.plans[0].price, 1000);
  assert.ok(!Object.hasOwn(projected, 'futurePrivateColumn'));
});

test('cron authorization fails closed for missing, empty, incorrect and forged secrets', () => {
  const request = (token?: string) => new Request('https://example.test/api/cron/test', { headers: token ? { authorization: token } : {} });
  assert.equal(isAuthorizedCron(request('Bearer undefined'), ''), false);
  assert.equal(isAuthorizedCron(request('Bearer '), ' '), false);
  assert.equal(isAuthorizedCron(request(), 'test-secret'), false);
  assert.equal(isAuthorizedCron(request('Bearer bad'), 'test-secret'), false);
  assert.equal(isAuthorizedCron(request('Bearer test-secret-extra'), 'test-secret'), false);
  assert.equal(isAuthorizedCron(request('Bearer test-secret'), 'test-secret'), true);
});

test('dues never contribute to profit; refunds and expenses reduce actual collections', () => {
  // Booking is ₹1,000; ₹200 cash + ₹300 online was collected, ₹500 is owed.
  // After a ₹100 refund and ₹150 expense, cash-basis profit is ₹250.
  assert.equal(profitPaise(BigInt(20000), BigInt(30000), BigInt(10000), BigInt(15000)), BigInt(25000));
  assert.equal(formatPaise(BigInt(25000)), '₹250.00');
  assert.equal(formatPaise(BigInt(-1)), '-₹0.01');
  assert.equal(profitPaise(BigInt(0), BigInt(0), BigInt(100), BigInt(100)), BigInt(-200));
});

test('report filters use exclusive end dates and bounded page indices', () => {
  const range = reportDates('2026-11-01', '2026-11-30');
  assert.equal(range.from.toISOString(), '2026-11-01T00:00:00.000Z');
  assert.equal(range.until.toISOString(), '2026-12-01T00:00:00.000Z');
  assert.throws(() => reportDates('2026-12-02', '2026-11-01'));
  assert.equal(reportPage('-2'), 1);
  assert.equal(reportPage('NaN'), 1);
});

test('locality URLs normalize spaces and punctuation without guessing business facts', () => {
  assert.equal(publicSlug(' Chander Vihar '), 'chander-vihar');
  assert.equal(localityPath('New Delhi', 'Chander Vihar'), '/new-delhi/libraries/chander-vihar');
  const library = publicLibrary({ id: 'a', name: 'Test', address: 'Known address', photos: [], plans: [], state: null, pinCode: null, managerPhone: null, locality: null, city: null });
  const structured = libraryStructuredData(library);
  assert.ok(!Object.hasOwn(structured.address, 'postalCode'));
  assert.ok(!Object.hasOwn(structured, 'priceRange'));
  assert.ok(!Object.hasOwn(structured, 'openingHoursSpecification'));
  assert.ok(!jsonLd({ name: '</script><script>bad()</script>' }).includes('</script>'));
});
