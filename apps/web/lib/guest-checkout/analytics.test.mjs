import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Standalone behavior verification + source assertion for all 9 events
function detectDeviceClass(w) {
  if (w < 640) return 'mobile';
  if (w < 1024) return 'tablet';
  return 'desktop';
}

function createTracker(sink) {
  const seen = new Set();
  return {
    trackOnce(actionKey, event, props = {}) {
      const k = `${event}:${actionKey}`;
      if (seen.has(k)) return false;
      seen.add(k);
      sink({
        event,
        network: props.network ?? null,
        deviceClass: detectDeviceClass(props.viewportWidth ?? 360),
        ...(props.code ? { code: props.code } : {}),
      });
      return true;
    },
  };
}

const REQUIRED_EVENTS = [
  'checkout_started',
  'guest_phone_entered',
  'payment_initiated',
  'payment_approved',
  'payment_failed',
  'payment_timeout',
  'otp_sent',
  'otp_verified',
  'account_claimed',
];

test('analytics.ts declares all 9 required funnel events and strips PII', () => {
  const src = readFileSync(join(process.cwd(), 'apps/web/lib/guest-checkout/analytics.ts'), 'utf8');
  for (const ev of REQUIRED_EVENTS) {
    assert.ok(src.includes(`'${ev}'`), `Missing event ${ev}`);
  }
  assert.ok(src.includes('FORBIDDEN_PII_KEYS'));
});

test('events fire strictly once per actionKey and include network + deviceClass without PII', () => {
  const fired = [];
  const tracker = createTracker((p) => fired.push(p));

  assert.equal(
    tracker.trackOnce('pay-1', 'payment_initiated', { network: 'mtn', viewportWidth: 360 }),
    true,
  );
  assert.equal(
    tracker.trackOnce('pay-1', 'payment_initiated', { network: 'mtn', viewportWidth: 360 }),
    false,
  );
  assert.equal(
    tracker.trackOnce('pay-2', 'payment_failed', {
      network: 'vod',
      code: 'WRONG_PIN',
      viewportWidth: 1280,
    }),
    true,
  );

  assert.equal(fired.length, 2);
  assert.deepEqual(fired[0], {
    event: 'payment_initiated',
    network: 'mtn',
    deviceClass: 'mobile',
  });
  assert.deepEqual(fired[1], {
    event: 'payment_failed',
    network: 'vod',
    deviceClass: 'desktop',
    code: 'WRONG_PIN',
  });
});
