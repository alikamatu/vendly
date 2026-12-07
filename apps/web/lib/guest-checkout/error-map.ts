/**
 * Single canonical error-copy map for Guest / Mobile Money Checkout (T6.4).
 * Translates internal and payment-provider error codes into calm, plain-language
 * messages. Raw provider text is NEVER surfaced to buyers.
 */

export interface FriendlyErrorCopy {
  code: string;
  title: string;
  message: string;
  retryable: boolean;
}

export const GUEST_CHECKOUT_ERROR_MAP: Readonly<Record<string, Omit<FriendlyErrorCopy, 'code'>>> = {
  INSUFFICIENT_BALANCE: {
    title: 'Not enough Mobile Money balance',
    message:
      'Your Mobile Money balance is not enough for this payment. Top up your wallet or try another number.',
    retryable: true,
  },
  WRONG_PIN: {
    title: 'Incorrect Mobile Money PIN',
    message:
      'The Mobile Money PIN entered was incorrect. Tap retry to receive a fresh prompt and try again.',
    retryable: true,
  },
  APPROVAL_TIMEOUT: {
    title: 'Not approved in time',
    message:
      'The Mobile Money prompt timed out before it was approved. No money was taken — tap retry to send a new prompt.',
    retryable: true,
  },
  NETWORK_UNAVAILABLE: {
    title: 'Mobile Money network unavailable',
    message:
      'Your Mobile Money network is temporarily unavailable. Wait a moment and try again, or try a different network.',
    retryable: true,
  },
  WALLET_NOT_REGISTERED: {
    title: 'Number not registered for Mobile Money',
    message:
      'This phone number is not registered for Mobile Money on the selected network. Check the number or switch networks.',
    retryable: true,
  },
  INVALID_OTP: {
    title: 'Code did not work',
    message: 'That verification code did not match. Double-check the digits and try again.',
    retryable: true,
  },
  OTP_INVALID_CODE: {
    title: 'Code did not work',
    message: 'That SMS code did not match. Double-check the 6 digits and try again.',
    retryable: true,
  },
  OTP_EXPIRED: {
    title: 'Code expired',
    message: 'That verification code has expired. Tap to request a fresh code.',
    retryable: true,
  },
  OTP_ALREADY_USED: {
    title: 'Code already used',
    message: 'That verification code was already used. Request a new code if you still need one.',
    retryable: true,
  },
  OTP_COOLDOWN_ACTIVE: {
    title: 'Please wait a moment',
    message: 'A code was just sent. Wait a few seconds before requesting another one.',
    retryable: true,
  },
  OTP_RATE_LIMITED: {
    title: 'Too many attempts',
    message: 'Too many verification attempts right now. Wait a few minutes before trying again.',
    retryable: false,
  },
  OTP_LOCKED_OUT: {
    title: 'Code locked after too many tries',
    message: 'Too many wrong attempts for this code. Request a new verification code to continue.',
    retryable: true,
  },
  CHARGE_DECLINED: {
    title: 'Payment declined',
    message:
      'Your Mobile Money provider declined this payment. Please try again or use a different number.',
    retryable: true,
  },
  PROVIDER_TIMEOUT: {
    title: 'Payment network slow to respond',
    message:
      'The payment network took too long to reply. Keep this page open for a moment or try again.',
    retryable: true,
  },
  PAYMENT_CANCELLED: {
    title: 'Payment cancelled',
    message:
      'This payment was cancelled on your phone. Your cart is still saved if you want to retry.',
    retryable: true,
  },
  OUT_OF_STOCK: {
    title: 'Item just sold out',
    message:
      'Someone else bought the last unit while you were checking out. Return to your cart to adjust quantities.',
    retryable: false,
  },
  PRICE_MISMATCH: {
    title: 'Price updated',
    message:
      'An item price changed while you were checking out. Refresh your cart to see the latest total.',
    retryable: false,
  },
  WALLET_COOLDOWN: {
    title: 'Take a short pause',
    message:
      'There were several unsuccessful attempts on this Mobile Money number recently. Wait a few minutes or try another number.',
    retryable: true,
  },
  CAPTCHA_REQUIRED: {
    title: 'Quick security check needed',
    message: 'Please complete the quick security check so we can keep checkout safe.',
    retryable: true,
  },
  GUEST_FIRST_ORDER_CAP_EXCEEDED: {
    title: 'First-order limit reached',
    message:
      'For your protection, first-time guest orders have a value limit. Sign in or split into a smaller first order.',
    retryable: false,
  },
  STORE_CLOSED: {
    title: 'Shop is temporarily closed',
    message: 'This shop is temporarily closed and not taking new orders right now.',
    retryable: false,
  },
  STORE_NOT_VERIFIED: {
    title: 'Store cannot accept orders yet',
    message: 'This store has not completed seller verification yet and cannot take orders.',
    retryable: false,
  },
  GUEST_CHECKOUT_DISABLED: {
    title: 'Guest checkout is temporarily unavailable',
    message:
      'Guest Mobile Money checkout is currently turned off. Please sign in to complete your order.',
    retryable: false,
  },
  DELIVERY_METHOD_UNSUPPORTED: {
    title: 'Delivery method not available',
    message:
      'This store does not support the selected delivery method. Switch between Pickup and Delivery and try again.',
    retryable: true,
  },
  UNKNOWN_PAYMENT_ERROR: {
    title: 'Could not complete payment',
    message:
      'We could not complete your Mobile Money payment right now. No money was taken — please try again.',
    retryable: true,
  },
};

export function resolveGuestErrorCopy(errOrCode: unknown): FriendlyErrorCopy {
  let code = '';
  if (typeof errOrCode === 'string') {
    code = errOrCode.trim().toUpperCase();
  } else if (errOrCode && typeof errOrCode === 'object') {
    const maybeCode = (errOrCode as { code?: unknown }).code;
    if (typeof maybeCode === 'string') {
      code = maybeCode.trim().toUpperCase();
    }
  }

  const mapped = GUEST_CHECKOUT_ERROR_MAP[code];
  if (mapped) {
    return { code, ...mapped };
  }

  // Never fall back to raw provider text; always return safe canonical copy.
  return {
    code: 'UNKNOWN_PAYMENT_ERROR',
    ...GUEST_CHECKOUT_ERROR_MAP.UNKNOWN_PAYMENT_ERROR,
  };
}
