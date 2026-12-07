'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Loader2, Package, ShieldCheck } from 'lucide-react';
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
    <main className="mx-auto w-full max-w-lg px-4 py-8 sm:py-12">
      <div className="space-y-5 rounded-3xl border border-neutral-200 bg-white p-6 shadow-sm">
        {loading && (
          <div className="flex flex-col items-center py-10 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-red-700" />
            <p className="mt-3 text-sm text-neutral-600">Loading order status...</p>
          </div>
        )}

        {!loading && error && !order && (
          <div className="space-y-3 py-6 text-center">
            <AlertTriangle className="mx-auto h-10 w-10 text-red-700" />
            <h1 className="text-lg font-bold text-neutral-950">Tracking link unavailable</h1>
            <p className="text-sm text-neutral-600">{error}</p>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-red-700 px-5 text-sm font-semibold text-white"
            >
              Go to Verndly
            </Link>
          </div>
        )}

        {!loading && order && (
          <>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                  {order.orderNumber}
                </p>
                <h1 className="text-xl font-bold text-neutral-950">{order.storeName}</h1>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-3 py-1 text-xs font-semibold text-neutral-900">
                <Package className="h-3.5 w-3.5" />
                {order.status}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-2xl bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                Escrow: {order.escrowState.replace(/_/g, ' ')}
              </span>
              <span className="font-bold">GH₵ {order.total.toFixed(2)}</span>
            </div>

            <ul className="divide-y divide-neutral-200 text-sm">
              {order.items.map((item, i) => (
                <li key={i} className="flex justify-between py-2">
                  <span>{item.title}</span>
                  <span className="font-medium text-neutral-600">× {item.quantity}</span>
                </li>
              ))}
            </ul>

            {error && (
              <div role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700">
                {error}
              </div>
            )}

            {actionMsg && (
              <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {actionMsg}
              </div>
            )}

            {(order.canConfirmDelivery || order.canOpenDispute) && !actionMode && (
              <div className="space-y-2 pt-2">
                <p className="text-xs text-neutral-500">
                  Escrow actions require a quick SMS verification code sent to{' '}
                  {order.maskedContactPhone}.
                </p>
                {order.canConfirmDelivery && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRequestOtp('confirm')}
                    className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                  >
                    Confirm delivery &amp; release escrow
                  </button>
                )}
                {order.canOpenDispute && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRequestOtp('dispute')}
                    className="flex min-h-[48px] w-full items-center justify-center rounded-xl border border-neutral-300 bg-white px-4 text-sm font-semibold text-neutral-800 hover:bg-neutral-50 disabled:opacity-50"
                  >
                    Report an issue / open dispute
                  </button>
                )}
              </div>
            )}

            {actionMode && otpSent && (
              <form
                onSubmit={handleSubmitAction}
                className="space-y-3 rounded-2xl bg-neutral-50 p-4"
              >
                <h2 className="text-sm font-bold text-neutral-950">
                  {actionMode === 'confirm'
                    ? 'Verify SMS code to confirm delivery'
                    : 'Verify SMS code to open a dispute'}
                </h2>
                {actionMode === 'dispute' && (
                  <>
                    <select
                      value={disputeReason}
                      onChange={(e) =>
                        setDisputeReason(
                          e.target.value as
                            | 'DAMAGED'
                            | 'WRONG_ITEM'
                            | 'NOT_AS_DESCRIBED'
                            | 'DEFECTIVE'
                            | 'OTHER',
                        )
                      }
                      className="min-h-[44px] w-full rounded-xl border border-neutral-300 bg-white px-3 text-sm"
                    >
                      <option value="DAMAGED">Item arrived damaged</option>
                      <option value="WRONG_ITEM">Wrong item received</option>
                      <option value="NOT_AS_DESCRIBED">Not as described</option>
                      <option value="DEFECTIVE">Defective item</option>
                      <option value="OTHER">Other issue</option>
                    </select>
                    <textarea
                      rows={3}
                      required
                      placeholder="Describe what went wrong"
                      value={disputeDesc}
                      onChange={(e) => setDisputeDesc(e.target.value)}
                      className="w-full rounded-xl border border-neutral-300 bg-white p-3 text-sm"
                    />
                  </>
                )}
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="6-digit SMS code"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="min-h-[48px] w-full rounded-xl border border-neutral-300 bg-white px-4 text-center text-lg font-semibold tracking-widest"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActionMode(null);
                      setOtpSent(false);
                      setOtpCode('');
                    }}
                    className="min-h-[44px] flex-1 rounded-xl border border-neutral-300 bg-white text-xs font-semibold text-neutral-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy || otpCode.length !== 6}
                    className="min-h-[44px] flex-1 rounded-xl bg-red-700 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                  >
                    {busy ? 'Submitting...' : 'Confirm'}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </main>
  );
}
