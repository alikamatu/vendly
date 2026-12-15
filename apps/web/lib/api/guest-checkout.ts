import { api } from './index';
import type { GhMobileNetwork } from '@/lib/utils/gh-phone';

export type PaymentState =
  | 'created'
  | 'awaiting_approval'
  | 'awaiting_otp'
  | 'paid'
  | 'failed'
  | 'expired'
  | 'cancelled';

export interface GuestCheckoutPayload {
  cartRef?: string;
  items: Array<{
    productId: string;
    variantId?: string | null;
    quantity: number;
    expectedUnitPrice?: number;
  }>;
  contactPhone: string;
  walletPhone: string;
  network: GhMobileNetwork;
  name: string;
  deliveryMethod: 'PICKUP' | 'DELIVERY';
  deliveryLocation: string;
  deliveryNotes?: string;
  email?: string;
  buyerLatitude?: number;
  buyerLongitude?: number;
  expectedTotal?: number;
  captchaToken?: string;
  escrowEnabled?: boolean;
}

export interface GuestCheckoutOrderSummary {
  orderId: string;
  orderNumber: string;
  sellerId: string;
  storeName: string;
  total: number;
  guestToken: string | null;
}

export interface GuestCheckoutResponse {
  paymentId: string;
  paymentToken: string | null;
  reference: string;
  state: PaymentState;
  displayText: string;
  secondsRemaining: number;
  amount: number;
  currency: 'GHS';
  network: GhMobileNetwork;
  maskedWalletPhone: string;
  orders: GuestCheckoutOrderSummary[];
  idempotentReplay: boolean;
}

export interface PaymentStatusResponse {
  paymentId: string;
  reference: string;
  state: PaymentState;
  displayText: string;
  secondsRemaining: number;
  failureCode: string | null;
  failureMessage: string | null;
  amount: number;
  currency: string;
  network: GhMobileNetwork;
  maskedWalletPhone: string;
  maskedContactPhone: string;
  paidAt: string | null;
  alreadyClaimed: boolean;
  canOneTapClaim: boolean;
  orders: Array<{
    orderId: string;
    orderNumber: string;
    status: string;
    total: number;
    deliveryFee: number;
    deliveryMethod: string | null;
    deliveryLocation: string | null;
    storeName: string;
    items: Array<{
      title: string;
      quantity: number;
      price: number;
    }>;
  }>;
}

export interface GuestOrderTrackResponse {
  orderId: string;
  orderNumber: string;
  status: string;
  escrowState: 'UNPAID' | 'HELD_IN_ESCROW' | 'RELEASED' | 'REFUNDED';
  total: number;
  currency: string;
  deliveryMethod: string | null;
  maskedContactPhone: string;
  storeName: string;
  items: Array<{ title: string; quantity: number }>;
  canConfirmDelivery: boolean;
  canOpenDispute: boolean;
  disputeStatus: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PhoneAuthSessionResponse {
  access_token: string;
  user: {
    id: string;
    full_name: string;
    email: string | null;
    phone_e164: string | null;
    role: 'USER' | 'ADMIN' | 'SELLER';
    is_verified: boolean;
    has_verification_doc: boolean;
    approval_status: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
    has_password: boolean;
  };
  attachedOrdersCount?: number;
  verifiedBy?: 'payment' | 'otp';
}

function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'ssr';
  try {
    const existing = localStorage.getItem('verndly_device_id');
    if (existing) return existing;
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem('verndly_device_id', id);
    return id;
  } catch {
    return 'web';
  }
}

export const guestCheckoutApi = {
  async createCheckout(payload: GuestCheckoutPayload, idempotencyKey: string) {
    const res = await api.post<GuestCheckoutResponse>('/checkout/guest', payload, {
      headers: {
        'Idempotency-Key': idempotencyKey,
        'x-device-id': getOrCreateDeviceId(),
      },
    });
    return res.data;
  },

  async getPaymentStatus(paymentId: string, paymentToken: string) {
    const res = await api.get<PaymentStatusResponse>(`/payments/${paymentId}`, {
      cache: 'no-store',
      headers: { 'x-payment-token': paymentToken },
    });
    return res.data;
  },

  async submitPaymentOtp(paymentId: string, otp: string, paymentToken: string) {
    const res = await api.post<{
      paymentId: string;
      state: PaymentState;
      displayText: string;
      secondsRemaining: number;
    }>(`/payments/${paymentId}/otp`, { otp }, { headers: { 'x-payment-token': paymentToken } });
    return res.data;
  },

  async checkReturningPhone(phone: string) {
    const res = await api.post<{
      returning: boolean;
      maskedPhone: string;
      prompt: string | null;
    }>('/auth/phone/check', { phone });
    return res.data;
  },

  async requestPhoneLoginOtp(phone: string) {
    const res = await api.post<{
      sent: boolean;
      maskedPhone: string;
      expiresInSeconds: number;
      resendCooldownSeconds: number;
    }>('/auth/phone/otp', { phone }, { headers: { 'x-device-id': getOrCreateDeviceId() } });
    return res.data;
  },

  async verifyPhoneLoginOtp(phone: string, code: string) {
    const res = await api.post<PhoneAuthSessionResponse>('/auth/phone/verify', {
      phone,
      code,
    });
    return res.data;
  },

  async requestClaimOtp(paymentId: string, paymentToken: string) {
    const res = await api.post<{
      sent: boolean;
      maskedPhone: string;
      expiresInSeconds: number;
      resendCooldownSeconds: number;
    }>(
      '/auth/claim-guest/otp',
      { paymentId, paymentToken },
      { headers: { 'x-device-id': getOrCreateDeviceId() } },
    );
    return res.data;
  },

  async claimGuestAccount(payload: {
    paymentId: string;
    paymentToken: string;
    fullName?: string;
    email?: string;
    otpCode?: string;
  }) {
    const res = await api.post<PhoneAuthSessionResponse>('/auth/claim-guest', payload);
    return res.data;
  },

  async trackOrder(orderId: string, guestToken: string) {
    const res = await api.get<GuestOrderTrackResponse>(`/guest/orders/${orderId}`, {
      cache: 'no-store',
      headers: { 'x-guest-token': guestToken },
    });
    return res.data;
  },

  async requestEscrowOtp(orderId: string, guestToken: string) {
    const res = await api.post<{
      sent: boolean;
      maskedPhone: string;
      expiresInSeconds: number;
      resendCooldownSeconds: number;
    }>(
      `/guest/orders/${orderId}/otp`,
      {},
      {
        headers: {
          'x-guest-token': guestToken,
          'x-device-id': getOrCreateDeviceId(),
        },
      },
    );
    return res.data;
  },

  async confirmGuestDelivery(orderId: string, guestToken: string, otpCode: string) {
    const res = await api.post<{ orderId: string; status: string; message: string }>(
      `/guest/orders/${orderId}/confirm-delivery`,
      { otpCode },
      { headers: { 'x-guest-token': guestToken } },
    );
    return res.data;
  },

  async openGuestDispute(
    orderId: string,
    guestToken: string,
    payload: {
      otpCode: string;
      reason: 'DAMAGED' | 'WRONG_ITEM' | 'NOT_AS_DESCRIBED' | 'DEFECTIVE' | 'OTHER';
      description: string;
    },
  ) {
    const res = await api.post<{
      disputeId: string;
      orderId: string;
      status: string;
      message: string;
    }>(`/guest/orders/${orderId}/dispute`, payload, {
      headers: { 'x-guest-token': guestToken },
    });
    return res.data;
  },
};
