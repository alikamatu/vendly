'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Package, ShieldCheck } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Spinner from '@/components/ui/Spinner';
import Textarea from '@/components/ui/Textarea';
import { guestCheckoutApi, type GuestOrderTrackResponse } from '@/lib/api/guest-checkout';

export default function GuestOrderTrackClient({ orderId }: { orderId: string }) {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';

  const [order, setOrder] = useState<GuestOrderTrackResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [actionMode, setActionMode] = useState<'confirm' | 'dispute' | null>(null);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [disputeReason, setDisputeReason] = useState<
    'DAMAGED' | 'WRONG_ITEM' | 'NOT_AS_DESCRIBED' | 'DEFECTIVE' | 'OTHER'
  >('DAMAGED');
  const [disputeDesc, setDisputeDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const loadOrder = useCallback(async () => {
    if (!token) {
      setError('This tracking link is missing its security token.');
      setLoading(false);
      return;
    }
    try {
      const data = await guestCheckoutApi.trackOrder(orderId, token);
      setOrder(data);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load order tracking.');
    } finally {
      setLoading(false);
    }
  }, [orderId, token]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  const handleRequestOtp = async (mode: 'confirm' | 'dispute') => {
    setActionMode(mode);
    setBusy(true);
    setError(null);
    try {
      const res = await guestCheckoutApi.requestEscrowOtp(orderId, token);
      setOtpSent(true);
      setActionMsg(`Verification code sent to ${res.maskedPhone}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not send verification code.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionMode || otpCode.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      if (actionMode === 'confirm') {
        const res = await guestCheckoutApi.confirmGuestDelivery(orderId, token, otpCode);
        setActionMsg(res.message);
      } else {
        const res = await guestCheckoutApi.openGuestDispute(orderId, token, {
          otpCode,
          reason: disputeReason,
          description: disputeDesc.trim() || 'Buyer reported an issue with the order.',
        });
        setActionMsg(res.message);
      }
      setActionMode(null);
      setOtpSent(false);
      setOtpCode('');
      await loadOrder();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Action failed. Check your code and try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-xl px-4 py-8 sm:py-12">
      <div className="bg-surface/40 space-y-5 rounded-2xl p-6 sm:p-8">
        {loading && (
          <div className="flex flex-col items-center py-10 text-center">
            <Spinner size="lg" className="text-foreground" />
            <p className="text-muted-foreground mt-3 text-xs">Loading order status...</p>
          </div>
        )}

        {!loading && error && !order && (
          <div className="space-y-3 py-6 text-center">
            <AlertTriangle className="mx-auto h-10 w-10 text-red-500" />
            <h1 className="text-foreground text-base font-bold">Tracking link unavailable</h1>
            <p className="text-muted-foreground text-xs">{error}</p>
            <div className="pt-2">
              <Link href="/">
                <Button variant="primary" size="md">
                  Go to Verndly
                </Button>
              </Link>
            </div>
          </div>
        )}

        {!loading && order && (
          <>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-muted-foreground text-[11px] font-semibold uppercase tracking-wider">
                  {order.orderNumber}
                </p>
                <h1 className="text-foreground text-xl font-bold tracking-tight">
                  {order.storeName}
                </h1>
              </div>
              <span className="bg-foreground/[0.08] text-foreground inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold">
                <Package className="h-3.5 w-3.5" />
                {order.status}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-2xl bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Escrow: {order.escrowState.replace(/_/g, ' ')}
              </span>
              <span className="font-bold">GH₵ {order.total.toFixed(2)}</span>
            </div>

            <ul className="divide-border/40 divide-y text-xs">
              {order.items.map((item, i) => (
                <li key={i} className="flex justify-between py-2.5">
                  <span className="text-foreground font-medium">{item.title}</span>
                  <span className="text-muted-foreground font-medium">× {item.quantity}</span>
                </li>
              ))}
            </ul>

            {error && (
              <div role="alert" className="rounded-xl bg-red-500/10 p-3 text-xs text-red-500">
                {error}
              </div>
            )}

            {actionMsg && (
              <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 p-3 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {actionMsg}
              </div>
            )}

            {(order.canConfirmDelivery || order.canOpenDispute) && !actionMode && (
              <div className="space-y-2.5 pt-2">
                <p className="text-muted-foreground text-xs">
                  Escrow actions require a quick SMS verification code sent to{' '}
                  {order.maskedContactPhone}.
                </p>
                {order.canConfirmDelivery && (
                  <Button
                    type="button"
                    variant="primary"
                    isLoading={busy}
                    onClick={() => handleRequestOtp('confirm')}
                    className="h-12 w-full rounded-xl text-xs font-semibold uppercase tracking-wider"
                  >
                    Confirm delivery &amp; release escrow
                  </Button>
                )}
                {order.canOpenDispute && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => handleRequestOtp('dispute')}
                    className="h-11 w-full rounded-xl text-xs font-semibold"
                  >
                    Report an issue / open dispute
                  </Button>
                )}
              </div>
            )}

            {actionMode && otpSent && (
              <form
                onSubmit={handleSubmitAction}
                className="bg-surface/60 space-y-3 rounded-2xl p-4"
              >
                <h2 className="text-foreground text-sm font-bold">
                  {actionMode === 'confirm'
                    ? 'Verify SMS code to confirm delivery'
                    : 'Verify SMS code to open a dispute'}
                </h2>
                {actionMode === 'dispute' && (
                  <>
                    <Select
                      label="Reason"
                      value={disputeReason}
                      onChange={(val) =>
                        setDisputeReason(
                          val as
                            | 'DAMAGED'
                            | 'WRONG_ITEM'
                            | 'NOT_AS_DESCRIBED'
                            | 'DEFECTIVE'
                            | 'OTHER',
                        )
                      }
                      options={[
                        { value: 'DAMAGED', label: 'Item arrived damaged' },
                        { value: 'WRONG_ITEM', label: 'Wrong item received' },
                        { value: 'NOT_AS_DESCRIBED', label: 'Not as described' },
                        { value: 'DEFECTIVE', label: 'Defective item' },
                        { value: 'OTHER', label: 'Other issue' },
                      ]}
                    />
                    <Textarea
                      label="Details"
                      rows={3}
                      required
                      placeholder="Describe what went wrong"
                      value={disputeDesc}
                      onChange={(e) => setDisputeDesc(e.target.value)}
                    />
                  </>
                )}
                <Input
                  label="Verification Code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="6-digit SMS code"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="text-center text-base font-semibold tracking-widest"
                />
                <div className="flex gap-2 pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setActionMode(null);
                      setOtpSent(false);
                      setOtpCode('');
                    }}
                    className="flex-1 text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    isLoading={busy}
                    loadingText="Submitting..."
                    disabled={busy || otpCode.length !== 6}
                    className="flex-1 text-xs"
                  >
                    Confirm
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </main>
  );
}
