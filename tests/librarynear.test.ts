import './setup';
import test from 'node:test';
import assert from 'node:assert/strict';
import prisma from '../src/lib/prisma';
import { hasLibraryNearSecret, planFinalPaise, publicListings } from '../src/lib/librarynear';
import { calculatePricing } from '../src/lib/booking-engine/pricing-policy';

const request = (authorization?: string) =>
  new Request('https://example.test/', { headers: authorization ? { authorization } : {} });

test('the LibraryNear secret: right one only, and nobody when it is not set', () => {
  const previous = process.env.LIBRARY_NEAR_SYNC_SECRET;
  try {
    delete process.env.LIBRARY_NEAR_SYNC_SECRET;
    assert.equal(hasLibraryNearSecret(request()), false);
    assert.equal(hasLibraryNearSecret(request('Bearer ')), false);
    process.env.LIBRARY_NEAR_SYNC_SECRET = 'test-value';
    assert.equal(hasLibraryNearSecret(request()), false);
    assert.equal(hasLibraryNearSecret(request('Bearer wrong')), false);
    assert.equal(hasLibraryNearSecret(request('Bearer test-value')), true);
  } finally {
    if (previous === undefined) delete process.env.LIBRARY_NEAR_SYNC_SECRET;
    else process.env.LIBRARY_NEAR_SYNC_SECRET = previous;
  }
});

test('the price shown on LibraryNear is what checkout charges, rounding included', () => {
  for (const [pricePaise, discount] of [[120000, 10], [360050, 13], [99999, 33], [80000, null], [1259900, 12.3]] as const) {
    const plan = { id: 'p', type: 'FLEXIBLE', validityDays: 30, pricePaise, discountPercentage: discount };
    const charged = calculatePricing(
      { planId: 'p', operation: 'RENEW' } as never,
      { activePlans: [plan], eligibleSeats: [], standaloneLockers: [] } as never,
    );
    assert.equal(planFinalPaise({ pricePaise, discount }), charged);
  }
});

test('phone numbers are left out of the public list', async () => {
  const library = prisma.library as unknown as { findMany: unknown };
  const original = library.findMany;
  library.findMany = async () => [{
    id: 'l', name: ' Kripa ', address: null, locality: null, city: null, managerPhone: '1', whatsapp: '1',
    plans: [{ id: 'p', name: 'Full', type: 'FIXED', durationHours: null, validityDays: 30, pricePaise: 120000, discount: 10 }],
  }];
  try {
    const [open] = await publicListings({ withPhones: false });
    assert.equal('phones' in open, false);
    assert.equal(open.name, 'Kripa');
    assert.deepEqual(open.plans[0], { id: 'p', name: 'Full', reservedSeat: true, hoursPerDay: null, validityDays: 30, price: 1200, discountPercent: 10, finalPrice: 1080 });
    const [trusted] = await publicListings({ withPhones: true });
    assert.deepEqual(trusted.phones, ['1']);
  } finally {
    library.findMany = original;
  }
});
