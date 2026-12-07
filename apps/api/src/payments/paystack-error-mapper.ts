export type PaymentErrorCode =
  | 'INSUFFICIENT_BALANCE'
  | 'WRONG_PIN'
  | 'APPROVAL_TIMEOUT'
  | 'NETWORK_UNAVAILABLE'
  | 'WALLET_NOT_REGISTERED'
  | 'INVALID_OTP'
  | 'OTP_RATE_LIMITED'
  | 'CHARGE_DECLINED'
  | 'PROVIDER_TIMEOUT'
  | 'PAYMENT_CANCELLED'
  | 'UNKNOWN_PAYMENT_ERROR';

export interface MappedPaymentError {
  code: PaymentErrorCode;
  message: string;
  retryable: boolean;
}

const ERROR_MESSAGES: Record<
  PaymentErrorCode,
  Omit<MappedPaymentError, 'code'>
> = {
  INSUFFICIENT_BALANCE: {
    message:
      'Your Mobile Money balance is not enough for this payment. Top up and try again.',
    retryable: true,
  },
  WRONG_PIN: {
    message:
      'The Mobile Money PIN was incorrect. Please try again and check your PIN carefully.',
    retryable: true,
  },
  APPROVAL_TIMEOUT: {
    message:
      'The payment prompt timed out before it was approved. Tap below to send a new prompt.',
    retryable: true,
  },
  NETWORK_UNAVAILABLE: {
    message:
      'The Mobile Money network is temporarily unavailable. Please wait a moment and try again.',
    retryable: true,
  },
  WALLET_NOT_REGISTERED: {
    message:
      'This phone number is not registered for Mobile Money on the selected network. Check the number or switch networks.',
    retryable: true,
  },
  INVALID_OTP: {
    message:
      'That verification code did not work. Double-check the code and try again.',
    retryable: true,
  },
  OTP_RATE_LIMITED: {
    message:
      'Too many verification attempts for this payment. Start a fresh payment prompt to try again.',
    retryable: false,
  },
  CHARGE_DECLINED: {
    message:
      'Your Mobile Money provider declined this payment. Please try again or use another number.',
    retryable: true,
  },
  PROVIDER_TIMEOUT: {
    message:
      'We could not confirm with the payment network in time. Your payment may still be pending — please check again in a moment.',
    retryable: true,
  },
  PAYMENT_CANCELLED: {
    message: 'This payment was cancelled on your phone.',
    retryable: true,
  },
  UNKNOWN_PAYMENT_ERROR: {
    message:
      'We could not complete your Mobile Money payment right now. Please try again.',
    retryable: true,
  },
};

export function getSafePaymentError(
  code: PaymentErrorCode,
): MappedPaymentError {
  const entry = ERROR_MESSAGES[code] ?? ERROR_MESSAGES.UNKNOWN_PAYMENT_ERROR;
  return { code, ...entry };
}

/**
 * Translates raw Paystack / telco gateway messages into stable internal error codes.
 * Raw provider strings are NEVER returned to clients.
 */
export function mapPaystackErrorMessage(
  rawMessage: string | null | undefined,
): MappedPaymentError {
  const text = (rawMessage || '').toLowerCase();

  if (
    text.includes('insufficient') ||
    text.includes('low balance') ||
    text.includes('not enough')
  ) {
    return getSafePaymentError('INSUFFICIENT_BALANCE');
  }
  if (
    text.includes('pin') &&
    (text.includes('wrong') ||
      text.includes('invalid') ||
      text.includes('incorrect'))
  ) {
    return getSafePaymentError('WRONG_PIN');
  }
  if (
    text.includes('timeout') ||
    text.includes('timed out') ||
    text.includes('expired')
  ) {
    return getSafePaymentError('APPROVAL_TIMEOUT');
  }
  if (
    text.includes('not registered') ||
    text.includes('unregistered') ||
    text.includes('invalid subscriber') ||
    text.includes('account not found') ||
    text.includes('wallet not found') ||
    text.includes('subscriber not found')
  ) {
    return getSafePaymentError('WALLET_NOT_REGISTERED');
  }
  if (
    text.includes('otp') ||
    text.includes('voucher') ||
    text.includes('token')
  ) {
    return getSafePaymentError('INVALID_OTP');
  }
  if (
    text.includes('cancel') ||
    text.includes('abandoned') ||
    text.includes('rejected by user')
  ) {
    return getSafePaymentError('PAYMENT_CANCELLED');
  }
  if (
    text.includes('unavailable') ||
    text.includes('network') ||
    text.includes('service error') ||
    text.includes('temporarily') ||
    text.includes('502') ||
    text.includes('503') ||
    text.includes('504')
  ) {
    return getSafePaymentError('NETWORK_UNAVAILABLE');
  }
  if (text.includes('declined') || text.includes('failed')) {
    return getSafePaymentError('CHARGE_DECLINED');
  }

  return getSafePaymentError('UNKNOWN_PAYMENT_ERROR');
}
