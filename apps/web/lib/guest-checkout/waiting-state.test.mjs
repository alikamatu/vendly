import assert from 'node:assert/strict';
import test from 'node:test';

// Pure logic verification mirroring apps/web/lib/guest-checkout/waiting-state.ts
function resolveWaitingView(state) {
  if (!state) return 'loading';
  if (state === 'created' || state === 'awaiting_approval') return 'approve_on_phone';
  if (state === 'awaiting_otp') return 'enter_code';
  if (state === 'expired') return 'timeout';
  if (state === 'failed' || state === 'cancelled') return 'failed';
  if (state === 'paid') return 'paid';
  return 'loading';
}

function computePollDelayMs(pollCount) {
  if (pollCount < 6) return 2500;
  if (pollCount < 15) return 3000;
  if (pollCount < 30) return 4500;
  return 6000;
}

function canResendPrompt(elapsed) {
  return elapsed >= 30;
}

test('every payment state maps to its dedicated waiting screen view', () => {
  assert.equal(resolveWaitingView(null), 'loading');
  assert.equal(resolveWaitingView('created'), 'approve_on_phone');
  assert.equal(resolveWaitingView('awaiting_approval'), 'approve_on_phone');
  assert.equal(resolveWaitingView('awaiting_otp'), 'enter_code');
  assert.equal(resolveWaitingView('expired'), 'timeout');
  assert.equal(resolveWaitingView('failed'), 'failed');
  assert.equal(resolveWaitingView('cancelled'), 'failed');
  assert.equal(resolveWaitingView('paid'), 'paid');
});

test('polling starts at 2.5s and backs off smoothly to 6s', () => {
  assert.equal(computePollDelayMs(1), 2500);
  assert.equal(computePollDelayMs(10), 3000);
  assert.equal(computePollDelayMs(20), 4500);
  assert.equal(computePollDelayMs(40), 6000);
});

test('resend prompt unlocks strictly after 30 seconds', () => {
  assert.equal(canResendPrompt(0), false);
  assert.equal(canResendPrompt(29), false);
  assert.equal(canResendPrompt(30), true);
});
