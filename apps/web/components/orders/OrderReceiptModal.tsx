'use client';

import React, { useRef } from 'react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Download, Printer, CheckCircle2, ShieldCheck } from 'lucide-react';

export interface OrderReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: any;
}

export default function OrderReceiptModal({ isOpen, onClose, order }: OrderReceiptModalProps) {
  const receiptRef = useRef<HTMLDivElement>(null);

  if (!order) return null;

  const orderNumber = `ORD-${order.id?.slice(-6)?.toUpperCase() || 'RECEIPT'}`;
  const storeName =
    order.items?.[0]?.product?.seller?.store_name || order.seller?.store_name || 'Verndly Store';
  const createdDate = order.created_at ? new Date(order.created_at) : new Date();

  const handlePrint = () => {
    if (typeof window === 'undefined') return;
    window.print();
  };

  const handleDownloadPdf = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  const isPaid =
    order.status === 'PAID' ||
    order.payment_info?.status === 'SUCCESS' ||
    order.payment_info?.status === 'CASH_COLLECTED' ||
    order.transaction?.status === 'SUCCESS' ||
    order.transaction?.status === 'CASH_COLLECTED';

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Official Payment Receipt" className="max-w-xl">
      <div className="space-y-4 pt-1">
        <div
          ref={receiptRef}
          id="official-order-receipt"
          className="bg-surface/80 text-foreground space-y-6 rounded-2xl border-0 p-6 shadow-none print:border-none print:bg-white print:p-8 print:text-black"
        >
          <div className="border-border/30 flex items-start justify-between border-b pb-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-bold uppercase tracking-tight">Verndly</span>
                <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-600">
                  Verified Payment
                </span>
              </div>
              <p className="text-muted-foreground mt-0.5 text-xs">
                Official Marketplace Invoice & Receipt
              </p>
            </div>
            <div className="text-right">
              <span className="block font-mono text-xs font-medium">#{orderNumber}</span>
              <span className="text-muted-foreground block text-[11px]">
                {createdDate.toLocaleDateString(undefined, {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                })}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <span className="text-muted-foreground mb-1 block text-[10px] font-semibold uppercase tracking-wider">
                Merchant / Store
              </span>
              <p className="text-foreground font-semibold">{storeName}</p>
              <p className="text-muted-foreground text-[11px]">Verified Verndly Merchant</p>
            </div>
            <div>
              <span className="text-muted-foreground mb-1 block text-[10px] font-semibold uppercase tracking-wider">
                Customer Details
              </span>
              <p className="text-foreground font-semibold">
                {order.customer_name || order.buyer?.full_name || 'Customer'}
              </p>
              {order.customer_phone && (
                <p className="text-muted-foreground text-[11px]">{order.customer_phone}</p>
              )}
              {order.delivery_location && (
                <p className="text-muted-foreground truncate text-[11px]">
                  {order.delivery_location}
                </p>
              )}
            </div>
          </div>

          <div className="bg-surface/50 grid grid-cols-2 gap-3 rounded-xl border-0 p-3 text-xs shadow-none sm:grid-cols-4">
            <div>
              <span className="text-muted-foreground block text-[10px] font-semibold uppercase tracking-wider">
                Payment Channel
              </span>
              <span className="text-foreground font-medium">
                {(() => {
                  const prov = (
                    order.transaction?.provider ||
                    order.payment_info?.provider ||
                    'PAYSTACK'
                  ).toUpperCase();
                  if (prov.includes('CASH')) return 'Cash on Delivery';
                  if (prov.includes('PAYSTACK') || prov.includes('ONLINE'))
                    return 'Online (Paystack)';
                  return prov;
                })()}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground block text-[10px] font-semibold uppercase tracking-wider">
                Payment Status
              </span>
              <span
                className={`font-semibold ${
                  isPaid
                    ? 'text-emerald-600'
                    : order.status === 'CANCELLED'
                      ? 'text-neutral-500'
                      : 'text-amber-600'
                }`}
              >
                {isPaid ? 'Paid / Settled' : order.payment_info?.status || order.status}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground block text-[10px] font-semibold uppercase tracking-wider">
                Paystack Tx ID
              </span>
              <span className="text-foreground block truncate font-mono text-[11px]">
                {order.transaction?.provider_ref ||
                  order.payment_info?.provider_ref ||
                  order.provider_ref ||
                  '—'}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground block text-[10px] font-semibold uppercase tracking-wider">
                Reference
              </span>
              <span className="text-muted-foreground block truncate font-mono text-[10px]">
                {order.transaction?.reference ||
                  order.payment_info?.reference ||
                  order.reference ||
                  'N/A'}
              </span>
            </div>
          </div>

          <div>
            <span className="text-muted-foreground mb-2 block text-[10px] font-semibold uppercase tracking-wider">
              Purchased Items
            </span>
            <div className="divide-border/30 bg-surface/30 divide-y overflow-hidden rounded-xl border-0 text-xs shadow-none">
              {order.items?.map((item: any, idx: number) => {
                const title = item.product?.title || 'Product Item';
                const qty = item.quantity || 1;
                const price = Number(item.price || 0);
                return (
                  <div key={idx} className="flex items-center justify-between p-3">
                    <div className="min-w-0 pr-4">
                      <p className="text-foreground truncate font-medium">{title}</p>
                      <p className="text-muted-foreground text-[11px]">
                        Qty: {qty} × GH¢ {price.toFixed(2)}
                      </p>
                    </div>
                    <span className="text-foreground shrink-0 font-semibold">
                      GH¢ {(price * qty).toFixed(2)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-border/30 space-y-1.5 border-t pt-3 text-xs">
            <div className="text-muted-foreground flex justify-between">
              <span>Items Subtotal</span>
              <span className="font-mono">GH¢ {Number(order.total_amount || 0).toFixed(2)}</span>
            </div>
            <div className="text-muted-foreground flex justify-between">
              <span>Delivery &amp; Logistics</span>
              <span className="font-medium text-emerald-600">Included / Free</span>
            </div>
            <div className="text-foreground border-border/40 flex justify-between border-t pt-2 text-sm font-bold">
              <span>Total Settled &amp; Paid</span>
              <span className="font-mono">GH¢ {Number(order.total_amount || 0).toFixed(2)}</span>
            </div>
          </div>

          <div className="text-muted-foreground border-border/30 flex items-center gap-2 border-t pt-2 text-[10px]">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>
              This is an official transaction record authenticated by Verndly and Paystack.
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-2">
          <Button variant="secondary" size="sm" onClick={onClose} className="h-9 text-xs">
            Close
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={handlePrint} className="h-9 text-xs">
              <Printer className="mr-1.5 h-3.5 w-3.5" />
              Print
            </Button>
            <Button variant="primary" size="sm" onClick={handleDownloadPdf} className="h-9 text-xs">
              <Download className="mr-1.5 h-3.5 w-3.5" />
              Download PDF Receipt
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
