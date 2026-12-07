import {
  IllegalPaymentTransitionError,
  PAYMENT_STATES,
  PaymentState,
  PaymentStateMachineService,
} from './payment-state-machine.service';

describe('PaymentStateMachineService (T1.3)', () => {
  const sm = new PaymentStateMachineService();

  const expectedAllowed = new Set<string>([
    'created->awaiting_approval',
    'created->awaiting_otp',
    'created->failed',
    'awaiting_otp->awaiting_approval',
    'awaiting_otp->paid',
    'awaiting_otp->failed',
    'awaiting_otp->expired',
    'awaiting_otp->cancelled',
    'awaiting_approval->paid',
    'awaiting_approval->failed',
    'awaiting_approval->expired',
    'awaiting_approval->cancelled',
  ]);

  const allPairs: Array<[PaymentState, PaymentState, boolean]> = [];
  for (const from of PAYMENT_STATES) {
    for (const to of PAYMENT_STATES) {
      allPairs.push([from, to, expectedAllowed.has(`${from}->${to}`)]);
    }
  }

  it.each(allPairs)(
    'transition %s -> %s allowed=%s',
    (from, to, shouldAllow) => {
      expect(sm.canTransition(from, to)).toBe(shouldAllow);

      if (shouldAllow) {
        expect(sm.transition(from, to, 'pay_123')).toBe(to);
      } else {
        try {
          sm.transition(from, to, 'pay_123');
          fail(`Expected transition ${from} -> ${to} to throw`);
        } catch (err) {
          expect(err).toBeInstanceOf(IllegalPaymentTransitionError);
          expect((err as IllegalPaymentTransitionError).code).toBe(
            'ILLEGAL_PAYMENT_TRANSITION',
          );
        }
      }
    },
  );

  it('marks paid, failed, expired, cancelled as terminal states', () => {
    expect(sm.isTerminal('paid')).toBe(true);
    expect(sm.isTerminal('failed')).toBe(true);
    expect(sm.isTerminal('expired')).toBe(true);
    expect(sm.isTerminal('cancelled')).toBe(true);
    expect(sm.isTerminal('created')).toBe(false);
    expect(sm.isTerminal('awaiting_approval')).toBe(false);
    expect(sm.isTerminal('awaiting_otp')).toBe(false);
  });

  it('validates known vs unknown state strings', () => {
    expect(sm.isValidState('paid')).toBe(true);
    expect(sm.isValidState('unknown_state')).toBe(false);
  });
});
