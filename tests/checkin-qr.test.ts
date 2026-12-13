import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkinErrorText, checkinFromParams, parseCheckinQr } from '../src/lib/checkin-qr';

const S = 'AbCdEfGhIjKlMnOpQrStUv_-';

test('reads the desk screen QR and both forms of the printed QR', () => {
  assert.deepEqual(parseCheckinQr('focusx://checkin?r=desk:lib1&c=012345'), { reader: 'desk:lib1', code: '012345' });
  assert.deepEqual(parseCheckinQr('focusx://checkin?r=desk%3Alib1&c=012345'), { reader: 'desk:lib1', code: '012345' });
  for (const base of ['https://www.focusx.in/qr/checkin', 'https://focusx.in/qr/checkin/', 'focusx://checkin']) {
    assert.deepEqual(parseCheckinQr(`${base}?r=desk%3Alib1&s=${S}`), { reader: 'desk:lib1', poster: S });
  }
});

test('ignores every other QR', () => {
  for (const s of [
    '', 'upi://pay?pa=x@y', 'https://evil.example/qr/checkin?r=desk:lib1&c=123456',
    `https://www.focusx.in.evil.example/qr/checkin?r=desk:lib1&s=${S}`, `http://www.focusx.in/qr/checkin?r=desk:lib1&s=${S}`,
    'focusx://checkin?r=desk:lib1', 'focusx://checkin?c=123456', 'focusx://checkin?r=desk:lib1&c=12345',
    'focusx://checkin?r=desk:lib1&s=short', 'focusx://checkin?r=a%20b&c=123456', 'focusx://checkin?r=%E0%A4%A&c=123456',
  ]) assert.equal(parseCheckinQr(s), null, s);
});

test('link values that are repeated or missing are refused', () => {
  assert.equal(checkinFromParams({ r: ['desk:a', 'desk:b'], s: S }), null);
  assert.equal(checkinFromParams({}), null);
});

test('every refusal has a readable message', () => {
  assert.match(checkinErrorText(403, { reason: 'NO_ACTIVE_PLAN' }), /active plan/);
  assert.match(checkinErrorText(429, { reason: 'locked', retryAfterMs: 61_000 }), /2 minutes/);
  assert.match(checkinErrorText(429, null), /few seconds/);
  assert.match(checkinErrorText(500, { reason: 'constructor' }), /try again/);
});
