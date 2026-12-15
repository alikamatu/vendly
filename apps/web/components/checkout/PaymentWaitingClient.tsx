'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Clock, RefreshCw, Smartphone } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Spinner from '@/components/ui/Spinner';
import { guestCheckoutApi, type PaymentStatusResponse } from '@/lib/api/guest-checkout';
import {
  paymentSessionStorageKey,
  type StoredPaymentSession,
} from '@/components/checkout/GuestCheckoutForm';
import { useCart } from '@/lib/contexts/cart-context';
import {
  NETWORK_META,
  canResendPrompt,
  computePollDelayMs,
  formatCountdown,
  getScreenReaderAnnouncement,
  resolveWaitingView,
} from '@/lib/guest-checkout/waiting-state';
import OrderConfirmationClaimCard from '@/components/checkout/OrderConfirmationClaimCard';
import { resolveGuestErrorCopy } from '@/lib/guest-checkout/error-map';
import { guestCheckoutAnalytics } from '@/lib/guest-checkout/analytics';

function loadPaymentSession(paymentId: string): StoredPaymentSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(paymentSessionStorageKey(paymentId));
    return raw ? (JSON.parse(raw) as StoredPaymentSession) : null;
  } catch {
    return null;
  }
}

function makeFreshIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `gc_retry_${crypto.randomUUID()}`;
  }
  return `gc_retry_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function PaymentWaitingClient({ paymentId }: { paymentId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { removeItem, groupedByVendor } = useCart();

  const [session, setSession] = useState<StoredPaymentSession | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<PaymentStatusResponse | null>(null);
  const [countdown, setCountdown] = useState<number>(180);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [otpInput, setOtpInput] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [submittingOtp, setSubmittingOtp] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [fatalError, setFatalError] = useState<string | null>(null);

  const pollCountRef = useRef(0);
  const clearedCartRef = useRef(false);

  // Restore token & session on mount (survives page reload & deep link with ?token=)
  useEffect(() => {
    const stored = loadPaymentSession(paymentId);
    const queryToken = searchParams.get('token');
    const resolvedToken = stored?.paymentToken || queryToken || null;
    setSession(stored);
    setToken(resolvedToken);
    if (!resolvedToken) {
      setFatalError('We could not find your payment session on this device.');
    }
  }, [paymentId, searchParams]);

  const fetchStatus = useCallback(async () => {
    if (!token) return null;
    try {
      const res = await guestCheckoutApi.getPaymentStatus(paymentId, token);
      setStatus(res);
      setCountdown(res.secondsRemaining);
      setFatalError(null);
      return res;
    } catch (err: unknown) {
      const httpStatus = (err as { status?: number })?.status;
      if (httpStatus === 403 || httpStatus === 404) {
        setFatalError(err instanceof Error ? err.message : 'Unable to access this payment.');
      }
      return null;
    }
  }, [paymentId, token]);

  // Poll GET /payments/:id every 2.5s with backoff, pausing when tab hidden and resuming on focus
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = () => {
      if (cancelled) return;
      const delay = computePollDelayMs(pollCountRef.current);
      timer = setTimeout(runPoll, delay);
    };

    const runPoll = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      pollCountRef.current += 1;
      const res = await fetchStatus();
      if (cancelled) return;
      const isTerminal = res && ['paid', 'failed', 'expired', 'cancelled'].includes(res.state);
      if (!isTerminal) {
        scheduleNext();
      }
    };

    void runPoll();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (timer) clearTimeout(timer);
        void runPoll();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [token, fetchStatus]);

  // Local 1s countdown & elapsed-time ticker (synced to server on every poll)
  useEffect(() => {
    if (!status || ['paid', 'failed', 'expired', 'cancelled'].includes(status.state)) {
      return;
    }
    const interval = setInterval(() => {
      setCountdown((prev) => Math.max(0, prev - 1));
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [status]);

  // Clear purchased items from cart ONLY once payment is confirmed paid
  useEffect(() => {
    if (status?.state === 'paid' && !clearedCartRef.current && session?.cartItemKeys) {
      clearedCartRef.current = true;
      session.cartItemKeys.forEach((k) => removeItem(k));
    }
  }, [status?.state, session, removeItem]);

  // Emit terminal payment analytics strictly once per paymentId
  useEffect(() => {
    if (!status) return;
    if (status.state === 'paid') {
      guestCheckoutAnalytics.trackOnce(status.paymentId, 'payment_approved', {
        network: status.network,
      });
    } else if (status.state === 'expired') {
      guestCheckoutAnalytics.trackOnce(status.paymentId, 'payment_timeout', {
        network: status.network,
      });
    } else if (status.state === 'failed' || status.state === 'cancelled') {
      guestCheckoutAnalytics.trackOnce(status.paymentId, 'payment_failed', {
        network: status.network,
        code: status.failureCode || 'UNKNOWN_PAYMENT_ERROR',
      });
    }
  }, [status]);

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || otpInput.trim().length < 4 || submittingOtp) return;
    setSubmittingOtp(true);
    setOtpError(null);
    try {
      const res = await guestCheckoutApi.submitPaymentOtp(paymentId, otpInput.trim(), token);
      guestCheckoutAnalytics.trackOnce(`payotp:${paymentId}`, 'otp_verified', {
        network: status?.network ?? null,
        purpose: 'payment',
      });
      setOtpInput('');
      setStatus((prev) =>
        prev
          ? {
              ...prev,
              state: res.state,
              displayText: res.displayText,
              secondsRemaining: res.secondsRemaining,
            }
          : prev,
      );
      setCountdown(res.secondsRemaining);
      pollCountRef.current = 0;
    } catch (err: unknown) {
      setOtpError(resolveGuestErrorCopy(err).message);
    } finally {
      setSubmittingOtp(false);
    }
  };

  const handleOneTapRetry = async () => {
    if (!session || retrying) return;
    const group = groupedByVendor.find((g) => g.storeLink === session.storeLink);
    const retryItems =
      group && group.items.length > 0
        ? group.items.map((item) => ({
            productId: item.productId,
            variantId: item.variantId ?? null,
            quantity: item.quantity,
            expectedUnitPrice: Number(item.price),
          }))
        : (session.itemsSnapshot ?? []);
    if (retryItems.length === 0) {
      router.push(session.returnUrl || '/cart');
      return;
    }
    setRetrying(true);
    setOtpError(null);
    try {
      const next = await guestCheckoutApi.createCheckout(
        {
          cartRef: session.storeLink,
          items: retryItems,
          contactPhone: session.draftSnapshot.contactPhone,
          walletPhone: session.draftSnapshot.walletPhone,
          network: session.draftSnapshot.network,
          name: session.draftSnapshot.name,
          deliveryMethod: session.draftSnapshot.deliveryMethod,
          deliveryLocation: session.draftSnapshot.deliveryLocation,
          deliveryNotes: session.draftSnapshot.deliveryNotes || undefined,
          email: session.draftSnapshot.email || undefined,
          buyerLatitude: session.draftSnapshot.buyerLatitude,
          buyerLongitude: session.draftSnapshot.buyerLongitude,
          escrowEnabled: session.draftSnapshot.escrowEnabled,
        },
        makeFreshIdempotencyKey(),
      );
      if (next.paymentToken) {
        const nextSession: StoredPaymentSession = {
          ...session,
          paymentId: next.paymentId,
          paymentToken: next.paymentToken,
          reference: next.reference,
          orders: next.orders,
        };
        sessionStorage.setItem(
          paymentSessionStorageKey(next.paymentId),
          JSON.stringify(nextSession),
        );
      }
      router.replace(`/pay/${next.paymentId}`);
    } catch (err: unknown) {
      setOtpError(
        err instanceof Error ? err.message : 'Could not resend the payment prompt right now.',
      );
    } finally {
      setRetrying(false);
    }
  };

  const handleUseDifferentNumber = () => {
    // Cart was kept intact, so returning to checkout lets buyer swap numbers effortlessly
    if (session?.returnUrl) {
      router.push(session.returnUrl);
    } else if (session?.storeLink) {
      router.push(`/cart/checkout?store=${encodeURIComponent(session.storeLink)}`);
    } else {
      router.push('/cart');
    }
  };

  const view = fatalError ? 'unauthorized' : resolveWaitingView(status?.state ?? null);
  const announcement = getScreenReaderAnnouncement(view);
  const networkMeta = status ? NETWORK_META[status.network] : null;
  const allowResend = canResendPrompt(elapsedSeconds);

  return (
    <main className="mx-auto w-full max-w-xl px-4 py-8 sm:py-12">
      {/* Screen reader live region for every state change */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <div className="bg-surface/40 rounded-2xl p-6 sm:p-8">
        {view === 'loading' && (
          <div className="flex flex-col items-center space-y-4 py-10 text-center">
            <Spinner size="lg" className="text-foreground" />
            <h1 className="text-foreground text-base font-bold">Checking payment status...</h1>
            <p className="text-muted-foreground text-xs">
              Please keep this page open while we connect to Mobile Money.
            </p>
          </div>
        )}

        {view === 'unauthorized' && (
          <div className="space-y-4 py-6 text-center">
            <AlertCircle className="mx-auto h-10 w-10 text-red-500" />
            <h1 className="text-foreground text-base font-bold">Session not found</h1>
            <p className="text-muted-foreground text-xs">{fatalError}</p>
            <div className="pt-2">
              <Link href="/cart">
                <Button variant="primary" size="md">
                  Return to Cart
                </Button>
              </Link>
            </div>
          </div>
        )}

        {view === 'approve_on_phone' && status && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <span className="bg-foreground/[0.08] text-foreground inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
                <Smartphone className="h-3.5 w-3.5" />
                {networkMeta?.name || 'Mobile Money'}
              </span>
              <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums">
                <Clock className="text-foreground h-3.5 w-3.5" />
                {formatCountdown(countdown)}
              </span>
            </div>

            <div className="space-y-2 text-center">
              <h1 className="text-foreground text-2xl font-bold tracking-tight">
                Approve on your phone
              </h1>
              <p className="text-muted-foreground text-xs">
                Enter your Mobile Money PIN on{' '}
                <span className="text-foreground font-semibold">{status.maskedWalletPhone}</span> to
                pay <span className="text-foreground font-semibold">Verndly</span>.
              </p>
            </div>

            <div className="bg-surface/60 rounded-2xl p-5 text-center">
              <p className="text-muted-foreground text-[11px] font-semibold uppercase tracking-wider">
                Amount to approve
              </p>
              <p className="text-foreground mt-1 text-3xl font-bold tabular-nums">
                GH₵ {status.amount.toFixed(2)}
              </p>
              <p className="text-muted-foreground mt-1 text-[11px]">
                Merchant: Verndly ·{' '}
                {session?.draftSnapshot?.escrowEnabled === false
                  ? 'Direct Pay (No Escrow)'
                  : 'Escrow Protected'}
              </p>
            </div>

            <div className="rounded-xl bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-700 dark:text-amber-300">
              {networkMeta?.ussdHint || status.displayText}
            </div>

            {otpError && (
              <div role="alert" className="rounded-xl bg-red-500/10 p-3 text-xs text-red-500">
                {otpError}
              </div>
            )}

            <div className="space-y-2.5 pt-2">
              {allowResend && session && (
                <Button
                  type="button"
                  variant="primary"
                  isLoading={retrying}
                  loadingText="Sending new prompt..."
                  onClick={handleOneTapRetry}
                  className="h-12 w-full rounded-xl text-xs font-semibold uppercase tracking-wider"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Resend prompt
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                onClick={handleUseDifferentNumber}
                className="h-11 w-full rounded-xl text-xs font-semibold"
              >
                Use a different number
              </Button>
            </div>
          </div>
        )}

        {view === 'enter_code' && status && (
          <form onSubmit={handleOtpSubmit} className="space-y-5">
            <div className="flex items-center justify-between">
              <span className="bg-foreground/[0.08] text-foreground inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
                <Smartphone className="h-3.5 w-3.5" />
                {networkMeta?.name || 'Mobile Money'}
              </span>
              <span className="text-muted-foreground text-xs font-semibold tabular-nums">
                {formatCountdown(countdown)}
              </span>
            </div>

            <div className="space-y-1.5">
              <h1 className="text-foreground text-xl font-bold tracking-tight">
                Enter verification code
              </h1>
              <p className="text-muted-foreground text-xs leading-relaxed">{status.displayText}</p>
            </div>

            <Input
              id="momo-otp"
              label="Code / Voucher"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="Enter code"
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value.replace(/\s+/g, '').slice(0, 12))}
              className="text-center text-base font-semibold tracking-widest"
            />

            {otpError && (
              <div role="alert" className="rounded-xl bg-red-500/10 p-3 text-xs text-red-500">
                {otpError}
              </div>
            )}

            <div className="space-y-2.5 pt-1">
              <Button
                type="submit"
                variant="primary"
                isLoading={submittingOtp}
                loadingText="Submitting code..."
                disabled={submittingOtp || otpInput.trim().length < 4}
                className="h-12 w-full rounded-xl text-xs font-semibold uppercase tracking-wider"
              >
                Confirm code
              </Button>

              <Button
                type="button"
                variant="ghost"
                onClick={handleUseDifferentNumber}
                className="w-full text-xs"
              >
                Use a different number
              </Button>
            </div>
          </form>
        )}

        {(view === 'timeout' || view === 'failed') && status && (
          <div className="space-y-5 text-center">
            <AlertCircle className="mx-auto h-11 w-11 text-red-500" />
            <div className="space-y-1.5">
              <h1 className="text-foreground text-xl font-bold tracking-tight">
                {view === 'timeout'
                  ? resolveGuestErrorCopy('APPROVAL_TIMEOUT').title
                  : resolveGuestErrorCopy(status.failureCode).title}
              </h1>
              <p className="text-muted-foreground text-xs leading-relaxed">
                {view === 'timeout'
                  ? resolveGuestErrorCopy('APPROVAL_TIMEOUT').message
                  : resolveGuestErrorCopy(status.failureCode).message}
              </p>
            </div>

            {otpError && (
              <div role="alert" className="rounded-xl bg-red-500/10 p-3 text-xs text-red-500">
                {otpError}
              </div>
            )}

            <div className="space-y-2.5 pt-2">
              {session && (
                <Button
                  type="button"
                  variant="primary"
                  isLoading={retrying}
                  loadingText="Sending prompt..."
                  onClick={handleOneTapRetry}
                  className="h-12 w-full rounded-xl text-xs font-semibold uppercase tracking-wider"
                >
                  Try again with one tap
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                onClick={handleUseDifferentNumber}
                className="h-11 w-full rounded-xl text-xs font-semibold"
              >
                Use a different number
              </Button>
            </div>
          </div>
        )}

        {view === 'paid' && status && token && (
          <OrderConfirmationClaimCard status={status} paymentToken={token} session={session} />
        )}
      </div>
    </main>
  );
}
