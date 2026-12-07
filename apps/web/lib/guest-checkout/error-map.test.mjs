import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Verify all required error codes exist in apps/web/lib/guest-checkout/error-map.ts
const source = readFileSync(
  join(process.cwd(), 'apps/web/lib/guest-checkout/error-map.ts'),
  'utf8',
);

const REQUIRED_CODES = [
  'INSUFFICIENT_BALANCE',
  'WRONG_PIN',
  'APPROVAL_TIMEOUT',
  'NETWORK_UNAVAILABLE',
  'WALLET_NOT_REGISTERED',
  'INVALID_OTP',
  'OTP_RATE_LIMITED',
  'CHARGE_DECLINED',
  'PROVIDER_TIMEOUT',
  'PAYMENT_CANCELLED',
  'OUT_OF_STOCK',
  'PRICE_MISMATCH',
  'WALLET_COOLDOWN',
  'CAPTCHA_REQUIRED',
  'GUEST_FIRST_ORDER_CAP_EXCEEDED',
  'UNKNOWN_PAYMENT_ERROR',
];

test('single error-map file defines every required provider and internal error code', () => {
  for (const code of REQUIRED_CODES) {
    assert.ok(source.includes(`${code}: {`), `Missing required error code ${code} in error-map.ts`);
  }
});

test('unknown or raw provider error text never leaks through resolveGuestErrorCopy fallback', () => {
  assert.ok(source.includes("code: 'UNKNOWN_PAYMENT_ERROR'"));
  assert.ok(!source.includes('err.message'), 'error-map must never return raw err.message');
});
