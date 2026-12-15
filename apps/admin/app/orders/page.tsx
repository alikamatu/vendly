'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ShoppingBag,
  Search,
  Eye,
  RotateCcw,
  CheckCircle2,
  Truck,
  ShieldCheck,
  ShieldAlert,
  TimerReset,
  Unlock,
  MessageSquare,
} from 'lucide-react';
import { AdminShell } from '@/components/layout/AdminShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Modal } from '@/components/ui/modal';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from '@/components/ui/table';
import { formatCurrency, dateTime, shortId } from '@/lib/format';
import { ORDER_STATUSES, type OrderStatus, type VendlyOrder } from '@/types/operations';
import { ORDER_STATUS_COLORS } from '@/lib/constants';
import { useVendlyOrders } from '@/hooks/use-orders';
import { useToast } from '@/contexts/ToastContext';
import { useConfirm } from '@/contexts/ConfirmContext';

function formatCountdownShort(iso: string | null | undefined): string {
  if (!iso) return '';
  const diffMs = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(diffMs)) return '';
  if (diffMs <= 0) return 'Due now';
  const totalHours = Math.floor(diffMs / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return `${days}d ${hours}h left`;
  const mins = Math.max(1, Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60)));
  return hours > 0 ? `${hours}h ${mins}m left` : `${mins}m left`;
}

export default function OrdersPage() {
  const { orders, summary, loading, updateStatus, refundOrder, releaseEscrow, extendHold } =
    useVendlyOrders();
  const { success, error: toastError } = useToast();
  const { confirm } = useConfirm();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedOrder, setSelectedOrder] = useState<VendlyOrder | null>(null);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [refundReason, setRefundReason] = useState('');

  // Filter orders client-side for rapid response
  const filteredOrders = orders.filter((order) => {
    const matchesStatus =
      statusFilter === 'ALL' ||
      (statusFilter === 'AWAITING_CONFIRMATION'
        ? order.escrow_tracking?.state === 'AWAITING_CONFIRMATION'
        : statusFilter === 'DISPUTE_HOLD'
          ? order.escrow_tracking?.state === 'DISPUTE_HOLD'
          : order.status === statusFilter);
    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      order.id.toLowerCase().includes(q) ||
      (order.customer_name && order.customer_name.toLowerCase().includes(q)) ||
      (order.buyer?.full_name && order.buyer.full_name.toLowerCase().includes(q)) ||
      (order.buyer?.email && order.buyer.email.toLowerCase().includes(q));
    return matchesStatus && matchesSearch;
  });

  const handleStatusChange = async (orderId: string, newStatus: OrderStatus) => {
    if (newStatus === 'CANCELLED') {
      const ok = await confirm({
        title: 'Cancel Order',
        description:
          'Are you sure you want to cancel this order? This will mark the order as void.',
        details: `Order ID: ${orderId}`,
        confirmText: 'Cancel Order',
        variant: 'danger',
      });
      if (!ok) return;
    }
    setActionLoading(true);
    try {
      await updateStatus(orderId, newStatus);
      success(`Order updated to ${newStatus}`);
      if (selectedOrder?.id === orderId) {
        setSelectedOrder((prev) => (prev ? { ...prev, status: newStatus } : null));
      }
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Status update failed');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRefund = async () => {
    if (!selectedOrder) return;
    setActionLoading(true);
    try {
      await refundOrder(selectedOrder.id, {
        amount: Number(selectedOrder.total_amount),
        reason: refundReason || 'Administrative refund initiated from dashboard',
      });
      success('Refund issued successfully');
      setRefundModalOpen(false);
      setRefundReason('');
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Refund failed');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReleaseEscrow = async (order: VendlyOrder) => {
    const ok = await confirm({
      title: 'Release Escrow Now',
      description:
        'Immediately release Paystack escrow funds to the seller and mark this order COMPLETED?',
      details: `Order #${shortId(order.id, 8)} • ${formatCurrency(order.total_amount)}`,
      confirmText: 'Release Escrow',
    });
    if (!ok) return;
    setActionLoading(true);
    try {
      await releaseEscrow(order.id, 'Admin manually released escrow from Orders dashboard');
      success('Escrow released to seller and order marked COMPLETED');
      setDetailModalOpen(false);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Failed to release escrow');
    } finally {
      setActionLoading(false);
    }
  };

  const handleExtendHold = async (order: VendlyOrder) => {
    const ok = await confirm({
      title: 'Extend Escrow Hold (+3 Days)',
      description:
        'Extend the buyer inspection window by 3 additional days before automatic payout release?',
      details: `Order #${shortId(order.id, 8)} • Current release: ${
        order.escrow_tracking?.auto_release_at
          ? dateTime(order.escrow_tracking.auto_release_at)
          : 'Not scheduled'
      }`,
      confirmText: 'Extend +3 Days',
    });
    if (!ok) return;
    setActionLoading(true);
    try {
      const res = await extendHold(order.id, 3, 'Admin extended buyer inspection window (+3d)');
      success(`Hold extended until ${dateTime(res.escrow_hold_until)}`);
      setSelectedOrder((prev) =>
        prev && prev.id === order.id
          ? {
              ...prev,
              escrow_hold_until: res.escrow_hold_until,
              escrow_tracking: prev.escrow_tracking
                ? { ...prev.escrow_tracking, auto_release_at: res.escrow_hold_until }
                : prev.escrow_tracking,
            }
          : prev,
      );
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Failed to extend hold');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <AdminShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-foreground text-xl font-bold tracking-tight sm:text-2xl">
              Orders & Escrow Operations
            </h2>
            <p className="text-muted-foreground mt-0.5 text-xs sm:text-sm">
              Monitor customer orders, escrow releases, delivery milestones, and refunds.
            </p>
          </div>
        </div>

        {/* Stats Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="bg-card border-border rounded-xl border p-4">
            <p className="text-muted-foreground text-xs">Total Orders</p>
            <p className="text-foreground mt-1 text-lg font-bold">
              {summary?.totalOrders ?? orders.length}
            </p>
          </div>
          <div className="bg-card border-border rounded-xl border p-4">
            <p className="text-muted-foreground text-xs">Settled Revenue</p>
            <p className="mt-1 text-lg font-bold text-emerald-500">
              {formatCurrency(summary?.totalRevenue ?? 0)}
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setStatusFilter((prev) =>
                prev === 'AWAITING_CONFIRMATION' ? 'ALL' : 'AWAITING_CONFIRMATION',
              )
            }
            className="bg-card border-border rounded-xl border p-4 text-left transition-colors hover:border-amber-500/50"
          >
            <p className="text-muted-foreground text-xs">Awaiting Confirmation</p>
            <p className="mt-1 text-lg font-bold text-amber-500">
              {summary?.awaitingConfirmationCount ?? 0}
            </p>
            <p className="text-muted-foreground mt-0.5 text-[11px]">
              {formatCurrency(summary?.awaitingConfirmationAmount ?? 0)} in 3d escrow
            </p>
          </button>
          <button
            type="button"
            onClick={() =>
              setStatusFilter((prev) => (prev === 'DISPUTE_HOLD' ? 'ALL' : 'DISPUTE_HOLD'))
            }
            className="bg-card border-border rounded-xl border p-4 text-left transition-colors hover:border-rose-500/50"
          >
            <p className="text-muted-foreground text-xs">Dispute Hold</p>
            <p className="mt-1 text-lg font-bold text-rose-500">{summary?.disputeHoldCount ?? 0}</p>
            <p className="text-muted-foreground mt-0.5 text-[11px]">Auto-release paused</p>
          </button>
          <div className="bg-card border-border col-span-2 rounded-xl border p-4 sm:col-span-1">
            <p className="text-muted-foreground text-xs">Delivered / Complete</p>
            <p className="mt-1 text-lg font-bold text-blue-500">
              {(summary?.byStatus?.DELIVERED ?? 0) + (summary?.byStatus?.COMPLETED ?? 0)}
            </p>
          </div>
        </div>

        {/* Search & Filter Bar */}
        <div className="flex flex-col items-center gap-3 sm:flex-row">
          <div className="relative w-full sm:w-72">
            <Search className="text-muted-foreground absolute left-3 top-2.5 h-4 w-4" />
            <Input
              placeholder="Search order ID, buyer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 pl-9 text-xs"
            />
          </div>

          <div className="flex w-full items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            <Button
              size="sm"
              variant={statusFilter === 'ALL' ? 'primary' : 'outline'}
              onClick={() => setStatusFilter('ALL')}
              className="h-8 whitespace-nowrap px-3 text-xs"
            >
              All
            </Button>
            <Button
              size="sm"
              variant={statusFilter === 'AWAITING_CONFIRMATION' ? 'primary' : 'outline'}
              onClick={() => setStatusFilter('AWAITING_CONFIRMATION')}
              className="h-8 whitespace-nowrap px-2.5 text-xs"
            >
              Awaiting Confirmation
            </Button>
            <Button
              size="sm"
              variant={statusFilter === 'DISPUTE_HOLD' ? 'primary' : 'outline'}
              onClick={() => setStatusFilter('DISPUTE_HOLD')}
              className="h-8 whitespace-nowrap px-2.5 text-xs"
            >
              Dispute Hold
            </Button>
            {ORDER_STATUSES.map((status) => (
              <Button
                key={status}
                size="sm"
                variant={statusFilter === status ? 'primary' : 'outline'}
                onClick={() => setStatusFilter(status)}
                className="h-8 whitespace-nowrap px-2.5 text-xs"
              >
                {status}
              </Button>
            ))}
          </div>
        </div>

        {/* Table */}
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-20">
            <Spinner size="lg" className="text-brand" />
            <p className="text-muted-foreground text-xs">Loading orders...</p>
          </div>
        ) : filteredOrders.length === 0 ? (
          <TableEmpty
            icon={ShoppingBag}
            title="No orders found"
            description="No orders match your filter criteria."
          />
        ) : (
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Order ID</TableHead>
                <TableHead>Buyer / Customer</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Delivery Method</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {filteredOrders.map((order) => {
                const style = ORDER_STATUS_COLORS[order.status] || {
                  bg: 'bg-muted',
                  text: 'text-muted-foreground',
                  border: 'border-border',
                };

                const handleReleaseEscrow = async (order: VendlyOrder) => {
                  const ok = await confirm({
                    title: 'Release Escrow Now',
                    description:
                      'Immediately release Paystack escrow funds to the seller and mark this order COMPLETED?',
                    details: `Order #${shortId(order.id, 8)} • ${formatCurrency(order.total_amount)}`,
                    confirmText: 'Release Escrow',
                  });
                  if (!ok) return;
                  setActionLoading(true);
                  try {
                    await releaseEscrow(
                      order.id,
                      'Admin manually released escrow from Orders dashboard',
                    );
                    success('Escrow released to seller and order marked COMPLETED');
                    setDetailModalOpen(false);
                  } catch (err) {
                    toastError(err instanceof Error ? err.message : 'Failed to release escrow');
                  } finally {
                    setActionLoading(false);
                  }
                };

                const handleExtendHold = async (order: VendlyOrder) => {
                  const ok = await confirm({
                    title: 'Extend Escrow Hold (+3 Days)',
                    description:
                      'Extend the buyer inspection window by 3 additional days before automatic payout release?',
                    details: `Order #${shortId(order.id, 8)} • Current release: ${
                      order.escrow_tracking?.auto_release_at
                        ? dateTime(order.escrow_tracking.auto_release_at)
                        : 'Not scheduled'
                    }`,
                    confirmText: 'Extend +3 Days',
                  });
                  if (!ok) return;
                  setActionLoading(true);
                  try {
                    const res = await extendHold(
                      order.id,
                      3,
                      'Admin extended buyer inspection window (+3d)',
                    );
                    success(`Hold extended until ${dateTime(res.escrow_hold_until)}`);
                    setSelectedOrder((prev) =>
                      prev && prev.id === order.id
                        ? {
                            ...prev,
                            escrow_hold_until: res.escrow_hold_until,
                            escrow_tracking: prev.escrow_tracking
                              ? { ...prev.escrow_tracking, auto_release_at: res.escrow_hold_until }
                              : prev.escrow_tracking,
                          }
                        : prev,
                    );
                  } catch (err) {
                    toastError(err instanceof Error ? err.message : 'Failed to extend hold');
                  } finally {
                    setActionLoading(false);
                  }
                };

                return (
                  <TableRow key={order.id}>
                    <TableCell className="text-foreground font-mono font-medium">
                      #{shortId(order.id, 8)}
                    </TableCell>
                    <TableCell>
                      {order.buyer?.id || order.buyer_id ? (
                        <Link
                          href={`/users/${order.buyer?.id || order.buyer_id}`}
                          className="group block"
                        >
                          <p className="text-foreground group-hover:text-brand font-medium transition-colors">
                            {order.customer_name || order.buyer?.full_name || 'Customer'}
                          </p>
                          <p className="text-muted-foreground text-[11px]">
                            {order.buyer?.email || order.customer_phone || '—'}
                          </p>
                        </Link>
                      ) : (
                        <>
                          <p className="text-foreground font-medium">
                            {order.customer_name || order.buyer?.full_name || 'Customer'}
                          </p>
                          <p className="text-muted-foreground text-[11px]">
                            {order.buyer?.email || order.customer_phone || '—'}
                          </p>
                        </>
                      )}
                    </TableCell>
                    <TableCell className="text-foreground font-semibold">
                      {formatCurrency(order.total_amount)}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${style.bg} ${style.text} ${style.border}`}
                        >
                          {order.status}
                        </span>
                        {order.escrow_tracking?.state === 'AWAITING_CONFIRMATION' && (
                          <Badge variant="warning">
                            Awaiting Buyer
                            {order.escrow_tracking.auto_release_at
                              ? ` (${formatCountdownShort(order.escrow_tracking.auto_release_at)})`
                              : ''}
                          </Badge>
                        )}
                        {order.escrow_tracking?.state === 'BUYER_CONFIRMED' && (
                          <Badge variant="success">Buyer Confirmed</Badge>
                        )}
                        {order.escrow_tracking?.state === 'AUTO_RELEASED' && (
                          <Badge variant="info">Auto-Released (3d)</Badge>
                        )}
                        {order.escrow_tracking?.state === 'ADMIN_RELEASED' && (
                          <Badge variant="success">Admin Released</Badge>
                        )}
                        {order.escrow_tracking?.state === 'DISPUTE_HOLD' && (
                          <Badge variant="danger">Dispute Hold</Badge>
                        )}
                        {order.escrow_tracking?.state === 'DIRECT_PAY' && (
                          <Badge variant="warning">Direct Pay (No Escrow)</Badge>
                        )}
                        {!order.escrow_tracking && order.transaction?.payout && (
                          <Badge variant="success">Escrow paid</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {order.delivery_method || 'Standard'}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {dateTime(order.created_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSelectedOrder(order);
                          setDetailModalOpen(true);
                        }}
                        className="h-7 px-2.5 text-xs"
                      >
                        <Eye className="mr-1 h-3 w-3" />
                        Inspect
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}

        {/* Order Detail Modal */}
        <Modal
          isOpen={detailModalOpen}
          onClose={() => setDetailModalOpen(false)}
          title={`Order #${selectedOrder ? shortId(selectedOrder.id, 8) : ''}`}
          description="Detailed order inspection, delivery info, and status management."
          maxWidth="2xl"
        >
          {selectedOrder && (
            <div className="space-y-6 text-xs">
              {/* Top Overview */}
              <div className="bg-muted/40 border-border grid grid-cols-2 gap-3 rounded-xl border p-3.5 sm:grid-cols-3">
                <div>
                  <span className="text-muted-foreground text-[11px]">Status</span>
                  <p className="text-foreground mt-0.5 font-semibold">{selectedOrder.status}</p>
                  {selectedOrder.transaction?.payout && (
                    <Badge variant="success" className="mt-1">
                      Escrow paid
                    </Badge>
                  )}
                </div>
                <div>
                  <span className="text-muted-foreground text-[11px]">Total Paid</span>
                  <p className="mt-0.5 font-semibold text-emerald-500">
                    {formatCurrency(selectedOrder.total_amount)}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground text-[11px]">Placed On</span>
                  <p className="text-foreground mt-0.5 font-semibold">
                    {dateTime(selectedOrder.created_at)}
                  </p>
                </div>
              </div>

              {/* Delivery Confirmation & 3-Day Escrow Panel */}
              {selectedOrder.escrow_tracking && (
                <div className="space-y-2">
                  <h4 className="text-muted-foreground flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                    Delivery Confirmation &amp; 3-Day Escrow
                  </h4>
                  <div className="bg-card border-border space-y-2.5 rounded-xl border p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-muted-foreground">Confirmation State:</span>
                      <div className="flex items-center gap-2">
                        {selectedOrder.escrow_tracking.state === 'AWAITING_CONFIRMATION' && (
                          <Badge variant="warning">
                            Awaiting Buyer Confirmation (
                            {formatCountdownShort(selectedOrder.escrow_tracking.auto_release_at)})
                          </Badge>
                        )}
                        {selectedOrder.escrow_tracking.state === 'BUYER_CONFIRMED' && (
                          <Badge variant="success">Confirmed by Buyer</Badge>
                        )}
                        {selectedOrder.escrow_tracking.state === 'AUTO_RELEASED' && (
                          <Badge variant="info">Auto-Released after 3 Days</Badge>
                        )}
                        {selectedOrder.escrow_tracking.state === 'ADMIN_RELEASED' && (
                          <Badge variant="success">Released by Admin</Badge>
                        )}
                        {selectedOrder.escrow_tracking.state === 'DISPUTE_HOLD' && (
                          <Badge variant="danger">
                            Paused — Open Dispute ({selectedOrder.escrow_tracking.dispute_status})
                          </Badge>
                        )}
                        {selectedOrder.escrow_tracking.state === 'HELD' && (
                          <Badge variant="default">Held in Escrow (Pre-Delivery)</Badge>
                        )}
                        {selectedOrder.escrow_tracking.state === 'DIRECT_PAY' && (
                          <Badge variant="warning">
                            Direct Pay (No Escrow — Released Immediately)
                          </Badge>
                        )}
                        {selectedOrder.escrow_tracking.state === 'NONE' && (
                          <Badge variant="default">Non-Escrow / Standard</Badge>
                        )}
                      </div>
                    </div>

                    <div className="border-border grid grid-cols-1 gap-2 border-t pt-2.5 sm:grid-cols-2">
                      <p className="text-foreground">
                        <strong className="text-muted-foreground">Escrow Protection Fee:</strong>{' '}
                        {selectedOrder.escrow_tracking.escrow_enabled === false
                          ? 'Opted out (GH₵ 0.00)'
                          : selectedOrder.escrow_tracking.escrow_fee
                            ? formatCurrency(selectedOrder.escrow_tracking.escrow_fee)
                            : 'GH₵ 0.00'}
                      </p>
                      <p className="text-foreground">
                        <strong className="text-muted-foreground">Marked Delivered:</strong>{' '}
                        {selectedOrder.escrow_tracking.delivered_at
                          ? dateTime(selectedOrder.escrow_tracking.delivered_at)
                          : 'Not yet delivered'}
                      </p>
                      <p className="text-foreground">
                        <strong className="text-muted-foreground">Auto-Release At:</strong>{' '}
                        {selectedOrder.escrow_tracking.auto_release_at
                          ? dateTime(selectedOrder.escrow_tracking.auto_release_at)
                          : selectedOrder.escrow_tracking.state === 'DISPUTE_HOLD'
                            ? 'Paused by dispute'
                            : '—'}
                      </p>
                      <p className="text-foreground">
                        <strong className="text-muted-foreground">Buyer Confirmed:</strong>{' '}
                        {selectedOrder.escrow_tracking.buyer_confirmed_at
                          ? dateTime(selectedOrder.escrow_tracking.buyer_confirmed_at)
                          : '—'}
                      </p>
                      <p className="text-foreground flex items-center gap-1">
                        <MessageSquare className="text-muted-foreground h-3 w-3 shrink-0" />
                        <strong className="text-muted-foreground">Buyer SMS:</strong>{' '}
                        {selectedOrder.escrow_tracking.delivery_sms_sent_at
                          ? `Sent ${dateTime(selectedOrder.escrow_tracking.delivery_sms_sent_at)}`
                          : 'Not sent'}
                        {selectedOrder.escrow_tracking.release_reminder_sent_at
                          ? ' · Day-2 reminder sent'
                          : ''}
                      </p>
                    </div>

                    {selectedOrder.escrow_tracking.state === 'DISPUTE_HOLD' && (
                      <div className="flex items-center justify-between rounded-lg bg-rose-500/10 px-3 py-2 text-rose-600 dark:text-rose-400">
                        <span className="flex items-center gap-1.5 font-medium">
                          <ShieldAlert className="h-3.5 w-3.5" />
                          Auto-release is frozen until this dispute is resolved.
                        </span>
                        <Link
                          href="/returns"
                          className="font-semibold underline underline-offset-2"
                        >
                          View Returns
                        </Link>
                      </div>
                    )}

                    {/* Manual Escrow Override Controls */}
                    {!selectedOrder.escrow_tracking.escrow_released &&
                      !['CANCELLED', 'REFUNDED', 'PENDING'].includes(
                        selectedOrder.status.toUpperCase(),
                      ) && (
                        <div className="border-border flex flex-wrap items-center gap-2 border-t pt-2.5">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={actionLoading}
                            onClick={() => handleReleaseEscrow(selectedOrder)}
                            className="h-7 border-emerald-500/40 text-xs text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
                          >
                            <Unlock className="mr-1 h-3 w-3" />
                            Release Escrow Now
                          </Button>
                          {selectedOrder.status.toUpperCase() === 'DELIVERED' && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={actionLoading}
                              onClick={() => handleExtendHold(selectedOrder)}
                              className="h-7 border-amber-500/40 text-xs text-amber-600 hover:bg-amber-500/10 dark:text-amber-400"
                            >
                              <TimerReset className="mr-1 h-3 w-3" />
                              Extend Hold (+3d)
                            </Button>
                          )}
                        </div>
                      )}
                  </div>
                </div>
              )}

              {/* Customer & Delivery */}
              <div className="space-y-2">
                <h4 className="text-foreground text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                  Customer & Fulfillment
                </h4>
                <div className="bg-card border-border space-y-1.5 rounded-xl border p-3.5">
                  <p className="text-foreground">
                    <strong className="text-muted-foreground">Name:</strong>{' '}
                    {selectedOrder.buyer?.id || selectedOrder.buyer_id ? (
                      <Link
                        href={`/users/${selectedOrder.buyer?.id || selectedOrder.buyer_id}`}
                        className="text-brand font-medium hover:underline"
                      >
                        {selectedOrder.customer_name || selectedOrder.buyer?.full_name || '—'}
                      </Link>
                    ) : (
                      selectedOrder.customer_name || selectedOrder.buyer?.full_name || '—'
                    )}
                  </p>
                  <p className="text-foreground">
                    <strong className="text-muted-foreground">Email:</strong>{' '}
                    {selectedOrder.buyer?.email || '—'}
                  </p>
                  <p className="text-foreground">
                    <strong className="text-muted-foreground">Phone:</strong>{' '}
                    {selectedOrder.customer_phone || '—'}
                  </p>
                  <p className="text-foreground">
                    <strong className="text-muted-foreground">Location:</strong>{' '}
                    {selectedOrder.delivery_location || 'Not specified'}
                  </p>
                  {selectedOrder.delivery_notes && (
                    <p className="text-foreground">
                      <strong className="text-muted-foreground">Notes:</strong>{' '}
                      {selectedOrder.delivery_notes}
                    </p>
                  )}
                </div>
              </div>

              {/* Items List */}
              {selectedOrder.items && selectedOrder.items.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-foreground text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                    Items ({selectedOrder.items.length})
                  </h4>
                  <div className="divide-border border-border bg-card divide-y overflow-hidden rounded-xl border">
                    {selectedOrder.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 p-3 text-xs"
                      >
                        <div>
                          <p className="text-foreground font-medium">
                            {item.product?.title || 'Product'}
                          </p>
                          <p className="text-muted-foreground text-[11px]">
                            Qty: {item.quantity} • Unit Price: {formatCurrency(item.price)}
                          </p>
                        </div>
                        <span className="text-foreground font-semibold">
                          {formatCurrency(Number(item.price) * item.quantity)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Status Update Actions */}
              <div className="border-border flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-muted-foreground mr-1 text-[11px]">Update to:</span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionLoading || selectedOrder.status === 'PROCESSING'}
                    onClick={() => handleStatusChange(selectedOrder.id, 'PROCESSING')}
                    className="h-7 text-xs"
                  >
                    Processing
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionLoading || selectedOrder.status === 'SHIPPED'}
                    onClick={() => handleStatusChange(selectedOrder.id, 'SHIPPED')}
                    className="h-7 text-xs"
                  >
                    <Truck className="mr-1 h-3 w-3" />
                    Shipped
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionLoading || selectedOrder.status === 'DELIVERED'}
                    onClick={() => handleStatusChange(selectedOrder.id, 'DELIVERED')}
                    className="h-7 text-xs text-emerald-500"
                  >
                    <CheckCircle2 className="mr-1 h-3 w-3" />
                    Delivered
                  </Button>
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setRefundModalOpen(true)}
                  className="h-7 border-rose-500/30 text-xs text-rose-500 hover:bg-rose-500/10"
                >
                  <RotateCcw className="mr-1 h-3 w-3" />
                  Refund Order
                </Button>
              </div>
            </div>
          )}
        </Modal>

        {/* Refund Confirmation Modal */}
        <Modal
          isOpen={refundModalOpen}
          onClose={() => setRefundModalOpen(false)}
          title="Issue Administrative Refund"
          description="This will execute a refund on Paystack and mark the order as REFUNDED."
          maxWidth="md"
        >
          {selectedOrder && (
            <div className="space-y-4 text-xs">
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-3 text-rose-600 dark:text-rose-400">
                Are you sure you want to refund{' '}
                <strong>{formatCurrency(selectedOrder.total_amount)}</strong> for Order #
                {shortId(selectedOrder.id, 8)}?
              </div>
              <div className="space-y-1.5">
                <label className="text-foreground text-xs font-medium">Refund Reason</label>
                <Input
                  placeholder="e.g. Customer return approved / damaged item"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  className="text-xs"
                />
              </div>
              <div className="border-border flex justify-end gap-2 border-t pt-3">
                <Button variant="outline" size="sm" onClick={() => setRefundModalOpen(false)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={actionLoading}
                  onClick={handleRefund}
                  className="bg-rose-600 text-white hover:bg-rose-700"
                >
                  {actionLoading ? 'Processing...' : 'Confirm Refund'}
                </Button>
              </div>
            </div>
          )}
        </Modal>
      </div>
    </AdminShell>
  );
}
