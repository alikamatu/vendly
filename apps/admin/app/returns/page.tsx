'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  RotateCcw,
  Search,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Eye,
  RefreshCw,
  Store,
  ExternalLink,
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
import { dateTime, formatCurrency, shortId } from '@/lib/format';
import { VendlyReturnsService } from '@/services/returns.service';
import type { ReturnRequest, ReturnStatus } from '@/types/operations';
import { useToast } from '@/contexts/ToastContext';
import { useConfirm } from '@/contexts/ConfirmContext';
import { useOperations } from '@/contexts/OperationsContext';

const REASON_LABELS: Record<string, string> = {
  DAMAGED: 'Damaged on Arrival',
  WRONG_ITEM: 'Wrong Item Sent',
  NOT_AS_DESCRIBED: 'Not as Described',
  DEFECTIVE: 'Defective / Not Working',
  OTHER: 'Other',
};

const STATUS_TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'PENDING', label: 'Pending' },
  { key: 'ESCALATED', label: 'Escalated' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'REFUNDED', label: 'Refunded' },
] as const;

export default function ReturnsPage() {
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedReturn, setSelectedReturn] = useState<ReturnRequest | null>(null);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [adminNote, setAdminNote] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const { success, error: toastError } = useToast();
  const { confirm } = useConfirm();
  const { refreshBadges } = useOperations();

  const fetchReturns = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const params: Record<string, unknown> = {};
      if (statusFilter !== 'ALL') {
        params.status = statusFilter;
      }
      const res = await VendlyReturnsService.list(params);
      setReturns(res.data || []);
      if (res.counts) {
        setCounts(res.counts);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load returns and disputes';
      setLoadError(msg);
      setReturns([]);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void fetchReturns();
  }, [fetchReturns]);

  const handleUpdateStatus = async (status: ReturnStatus) => {
    if (!selectedReturn) return;
    if (status === 'REJECTED') {
      const ok = await confirm({
        title: 'Reject Return Claim',
        description:
          'Are you sure you want to reject this dispute claim submitted by the buyer? Escrow hold for this dispute will be lifted.',
        confirmText: 'Reject Claim',
        variant: 'danger',
      });
      if (!ok) return;
    }
    setActionLoading(true);
    try {
      const updated = await VendlyReturnsService.update(selectedReturn.id, {
        status,
        admin_note: adminNote,
      });
      success(`Return request marked as ${status}`);
      setSelectedReturn(updated);
      setDetailModalOpen(false);
      await Promise.all([fetchReturns(), refreshBadges()]);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRefund = async () => {
    if (!selectedReturn) return;
    const ok = await confirm({
      title: 'Issue Dispute Refund',
      description:
        'Are you sure you want to execute a refund to the buyer? This will debit the seller escrow ledger and resolve this dispute.',
      details: `Return ID: ${selectedReturn.id} • Order: ${selectedReturn.order_id}`,
      confirmText: 'Execute Refund',
      variant: 'warning',
      icon: 'alert',
    });
    if (!ok) return;
    setActionLoading(true);
    try {
      await VendlyReturnsService.refund(selectedReturn.id, {
        admin_note: adminNote || 'Dispute resolved in favor of buyer',
      });
      success('Buyer refunded and dispute closed');
      setDetailModalOpen(false);
      await Promise.all([fetchReturns(), refreshBadges()]);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Refund failed');
    } finally {
      setActionLoading(false);
    }
  };

  const filtered = returns.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const description = (r.details || r.description || '').toLowerCase();
    const sellerName = (r.seller?.store_name || '').toLowerCase();
    return (
      r.id?.toLowerCase().includes(q) ||
      r.order_id?.toLowerCase().includes(q) ||
      r.reason?.toLowerCase().includes(q) ||
      description.includes(q) ||
      sellerName.includes(q) ||
      r.user?.full_name?.toLowerCase().includes(q) ||
      r.user?.email?.toLowerCase().includes(q) ||
      r.user?.phone?.toLowerCase().includes(q)
    );
  });

  const evidencePhotos = selectedReturn?.photo_urls || selectedReturn?.images || [];
  const claimDescription = selectedReturn?.details || selectedReturn?.description || '';

  return (
    <AdminShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-foreground text-xl font-bold tracking-tight sm:text-2xl">
              Returns & Dispute Resolution
            </h2>
            <p className="text-muted-foreground mt-0.5 text-xs sm:text-sm">
              Review buyer return claims, merchant defenses, and issue binding resolutions or
              refunds.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchReturns()}
            disabled={loading}
            className="h-9 self-start text-xs sm:self-auto"
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>

        {/* Status filter pills + Search */}
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_TABS.map((tab) => {
              const count = counts[tab.key];
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-foreground text-background border-foreground'
                      : 'bg-card border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof count === 'number' && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                        active
                          ? 'bg-background/20 text-background'
                          : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="text-muted-foreground absolute left-3 top-2.5 h-4 w-4" />
            <Input
              placeholder="Search order, reason, buyer, store..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 pl-9 text-xs"
            />
          </div>
        </div>

        {/* Error banner */}
        {loadError && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-600 dark:text-rose-400">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{loadError}</span>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchReturns()}
              className="h-7 text-xs"
            >
              Retry
            </Button>
          </div>
        )}

        {/* Table */}
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-20">
            <Spinner size="lg" className="text-brand" />
            <p className="text-muted-foreground text-xs">Loading returns & disputes...</p>
          </div>
        ) : filtered.length === 0 ? (
          <TableEmpty
            icon={RotateCcw}
            title="No disputes or returns"
            description={
              statusFilter === 'ALL'
                ? 'All orders are settled with no open return requests.'
                : `No return requests with status ${statusFilter}.`
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Claim / Order</TableHead>
                <TableHead>Buyer</TableHead>
                <TableHead>Store</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {filtered.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <p className="text-foreground font-mono text-xs">#{shortId(r.id, 8)}</p>
                    <p className="text-muted-foreground font-mono text-[11px]">
                      ORD-{r.order_id.slice(-6).toUpperCase()}
                    </p>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      <p className="text-foreground font-medium">{r.user?.full_name || 'Buyer'}</p>
                      {r.is_guest && (
                        <Badge variant="default" className="px-1.5 py-0 text-[10px]">
                          Guest
                        </Badge>
                      )}
                    </div>
                    <p className="text-muted-foreground text-[11px]">
                      {r.user?.email || r.user?.phone || '—'}
                    </p>
                  </TableCell>
                  <TableCell>
                    <div className="text-foreground flex items-center gap-1.5 text-xs">
                      <Store className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
                      <span className="max-w-[140px] truncate">{r.seller?.store_name || '—'}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-foreground text-xs font-medium">
                    {r.order?.total_amount !== undefined
                      ? formatCurrency(r.order.total_amount)
                      : '—'}
                  </TableCell>
                  <TableCell>
                    <p className="text-foreground text-xs font-medium">
                      {REASON_LABELS[r.reason] || r.reason}
                    </p>
                    {(r.details || r.description) && (
                      <p className="text-muted-foreground max-w-[200px] truncate text-[11px]">
                        {r.details || r.description}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        r.status === 'APPROVED' || r.status === 'REFUNDED'
                          ? 'success'
                          : r.status === 'REJECTED' || r.status === 'ESCALATED'
                            ? 'danger'
                            : 'warning'
                      }
                      dot
                    >
                      {r.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-xs">
                    {dateTime(r.created_at)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedReturn(r);
                        setAdminNote(r.admin_note || r.admin_notes || '');
                        setDetailModalOpen(true);
                      }}
                      className="h-7 px-2.5 text-xs"
                    >
                      <Eye className="mr-1 h-3 w-3" />
                      Arbitrate
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {/* Dispute Arbitration Modal */}
        <Modal
          isOpen={detailModalOpen}
          onClose={() => setDetailModalOpen(false)}
          title={`Dispute Claim #${selectedReturn ? shortId(selectedReturn.id, 8) : ''}`}
          description="Arbitrate return request between buyer and merchant."
          maxWidth="lg"
        >
          {selectedReturn && (
            <div className="space-y-4 text-xs">
              {/* Order & Parties Summary */}
              <div className="bg-card border-border grid grid-cols-2 gap-3 rounded-xl border p-3.5">
                <div>
                  <span className="text-muted-foreground text-[11px]">Order</span>
                  <p className="text-foreground font-mono font-semibold">
                    ORD-{selectedReturn.order_id.slice(-6).toUpperCase()}
                  </p>
                  {selectedReturn.order?.total_amount !== undefined && (
                    <p className="text-muted-foreground text-[11px]">
                      {formatCurrency(selectedReturn.order.total_amount)} •{' '}
                      {selectedReturn.order.status}
                    </p>
                  )}
                </div>
                <div>
                  <span className="text-muted-foreground text-[11px]">Status</span>
                  <div className="mt-0.5">
                    <Badge
                      variant={
                        selectedReturn.status === 'APPROVED' || selectedReturn.status === 'REFUNDED'
                          ? 'success'
                          : selectedReturn.status === 'REJECTED' ||
                              selectedReturn.status === 'ESCALATED'
                            ? 'danger'
                            : 'warning'
                      }
                      dot
                    >
                      {selectedReturn.status}
                    </Badge>
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground text-[11px]">Buyer</span>
                  <p className="text-foreground font-medium">
                    {selectedReturn.user?.full_name || 'Buyer'}
                    {selectedReturn.is_guest ? ' (Guest)' : ''}
                  </p>
                  <p className="text-muted-foreground text-[11px]">
                    {selectedReturn.user?.email || selectedReturn.user?.phone || '—'}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground text-[11px]">Merchant</span>
                  <p className="text-foreground font-medium">
                    {selectedReturn.seller?.store_name || '—'}
                  </p>
                </div>
              </div>

              {/* Claim Details & Merchant Defense */}
              <div className="bg-card border-border space-y-2.5 rounded-xl border p-3.5">
                <div>
                  <span className="text-muted-foreground text-[11px]">Buyer Claim:</span>
                  <p className="text-foreground mt-0.5 font-semibold">
                    {REASON_LABELS[selectedReturn.reason] || selectedReturn.reason}
                  </p>
                  {claimDescription && (
                    <p className="text-muted-foreground mt-1 whitespace-pre-line text-[11px] leading-relaxed">
                      {claimDescription}
                    </p>
                  )}
                </div>

                {evidencePhotos.length > 0 && (
                  <div className="border-border border-t pt-2.5">
                    <span className="text-muted-foreground text-[11px]">
                      Photo Evidence ({evidencePhotos.length})
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      {evidencePhotos.map((url, idx) => (
                        <a
                          key={url}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="border-border group relative block h-16 w-16 overflow-hidden rounded-lg border"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={url}
                            alt={`Evidence ${idx + 1}`}
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                            <ExternalLink className="h-3.5 w-3.5 text-white" />
                          </span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {selectedReturn.seller_response && (
                  <div className="border-border border-t pt-2.5">
                    <span className="text-muted-foreground text-[11px]">Merchant Defense:</span>
                    <p className="text-foreground mt-0.5 whitespace-pre-line">
                      {selectedReturn.seller_response}
                    </p>
                  </div>
                )}

                {selectedReturn.status === 'REFUNDED' && (
                  <div className="border-border border-t pt-2.5">
                    <span className="text-muted-foreground text-[11px]">Refund Details:</span>
                    <p className="mt-0.5 font-medium text-emerald-600 dark:text-emerald-400">
                      {selectedReturn.refund_amount
                        ? formatCurrency(selectedReturn.refund_amount)
                        : 'Full order amount'}{' '}
                      {selectedReturn.refund_ref ? `• Ref: ${selectedReturn.refund_ref}` : ''}
                      {selectedReturn.refunded_at
                        ? ` • ${dateTime(selectedReturn.refunded_at)}`
                        : ''}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-foreground text-xs font-medium">Admin Finding / Note</label>
                <Input
                  placeholder="e.g. Buyer provided photo proof of damaged goods"
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  className="text-xs"
                />
              </div>

              {/* Action Buttons */}
              <div className="border-border flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionLoading || selectedReturn.status === 'REFUNDED'}
                    onClick={() => handleUpdateStatus('APPROVED')}
                    className="h-8 border-emerald-500/30 text-xs text-emerald-500 hover:bg-emerald-500/10"
                  >
                    <CheckCircle2 className="mr-1 h-3 w-3" />
                    Approve Return
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionLoading || selectedReturn.status === 'REFUNDED'}
                    onClick={() => handleUpdateStatus('REJECTED')}
                    className="h-8 border-rose-500/30 text-xs text-rose-500 hover:bg-rose-500/10"
                  >
                    <XCircle className="mr-1 h-3 w-3" />
                    Reject Claim
                  </Button>
                </div>

                <Button
                  size="sm"
                  disabled={actionLoading || selectedReturn.status === 'REFUNDED'}
                  onClick={handleRefund}
                  className="h-8 bg-rose-600 text-xs text-white hover:bg-rose-700"
                >
                  {selectedReturn.status === 'REFUNDED'
                    ? 'Already Refunded'
                    : 'Direct Refund to Buyer'}
                </Button>
              </div>
            </div>
          )}
        </Modal>
      </div>
    </AdminShell>
  );
}
