import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingMoney, deskPayments, methodFromRef, reportDates, sumBookingMoney, type FinanceBookingRow } from '../src/lib/finance-money';

const row = (over: Partial<FinanceBookingRow>): FinanceBookingRow => ({
  status: 'CONFIRMED', paymentRef: 'MANUAL_CASH_1_a', amountPaidCashPaise: null, amountPaidOnlinePaise: null,
  amountDuePaise: null, expectedAmountPaise: 60000, planPricePaise: 60000, gatewayPaid: false, ...over,
});

test('payment method comes from the booking reference', () => {
  assert.equal(methodFromRef('MANUAL_CASH_179_ab'), 'CASH');
  assert.equal(methodFromRef('RENEWAL_ONLINE_179_ab'), 'ONLINE');
  assert.equal(methodFromRef('RECEPTION_CASH_x'), 'CASH');
  assert.equal(methodFromRef('pay_Q1w2e3'), 'ONLINE');
  assert.equal(methodFromRef('plink_x'), 'ONLINE');
  assert.equal(methodFromRef('OFFLINE_PAYMENT_1'), 'CASH');
  assert.equal(methodFromRef('RECEPTION_MIXED_1'), 'UNKNOWN');
  assert.equal(methodFromRef(null), 'UNKNOWN');
});

test('a renewal with no saved amounts counts its price as paid by the chosen method', () => {
  const cash = bookingMoney(row({ paymentRef: 'RENEWAL_CASH_1_a' }));
  assert.deepEqual([cash.cashPaise, cash.onlinePaise, cash.duePaise, cash.basis, cash.counted], [60000, 0, 0, 'inferred', true]);
  const online = bookingMoney(row({ paymentRef: 'RENEWAL_ONLINE_1_a', expectedAmountPaise: null, planPricePaise: 120000 }));
  assert.equal(online.onlinePaise, 120000);
  const mixed = bookingMoney(row({ paymentRef: 'RECEPTION_MIXED_1' }));
  assert.equal(mixed.otherPaise, 60000);
});

test('recorded amounts are used as saved, dues stay out of money in', () => {
  const m = bookingMoney(row({ amountPaidCashPaise: 40000, amountPaidOnlinePaise: null, amountDuePaise: 20000 }));
  assert.deepEqual([m.cashPaise, m.onlinePaise, m.duePaise, m.basis], [40000, 0, 20000, 'recorded']);
});

test('cancelled desk bookings bring in nothing; cancelled app payments keep their money', () => {
  assert.equal(bookingMoney(row({ status: 'CANCELLED', amountPaidCashPaise: 60000 })).counted, false);
  assert.equal(bookingMoney(row({ status: 'CANCELLED', paymentRef: 'RECEPTION_PENDING_bi_1' })).counted, false);
  const app = bookingMoney(row({ status: 'CANCELLED', paymentRef: 'pay_abc', gatewayPaid: true }));
  assert.deepEqual([app.counted, app.onlinePaise], [true, 60000]);
  assert.equal(bookingMoney(row({ status: 'CANCELLED', paymentRef: 'pay_abc', gatewayPaid: false })).counted, false);
});

test('totals add cash, online and dues across bookings', () => {
  const s = sumBookingMoney([
    row({}),
    row({ paymentRef: 'RENEWAL_ONLINE_2_b', expectedAmountPaise: 90000 }),
    row({ amountPaidCashPaise: 10000, amountDuePaise: 50000 }),
    row({ status: 'CANCELLED' }),
  ]);
  assert.deepEqual(
    [s.bookings, s.cancelled, s.inferred, s.cashPaise, s.onlinePaise, s.duePaise, s.salesPaise],
    [3, 1, 2, 70000, 90000, 50000, 210000],
  );
});

test('desk bookings record what was paid from the chosen method', () => {
  assert.deepEqual(deskPayments('RENEWAL_CASH_1_a', 60000), { amountPaidCashPaise: 60000, amountDuePaise: 0 });
  assert.deepEqual(deskPayments('MANUAL_ONLINE_1_a', 60000), { amountPaidOnlinePaise: 60000, amountDuePaise: 0 });
  assert.deepEqual(deskPayments('MANUAL_CASH_1_a', 60000, { amountPaidCashPaise: 20000 }), { amountPaidCashPaise: 20000, amountPaidOnlinePaise: undefined, amountDuePaise: 40000 });
  assert.deepEqual(deskPayments('MANUAL_CASH_1_a', 60000, { amountDuePaise: 10000 }), { amountPaidCashPaise: 50000, amountDuePaise: 10000 });
  assert.deepEqual(deskPayments('SOMETHING_ELSE', 60000), {});
});

test('report periods are India-time days and default to this month so far', () => {
  const now = new Date('2026-11-22T20:00:00Z'); // 23 Nov, 01:30 IST
  const r = reportDates(undefined, undefined, now);
  assert.equal(r.fromDay, '2026-11-01');
  assert.equal(r.toDay, '2026-11-23');
  assert.equal(r.until.toISOString(), '2026-11-23T18:30:00.000Z');
  // A booking made at 00:00 IST on 1 Oct belongs to October.
  const oct = reportDates('2026-10-01', '2026-10-31');
  assert.ok(new Date('2026-09-30T18:30:00Z') >= oct.from);
  assert.throws(() => reportDates('2025-01-01', '2026-11-01'));
});
