'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, ShieldCheck, Smartphone, Store, Truck } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/Textarea';
import Alert from '@/components/ui/Alert';
import { DeliveryReachNote, useDeliveryReach } from '@/components/location/AddressAutocomplete';
import OpenStreetMapLocationPicker, {
  EMPTY_SYNCED_LOCATION,
  type SyncedLocationValue,
} from '@/components/location/OpenStreetMapLocationPicker';
import { storeDeliversNearby, type DevicePoint } from '@/lib/location/device-location';
import type { DeliveryBand } from '@/lib/api/store';
import { detectNetworkDefault, normalizeGhPhone, type GhMobileNetwork } from '@/lib/utils/gh-phone';
import { guestCheckoutApi, type GuestCheckoutOrderSummary } from '@/lib/api/guest-checkout';
import { cartItemKey, type CartItem } from '@/lib/contexts/cart-context';
import { useAuth, type User } from '@/lib/contexts/auth-context';
import { offersDelivery, offersPickup } from '@/components/onboarding/FulfillmentSelect';
import { resolveGuestErrorCopy } from '@/lib/guest-checkout/error-map';
import { guestCheckoutAnalytics } from '@/lib/guest-checkout/analytics';
import EscrowProtectionToggle, {
  ESCROW_FEE_PERCENT,
  calculateEscrowFee,
} from '@/components/checkout/EscrowProtectionToggle';
import clsx from '@/utils/clsx';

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
  deliveryCity?: string;
  deliveryRegion?: string;
  buyerLatitude?: number | null;
  buyerLongitude?: number | null;
  deliveryNotes: string;
  email: string;
  escrowEnabled?: boolean;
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
    escrowEnabled?: boolean;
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
  serviceArea = null,
  deliveryPricing = { free: false, bands: [] },
  storeAcceptsOrders,
  storeVerified = true,
  storeError,
  stockIssues,
  onFixStockIssues,
}: {
  group: GuestCheckoutGroup;
  fulfillmentMode: string;
  serviceArea?: string | null;
  deliveryPricing?: { free: boolean; bands: DeliveryBand[] };
  storeAcceptsOrders: boolean;
  storeVerified?: boolean;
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
    escrowEnabled: true,
  }));

  const [hydrated, setHydrated] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => makeIdempotencyKey());
  const [buyerPoint, setBuyerPoint] = useState<DevicePoint | null>(null);
  const [deliveryMapLocation, setDeliveryMapLocation] =
    useState<SyncedLocationValue>(EMPTY_SYNCED_LOCATION);

  const { reach, checking } = useDeliveryReach(
    draft.deliveryMethod === 'DELIVERY' ? group.storeLink : null,
    buyerPoint,
  );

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
        const nextLocation =
          nextMethod === 'PICKUP'
            ? 'Store Pickup'
            : (parsed.deliveryLocation ?? '') === 'Store Pickup'
              ? ''
              : (parsed.deliveryLocation ?? '');
        setDraft((prev) => ({
          ...prev,
          ...parsed,
          deliveryMethod: nextMethod,
          deliveryLocation: nextLocation,
        }));
        const lat =
          typeof parsed.buyerLatitude === 'number' && Number.isFinite(parsed.buyerLatitude)
            ? parsed.buyerLatitude
            : null;
        const lng =
          typeof parsed.buyerLongitude === 'number' && Number.isFinite(parsed.buyerLongitude)
            ? parsed.buyerLongitude
            : null;
        if (lat != null && lng != null) {
          setBuyerPoint({ latitude: lat, longitude: lng });
        }
        if (lat != null || lng != null || nextLocation) {
          setDeliveryMapLocation({
            latitude: lat,
            longitude: lng,
            location_id: '',
            region: parsed.deliveryRegion || '',
            city: parsed.deliveryCity || '',
            address: nextMethod === 'PICKUP' ? '' : nextLocation,
            area: '',
          });
        }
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
  }, [group.storeLink, fulfillmentMode, defaultDeliveryMethod]);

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
  }, [contactCheck, group.storeLink, draft.network]);

  const subtotal = group.totalPrice;
  const deliveryQuote = (() => {
    if (draft.deliveryMethod !== 'DELIVERY') {
      return { amount: 0, label: 'Pickup', ready: true };
    }
    if (deliveryPricing.free) {
      return { amount: 0, label: 'Free delivery', ready: true };
    }
    if (deliveryPricing.bands.length === 0) {
      return { amount: 0, label: 'Not set by the store', ready: true };
    }
    if (!reach || checking) {
      return { amount: 0, label: 'Choose an address to calculate delivery', ready: false };
    }
    return {
      amount: Number(reach.delivery_fee) || 0,
      label: reach.delivery_label || 'Delivery',
      ready: reach.delivery_ready !== false,
    };
  })();
  const baseDue = subtotal + deliveryQuote.amount;
  const effectiveEscrow = !storeVerified || draft.escrowEnabled !== false;
  const escrowFee = calculateEscrowFee(baseDue, effectiveEscrow);
  const amountDue = baseDue + escrowFee;

  const nameValid = draft.name.trim().length >= 2;
  const locationValid =
    draft.deliveryMethod === 'PICKUP' || draft.deliveryLocation.trim().length >= 3;
  const emailTrimmed = draft.email.trim();
  const emailValid = !emailTrimmed || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed);
  const nearbyLocationValid =
    draft.deliveryMethod !== 'DELIVERY' || !storeDeliversNearby(serviceArea) || buyerPoint != null;
  const reachValid = draft.deliveryMethod !== 'DELIVERY' || !reach || reach.covers;

  const canSubmit =
    storeAcceptsOrders &&
    stockIssues.length === 0 &&
    contactCheck.ok &&
    walletCheck.ok &&
    nameValid &&
    locationValid &&
    emailValid &&
    nearbyLocationValid &&
    reachValid &&
    deliveryQuote.ready &&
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

    const resolvedLocation =
      draft.deliveryMethod === 'PICKUP' ? 'Store Pickup' : draft.deliveryLocation.trim();
    const itemsSnapshot = group.items.map((item) => ({
      productId: item.productId,
      variantId: item.variantId ?? null,
      quantity: item.quantity,
      expectedUnitPrice: Number(item.price),
    }));

    try {
      const result = await guestCheckoutApi.createCheckout(
        {
          cartRef: group.storeLink,
          items: itemsSnapshot,
          contactPhone: contactCheck.e164,
          walletPhone: walletCheck.e164,
          network: draft.network,
          name: draft.name.trim(),
          deliveryMethod: draft.deliveryMethod,
          deliveryLocation: resolvedLocation,
          deliveryNotes: draft.deliveryNotes.trim() || undefined,
          email: emailTrimmed || undefined,
          buyerLatitude: buyerPoint?.latitude,
          buyerLongitude: buyerPoint?.longitude,
          escrowEnabled: effectiveEscrow,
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
          itemsSnapshot,
          draftSnapshot: {
            contactPhone: contactCheck.e164,
            walletPhone: walletCheck.e164,
            network: draft.network,
            name: draft.name.trim(),
            deliveryMethod: draft.deliveryMethod,
            deliveryLocation: resolvedLocation,
            deliveryNotes: draft.deliveryNotes.trim(),
            email: emailTrimmed,
            buyerLatitude: buyerPoint?.latitude,
            buyerLongitude: buyerPoint?.longitude,
            escrowEnabled: effectiveEscrow,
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
      setIdempotencyKey(makeIdempotencyKey());
    } finally {
      setSubmitting(false);
    }
  };

  const activeError = storeError || errorMessage;

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 pb-28 pt-8 sm:px-6">
      <Link
        href="/cart"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-2 text-xs transition-colors"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Cart
      </Link>

      <div className="flex flex-wrap items-end justify-between gap-2 pb-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Checkout</h1>
          <p className="text-muted-foreground mt-1 text-xs">
            Store: <span className="text-foreground font-semibold">{group.storeName}</span> · No
            account needed
          </p>
        </div>
        <div className="flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-600 dark:text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span className="text-[11px] font-semibold">Protected Checkout</span>
        </div>
      </div>

      {activeError && (
        <>
          <Alert
            variant="error"
            title="Checkout Error"
            message={activeError}
            onDismiss={() => setErrorMessage(null)}
          />
          <div role="alert" className="rounded-xl bg-red-500/10 px-4 py-3 text-xs text-red-500">
            {activeError}
          </div>
        </>
      )}

      <form onSubmit={handlePaySubmit} className="space-y-6" noValidate>
        {/* Order Summary Strip */}
        <div className="bg-surface/40 space-y-3 rounded-2xl p-5">
          <div className="text-muted-foreground flex items-center justify-between text-xs font-semibold uppercase tracking-wider">
            <span>Items ({group.items.length})</span>
            <span>Subtotal</span>
          </div>
          <div className="divide-border/40 divide-y">
            {group.items.map((item) => (
              <div
                key={cartItemKey(item)}
                className="flex items-center justify-between gap-3 py-2.5 text-xs"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <img
                    src={item.imageUrl || '/placeholder-product.png'}
                    alt=""
                    className="bg-surface h-10 w-10 shrink-0 rounded-xl object-contain object-center p-1"
                  />
                  <div className="min-w-0">
                    <p className="text-foreground truncate font-medium">{item.title}</p>
                    <p className="text-muted-foreground text-[11px]">
                      Qty: {item.quantity}
                      {item.variantLabel ? ` · ${item.variantLabel}` : ''}
                    </p>
                  </div>
                </div>
                <span className="text-foreground shrink-0 font-semibold">
                  GH₵ {(Number(item.price) * item.quantity).toFixed(2)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* 1. Delivery Method */}
        <div className="bg-surface/40 space-y-4 rounded-2xl p-5">
          <h2 className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
            1. Delivery Method
          </h2>

          <div
            className={clsx(
              'grid grid-cols-1 gap-3',
              offersPickup(fulfillmentMode) && offersDelivery(fulfillmentMode) && 'sm:grid-cols-2',
            )}
          >
            {offersPickup(fulfillmentMode) && (
              <button
                type="button"
                onClick={() => {
                  setBuyerPoint(null);
                  setDraft((prev) => ({
                    ...prev,
                    deliveryMethod: 'PICKUP',
                    deliveryLocation: 'Store Pickup',
                  }));
                }}
                className={clsx(
                  'flex items-start gap-3 rounded-2xl p-4 text-left transition-all',
                  draft.deliveryMethod === 'PICKUP'
                    ? 'bg-foreground/[0.08] text-foreground'
                    : 'bg-surface/40 hover:bg-surface/70 text-muted-foreground',
                )}
              >
                <div
                  className={clsx(
                    'shrink-0 rounded-xl p-2.5',
                    draft.deliveryMethod === 'PICKUP'
                      ? 'bg-foreground text-background'
                      : 'bg-surface text-muted-foreground',
                  )}
                >
                  <Store className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="text-foreground text-xs font-semibold">Store Pickup</span>
                    {draft.deliveryMethod === 'PICKUP' && (
                      <CheckCircle2 className="text-foreground h-4 w-4" />
                    )}
                  </div>
                  <p className="text-muted-foreground mt-0.5 text-[11px]">
                    Collect directly from the seller premises
                  </p>
                  <span className="mt-1 block text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                    Free
                  </span>
                </div>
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
                className={clsx(
                  'flex items-start gap-3 rounded-2xl p-4 text-left transition-all',
                  draft.deliveryMethod === 'DELIVERY'
                    ? 'bg-foreground/[0.08] text-foreground'
                    : 'bg-surface/40 hover:bg-surface/70 text-muted-foreground',
                )}
              >
                <div
                  className={clsx(
                    'shrink-0 rounded-xl p-2.5',
                    draft.deliveryMethod === 'DELIVERY'
                      ? 'bg-foreground text-background'
                      : 'bg-surface text-muted-foreground',
                  )}
                >
                  <Truck className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="text-foreground text-xs font-semibold">Courier Delivery</span>
                    {draft.deliveryMethod === 'DELIVERY' && (
                      <CheckCircle2 className="text-foreground h-4 w-4" />
                    )}
                  </div>
                  <p className="text-muted-foreground mt-0.5 text-[11px]">
                    Dispatched directly to your address
                  </p>
                  <span className="mt-1 block text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                    {deliveryPricing.free ? 'Free delivery' : 'Priced by distance'}
                  </span>
                </div>
              </button>
            )}
          </div>
        </div>

        {/* 2. Contact & Location */}
        <div className="bg-surface/40 space-y-4 rounded-2xl p-5">
          <h2 className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
            2. Contact &amp; Location
          </h2>

          <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
            <Input
              id="guest-name"
              label="Full Name"
              autoComplete="name"
              placeholder="e.g. Ama Mensah"
              value={draft.name}
              onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value.slice(0, 80) }))}
              error={
                draft.name.trim().length > 0 && !nameValid
                  ? 'Please enter your full name'
                  : undefined
              }
              required
            />

            <Input
              id="guest-phone"
              label="Phone Number (Mobile Money / SMS)"
              labelRight={
                contactCheck.ok ? (
                  <span className="font-mono text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                    {contactCheck.e164}
                  </span>
                ) : undefined
              }
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              placeholder="024 123 4567"
              value={draft.contactPhone}
              onChange={(e) => setDraft((prev) => ({ ...prev, contactPhone: e.target.value }))}
              error={
                draft.contactPhone.trim().length > 0 && !contactCheck.ok
                  ? contactCheck.error.message
                  : undefined
              }
              hint="SMS receipt & order tracking link will be sent here"
              required
            />
          </div>

          {/* Non-blocking returning-buyer banner */}
          {returningPrompt && (
            <div className="bg-surface/70 space-y-2.5 rounded-xl p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-foreground font-medium">{returningPrompt}</p>
                {!showOtpLogin && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    isLoading={otpBusy}
                    loadingText="Sending..."
                    onClick={handleRequestLoginOtp}
                  >
                    Get code
                  </Button>
                )}
              </div>
              {showOtpLogin && (
                <div className="space-y-2">
                  {otpSentMessage && (
                    <p className="text-muted-foreground text-[11px]">{otpSentMessage}</p>
                  )}
                  <div className="flex items-start gap-2">
                    <Input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="6-digit code"
                      value={loginOtpCode}
                      onChange={(e) =>
                        setLoginOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      className="tracking-widest"
                    />
                    <Button
                      type="button"
                      variant="primary"
                      size="md"
                      disabled={otpBusy || loginOtpCode.length !== 6}
                      isLoading={otpBusy}
                      onClick={handleVerifyLoginOtp}
                      className="shrink-0"
                    >
                      Sign in
                    </Button>
                  </div>
                </div>
              )}
              <p className="text-muted-foreground text-[11px]">
                Or continue below to pay straight away as a guest.
              </p>
            </div>
          )}

          {draft.deliveryMethod === 'DELIVERY' && (
            <div className="space-y-2">
              <OpenStreetMapLocationPicker
                value={deliveryMapLocation}
                onChange={(next) => {
                  setDeliveryMapLocation(next);
                  const hasPin = next.latitude != null && next.longitude != null;
                  setBuyerPoint(
                    hasPin ? { latitude: next.latitude!, longitude: next.longitude! } : null,
                  );
                  const label = (
                    next.address || [next.city, next.region].filter(Boolean).join(', ')
                  ).slice(0, 200);
                  setDraft((prev) => ({
                    ...prev,
                    deliveryLocation: label,
                    deliveryCity: next.city,
                    deliveryRegion: next.region,
                    buyerLatitude: next.latitude,
                    buyerLongitude: next.longitude,
                  }));
                }}
                disabled={submitting}
                label="Delivery Location"
                helperText="Search places in Ghana or use your current location to calculate delivery."
                showLandmarkOption={false}
                error={
                  draft.deliveryLocation.trim().length > 0 && !locationValid
                    ? 'Please pick a delivery location'
                    : undefined
                }
              />
              <DeliveryReachNote reach={reach} checking={checking} />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              id="guest-email"
              label="Email for Receipt (Optional)"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={draft.email}
              onChange={(e) => setDraft((prev) => ({ ...prev, email: e.target.value }))}
              error={
                emailTrimmed && !emailValid
                  ? 'Enter a valid email address or leave blank.'
                  : undefined
              }
            />
            <div className="hidden sm:block" />
          </div>

          <Textarea
            id="guest-notes"
            label={
              draft.deliveryMethod === 'DELIVERY'
                ? 'Delivery Instructions (Optional)'
                : 'Pickup Notes (Optional)'
            }
            placeholder={
              draft.deliveryMethod === 'DELIVERY'
                ? 'e.g. Call when outside the gate'
                : 'e.g. Picking up around 3pm'
            }
            value={draft.deliveryNotes}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, deliveryNotes: e.target.value.slice(0, 300) }))
            }
            rows={2}
          />
        </div>

        {/* 3. Mobile Money Payment Channel */}
        <div className="bg-surface/40 space-y-4 rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
              3. Mobile Money Network
            </h2>
            <span className="text-muted-foreground text-[11px]">Tap to change if ported</span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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
                  className={clsx(
                    'flex items-start gap-3 rounded-2xl p-4 text-left transition-all',
                    selected
                      ? 'bg-foreground/[0.08] text-foreground'
                      : 'bg-surface/40 hover:bg-surface/70 text-muted-foreground',
                  )}
                >
                  <div
                    className={clsx(
                      'shrink-0 rounded-xl p-2.5',
                      selected
                        ? 'bg-foreground text-background'
                        : 'bg-surface text-muted-foreground',
                    )}
                  >
                    <Smartphone className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-foreground text-xs font-semibold">{net.label}</span>
                      {selected && <CheckCircle2 className="text-foreground h-4 w-4 shrink-0" />}
                    </div>
                    <p className="text-muted-foreground mt-0.5 text-[10px]">{net.hint}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <label className="text-muted-foreground flex cursor-pointer items-center gap-2.5 pt-1 text-xs">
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
              className="accent-foreground h-4 w-4 rounded"
            />
            Pay with a different Mobile Money number
          </label>

          {draft.useDifferentWallet && (
            <Input
              id="guest-wallet-phone"
              label="Mobile Money Wallet Number"
              labelRight={
                walletCheck.ok ? (
                  <span className="font-mono text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                    {walletCheck.e164}
                  </span>
                ) : undefined
              }
              type="tel"
              inputMode="tel"
              placeholder="050 123 4567"
              value={draft.walletPhone}
              onChange={(e) => setDraft((prev) => ({ ...prev, walletPhone: e.target.value }))}
              error={
                draft.walletPhone.trim().length > 0 && !walletCheck.ok
                  ? walletCheck.error.message
                  : undefined
              }
            />
          )}

          <EscrowProtectionToggle
            enabled={draft.escrowEnabled !== false}
            onChange={(next) => setDraft((prev) => ({ ...prev, escrowEnabled: next }))}
            baseAmount={baseDue}
            canOptOut={storeVerified}
            disabled={submitting}
          />
        </div>

        {/* 4. Order Total Breakdown */}
        <div className="bg-surface/40 space-y-3 rounded-2xl p-5">
          <h2 className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
            Order Total Breakdown
          </h2>

          <div className="space-y-2 pt-1 text-xs">
            <div className="text-muted-foreground flex justify-between">
              <span>Items Subtotal</span>
              <span className="text-foreground font-medium">GH₵ {subtotal.toFixed(2)}</span>
            </div>

            <div className="text-muted-foreground flex justify-between gap-3">
              <span>Delivery</span>
              <span
                className={clsx(
                  'text-right font-medium',
                  deliveryQuote.amount === 0 && deliveryQuote.ready
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-foreground',
                )}
              >
                {deliveryQuote.ready
                  ? `${deliveryQuote.label} · GH₵ ${deliveryQuote.amount.toFixed(2)}`
                  : deliveryQuote.label}
              </span>
            </div>

            <div className="text-muted-foreground flex justify-between gap-3">
              <span>Escrow Protection ({ESCROW_FEE_PERCENT}%)</span>
              <span
                className={clsx(
                  'font-medium',
                  effectiveEscrow ? 'text-foreground' : 'text-amber-600 dark:text-amber-400',
                )}
              >
                {effectiveEscrow ? `GH₵ ${escrowFee.toFixed(2)}` : 'GH₵ 0.00 (Direct Pay)'}
              </span>
            </div>

            <div className="border-border/60 flex items-center justify-between border-t pt-3 text-sm">
              <span className="text-foreground font-bold">Total to Pay</span>
              <span className="text-foreground text-lg font-bold">GH₵ {amountDue.toFixed(2)}</span>
            </div>
          </div>

          {stockIssues.length > 0 && (
            <div className="space-y-2 rounded-xl bg-red-500/10 p-3 text-xs text-red-500">
              <p className="font-semibold">Stock updated — adjust quantities before paying:</p>
              <ul className="space-y-1 text-[11px]">
                {stockIssues.map((issue) => (
                  <li key={issue.key}>
                    • {issue.title}: you have {issue.requested} in cart,{' '}
                    {issue.available <= 0
                      ? 'currently out of stock'
                      : `only ${issue.available} available`}
                  </li>
                ))}
              </ul>
              <Button type="button" variant="danger" size="sm" onClick={onFixStockIssues}>
                Adjust to Available Stock
              </Button>
            </div>
          )}

          <div className="pt-3">
            <Button
              type="submit"
              variant="primary"
              isLoading={submitting}
              loadingText="Sending MoMo prompt..."
              disabled={!canSubmit}
              className="h-12 w-full rounded-xl text-xs font-semibold uppercase tracking-wider"
            >
              Pay GH₵ {amountDue.toFixed(2)} with Mobile Money
            </Button>
          </div>
        </div>
      </form>
    </main>
  );
}
