'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { guestCheckoutApi, type PaymentStatusResponse } from '@/lib/api/guest-checkout';
import type { StoredPaymentSession } from '@/components/checkout/GuestCheckoutForm';
import { useAuth, type User } from '@/lib/contexts/auth-context';
import { guestCheckoutAnalytics } from '@/lib/guest-checkout/analytics';

export default function OrderConfirmationClaimCard({
  status,
  paymentToken,
  session,
}: {
  status: PaymentStatusResponse;
  paymentToken: string;
  session: StoredPaymentSession | null;
}) {
  const { setAuthData, isAuthenticated } = useAuth();

  const [optionalName, setOptionalName] = useState(session?.draftSnapshot.name || '');
  const [optionalEmail, setOptionalEmail] = useState(session?.draftSnapshot.email || '');
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpInfo, setOtpInfo] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [claimedCount, setClaimedCount] = useState<number | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);

  const guestTokenByOrderId = new Map<string, string>();
  for (const ord of session?.orders ?? []) {
    if (ord.guestToken) {
      guestTokenByOrderId.set(ord.orderId, ord.guestToken);
    }
  }

  const buildTrackHref = (orderId: string) => {
    const t = guestTokenByOrderId.get(orderId) || paymentToken;
    return `/track/${orderId}?token=${encodeURIComponent(t)}`;
  };

  const handleCopyTrackLink = async (orderId: string) => {
    if (typeof window === 'undefined') return;
    const fullUrl = `${window.location.origin}${buildTrackHref(orderId)}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedOrderId(orderId);
      setTimeout(() => setCopiedOrderId(null), 2000);
    } catch {
      // Clipboard blocked on insecure context; ignore gracefully
    }
  };

  const handleRequestClaimOtp = async () => {
    setClaiming(true);
    setClaimError(null);
    try {
      const res = await guestCheckoutApi.requestClaimOtp(status.paymentId, paymentToken);
      guestCheckoutAnalytics.trackOnce(`claim:${status.paymentId}`, 'otp_sent', {
        network: status.network,
        purpose: 'claim',
      });
      setOtpRequested(true);
      setOtpInfo(`6-digit code sent to ${res.maskedPhone}`);
    } catch (err: unknown) {
      setClaimError(
        err instanceof Error ? err.message : 'Could not send a verification code right now.',
      );
    } finally {
      setClaiming(false);
    }
  };

  const handleClaimAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!status.canOneTapClaim && otpCode.trim().length !== 6) return;
    setClaiming(true);
    setClaimError(null);
    try {
      const res = await guestCheckoutApi.claimGuestAccount({
        paymentId: status.paymentId,
        paymentToken,
        fullName: optionalName.trim() || undefined,
        email: optionalEmail.trim() || undefined,
        otpCode: status.canOneTapClaim ? undefined : otpCode.trim(),
      });
      setAuthData(res.access_token, {
        ...res.user,
        email: res.user.email ?? '',
      } as User);
      if (!status.canOneTapClaim) {
        guestCheckoutAnalytics.trackOnce(`claim:${status.paymentId}`, 'otp_verified', {
          network: status.network,
          purpose: 'claim',
        });
      }
      guestCheckoutAnalytics.trackOnce(status.paymentId, 'account_claimed', {
        network: status.network,
        verifiedBy: res.verifiedBy,
      });
      setClaimedCount(res.attachedOrdersCount ?? status.orders.length);
    } catch (err: unknown) {
      setClaimError(
        err instanceof Error
          ? err.message
          : 'We could not save your details right now. Please try again.',
      );
    } finally {
      setClaiming(false);
    }
  };

  const showClaimCard = !status.alreadyClaimed && !isAuthenticated && claimedCount === null;

  return (
    <div className="space-y-6">
      {/* Success Header */}
      <div className="space-y-2 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
          <CheckCircle2 className="h-8 w-8" />
        </div>
        <h1 className="text-2xl font-bold text-neutral-950">Order Confirmed</h1>
        <p className="text-sm text-neutral-600">
          We received{' '}
          <span className="font-semibold text-neutral-950">GH₵ {status.amount.toFixed(2)}</span> and
          placed it in Paystack escrow.
        </p>
        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
          <ShieldCheck className="h-3.5 w-3.5" />
          SMS receipt sent to {status.maskedContactPhone}
        </div>
      </div>

      {/* Order Summary & Tracking Links */}
      <div className="space-y-3">
        {status.orders.map((order) => {
          const trackHref = buildTrackHref(order.orderId);
          return (
            <div
              key={order.orderId}
              className="space-y-3 rounded-2xl border border-neutral-200 bg-neutral-50/70 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    {order.orderNumber}
                  </p>
                  <p className="text-sm font-semibold text-neutral-950">{order.storeName}</p>
                </div>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                  GH₵ {order.total.toFixed(2)}
                </span>
              </div>

              <ul className="divide-y divide-neutral-200/70 text-xs text-neutral-700">
                {order.items.map((item, idx) => (
                  <li key={`${order.orderId}-${idx}`} className="flex justify-between gap-2 py-1.5">
                    <span className="truncate">
                      {item.quantity} × {item.title}
                    </span>
                    <span className="shrink-0 font-medium">
                      GH₵ {(item.price * item.quantity).toFixed(2)}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Link
                  href={trackHref}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-neutral-900 px-4 text-xs font-semibold text-white hover:bg-neutral-800"
                >
                  Track order
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
                <button
                  type="button"
                  onClick={() => handleCopyTrackLink(order.orderId)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 text-xs font-semibold text-neutral-800 hover:bg-neutral-50"
                >
                  {copiedOrderId === order.orderId ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy link
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Post-Payment Account Claim Card (T5.1 / T6.3) */}
      {showClaimCard && (
        <form
          onSubmit={handleClaimAccount}
          className="space-y-4 rounded-2xl border border-red-200 bg-red-50/40 p-5"
        >
          <div className="flex items-start gap-2.5">
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
            <div>
              <h2 className="text-base font-bold text-neutral-950">
                Save my details for faster checkout
              </h2>
              <p className="mt-0.5 text-xs text-neutral-600">
                {status.canOneTapClaim
                  ? 'Your phone is already verified by Mobile Money — save your account in one tap, no password needed.'
                  : 'Verify your contact phone with a quick SMS code to save your details and view all your orders.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              placeholder="Full name (optional)"
              value={optionalName}
              onChange={(e) => setOptionalName(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-neutral-300 bg-white px-3 text-sm text-neutral-900 outline-none focus:border-red-700"
            />
            <input
              type="email"
              placeholder="Email (optional)"
              value={optionalEmail}
              onChange={(e) => setOptionalEmail(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-neutral-300 bg-white px-3 text-sm text-neutral-900 outline-none focus:border-red-700"
            />
          </div>

          {!status.canOneTapClaim && !otpRequested && (
            <button
              type="button"
              disabled={claiming}
              onClick={handleRequestClaimOtp}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-red-700 px-5 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
            >
              {claiming ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Sending SMS code...
                </>
              ) : (
                `Send SMS code to ${status.maskedContactPhone}`
              )}
            </button>
          )}

          {!status.canOneTapClaim && otpRequested && (
            <div className="space-y-2.5">
              {otpInfo && <p className="text-xs font-medium text-emerald-700">{otpInfo}</p>}
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="Enter 6-digit SMS code"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="min-h-[48px] w-full rounded-xl border border-neutral-300 bg-white px-4 text-center text-lg font-semibold tracking-widest outline-none focus:border-red-700"
              />
            </div>
          )}

          {claimError && (
            <div role="alert" className="rounded-xl bg-red-100 px-3 py-2 text-xs text-red-800">
              {claimError}
            </div>
          )}

          {(status.canOneTapClaim || otpRequested) && (
            <button
              type="submit"
              disabled={claiming || (!status.canOneTapClaim && otpCode.length !== 6)}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-red-700 px-5 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
            >
              {claiming ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving account...
                </>
              ) : status.canOneTapClaim ? (
                'Save my details (1 tap)'
              ) : (
                'Verify code & save account'
              )}
            </button>
          )}
        </form>
      )}

      {claimedCount !== null && (
        <div className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center">
          <p className="text-sm font-semibold text-emerald-900">
            Account saved! You&apos;re signed in.
          </p>
          <p className="text-xs text-emerald-700">
            {claimedCount > 0
              ? `${claimedCount} order${claimedCount === 1 ? '' : 's'} linked to your phone.`
              : 'Your order is linked to your account.'}
          </p>
          <Link
            href="/orders"
            className="mt-1 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-emerald-700 px-5 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            View my orders
          </Link>
        </div>
      )}

      <div className="text-center">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center justify-center text-sm font-medium text-neutral-600 hover:text-neutral-950"
        >
          Continue shopping on Verndly
        </Link>
      </div>
    </div>
  );
}
