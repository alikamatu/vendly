'use client';

import React, { useState } from 'react';
import { CalendarClock, Loader2, Lock, Pencil, Store, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/lib/contexts/auth-context';
import { storeApi } from '@/lib/api/store';

const QUICK_REASONS = [
  'Restocking inventory — back soon!',
  'Taking a short break — thank you for your patience.',
  'Catching up on existing orders — reopening shortly.',
];

function formatReopenLabel(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function toDatetimeLocalValue(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface ShopStatusControlProps {
  compact?: boolean;
}

export default function ShopStatusControl({ compact = false }: ShopStatusControlProps) {
  const { user, token, refreshUser } = useAuth();
  const profile = user?.seller_profile;

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reason, setReason] = useState('');
  const [reopenLocal, setReopenLocal] = useState('');
  const [minDatetimeLocal, setMinDatetimeLocal] = useState('');

  const isShopOpen = !profile || profile.is_shop_open !== false;

  if (!profile || !token) return null;

  const reopenLabel = formatReopenLabel(profile.shop_reopens_at);

  const openCloseModal = () => {
    setReason(profile.shop_closed_message || '');
    setReopenLocal(toDatetimeLocalValue(profile.shop_reopens_at));
    setMinDatetimeLocal(toDatetimeLocalValue(new Date(Date.now() + 5 * 60 * 1000).toISOString()));
    setModalOpen(true);
  };

  const handleReopen = async () => {
    setSaving(true);
    try {
      const res = await storeApi.updateShopStatus(token, { is_shop_open: true });
      await refreshUser();
      toast.success(res.message || 'Your shop is now open and accepting orders.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not reopen shop right now.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmClose = async (e: React.FormEvent) => {
    e.preventDefault();
    let reopenIso: string | null = null;
    if (reopenLocal.trim()) {
      const parsed = new Date(reopenLocal);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        toast.error('Scheduled reopen date & time must be in the future.');
        return;
      }
      reopenIso = parsed.toISOString();
    }

    setSaving(true);
    try {
      const res = await storeApi.updateShopStatus(token, {
        is_shop_open: false,
        shop_closed_message: reason.trim() || null,
        shop_reopens_at: reopenIso,
      });
      await refreshUser();
      setModalOpen(false);
      toast.success(res.message || 'Your shop is now temporarily closed.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not update shop status.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <section
        aria-label="Shop availability"
        className={`bg-surface rounded-3xl ${compact ? 'p-4 sm:p-5' : 'mb-6 p-5 sm:p-6'}`}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                isShopOpen
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
              }`}
            >
              {isShopOpen ? <Store className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    isShopOpen
                      ? 'bg-emerald-500/12 text-emerald-800 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isShopOpen
                        ? 'bg-emerald-600 dark:bg-emerald-400'
                        : 'bg-amber-600 dark:bg-amber-400'
                    }`}
                  />
                  {isShopOpen ? 'Shop Open' : 'Shop Closed'}
                </span>
                {!isShopOpen && reopenLabel && (
                  <span className="text-muted inline-flex items-center gap-1 text-[11px]">
                    <CalendarClock className="h-3.5 w-3.5" />
                    Auto-reopens {reopenLabel}
                  </span>
                )}
              </div>

              <p className="text-muted text-xs leading-relaxed">
                {isShopOpen
                  ? 'Shoppers can browse your catalog and place new orders.'
                  : profile.shop_closed_message
                    ? `Shown to shoppers: “${profile.shop_closed_message}”`
                    : 'Shoppers can still browse your catalog, while new orders are paused. You can continue fulfilling existing orders.'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {isShopOpen ? (
              <button
                type="button"
                disabled={saving}
                onClick={openCloseModal}
                className="bg-background text-foreground hover:bg-foreground hover:text-background inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors disabled:opacity-50"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Close Shop</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={openCloseModal}
                  className="bg-background text-foreground hover:bg-foreground/10 inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-medium transition-colors disabled:opacity-50"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Edit Notice</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleReopen}
                  className="bg-foreground text-background inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Store className="h-3.5 w-3.5" />
                  )}
                  <span>Reopen Shop</span>
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="close-shop-modal-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setModalOpen(false);
          }}
        >
          <div className="bg-background w-full max-w-md rounded-t-3xl p-5 shadow-2xl sm:rounded-3xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3
                  id="close-shop-modal-title"
                  className="text-foreground text-base font-semibold tracking-tight"
                >
                  {isShopOpen ? 'Temporarily close your shop' : 'Update closure notice'}
                </h3>
                <p className="text-muted text-xs leading-relaxed">
                  Your storefront and listings stay visible for browsing, while new orders are
                  paused. Existing orders can still be fulfilled normally.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => setModalOpen(false)}
                className="text-muted hover:bg-surface hover:text-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmClose} className="mt-5 space-y-4">
              <div className="space-y-2">
                <label
                  htmlFor="shop-closed-message"
                  className="text-foreground block text-xs font-medium"
                >
                  Message for shoppers <span className="text-muted font-normal">(optional)</span>
                </label>
                <textarea
                  id="shop-closed-message"
                  name="shop_closed_message"
                  rows={3}
                  maxLength={240}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Restocking popular sizes — back Monday morning!"
                  className="bg-surface text-foreground placeholder:text-muted/70 w-full resize-none rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                />
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_REASONS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setReason(preset)}
                      className="bg-surface text-muted hover:text-foreground rounded-full px-2.5 py-1 text-[11px] transition-colors"
                    >
                      {preset.split('—')[0].trim()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="shop-reopens-at"
                  className="text-foreground block text-xs font-medium"
                >
                  Auto-reopen date &amp; time{' '}
                  <span className="text-muted font-normal">(optional)</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="shop-reopens-at"
                    name="shop_reopens_at"
                    type="datetime-local"
                    min={minDatetimeLocal}
                    value={reopenLocal}
                    onChange={(e) => setReopenLocal(e.target.value)}
                    className="bg-surface text-foreground h-11 flex-1 rounded-2xl px-3.5 text-xs outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                  />
                  {reopenLocal && (
                    <button
                      type="button"
                      onClick={() => setReopenLocal('')}
                      className="bg-surface text-muted hover:text-foreground h-11 rounded-2xl px-3 text-xs font-medium"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <p className="text-muted text-[11px]">
                  Leave blank to stay closed until you tap Reopen Shop.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                  className="bg-surface text-foreground h-10 rounded-xl px-4 text-xs font-medium transition-opacity hover:opacity-85"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="bg-foreground text-background inline-flex h-10 items-center justify-center gap-2 rounded-xl px-5 text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  <span>{isShopOpen ? 'Close Shop' : 'Save Notice'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
