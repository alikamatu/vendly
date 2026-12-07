import assert from 'node:assert/strict';
import test from 'node:test';

// Simple helper copy check matching apps/web/lib/feature-flags.ts semantics
function parseBooleanFlag(raw) {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw === 1;
  if (typeof raw !== 'string') return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === 'true' || normalized === '1';
}

test('GUEST_CHECKOUT_ENABLED defaults off and only enables on true/1', () => {
  assert.equal(parseBooleanFlag(undefined), false);
  assert.equal(parseBooleanFlag('false'), false);
  assert.equal(parseBooleanFlag('0'), false);
  assert.equal(parseBooleanFlag(''), false);
  assert.equal(parseBooleanFlag('true'), true);
  assert.equal(parseBooleanFlag('1'), true);
});
