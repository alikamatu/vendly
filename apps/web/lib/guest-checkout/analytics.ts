import type { GhMobileNetwork } from '@/lib/utils/gh-phone';

export type GuestCheckoutAnalyticsEventName =
  | 'checkout_started'
  | 'guest_phone_entered'
  | 'payment_initiated'
  | 'payment_approved'
  | 'payment_failed'
  | 'payment_timeout'
  | 'otp_sent'
  | 'otp_verified'
  | 'account_claimed';

export type DeviceClass = 'mobile' | 'tablet' | 'desktop';

export interface GuestCheckoutAnalyticsPayload {
  event: GuestCheckoutAnalyticsEventName;
  network?: GhMobileNetwork | null;
  deviceClass: DeviceClass;
  code?: string | null;
  verifiedBy?: 'payment' | 'otp';
  purpose?: 'claim' | 'login' | 'payment' | 'escrow_action';
  timestamp: string;
}

export type AnalyticsSink = (payload: GuestCheckoutAnalyticsPayload) => void;

const FORBIDDEN_PII_KEYS = new Set([
  'phone',
  'contactPhone',
  'walletPhone',
  'phone_e164',
  'email',
  'name',
  'fullName',
  'address',
  'deliveryLocation',
  'otp',
  'otpCode',
  'token',
  'paymentToken',
  'guestToken',
]);

export function detectDeviceClass(width?: number): DeviceClass {
  const w =
    typeof width === 'number' ? width : typeof window !== 'undefined' ? window.innerWidth : 1024;
  if (w < 640) return 'mobile';
  if (w < 1024) return 'tablet';
  return 'desktop';
}

export function createGuestCheckoutTracker(sink?: AnalyticsSink) {
  const emittedKeys = new Set<string>();

  const defaultSink: AnalyticsSink = (payload) => {
    if (typeof window === 'undefined') return;
    // Dispatch a browser CustomEvent so Vercel Analytics / GTM / Sentry breadcrumbs can subscribe
    try {
      window.dispatchEvent(
        new CustomEvent('verndly:guest_checkout_analytics', { detail: payload }),
      );
    } catch {
      // Ignore environments without CustomEvent
    }
  };

  const targetSink = sink ?? defaultSink;

  return {
    trackOnce(
      actionKey: string,
      event: GuestCheckoutAnalyticsEventName,
      props?: {
        network?: GhMobileNetwork | null;
        code?: string | null;
        verifiedBy?: 'payment' | 'otp';
        purpose?: 'claim' | 'login' | 'payment' | 'escrow_action';
        viewportWidth?: number;
      },
    ): boolean {
      const dedupeKey = `${event}:${actionKey}`;
      if (emittedKeys.has(dedupeKey)) {
        return false;
      }
      emittedKeys.add(dedupeKey);

      const payload: GuestCheckoutAnalyticsPayload = {
        event,
        network: props?.network ?? null,
        deviceClass: detectDeviceClass(props?.viewportWidth),
        ...(props?.code ? { code: props.code } : {}),
        ...(props?.verifiedBy ? { verifiedBy: props.verifiedBy } : {}),
        ...(props?.purpose ? { purpose: props.purpose } : {}),
        timestamp: new Date().toISOString(),
      };

      // Defense-in-depth PII guard
      for (const k of Object.keys(payload)) {
        if (FORBIDDEN_PII_KEYS.has(k)) {
          delete (payload as unknown as Record<string, unknown>)[k];
        }
      }

      targetSink(payload);
      return true;
    },

    reset() {
      emittedKeys.clear();
    },
  };
}

export const guestCheckoutAnalytics = createGuestCheckoutTracker();
