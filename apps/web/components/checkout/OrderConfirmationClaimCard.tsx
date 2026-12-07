'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Check, CheckCircle2, Copy, ExternalLink, ShieldCheck, Sparkles } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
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
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-7 w-7" />
        </div>
        <h1 className="text-foreground text-2xl font-bold tracking-tight">Order Confirmed</h1>
        <p className="text-muted-foreground text-xs">
          We received{' '}
          <span className="text-foreground font-semibold">GH₵ {status.amount.toFixed(2)}</span> and
          placed it in Paystack escrow.
        </p>
        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5" />
          SMS receipt sent to {status.maskedContactPhone}
        </div>
      </div>

      {/* Order Summary & Tracking Links */}
      <div className="space-y-3">
        {status.orders.map((order) => {
          const trackHref = buildTrackHref(order.orderId);
          return (
            <div key={order.orderId} className="bg-surface/60 space-y-3 rounded-2xl p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-muted-foreground text-[11px] font-semibold uppercase tracking-wider">
                    {order.orderNumber}
                  </p>
                  <p className="text-foreground text-sm font-semibold">{order.storeName}</p>
                </div>
                <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  GH₵ {order.total.toFixed(2)}
                </span>
              </div>

              <ul className="divide-border/40 text-muted-foreground divide-y text-xs">
                {order.items.map((item, idx) => (
                  <li key={`${order.orderId}-${idx}`} className="flex justify-between gap-2 py-1.5">
                    <span className="text-foreground truncate">
                      {item.quantity} × {item.title}
                    </span>
                    <span className="text-foreground shrink-0 font-medium">
                      GH₵ {(item.price * item.quantity).toFixed(2)}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Link href={trackHref} className="flex-1">
                  <Button variant="primary" size="md" className="w-full text-xs">
                    Track order
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Button>
                </Link>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => handleCopyTrackLink(order.orderId)}
                  className="text-xs"
                >
                  {copiedOrderId === order.orderId ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy link
                    </>
                  )}
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Post-Payment Account Claim Card */}
      {showClaimCard && (
        <form onSubmit={handleClaimAccount} className="bg-surface/60 space-y-4 rounded-2xl p-5">
          <div className="flex items-start gap-2.5">
            <Sparkles className="text-foreground mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <h2 className="text-foreground text-sm font-bold">
                Save my details for faster checkout
              </h2>
              <p className="text-muted-foreground mt-0.5 text-xs">
                {status.canOneTapClaim
                  ? 'Your phone is already verified by Mobile Money — save your account in one tap, no password needed.'
                  : 'Verify your contact phone with a quick SMS code to save your details and view all your orders.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Input
              type="text"
              placeholder="Full name (optional)"
              value={optionalName}
              onChange={(e) => setOptionalName(e.target.value)}
            />
            <Input
              type="email"
              placeholder="Email (optional)"
              value={optionalEmail}
              onChange={(e) => setOptionalEmail(e.target.value)}
            />
          </div>

          {!status.canOneTapClaim && !otpRequested && (
            <Button
              type="button"
              variant="primary"
              isLoading={claiming}
              loadingText="Sending SMS code..."
              onClick={handleRequestClaimOtp}
              className="h-11 w-full rounded-xl text-xs font-semibold"
            >
              Send SMS code to {status.maskedContactPhone}
            </Button>
          )}

          {!status.canOneTapClaim && otpRequested && (
            <div className="space-y-2.5">
              {otpInfo && (
                <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  {otpInfo}
                </p>
              )}
              <Input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="Enter 6-digit SMS code"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="text-center text-base font-semibold tracking-widest"
              />
            </div>
          )}

          {claimError && (
            <div role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 text-xs text-red-500">
              {claimError}
            </div>
          )}

          {(status.canOneTapClaim || otpRequested) && (
            <Button
              type="submit"
              variant="primary"
              isLoading={claiming}
              loadingText="Saving account..."
              disabled={claiming || (!status.canOneTapClaim && otpCode.length !== 6)}
              className="h-12 w-full rounded-xl text-xs font-semibold uppercase tracking-wider"
            >
              {status.canOneTapClaim ? 'Save my details (1 tap)' : 'Verify code & save account'}
            </Button>
          )}
        </form>
      )}

      {claimedCount !== null && (
        <div className="space-y-2 rounded-2xl bg-emerald-500/10 p-4 text-center">
          <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
            Account saved! You&apos;re signed in.
          </p>
          <p className="text-xs text-emerald-600 dark:text-emerald-400">
            {claimedCount > 0
              ? `${claimedCount} order${claimedCount === 1 ? '' : 's'} linked to your phone.`
              : 'Your order is linked to your account.'}
          </p>
          <div className="pt-1">
            <Link href="/orders">
              <Button variant="primary" size="sm">
                View my orders
              </Button>
            </Link>
          </div>
        </div>
      )}

      <div className="text-center">
        <Link
          href="/"
          className="text-muted-foreground hover:text-foreground inline-flex items-center justify-center py-2 text-xs font-medium transition-colors"
        >
          Continue shopping on Verndly
        </Link>
      </div>
    </div>
  );
}
