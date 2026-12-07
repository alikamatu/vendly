import type { PaymentState } from '@/lib/api/guest-checkout';
import type { GhMobileNetwork } from '@/lib/utils/gh-phone';

export type WaitingScreenView =
  | 'loading'
  | 'approve_on_phone'
  | 'enter_code'
  | 'timeout'
  | 'failed'
  | 'paid'
  | 'unauthorized';

export const NETWORK_META: Record<GhMobileNetwork, { name: string; ussdHint: string }> = {
  mtn: {
    name: 'MTN MoMo',
    ussdHint: 'No prompt? Dial *170#, choose My Wallet (6), then My Approvals (3).',
  },
  vod: {
    name: 'Telecel Cash',
    ussdHint: 'No prompt? Dial *110# to approve or generate a payment voucher.',
  },
  atl: {
    name: 'AirtelTigo Money',
    ussdHint: 'No prompt? Dial *110# and check My Approvals on your phone.',
  },
};

export function resolveWaitingView(state: PaymentState | null): WaitingScreenView {
  if (!state) return 'loading';
  if (state === 'created' || state === 'awaiting_approval') return 'approve_on_phone';
  if (state === 'awaiting_otp') return 'enter_code';
  if (state === 'expired') return 'timeout';
  if (state === 'failed' || state === 'cancelled') return 'failed';
  if (state === 'paid') return 'paid';
  return 'loading';
}

/**
 * Polling backoff starting at 2.5s and tapering smoothly up to 6s so slow Ghana
 * mobile networks are not flooded while keeping approvals snappy.
 */
export function computePollDelayMs(pollCount: number): number {
  if (pollCount < 6) return 2500;
  if (pollCount < 15) return 3000;
  if (pollCount < 30) return 4500;
  return 6000;
}

export function canResendPrompt(elapsedWaitSeconds: number): boolean {
  return elapsedWaitSeconds >= 30;
}

export function getScreenReaderAnnouncement(view: WaitingScreenView): string {
  switch (view) {
    case 'approve_on_phone':
      return 'Mobile Money prompt sent. Check your phone to approve the payment.';
    case 'enter_code':
      return 'Verification code required. Enter the code sent to your phone.';
    case 'timeout':
      return 'The payment prompt timed out before it was approved. You can retry with one tap.';
    case 'failed':
      return 'The Mobile Money payment did not go through. Review the reason and try again.';
    case 'paid':
      return 'Payment confirmed. Your order is now protected in Verndly escrow.';
    case 'unauthorized':
      return 'We could not restore this payment session. Return to your cart to try again.';
    default:
      return 'Checking payment status.';
  }
}

export function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
