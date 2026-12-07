import { ConflictException, Injectable } from '@nestjs/common';

export const PAYMENT_STATES = [
  'created',
  'awaiting_approval',
  'awaiting_otp',
  'paid',
  'failed',
  'expired',
  'cancelled',
] as const;

export type PaymentState = (typeof PAYMENT_STATES)[number];

export const TERMINAL_PAYMENT_STATES: ReadonlySet<PaymentState> = new Set([
  'paid',
  'failed',
  'expired',
  'cancelled',
]);

const ALLOWED_TRANSITIONS: Readonly<
  Record<PaymentState, ReadonlySet<PaymentState>>
> = {
  created: new Set<PaymentState>([
    'awaiting_approval',
    'awaiting_otp',
    'failed',
  ]),
  awaiting_otp: new Set<PaymentState>([
    'awaiting_approval',
    'paid',
    'failed',
    'expired',
    'cancelled',
  ]),
  awaiting_approval: new Set<PaymentState>([
    'paid',
    'failed',
    'expired',
    'cancelled',
  ]),
  paid: new Set<PaymentState>(),
  failed: new Set<PaymentState>(),
  expired: new Set<PaymentState>(),
  cancelled: new Set<PaymentState>(),
};

export class IllegalPaymentTransitionError extends ConflictException {
  readonly code = 'ILLEGAL_PAYMENT_TRANSITION';

  constructor(
    public readonly from: PaymentState,
    public readonly to: PaymentState,
    public readonly paymentId?: string,
  ) {
    super({
      code: 'ILLEGAL_PAYMENT_TRANSITION',
      message: `Cannot transition payment from "${from}" to "${to}".`,
    });
  }
}

@Injectable()
export class PaymentStateMachineService {
  isValidState(value: string): value is PaymentState {
    return (PAYMENT_STATES as readonly string[]).includes(value);
  }

  isTerminal(state: PaymentState): boolean {
    return TERMINAL_PAYMENT_STATES.has(state);
  }

  canTransition(from: PaymentState, to: PaymentState): boolean {
    const allowed = ALLOWED_TRANSITIONS[from];
    return Boolean(allowed && allowed.has(to));
  }

  getAllowedNextStates(from: PaymentState): PaymentState[] {
    return Array.from(ALLOWED_TRANSITIONS[from] ?? []);
  }

  /**
   * Validates and returns the next state, throwing `IllegalPaymentTransitionError`
   * if the transition is not permitted.
   */
  transition(
    from: PaymentState,
    to: PaymentState,
    paymentId?: string,
  ): PaymentState {
    if (!this.canTransition(from, to)) {
      throw new IllegalPaymentTransitionError(from, to, paymentId);
    }
    return to;
  }
}
