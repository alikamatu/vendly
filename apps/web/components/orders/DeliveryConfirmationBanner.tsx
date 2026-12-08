'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { CheckCircle2, Clock, PackageCheck, X } from 'lucide-react';
import { useAuth } from '@/lib/contexts/auth-context';
import { orderApi } from '@/lib/api/order';
import Button from '@/components/ui/Button';
import { toast } from 'sonner';

interface DeliverableOrder {
  id: string;
  status: string;
  total_amount: string | number;
  updated_at?: string;
  items?: Array<{ product?: { title?: string; seller?: { store_name?: string } } }>;
  return_request?: { status?: string } | null;
  escrow_info?: {
    awaiting_buyer_confirmation?: boolean;
    auto_release_at?: string | null;
    is_dispute_paused?: boolean;
  };
}

const DISMISS_KEY = 'verndly_delivery_prompt_dismissed_v1';

function formatRemaining(iso?: string | null): string {
  if (!iso) return 'within 3 days';
  const diff = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(diff)) return 'within 3 days';
  if (diff <= 0) return 'soon';
  const totalHours = Math.floor(diff / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return `in ${days}d ${hours}h`;
  const mins = Math.max(1, Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60)));
  return hours > 0 ? `in ${hours}h ${mins}m` : `in ${mins}m`;
}

export default function DeliveryConfirmationBanner() {
  const { token, isAuthenticated } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const [pendingOrders, setPendingOrders] = useState<DeliverableOrder[]>([]);
  const [dismissed, setDismissed] = useState(true);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const shouldHideOnRoute =
    !pathname ||
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/orders/') ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/auth');

  const fetchPending = useCallback(async () => {
    if (!token || !isAuthenticated) {
      setPendingOrders([]);
      return;
    }
    try {
      const list = (await orderApi.getBuyerOrders(token)) as DeliverableOrder[];
      if (!Array.isArray(list)) return;
      const awaiting = list.filter((o) => {
        if (o.escrow_info?.awaiting_buyer_confirmation !== undefined) {
          return o.escrow_info.awaiting_buyer_confirmation;
        }
        const openReturn =
          o.return_request && o.return_request.status?.toUpperCase() !== 'REJECTED';
        return o.status?.toUpperCase() === 'DELIVERED' && !openReturn;
      });
      setPendingOrders(awaiting);
    } catch {
      // Best-effort prompt; ignore transient fetch errors
    }
  }, [token, isAuthenticated]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      setDismissed(sessionStorage.getItem(DISMISS_KEY) === '1');
    } catch {
      setDismissed(false);
    }
  }, []);

  useEffect(() => {
    if (dismissed || shouldHideOnRoute || !isAuthenticated || !token) return;
    void fetchPending();
  }, [dismissed, shouldHideOnRoute, isAuthenticated, token, fetchPending]);

  if (dismissed || shouldHideOnRoute || pendingOrders.length === 0) {
    return null;
  }

  const order = pendingOrders[0];
  const orderNumber = `ORD-${order.id.slice(-6).toUpperCase()}`;
  const storeName = order.items?.[0]?.product?.seller?.store_name;
  const remaining = formatRemaining(order.escrow_info?.auto_release_at);

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore
    }
  };

  const handleQuickConfirm = async () => {
    if (!token || confirmingId) return;
    setConfirmingId(order.id);
    try {
      await orderApi.confirmDelivery(token, order.id);
      toast.success('Item receipt confirmed — seller payout released!');
      setPendingOrders((prev) => prev.filter((o) => o.id !== order.id));
      router.push(`/orders/${order.id}?confirmed=1`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not confirm delivery');
    } finally {
      setConfirmingId(null);
    }
  };

  return (
    <div className="bg-surface/95 border-border/40 text-foreground fixed inset-x-3 bottom-4 z-40 mx-auto max-w-2xl rounded-2xl border p-4 backdrop-blur-md sm:inset-x-6">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <PackageCheck className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-foreground text-xs font-semibold">
                Did you receive {orderNumber}
                {storeName ? ` from ${storeName}` : ''}?
                {pendingOrders.length > 1 ? ` (+${pendingOrders.length - 1} more)` : ''}
              </p>
              <p className="text-muted-foreground mt-0.5 flex items-center gap-1 text-[11px]">
                <Clock className="h-3 w-3 shrink-0" />
                Confirm receipt to fasten payment to the seller, or report an issue — auto-releases{' '}
                <span className="text-foreground font-medium">{remaining}</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Dismiss delivery prompt"
              className="text-muted-foreground hover:text-foreground rounded-lg p-1 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              isLoading={confirmingId === order.id}
              loadingText="Confirming..."
              onClick={handleQuickConfirm}
              className="text-xs"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Confirm Received
            </Button>
            <Link href={`/orders/${order.id}?report=1`}>
              <Button type="button" variant="secondary" size="sm" className="text-xs">
                Report Issue
              </Button>
            </Link>
            <Link
              href={`/orders/${order.id}`}
              className="text-muted-foreground hover:text-foreground ml-auto text-[11px] font-medium underline underline-offset-2"
            >
              View order
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
