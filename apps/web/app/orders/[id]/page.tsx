'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  ShoppingBag,
  CheckCircle2,
  AlertCircle,
  Clock,
  Package,
  Copy,
  Truck,
  CreditCard,
  RotateCcw,
  Receipt,
  XCircle,
  ShieldAlert,
  ArrowRight,
} from 'lucide-react';
import Header from '@/components/layout/Header';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import { useAuth } from '@/lib/contexts/auth-context';
import { orderApi } from '@/lib/api/order';
import { launchPaystackInline } from '@/lib/paystack';
import ReturnRequestModal from '@/components/orders/ReturnRequestModal';
import EscalateDisputeModal from '@/components/orders/EscalateDisputeModal';
import PaymentProcessingModal from '@/components/orders/PaymentProcessingModal';
import CancelOrderModal from '@/components/orders/CancelOrderModal';
import OrderReceiptModal from '@/components/orders/OrderReceiptModal';
import PostConfirmReviewCard from '@/components/orders/PostConfirmReviewCard';
import { useRealtimeOrders } from '@/hooks/useRealtimeOrders';
import { toast } from 'sonner';
import { motion } from 'framer-motion';

function formatEscrowRemaining(iso?: string | null, nowMs?: number): string {
  if (!iso || !nowMs) return '3 days';
  const diff = new Date(iso).getTime() - nowMs;
  if (Number.isNaN(diff)) return '3 days';
  if (diff <= 0) return 'shortly';
  const totalHours = Math.floor(diff / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return `${days}d ${hours}h`;
  const mins = Math.max(1, Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60)));
  return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
}

export default function BuyerOrderDetailPage() {
  const { id } = useParams();
  const { token, user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [order, setOrder] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [isEscalateModalOpen, setIsEscalateModalOpen] = useState(false);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [paymentModalState, setPaymentModalState] = useState<
    'verifying' | 'success' | 'failed' | null
  >(null);
  const [paymentErrorMessage, setPaymentErrorMessage] = useState('');
  const [isPaying, setIsPaying] = useState(false);
  const [isConfirmingDelivery, setIsConfirmingDelivery] = useState(false);
  const [justConfirmed, setJustConfirmed] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);

  useEffect(() => {
    setNowMs(Date.now());
    const idTimer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(idTimer);
  }, []);

  const fetchOrderDetails = React.useCallback(async () => {
    try {
      setIsLoading(true);
      const data = await orderApi.getBuyerOrderDetails(token!, id as string);
      setOrder(data);
    } catch (err: any) {
      setError(err.message || 'Failed to load order details');
    } finally {
      setIsLoading(false);
    }
  }, [token, id]);

  // Real-time synchronization
  useRealtimeOrders({
    onOrderEvent: (e) => {
      if (e.orderId === id) {
        void fetchOrderDetails();
      }
    },
  });

  useEffect(() => {
    if (token && id) {
      void fetchOrderDetails();
    }
  }, [token, id, fetchOrderDetails]);

  // If URL has ?receipt=1, ?report=1, or ?confirmed=1
  useEffect(() => {
    if (searchParams.get('receipt') === '1' || searchParams.get('receipt') === 'true') {
      setIsReceiptModalOpen(true);
    }
    if (searchParams.get('report') === '1' || searchParams.get('report') === 'true') {
      setIsReturnModalOpen(true);
    }
    if (searchParams.get('confirmed') === '1' || searchParams.get('confirmed') === 'true') {
      setJustConfirmed(true);
    }
  }, [searchParams]);

  const getStatusIcon = (status: string) => {
    switch (status.toUpperCase()) {
      case 'COMPLETED':
      case 'DELIVERED':
      case 'FULFILLED':
        return <CheckCircle2 className="h-4 w-4 text-emerald-500" />;
      case 'PENDING':
        return <Clock className="h-4 w-4 text-orange-500" />;
      case 'AWAITING_PAYMENT':
        return <Clock className="h-4 w-4 text-amber-500" />;
      case 'PAID':
        return <CheckCircle2 className="text-primary h-4 w-4" />;
      default:
        return <Package className="text-muted h-4 w-4" />;
    }
  };

  const copyOrderId = () => {
    navigator.clipboard.writeText(order?.id || '');
    toast.success('Order ID copied to clipboard');
  };

  if (isLoading) {
    return (
      <div className="bg-background min-h-screen">
        <Header />
        <div className="flex h-[60vh] items-center justify-center">
          <Spinner size="lg" />
        </div>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="bg-background min-h-screen">
        <Header />
        <main className="mx-auto max-w-3xl px-4 pb-20 pt-24 sm:px-6">
          <Link
            href="/orders"
            className="text-muted hover:text-foreground mb-6 inline-flex items-center gap-2 text-xs font-normal transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Orders
          </Link>
          <div className="flex items-center gap-3 rounded-2xl border border-red-500/20 bg-red-500/10 p-4 text-red-500">
            <AlertCircle className="h-4 w-4" />
            <p className="text-[10px] font-medium uppercase tracking-wider">
              {error || 'Order not found'}
            </p>
          </div>
        </main>
      </div>
    );
  }

  const isPaid =
    order.status === 'PAID' ||
    order.payment_info?.status === 'SUCCESS' ||
    order.payment_info?.status === 'CASH_COLLECTED';

  const canPay =
    order.status === 'AWAITING_PAYMENT' ||
    (order.status === 'PENDING' && order.payment_info?.provider === 'PAYSTACK' && !isPaid);

  const canCancel = order.status === 'PENDING' || order.status === 'AWAITING_PAYMENT';

  const isReturnable = ['DELIVERED', 'COMPLETED', 'PAID', 'FULFILLED'].includes(
    order.status.toUpperCase(),
  );

  const hasReturnRequest = !!order.return_request;
  const canConfirmDelivery = order.status.toUpperCase() === 'DELIVERED' && !hasReturnRequest;

  const handleConfirmDelivery = async () => {
    if (!token || !order || isConfirmingDelivery) return;
    setIsConfirmingDelivery(true);
    try {
      await orderApi.confirmDelivery(token, order.id);
      toast.success('Delivery confirmed — seller payout released');
      setJustConfirmed(true);
      await fetchOrderDetails();
    } catch (err: any) {
      toast.error(err?.message || 'Could not confirm delivery');
    } finally {
      setIsConfirmingDelivery(false);
    }
  };

  const handlePayNow = async () => {
    if (!token || !order) return;
    setIsPaying(true);
    try {
      const buyerEmail =
        order.buyer?.email && order.buyer.email.includes('@')
          ? order.buyer.email
          : user?.email && user.email.includes('@')
            ? user.email
            : 'customer@verndly.com';

      const initResult = await orderApi.retryPayment(token, order.id);

      await launchPaystackInline({
        email: buyerEmail,
        amount: Number(order.total_amount),
        reference: initResult.reference,
        accessCode: initResult.access_code,
        authorizationUrl: initResult.authorization_url,
        onSuccess: async (res) => {
          setPaymentModalState('verifying');
          try {
            await orderApi.verifyOrderPayment(token, res.reference, order.id);
            setPaymentModalState('success');
            fetchOrderDetails();
          } catch (err: any) {
            setPaymentErrorMessage(err.message || 'Payment verification failed');
            setPaymentModalState('failed');
          }
        },
        onClose: () => {
          setIsPaying(false);
        },
      });
    } catch (err: any) {
      toast.error(err.message || 'Failed to initialize payment');
      setIsPaying(false);
    }
  };

  return (
    <div className="bg-background min-h-screen">
      <Header />

      <main className="mx-auto max-w-3xl px-4 pb-20 pt-24 sm:px-6 md:px-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/orders"
            className="text-muted hover:text-foreground inline-flex items-center gap-2 text-xs font-normal transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Orders
          </Link>

          <div className="flex items-center gap-2">
            {isPaid && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setIsReceiptModalOpen(true)}
                className="h-8 rounded-xl px-3 text-[10px] font-medium uppercase tracking-wider"
              >
                <Receipt className="mr-1.5 h-3 w-3" />
                Receipt
              </Button>
            )}
            {canCancel && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsCancelModalOpen(true)}
                className="h-8 rounded-xl px-3 text-[10px] font-medium uppercase tracking-wider text-red-600 hover:bg-red-500/5"
              >
                <XCircle className="mr-1.5 h-3 w-3" />
                Cancel
              </Button>
            )}
            {canPay && (
              <Button
                variant="primary"
                size="sm"
                onClick={handlePayNow}
                isLoading={isPaying}
                className="h-8 rounded-xl px-4 text-[10px] font-medium uppercase tracking-wider"
              >
                <CreditCard className="mr-1.5 h-3 w-3" />
                Pay Now
              </Button>
            )}
            <button
              onClick={copyOrderId}
              className="text-muted hover:text-foreground bg-surface hover:bg-surface/80 flex h-8 items-center justify-center gap-1.5 rounded-xl px-3 text-[10px] font-medium uppercase tracking-wider transition-colors"
            >
              <Copy className="h-3 w-3" />
              <span>Copy ID</span>
            </button>
          </div>
        </div>

        <div className="space-y-6">
          {/* Top Delivery Confirmation Prompt (when order is marked DELIVERED) */}
          {canConfirmDelivery && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
              <Card
                className="bg-surface/40 space-y-4 rounded-3xl border-0 p-6 shadow-none sm:p-7"
                hoverEffect={false}
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-foreground text-base font-semibold tracking-tight">
                        Did you receive your item?
                      </h2>
                      {order.escrow_info?.auto_release_at && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                          <Clock className="h-3 w-3" />
                          Auto-releases in{' '}
                          {formatEscrowRemaining(order.escrow_info.auto_release_at, nowMs)}
                        </span>
                      )}
                    </div>
                    <p className="text-muted mt-1 text-xs leading-relaxed">
                      Confirming item receipt releases payment faster to the seller. If you haven’t
                      received it or anything is wrong, report an issue before{' '}
                      <strong className="text-foreground">
                        {order.escrow_info?.auto_release_at
                          ? new Date(order.escrow_info.auto_release_at).toLocaleString(undefined, {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })
                          : 'the 3-day window ends'}
                      </strong>{' '}
                      — otherwise the funds will automatically be released to the seller.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <Button
                    type="button"
                    variant="primary"
                    onClick={handleConfirmDelivery}
                    isLoading={isConfirmingDelivery}
                    loadingText="Confirming..."
                    className="h-11 rounded-xl px-5 text-xs font-semibold uppercase tracking-wider"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Confirm Item Received
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setIsReturnModalOpen(true)}
                    className="h-11 rounded-xl px-5 text-xs font-semibold uppercase tracking-wider"
                  >
                    <AlertCircle className="h-4 w-4" />
                    Report an Issue
                  </Button>
                </div>
              </Card>
            </motion.div>
          )}

          {/* Post-Confirmation 1-Click Product Review Prompt */}
          {justConfirmed && order.status.toUpperCase() === 'COMPLETED' && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
              <PostConfirmReviewCard items={order.items || []} />
            </motion.div>
          )}

          {/* Main Order Card */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
            <Card
              className="bg-surface/40 overflow-hidden rounded-3xl border-0 p-6 shadow-none sm:p-8"
              hoverEffect={false}
            >
              <div className="border-border/30 mb-8 flex flex-col justify-between gap-4 border-b pb-6 sm:flex-row sm:items-center">
                <div className="flex items-center gap-4">
                  <div className="bg-surface rounded-2xl p-3.5">
                    <ShoppingBag className="text-primary h-6 w-6" />
                  </div>
                  <div>
                    <h2 className="text-xl font-medium uppercase tracking-tight">
                      Order #{order.id.slice(-8).toUpperCase()}
                    </h2>
                    <p className="text-muted mt-1 text-[11px] font-normal uppercase tracking-wider">
                      Placed {new Date(order.created_at).toLocaleDateString()} at{' '}
                      {new Date(order.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-start gap-2 sm:items-end">
                  <div className="bg-surface/80 flex items-center gap-2 rounded-xl px-3.5 py-1.5 shadow-none">
                    {getStatusIcon(order.status)}
                    <span className="text-[10px] font-medium uppercase tracking-wider">
                      {order.status.replace('_', ' ')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Items */}
              <div className="space-y-6">
                <h3 className="text-muted text-[10px] font-medium uppercase tracking-wider">
                  Order Items ({order.items.length})
                </h3>

                <div className="space-y-3">
                  {order.items.map((item: any) => (
                    <div
                      key={item.id}
                      className="bg-surface/30 hover:bg-surface/50 flex items-center gap-4 rounded-2xl border-0 p-4 shadow-none transition-colors"
                    >
                      <div className="bg-surface group relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl">
                        {item.product?.video_url ? (
                          <video
                            src={item.product.video_url}
                            autoPlay
                            muted
                            loop
                            playsInline
                            className="h-full w-full object-cover"
                          />
                        ) : item.product?.image_urls?.[0] ? (
                          <img
                            src={item.product.image_urls[0]}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Package className="text-muted h-6 w-6" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        {item.product?.id ? (
                          <Link
                            href={`/product/${item.product.id}`}
                            className="hover:text-primary transition-colors"
                          >
                            <h4 className="truncate text-sm font-medium uppercase tracking-tight">
                              {item.product.title}
                            </h4>
                          </Link>
                        ) : (
                          <h4 className="text-muted truncate text-sm font-medium uppercase tracking-tight">
                            {item.product_title || 'Removed product'}
                          </h4>
                        )}

                        {item.product?.seller && (
                          <p className="text-muted mt-1 text-[10px] font-normal uppercase tracking-wider">
                            Sold by:{' '}
                            <Link
                              href={`/s/${item.product.seller.store_link}`}
                              className="hover:text-primary text-foreground"
                            >
                              {item.product.seller.store_name}
                            </Link>
                          </p>
                        )}

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                          <p className="text-muted text-[11px] font-normal">
                            Qty: {item.quantity} × GH₵{parseFloat(item.price).toLocaleString()}
                          </p>

                          {isReturnable && item.product?.id && (
                            <Link href={`/product/${item.product.id}#reviews`}>
                              <Button
                                size="sm"
                                variant="secondary"
                                className="h-7 rounded-lg px-3 text-[9px]"
                              >
                                Review Product
                              </Button>
                            </Link>
                          )}
                        </div>
                      </div>
                      <div className="mt-1 hidden self-start text-right sm:block">
                        <p className="text-sm font-medium">
                          GH₵{(parseFloat(item.price) * item.quantity).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Order Total Breakdown */}
              <div className="border-border/30 mt-8 space-y-2.5 border-t pt-6">
                <div className="text-muted-foreground flex justify-between text-xs">
                  <span>Items Subtotal</span>
                  <span className="text-foreground font-mono">
                    GH₵ {Number(order.total_amount).toFixed(2)}
                  </span>
                </div>
                <div className="text-muted-foreground flex justify-between text-xs">
                  <span>Delivery &amp; Logistics</span>
                  <span className="font-medium text-emerald-600">Free / Included</span>
                </div>
                <div className="border-border/40 flex items-center justify-between border-t pt-3">
                  <div>
                    <p className="text-muted-foreground text-[10px] font-medium uppercase tracking-wider">
                      Total Amount
                    </p>
                    <span className="text-[10px] font-medium text-emerald-600">
                      {isPaid ? 'Payment Settled' : 'Awaiting Payment'}
                    </span>
                  </div>
                  <p className="text-primary text-2xl font-bold tracking-tight">
                    GH₵
                    {Number(order.total_amount).toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </p>
                </div>
              </div>
            </Card>
          </motion.div>

          {/* Grid Details */}
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
            >
              <Card
                className="bg-surface/40 h-full rounded-3xl border-0 p-6 shadow-none"
                hoverEffect={false}
              >
                <div className="mb-4 flex items-center gap-2">
                  <Truck className="text-muted h-4 w-4" />
                  <h3 className="text-muted text-[10px] font-medium uppercase tracking-wider">
                    Delivery Details
                  </h3>
                </div>

                <div className="space-y-3">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted font-normal">Name:</span>
                    <span className="text-right font-medium">{order.customer_name}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted font-normal">Phone:</span>
                    <span className="text-right font-medium">{order.customer_phone}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted font-normal">Method:</span>
                    <span className="bg-surface rounded-md px-2 py-0.5 text-[10px] font-normal uppercase">
                      {order.delivery_method}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-4 text-xs">
                    <span className="text-muted shrink-0 font-normal">
                      {order.delivery_method === 'DELIVERY' ? 'Address:' : 'Pickup:'}
                    </span>
                    <span className="line-clamp-2 text-right font-medium">
                      {order.delivery_location}
                    </span>
                  </div>

                  {order.delivery_notes && (
                    <div className="bg-surface/30 mt-4 rounded-xl p-3">
                      <span className="text-muted mb-1 block text-[9px] uppercase tracking-wider">
                        Notes
                      </span>
                      <p className="text-foreground/80 text-xs italic">"{order.delivery_notes}"</p>
                    </div>
                  )}
                </div>
              </Card>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 }}
            >
              <Card
                className="bg-surface/40 h-full rounded-3xl border-0 p-6 shadow-none"
                hoverEffect={false}
              >
                <div className="mb-4 flex items-center gap-2">
                  <CreditCard className="text-muted h-4 w-4" />
                  <h3 className="text-muted text-[10px] font-medium uppercase tracking-wider">
                    Payment Info
                  </h3>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted font-normal">Status:</span>
                    <span className="text-[10px] font-medium uppercase">
                      {order.payment_info?.status === 'SUCCESS' ||
                      order.payment_info?.status === 'CASH_COLLECTED' ||
                      order.status === 'PAID' ? (
                        <span className="flex items-center gap-1.5 rounded-md bg-emerald-500/10 px-2.5 py-1 text-emerald-500">
                          <CheckCircle2 className="h-3 w-3" /> Paid
                        </span>
                      ) : order.payment_info?.status === 'FAILED' ? (
                        <span className="flex items-center gap-1.5 rounded-md bg-red-500/10 px-2.5 py-1 text-red-500">
                          <AlertCircle className="h-3 w-3" /> Failed
                        </span>
                      ) : (
                        <span className="flex items-center gap-1.5 rounded-md bg-orange-500/10 px-2.5 py-1 text-orange-500">
                          <Clock className="h-3 w-3" /> Pending
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted font-normal">Provider:</span>
                    <span className="bg-surface rounded-md px-2 py-0.5 text-[10px] font-normal uppercase">
                      {order.payment_info?.provider || 'Unknown'}
                    </span>
                  </div>
                  {order.payment_info?.reference && (
                    <div className="flex items-start justify-between gap-4 text-xs">
                      <span className="text-muted shrink-0 font-normal">Reference:</span>
                      <span className="text-muted/80 break-all text-right text-[10px] font-medium uppercase">
                        {order.payment_info.reference}
                      </span>
                    </div>
                  )}
                  {order.payment_info?.provider_ref && (
                    <div className="flex items-start justify-between gap-4 text-xs">
                      <span className="text-muted shrink-0 font-normal">Paystack Tx ID:</span>
                      <span className="text-muted/80 break-all text-right font-mono text-[10px] uppercase">
                        {order.payment_info.provider_ref}
                      </span>
                    </div>
                  )}
                </div>
              </Card>
            </motion.div>
          </div>

          {/* Returns & Refund Section */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
          >
            <Card
              className="bg-surface/40 relative overflow-hidden rounded-3xl border-0 p-6 shadow-none sm:p-8"
              hoverEffect={false}
            >
              <div className="absolute right-0 top-0 -z-10 h-32 w-32 rounded-bl-[100px] bg-amber-500/5" />

              <div className="space-y-6">
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div>
                    <h3 className="flex items-center gap-2 text-lg font-medium uppercase tracking-tight">
                      <RotateCcw className="h-5 w-5 text-amber-500" />
                      Returns, Replacements &amp; Refunds
                    </h3>
                    <p className="text-muted mt-1 max-w-md text-xs font-normal leading-relaxed">
                      Every order is backed by Verndly 3-Day Buyer Protection. Inspect your order
                      within 3 days of delivery — confirm receipt anytime or return damaged,
                      defective, or incorrect items for a full escrow refund.
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                    {canConfirmDelivery && (
                      <Button
                        onClick={handleConfirmDelivery}
                        disabled={isConfirmingDelivery}
                        className="h-11 rounded-xl bg-emerald-600 px-5 text-[10px] font-medium uppercase tracking-wider text-white hover:bg-emerald-700"
                      >
                        {isConfirmingDelivery ? 'Confirming…' : 'Confirm Delivery'}
                      </Button>
                    )}
                    {!hasReturnRequest && isReturnable && (
                      <Button
                        variant={canConfirmDelivery ? 'secondary' : 'primary'}
                        onClick={() => setIsReturnModalOpen(true)}
                        className="h-11 rounded-xl px-6 text-[10px] font-medium uppercase tracking-wider"
                      >
                        Request Return
                      </Button>
                    )}
                  </div>
                </div>

                {order.escrow_info?.is_direct_pay && (
                  <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300">
                    <strong>Direct Pay (No Escrow):</strong> Escrow protection was opted out at
                    checkout, so payment was released directly to the seller. You can still report
                    issues for Verndly review.
                  </div>
                )}

                {canConfirmDelivery &&
                  order.escrow_info?.is_escrow_protected &&
                  !order.escrow_info?.escrow_released && (
                    <div className="flex flex-col justify-between gap-2 rounded-2xl bg-emerald-500/10 p-4 text-xs text-emerald-700 sm:flex-row sm:items-center dark:text-emerald-300">
                      <span>
                        <strong>3-Day Escrow Active:</strong> Your payment is held safely in
                        Paystack escrow while you inspect your order.
                      </span>
                      {order.escrow_info?.auto_release_at && (
                        <span className="shrink-0 font-mono text-[11px]">
                          Auto-releases{' '}
                          {new Date(order.escrow_info.auto_release_at).toLocaleDateString(
                            undefined,
                            { dateStyle: 'medium' },
                          )}
                        </span>
                      )}
                    </div>
                  )}

                {/* If order is refunded */}
                {order.status === 'REFUNDED' && (
                  <div className="space-y-3 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-5 w-5 shrink-0" />
                        <span className="text-xs font-bold uppercase tracking-wider">
                          Full Refund Processed
                        </span>
                      </div>
                      <span className="font-mono text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                        GH₵ {parseFloat(order.total_amount).toFixed(2)}
                      </span>
                    </div>
                    <p className="text-muted text-xs leading-relaxed">
                      Funds have been credited directly back to your original payment account.
                      Mobile money balances reflect in <strong>24–48 hours</strong>; bank card
                      statements appear in <strong>3–7 business days</strong>.
                    </p>
                    {order.return_request?.refund_ref && (
                      <p className="text-muted-foreground font-mono text-[10px]">
                        Refund Reference: {order.return_request.refund_ref}
                      </p>
                    )}
                  </div>
                )}

                {/* If Return Request exists */}
                {hasReturnRequest && (
                  <div className="bg-surface/60 border-border/40 space-y-5 rounded-2xl border p-5">
                    {/* Stepper tracker */}
                    <div className="grid grid-cols-2 gap-3 text-center md:grid-cols-4">
                      <div className="bg-surface border-border/30 space-y-1 rounded-xl border p-3">
                        <span className="text-[9px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                          Step 1
                        </span>
                        <p className="text-xs font-medium">Request Filed</p>
                      </div>
                      <div
                        className={`space-y-1 rounded-xl border p-3 ${
                          order.return_request.status === 'PENDING'
                            ? 'border-amber-500/30 bg-amber-500/10'
                            : 'bg-surface border-border/30'
                        }`}
                      >
                        <span className="text-muted text-[9px] font-bold uppercase tracking-wider">
                          Step 2
                        </span>
                        <p className="text-xs font-medium">Seller 48h Review</p>
                      </div>
                      <div
                        className={`space-y-1 rounded-xl border p-3 ${
                          ['APPROVED', 'ESCALATED'].includes(order.return_request.status)
                            ? 'border-blue-500/30 bg-blue-500/10'
                            : 'bg-surface border-border/30'
                        }`}
                      >
                        <span className="text-muted text-[9px] font-bold uppercase tracking-wider">
                          Step 3
                        </span>
                        <p className="text-xs font-medium">
                          {order.return_request.status === 'ESCALATED'
                            ? 'Trust & Safety'
                            : 'Inspection'}
                        </p>
                      </div>
                      <div
                        className={`space-y-1 rounded-xl border p-3 ${
                          order.return_request.status === 'REFUNDED' || order.status === 'REFUNDED'
                            ? 'border-emerald-500/30 bg-emerald-500/10'
                            : 'bg-surface border-border/30'
                        }`}
                      >
                        <span className="text-muted text-[9px] font-bold uppercase tracking-wider">
                          Step 4
                        </span>
                        <p className="text-xs font-medium">Refund Executed</p>
                      </div>
                    </div>

                    {/* Details and Reason */}
                    <div className="border-border/30 space-y-2 border-t pt-2">
                      <div className="flex items-center justify-between">
                        <span className="text-foreground text-xs font-medium">
                          Reason: {order.return_request.reason.replace(/_/g, ' ')}
                        </span>
                        <span
                          className={`rounded-md px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${
                            order.return_request.status === 'APPROVED'
                              ? 'bg-blue-500/10 text-blue-500'
                              : order.return_request.status === 'REJECTED'
                                ? 'bg-red-500/10 text-red-500'
                                : order.return_request.status === 'ESCALATED'
                                  ? 'bg-purple-500/10 text-purple-500'
                                  : order.return_request.status === 'REFUNDED'
                                    ? 'bg-emerald-500/10 text-emerald-500'
                                    : 'bg-amber-500/10 text-amber-500'
                          }`}
                        >
                          {order.return_request.status}
                        </span>
                      </div>
                      <p className="text-muted text-xs italic leading-relaxed">
                        "{order.return_request.description}"
                      </p>
                    </div>

                    {/* Status Specific Alerts */}
                    {order.return_request.status === 'PENDING' && (
                      <div className="flex items-center gap-2 rounded-xl bg-amber-500/10 p-3.5 text-xs text-amber-700 dark:text-amber-300">
                        <Clock className="h-4 w-4 shrink-0" />
                        <span>
                          Merchant is currently reviewing your evidence within the 48-hour SLA
                          window.
                        </span>
                      </div>
                    )}

                    {order.return_request.status === 'APPROVED' && order.status !== 'REFUNDED' && (
                      <div className="flex items-center gap-2 rounded-xl bg-blue-500/10 p-3.5 text-xs text-blue-700 dark:text-blue-300">
                        <Package className="h-4 w-4 shrink-0" />
                        <span>
                          Return authorized. Please dispatch the packaged goods to the merchant
                          collection point. Refund will be triggered upon physical receipt.
                        </span>
                      </div>
                    )}

                    {order.return_request.status === 'REJECTED' && (
                      <div className="space-y-3 rounded-xl border border-red-500/20 bg-red-500/10 p-4">
                        <div className="flex items-center gap-2 text-xs font-semibold text-red-600 dark:text-red-400">
                          <XCircle className="h-4 w-4 shrink-0" />
                          <span>Seller Rejected This Return</span>
                        </div>
                        {order.return_request.seller_response && (
                          <p className="text-muted text-xs">
                            Seller explanation: "{order.return_request.seller_response}"
                          </p>
                        )}
                        <div className="flex flex-col justify-between gap-3 border-t border-red-500/20 pt-2 sm:flex-row sm:items-center">
                          <p className="text-muted text-[11px]">
                            Disagree with the seller's determination? Escalate to Verndly Trust
                            &amp; Safety for binding arbitration.
                          </p>
                          <Button
                            size="sm"
                            onClick={() => setIsEscalateModalOpen(true)}
                            className="shrink-0 gap-1.5 bg-amber-600 text-xs text-white hover:bg-amber-700"
                          >
                            <ShieldAlert className="h-3.5 w-3.5" />
                            Escalate to Support
                          </Button>
                        </div>
                      </div>
                    )}

                    {order.return_request.status === 'ESCALATED' && (
                      <div className="space-y-2 rounded-xl border border-purple-500/20 bg-purple-500/10 p-4">
                        <div className="flex items-center gap-2 text-xs font-semibold text-purple-600 dark:text-purple-400">
                          <ShieldAlert className="h-4 w-4 shrink-0" />
                          <span>Under Impartial Admin Arbitration</span>
                        </div>
                        <p className="text-muted text-xs leading-relaxed">
                          Your case has been escalated to Verndly Trust &amp; Safety. A compliance
                          officer is reviewing the evidence and will issue a binding decision
                          shortly.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Card>
          </motion.div>
        </div>
      </main>

      <ReturnRequestModal
        isOpen={isReturnModalOpen}
        onClose={() => setIsReturnModalOpen(false)}
        orderId={order.id}
        token={token!}
        onSuccess={fetchOrderDetails}
      />

      <EscalateDisputeModal
        isOpen={isEscalateModalOpen}
        onClose={() => setIsEscalateModalOpen(false)}
        orderId={order.id}
        orderNumber={order.id.slice(-6).toUpperCase()}
        token={token!}
        onSuccess={fetchOrderDetails}
      />

      {paymentModalState && (
        <PaymentProcessingModal
          isOpen={!!paymentModalState}
          onClose={() => setPaymentModalState(null)}
          status={paymentModalState}
          errorMessage={paymentErrorMessage}
          orderNumber={order.id.slice(-8).toUpperCase()}
          reference={order.payment_info?.reference}
          amount={order.total_amount}
          onViewReceipt={() => {
            setPaymentModalState(null);
            setIsReceiptModalOpen(true);
          }}
          onRetry={handlePayNow}
        />
      )}

      {isCancelModalOpen && (
        <CancelOrderModal
          isOpen={isCancelModalOpen}
          onClose={() => setIsCancelModalOpen(false)}
          orderId={order.id}
          orderNumber={order.id.slice(-8).toUpperCase()}
          token={token!}
          onOrderCancelled={fetchOrderDetails}
        />
      )}

      {isReceiptModalOpen && (
        <OrderReceiptModal
          isOpen={isReceiptModalOpen}
          onClose={() => setIsReceiptModalOpen(false)}
          order={order}
        />
      )}
    </div>
  );
}
