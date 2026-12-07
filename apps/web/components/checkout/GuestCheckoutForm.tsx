'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Smartphone,
  Store,
  Truck,
} from 'lucide-react';
import { detectNetworkDefault, normalizeGhPhone, type GhMobileNetwork } from '@/lib/utils/gh-phone';
import { guestCheckoutApi, type GuestCheckoutOrderSummary } from '@/lib/api/guest-checkout';
import { cartItemKey, type CartItem } from '@/lib/contexts/cart-context';
import { useAuth, type User } from '@/lib/contexts/auth-context';
import { offersDelivery, offersPickup } from '@/components/onboarding/FulfillmentSelect';
import { resolveGuestErrorCopy } from '@/lib/guest-checkout/error-map';
import { guestCheckoutAnalytics } from '@/lib/guest-checkout/analytics';

export interface GuestCheckoutGroup {
  storeLink: string;
  storeName: string;
  items: CartItem[];
  totalPrice: number;
}

interface GuestDraft {
  contactPhone: string;
  useDifferentWallet: boolean;
  walletPhone: string;
  network: GhMobileNetwork;
  networkManuallyChosen: boolean;
  name: string;
  deliveryMethod: 'PICKUP' | 'DELIVERY';
  deliveryLocation: string;
  deliveryNotes: string;
  email: string;
}

export interface StoredPaymentSession {
  paymentId: string;
  paymentToken: string;
  reference: string;
  storeLink: string;
  storeName: string;
  orders: GuestCheckoutOrderSummary[];
  cartItemKeys: string[];
  itemsSnapshot?: Array<{
    productId: string;
    variantId?: string | null;
    quantity: number;
    expectedUnitPrice?: number;
  }>;
  returnUrl?: string;
  draftSnapshot: {
    contactPhone: string;
    walletPhone: string;
    network: GhMobileNetwork;
    name: string;
    deliveryMethod: 'PICKUP' | 'DELIVERY';
    deliveryLocation: string;
    deliveryNotes: string;
    email: string;
    buyerLatitude?: number;
    buyerLongitude?: number;
  };
}

const NETWORK_OPTIONS: Array<{
  id: GhMobileNetwork;
  label: string;
  hint: string;
}> = [
  { id: 'mtn', label: 'MTN MoMo', hint: '024, 025, 053, 054, 055, 059' },
  { id: 'vod', label: 'Telecel Cash', hint: '020, 050' },
  { id: 'atl', label: 'AirtelTigo', hint: '026, 027, 056, 057' },
];

function draftStorageKey(storeLink: string) {
  return `verndly_guest_checkout_draft:${storeLink}`;
}

export function paymentSessionStorageKey(paymentId: string) {
  return `verndly_pay_session:${paymentId}`;
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `gc_${crypto.randomUUID()}`;
  }
  return `gc_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export default function GuestCheckoutForm({
  group,
  fulfillmentMode,
  storeAcceptsOrders,
  storeError,
  stockIssues,
  onFixStockIssues,
}: {
  group: GuestCheckoutGroup;
  fulfillmentMode: string;
  storeAcceptsOrders: boolean;
  storeError: string | null;
  stockIssues: Array<{ key: string; title: string; requested: number; available: number }>;
  onFixStockIssues: () => void;
}) {
  const router = useRouter();
  const { setAuthData } = useAuth();

  const defaultDeliveryMethod: 'PICKUP' | 'DELIVERY' =
    fulfillmentMode === 'DELIVERY_ONLY' ? 'DELIVERY' : 'PICKUP';

  const [draft, setDraft] = useState<GuestDraft>(() => ({
    contactPhone: '',
    useDifferentWallet: false,
    walletPhone: '',
    network: 'mtn',
    networkManuallyChosen: false,
    name: '',
    deliveryMethod: defaultDeliveryMethod,
    deliveryLocation: defaultDeliveryMethod === 'PICKUP' ? 'Store Pickup' : '',
    deliveryNotes: '',
    email: '',
  }));

  const [hydrated, setHydrated] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => makeIdempotencyKey());

  // Returning-phone non-blocking prompt state
  const [returningPrompt, setReturningPrompt] = useState<string | null>(null);
  const [showOtpLogin, setShowOtpLogin] = useState(false);
  const [otpSentMessage, setOtpSentMessage] = useState<string | null>(null);
  const [loginOtpCode, setLoginOtpCode] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const lastCheckedPhoneRef = useRef<string>('');

  // Restore saved draft on mount so form data survives reloads and errors
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = sessionStorage.getItem(draftStorageKey(group.storeLink));
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GuestDraft>;
        const nextMethod: 'PICKUP' | 'DELIVERY' =
          fulfillmentMode === 'PICKUP_ONLY'
            ? 'PICKUP'
            : fulfillmentMode === 'DELIVERY_ONLY'
              ? 'DELIVERY'
              : parsed.deliveryMethod || defaultDeliveryMethod;
        setDraft((prev) => ({
          ...prev,
          ...parsed,
          deliveryMethod: nextMethod,
          deliveryLocation:
            nextMethod === 'PICKUP'
              ? 'Store Pickup'
              : (parsed.deliveryLocation ?? prev.deliveryLocation) === 'Store Pickup'
                ? ''
                : (parsed.deliveryLocation ?? prev.deliveryLocation),
        }));
      } else {
        setDraft((prev) => {
          const nextMethod: 'PICKUP' | 'DELIVERY' =
            fulfillmentMode === 'PICKUP_ONLY'
              ? 'PICKUP'
              : fulfillmentMode === 'DELIVERY_ONLY'
                ? 'DELIVERY'
                : prev.deliveryMethod;
          return {
            ...prev,
            deliveryMethod: nextMethod,
            deliveryLocation:
              nextMethod === 'PICKUP'
                ? 'Store Pickup'
                : prev.deliveryLocation === 'Store Pickup'
                  ? ''
                  : prev.deliveryLocation,
          };
        });
      }
    } catch {
      // Ignore corrupt sessionStorage
    }
    setHydrated(true);
  }, [group.storeLink, fulfillmentMode]);

  // Persist draft on every edit
  useEffect(() => {
    if (!hydrated || typeof window === 'undefined') return;
    try {
      sessionStorage.setItem(draftStorageKey(group.storeLink), JSON.stringify(draft));
    } catch {
      // Ignore storage quota errors
    }
  }, [draft, hydrated, group.storeLink]);

  useEffect(() => {
    guestCheckoutAnalytics.trackOnce(group.storeLink, 'checkout_started', {
      network: draft.network,
    });
  }, [group.storeLink, draft.network]);

  // Regenerate idempotency key if cart items change
  const cartFingerprint = useMemo(
    () => group.items.map((i) => `${cartItemKey(i)}:${i.quantity}`).join('|'),
    [group.items],
  );
  useEffect(() => {
    setIdempotencyKey(makeIdempotencyKey());
  }, [cartFingerprint]);

  // Live Ghana phone normalization & network default
  const contactCheck = useMemo(() => normalizeGhPhone(draft.contactPhone), [draft.contactPhone]);
  const activeWalletRaw = draft.useDifferentWallet ? draft.walletPhone : draft.contactPhone;
  const walletCheck = useMemo(() => normalizeGhPhone(activeWalletRaw), [activeWalletRaw]);

  useEffect(() => {
    if (draft.networkManuallyChosen) return;
    const detected = detectNetworkDefault(activeWalletRaw);
    if (detected && detected !== draft.network) {
      setDraft((prev) => ({ ...prev, network: detected }));
    }
  }, [activeWalletRaw, draft.networkManuallyChosen, draft.network]);

  // Non-blocking returning-phone detection when a valid GH phone is entered
  useEffect(() => {
    if (!contactCheck.ok) {
      setReturningPrompt(null);
      return;
    }
    guestCheckoutAnalytics.trackOnce(group.storeLink, 'guest_phone_entered', {
      network: draft.network,
    });
    if (lastCheckedPhoneRef.current === contactCheck.e164) return;
    const timer = setTimeout(() => {
      lastCheckedPhoneRef.current = contactCheck.e164;
      guestCheckoutApi
        .checkReturningPhone(contactCheck.e164)
        .then((res) => {
          setReturningPrompt(res.returning ? res.prompt : null);
        })
        .catch(() => {
          setReturningPrompt(null);
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [contactCheck]);

  const nameValid = draft.name.trim().length >= 2;
  const locationValid =
    draft.deliveryMethod === 'PICKUP' || draft.deliveryLocation.trim().length >= 3;
  const emailTrimmed = draft.email.trim();
  const emailValid = !emailTrimmed || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed);

  const canSubmit =
    storeAcceptsOrders &&
    stockIssues.length === 0 &&
    contactCheck.ok &&
    walletCheck.ok &&
    nameValid &&
    locationValid &&
    emailValid &&
    !submitting;

  const handleRequestLoginOtp = async () => {
    if (!contactCheck.ok) return;
    setOtpBusy(true);
    setErrorMessage(null);
    try {
      const res = await guestCheckoutApi.requestPhoneLoginOtp(contactCheck.e164);
      guestCheckoutAnalytics.trackOnce(`login:${group.storeLink}`, 'otp_sent', {
        network: draft.network,
        purpose: 'login',
      });
      setShowOtpLogin(true);
      setOtpSentMessage(`Code sent to ${res.maskedPhone}`);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not send a verification code right now.',
      );
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyLoginOtp = async () => {
    if (!contactCheck.ok || loginOtpCode.trim().length !== 6) return;
    setOtpBusy(true);
    setErrorMessage(null);
    try {
      const res = await guestCheckoutApi.verifyPhoneLoginOtp(
        contactCheck.e164,
        loginOtpCode.trim(),
      );
      guestCheckoutAnalytics.trackOnce(`login:${group.storeLink}`, 'otp_verified', {
        network: draft.network,
        purpose: 'login',
      });
      setAuthData(res.access_token, {
        ...res.user,
        email: res.user.email ?? '',
      } as User);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Incorrect verification code.');
    } finally {
      setOtpBusy(false);
    }
  };

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !contactCheck.ok || !walletCheck.ok) return;

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const result = await guestCheckoutApi.createCheckout(
        {
          cartRef: group.storeLink,
          items: group.items.map((item) => ({
            productId: item.productId,
            variantId: item.variantId ?? null,
            quantity: item.quantity,
            expectedUnitPrice: Number(item.price),
          })),
          contactPhone: contactCheck.e164,
          walletPhone: walletCheck.e164,
          network: draft.network,
          name: draft.name.trim(),
          deliveryMethod: draft.deliveryMethod,
          deliveryLocation:
            draft.deliveryMethod === 'PICKUP' ? 'Store Pickup' : draft.deliveryLocation.trim(),
          deliveryNotes: draft.deliveryNotes.trim() || undefined,
          email: emailTrimmed || undefined,
        },
        idempotencyKey,
      );

      if (typeof window !== 'undefined' && result.paymentToken) {
        const session: StoredPaymentSession = {
          paymentId: result.paymentId,
          paymentToken: result.paymentToken,
          reference: result.reference,
          storeLink: group.storeLink,
          storeName: group.storeName,
          orders: result.orders,
          cartItemKeys: group.items.map((i) => cartItemKey(i)),
          draftSnapshot: {
            contactPhone: contactCheck.e164,
            walletPhone: walletCheck.e164,
            network: draft.network,
            name: draft.name.trim(),
            deliveryMethod: draft.deliveryMethod,
            deliveryLocation:
              draft.deliveryMethod === 'PICKUP' ? 'Store Pickup' : draft.deliveryLocation.trim(),
            deliveryNotes: draft.deliveryNotes.trim(),
            email: emailTrimmed,
          },
        };
        sessionStorage.setItem(paymentSessionStorageKey(result.paymentId), JSON.stringify(session));
      }

      guestCheckoutAnalytics.trackOnce(result.paymentId, 'payment_initiated', {
        network: result.network,
      });

      router.push(`/pay/${result.paymentId}`);
    } catch (err: unknown) {
      setErrorMessage(resolveGuestErrorCopy(err).message);
      // Issue a fresh idempotency key only after a terminal rejection so a new attempt can run
      setIdempotencyKey(makeIdempotencyKey());
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-white text-neutral-900">
      <form
        onSubmit={handlePaySubmit}
        className="mx-auto w-full max-w-2xl space-y-5 px-4 pb-32 pt-6 sm:px-6"
        noValidate
      >
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/cart"
            className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-neutral-600 transition-colors hover:text-neutral-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to cart
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            Paystack Escrow
          </span>
        </div>

        <header className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950">
            Fast Mobile Money Checkout
          </h1>
          <p className="text-sm text-neutral-600">
            No account needed to pay. Buying from{' '}
            <span className="font-semibold text-neutral-900">{group.storeName}</span>.
          </p>
        </header>

        {(storeError || errorMessage) && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {storeError || errorMessage}
          </div>
        )}

        {stockIssues.length > 0 && (
          <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <p className="font-semibold">Some items changed in stock:</p>
            <ul className="space-y-1 text-xs">
              {stockIssues.map((issue) => (
                <li key={issue.key}>
                  • {issue.title}: requested {issue.requested},{' '}
                  {issue.available <= 0 ? 'out of stock' : `${issue.available} left`}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={onFixStockIssues}
              className="min-h-[44px] rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800"
            >
              Adjust to available stock
            </button>
          </div>
        )}

        {/* Persistent Order Summary */}
        <section className="rounded-2xl border border-neutral-200 bg-neutral-50/70 p-4">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-neutral-500">
            <span>Order Summary ({group.items.length})</span>
            <span>GH₵ {group.totalPrice.toFixed(2)}</span>
          </div>
          <div className="divide-y divide-neutral-200/80">
            {group.items.map((item) => (
              <div
                key={cartItemKey(item)}
                className="flex items-center justify-between gap-3 py-2 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-neutral-900">{item.title}</p>
                  <p className="text-xs text-neutral-500">
                    Qty {item.quantity}
                    {item.variantLabel ? ` · ${item.variantLabel}` : ''}
                  </p>
                </div>
                <span className="shrink-0 font-semibold text-neutral-900">
                  GH₵ {(Number(item.price) * item.quantity).toFixed(2)}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Step 1: Phone & Mobile Money Network */}
        <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-neutral-900">
            1. Phone Number &amp; Mobile Money
          </h2>

          <div className="space-y-1.5">
            <label htmlFor="guest-phone" className="block text-sm font-medium text-neutral-800">
              Ghana Mobile Number
            </label>
            <input
              id="guest-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              placeholder="024 123 4567"
              value={draft.contactPhone}
              onChange={(e) => setDraft((prev) => ({ ...prev, contactPhone: e.target.value }))}
              className="min-h-[48px] w-full rounded-xl border border-neutral-300 bg-white px-3.5 text-base text-neutral-950 outline-none focus:border-red-700 focus:ring-2 focus:ring-red-700/15"
            />
            {draft.contactPhone.trim().length > 0 && !contactCheck.ok && (
              <p className="text-xs font-medium text-red-700">{contactCheck.error.message}</p>
            )}
            {contactCheck.ok && (
              <p className="text-xs text-emerald-700">
                Normalized: {contactCheck.e164} · SMS receipt &amp; tracking sent here
              </p>
            )}
          </div>

          {/* Returning buyer non-blocking banner */}
          {returningPrompt && (
            <div className="space-y-2.5 rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-neutral-800">{returningPrompt}</p>
                {!showOtpLogin && (
                  <button
                    type="button"
                    disabled={otpBusy}
                    onClick={handleRequestLoginOtp}
                    className="min-h-[36px] rounded-lg border border-red-700 px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    {otpBusy ? 'Sending...' : 'Get code'}
                  </button>
                )}
              </div>
              {showOtpLogin && (
                <div className="space-y-2">
                  {otpSentMessage && <p className="text-xs text-neutral-600">{otpSentMessage}</p>}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="6-digit code"
                      value={loginOtpCode}
                      onChange={(e) =>
                        setLoginOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      className="min-h-[44px] flex-1 rounded-xl border border-neutral-300 bg-white px-3 text-base tracking-widest"
                    />
                    <button
                      type="button"
                      disabled={otpBusy || loginOtpCode.length !== 6}
                      onClick={handleVerifyLoginOtp}
                      className="min-h-[44px] rounded-xl bg-red-700 px-4 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                    >
                      Sign in
                    </button>
                  </div>
                </div>
              )}
              <p className="text-[11px] text-neutral-500">
                Or continue below to pay straight away as a guest.
              </p>
            </div>
          )}

          {/* Optional separate wallet phone */}
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm text-neutral-700">
            <input
              type="checkbox"
              checked={draft.useDifferentWallet}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  useDifferentWallet: e.target.checked,
                  networkManuallyChosen: false,
                }))
              }
              className="h-4 w-4 rounded border-neutral-300 accent-red-700"
            />
            Pay with a different Mobile Money number
          </label>

          {draft.useDifferentWallet && (
            <div className="space-y-1.5">
              <label
                htmlFor="guest-wallet-phone"
                className="block text-sm font-medium text-neutral-800"
              >
                Mobile Money Wallet Number
              </label>
              <input
                id="guest-wallet-phone"
                type="tel"
                inputMode="tel"
                placeholder="050 123 4567"
                value={draft.walletPhone}
                onChange={(e) => setDraft((prev) => ({ ...prev, walletPhone: e.target.value }))}
                className="min-h-[48px] w-full rounded-xl border border-neutral-300 bg-white px-3.5 text-base text-neutral-950 outline-none focus:border-red-700 focus:ring-2 focus:ring-red-700/15"
              />
              {draft.walletPhone.trim().length > 0 && !walletCheck.ok && (
                <p className="text-xs font-medium text-red-700">{walletCheck.error.message}</p>
              )}
            </div>
          )}

          {/* Network selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-neutral-800">Mobile Money Network</span>
              <span className="text-[11px] text-neutral-500">Tap to change if ported</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {NETWORK_OPTIONS.map((net) => {
                const selected = draft.network === net.id;
                return (
                  <button
                    key={net.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        network: net.id,
                        networkManuallyChosen: true,
                      }))
                    }
                    className={`flex min-h-[56px] flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition-colors ${
                      selected
                        ? 'border-red-700 bg-red-50 text-red-800'
                        : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300'
                    }`}
                  >
                    <Smartphone className="mb-1 h-4 w-4" />
                    <span className="text-xs font-semibold leading-tight">{net.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Step 2: Your Details & Delivery */}
        <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-neutral-900">2. Delivery Details</h2>

          <div className="space-y-1.5">
            <label htmlFor="guest-name" className="block text-sm font-medium text-neutral-800">
              Your Full Name
            </label>
            <input
              id="guest-name"
              type="text"
              autoComplete="name"
              placeholder="e.g. Ama Mensah"
              value={draft.name}
              onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value.slice(0, 80) }))}
              className="min-h-[48px] w-full rounded-xl border border-neutral-300 bg-white px-3.5 text-base text-neutral-950 outline-none focus:border-red-700 focus:ring-2 focus:ring-red-700/15"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {offersPickup(fulfillmentMode) && (
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    deliveryMethod: 'PICKUP',
                    deliveryLocation: 'Store Pickup',
                  }))
                }
                className={`flex min-h-[56px] items-center gap-2.5 rounded-xl border p-3 text-left ${
                  draft.deliveryMethod === 'PICKUP'
                    ? 'border-red-700 bg-red-50 text-red-900'
                    : 'border-neutral-200 bg-white text-neutral-700'
                }`}
              >
                <Store className="h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Pickup</div>
                  <div className="text-[11px] text-neutral-500">Free</div>
                </div>
                {draft.deliveryMethod === 'PICKUP' && (
                  <CheckCircle2 className="ml-auto h-4 w-4 shrink-0 text-red-700" />
                )}
              </button>
            )}
            {offersDelivery(fulfillmentMode) && (
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    deliveryMethod: 'DELIVERY',
                    deliveryLocation:
                      prev.deliveryLocation === 'Store Pickup' ? '' : prev.deliveryLocation,
                  }))
                }
                className={`flex min-h-[56px] items-center gap-2.5 rounded-xl border p-3 text-left ${
                  draft.deliveryMethod === 'DELIVERY'
                    ? 'border-red-700 bg-red-50 text-red-900'
                    : 'border-neutral-200 bg-white text-neutral-700'
                }`}
              >
                <Truck className="h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Delivery</div>
                  <div className="text-[11px] text-neutral-500">To your location</div>
                </div>
                {draft.deliveryMethod === 'DELIVERY' && (
                  <CheckCircle2 className="ml-auto h-4 w-4 shrink-0 text-red-700" />
                )}
              </button>
            )}
          </div>

          {draft.deliveryMethod === 'DELIVERY' && (
            <div className="space-y-1.5">
              <label
                htmlFor="guest-location"
                className="block text-sm font-medium text-neutral-800"
              >
                Delivery Address or Landmark
              </label>
              <input
                id="guest-location"
                type="text"
                autoComplete="street-address"
                placeholder="e.g. East Legon, near A&C Mall"
                value={draft.deliveryLocation}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    deliveryLocation: e.target.value.slice(0, 200),
                  }))
                }
                className="min-h-[48px] w-full rounded-xl border border-neutral-300 bg-white px-3.5 text-base text-neutral-950 outline-none focus:border-red-700 focus:ring-2 focus:ring-red-700/15"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="guest-notes" className="block text-sm font-medium text-neutral-800">
              Notes (Optional)
            </label>
            <input
              id="guest-notes"
              type="text"
              placeholder="e.g. Call when outside the gate"
              value={draft.deliveryNotes}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, deliveryNotes: e.target.value.slice(0, 300) }))
              }
              className="min-h-[48px] w-full rounded-xl border border-neutral-300 bg-white px-3.5 text-base text-neutral-950 outline-none focus:border-red-700 focus:ring-2 focus:ring-red-700/15"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="guest-email" className="block text-sm font-medium text-neutral-800">
              Email for Receipt (Optional)
            </label>
            <input
              id="guest-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={draft.email}
              onChange={(e) => setDraft((prev) => ({ ...prev, email: e.target.value }))}
              className="min-h-[48px] w-full rounded-xl border border-neutral-300 bg-white px-3.5 text-base text-neutral-950 outline-none focus:border-red-700 focus:ring-2 focus:ring-red-700/15"
            />
            {emailTrimmed && !emailValid && (
              <p className="text-xs font-medium text-red-700">
                Enter a valid email address or leave blank.
              </p>
            )}
          </div>
        </section>

        {/* Desktop submit button */}
        <div className="hidden sm:block">
          <button
            type="submit"
            disabled={!canSubmit}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-red-700 px-6 text-base font-semibold text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Sending MoMo prompt...
              </>
            ) : (
              `Pay GH₵ ${group.totalPrice.toFixed(2)} with Mobile Money`
            )}
          </button>
        </div>

        {/* Sticky mobile pay button */}
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white/95 px-4 py-3 backdrop-blur sm:hidden">
          <button
            type="submit"
            disabled={!canSubmit}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-red-700 px-5 text-base font-semibold text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Sending MoMo prompt...
              </>
            ) : (
              `Pay GH₵ ${group.totalPrice.toFixed(2)}`
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
