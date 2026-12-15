import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import {
  CUSTODY_PLATFORM_ESCROW,
  CUSTODY_SELLER_DIRECT,
  assertConfirmedOnlineCollection,
  isCashTransactionLike,
  validateConfirmedOnlineCollection,
} from './payment-custody.util';
import { computeSellerGrossFromTx } from './escrow-fee.util';
import type { PaymentNotificationOutboxDescriptor } from './bullmq-redis.config';

export type EscrowReleaseOutcome =
  | 'RELEASED'
  | 'ALREADY_RELEASED'
  | 'SKIPPED_NOT_FOUND'
  | 'SKIPPED_CASH'
  | 'SKIPPED_DISPUTE_HOLD'
  | 'SKIPPED_REFUND_ACTIVE'
  | 'SKIPPED_UNELIGIBLE';

export interface EscrowReleaseOptions {
  releaseReason?:
    | 'BUYER_CONFIRMED'
    | 'AUTO_RELEASED_3D'
    | 'ADMIN_RELEASED'
    | 'DIRECT_NO_ESCROW';
  buyerConfirmedAt?: Date;
  completeOrder?: boolean;
  mode?: 'AUTO' | 'MANUAL';
}

export interface EscrowReleaseResult {
  outcome: EscrowReleaseOutcome;
  orderId: string;
  transactionId?: string;
  sellerId?: string;
  payout?: any;
  shouldDispatchTransfer?: boolean;
  reason?: string;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DISPUTE_BLOCKING_STATUSES = new Set([
  'PENDING',
  'APPROVED',
  'ESCALATED',
  'REFUNDED',
]);

@Injectable()
export class PaymentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  private isMissingColumnError(error: unknown): boolean {
    const e = error as { code?: string; message?: string };
    return (
      e?.code === 'P2022' || Boolean(e?.message?.includes('does not exist'))
    );
  }

  async findTransactionByReference(reference: string) {
    return this.prisma.transaction.findUnique({
      where: { reference },
      include: { order: true },
    });
  }

  async findGuestPaymentByReference(reference: string) {
    if (!this.prisma.payment) return null;
    return this.prisma.payment.findUnique({
      where: { reference },
      include: {
        orders: {
          include: {
            transaction: true,
          },
        },
      },
    });
  }

  async updateGuestPayment(
    id: string,
    data: {
      state?: string;
      provider_ref?: string | null;
      failure_code?: string | null;
      display_text?: string | null;
      paid_at?: Date | null;
      refund_ref?: string | null;
    },
  ) {
    return this.prisma.payment.update({
      where: { id },
      data,
    });
  }

  async updateTransactionStatus(
    id: string,
    status: string,
    providerRef?: string,
    verification?: {
      provider?: string;
      custody?: 'PLATFORM_ESCROW' | 'SELLER_DIRECT';
      verified_at?: Date | null;
      verified_amount?: Prisma.Decimal | number | null;
      verified_currency?: string | null;
      reconciled_at?: Date | null;
    },
  ) {
    return this.prisma.transaction.update({
      where: { id },
      data: {
        status,
        ...(providerRef && { provider_ref: providerRef }),
        ...(verification?.provider ? { provider: verification.provider } : {}),
        ...(verification?.custody ? { custody: verification.custody } : {}),
        ...(verification?.verified_at !== undefined
          ? { verified_at: verification.verified_at }
          : {}),
        ...(verification?.verified_amount !== undefined
          ? { verified_amount: verification.verified_amount as any }
          : {}),
        ...(verification?.verified_currency !== undefined
          ? { verified_currency: verification.verified_currency }
          : {}),
        ...(verification?.reconciled_at !== undefined
          ? { reconciled_at: verification.reconciled_at }
          : {}),
      },
    });
  }

  async updateTransactionPayoutStatus(
    id: string,
    payoutStatus: 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'FAILED',
  ) {
    return this.prisma.transaction.update({
      where: { id },
      data: { payout_status: payoutStatus },
    });
  }

  async updateOrderStatus(id: string, status: string) {
    return this.prisma.order.update({
      where: { id },
      data: { status },
    });
  }

  async updateReturnRequestOnRefund(
    orderId: string,
    refundAmount: Prisma.Decimal | number,
    refundRef: string,
  ) {
    const rr = await this.prisma.returnRequest.findUnique({
      where: { order_id: orderId },
    });
    if (!rr) return null;
    return this.prisma.returnRequest.update({
      where: { id: rr.id },
      data: {
        status: 'REFUNDED',
        refund_amount: refundAmount as any,
        refund_ref: refundRef,
        refunded_at: new Date(),
      },
    });
  }

  async updateReturnRequestRefundPending(
    orderId: string,
    refundAmount: Prisma.Decimal | number,
    refundRef: string,
    adminNotes?: string,
  ) {
    const rr = await this.prisma.returnRequest.findUnique({
      where: { order_id: orderId },
    });
    if (!rr || rr.status === 'REFUNDED') return rr;
    return this.prisma.returnRequest.update({
      where: { id: rr.id },
      data: {
        refund_amount: refundAmount as any,
        refund_ref: refundRef,
        ...(adminNotes ? { admin_notes: adminNotes } : {}),
      },
    });
  }

  async updateTransactionRefund(
    transactionId: string,
    status: string = 'REFUNDED',
  ) {
    return this.prisma.transaction.update({
      where: { id: transactionId },
      data: { status },
    });
  }

  async finalizeOrderInventory(orderId: string) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Fetch order with items
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      });

      if (!order || order.status !== 'AWAITING_PAYMENT') {
        return;
      }

      // 2. If stock was already reserved via StockHold rows (guest checkout),
      //    convert HELD holds -> CONVERTED instead of double-deducting inventory.
      const existingHolds = tx.stockHold
        ? await tx.stockHold.findMany({
            where: {
              order_id: orderId,
              status: { in: ['HELD', 'CONVERTED'] },
            },
            select: { id: true, status: true },
          })
        : [];

      if (existingHolds.length > 0) {
        await tx.stockHold.updateMany({
          where: { order_id: orderId, status: 'HELD' },
          data: { status: 'CONVERTED' },
        });
      } else {
        // Legacy flow without pre-checkout holds: deduct inventory safely now.
        for (const item of order.items) {
          if (item.variant_id) {
            const updatedVar = await tx.productVariant.updateMany({
              where: {
                id: item.variant_id,
                quantity_available: { gte: item.quantity },
              },
              data: { quantity_available: { decrement: item.quantity } },
            });
            if (updatedVar.count === 0) {
              await tx.productVariant.update({
                where: { id: item.variant_id },
                data: { quantity_available: 0 },
              });
            }
          } else if (item.product_id) {
            const updatedProd = await tx.product.updateMany({
              where: {
                id: item.product_id,
                quantity_available: { gte: item.quantity },
              },
              data: { quantity_available: { decrement: item.quantity } },
            });
            if (updatedProd.count === 0) {
              await tx.product.update({
                where: { id: item.product_id },
                data: { quantity_available: 0 },
              });
            }
          }
        }
      }

      // 3. Mark as PAID (which also moves it out of AWAITING_PAYMENT)
      await tx.order.update({
        where: { id: orderId },
        data: { status: 'PAID' },
      });
    });
  }

  private async enqueueOutboxJobsInTx(
    tx: Prisma.TransactionClient,
    jobs: PaymentNotificationOutboxDescriptor[] | undefined,
  ): Promise<PaymentNotificationOutboxDescriptor[]> {
    if (!jobs || jobs.length === 0) return [];
    const outboxClient = (tx as any).paymentNotificationOutbox;
    if (!outboxClient?.createMany) {
      return jobs;
    }

    await outboxClient.createMany({
      data: jobs.map((j) => ({
        job_type: j.job_type,
        dedupe_key: j.dedupe_key,
        payload: j.payload as Prisma.InputJsonValue,
        status: 'PENDING',
      })),
      skipDuplicates: true,
    });

    if (typeof outboxClient.findMany !== 'function') {
      return jobs;
    }

    const keys = jobs.map((j) => j.dedupe_key);
    const pendingRows = await outboxClient.findMany({
      where: {
        dedupe_key: { in: keys },
        status: 'PENDING',
      },
    });
    return pendingRows.map((row: any) => ({
      id: row.id,
      job_type: row.job_type,
      dedupe_key: row.dedupe_key,
      payload: (row.payload ?? {}) as Record<string, any>,
    }));
  }

  private async settleOrderInTransaction(
    tx: Prisma.TransactionClient,
    params: {
      orderId: string;
      transactionId: string;
      reference: string;
      providerRef: string;
      verifiedAmount: Prisma.Decimal | number;
      verifiedCurrency: string;
      verifiedAt: Date;
      reconciledAt?: Date;
      platformFeePercent: number;
      outboxJobs?: PaymentNotificationOutboxDescriptor[];
    },
  ): Promise<{
    ledgerApplied: boolean;
    outboxJobs: PaymentNotificationOutboxDescriptor[];
    escrowEnabled: boolean;
  }> {
    const existingTx = await tx.transaction.findUnique({
      where: { reference: params.reference },
    });
    if (!existingTx) {
      throw new BadRequestException(
        `Transaction not found for reference ${params.reference}`,
      );
    }
    if (existingTx.id !== params.transactionId) {
      throw new BadRequestException(
        'Transaction reference does not match transaction ID.',
      );
    }
    if (isCashTransactionLike(existingTx)) {
      throw new BadRequestException(
        'Cash transactions cannot enter online escrow settlement.',
      );
    }

    const verifiedAmountDec = new Prisma.Decimal(params.verifiedAmount);
    const updatedTx = await tx.transaction.update({
      where: { id: params.transactionId },
      data: {
        status: 'SUCCESS',
        provider: 'PAYSTACK',
        custody: CUSTODY_PLATFORM_ESCROW,
        provider_ref: params.providerRef,
        verified_at: params.verifiedAt,
        verified_amount: verifiedAmountDec,
        verified_currency: params.verifiedCurrency.toUpperCase(),
        ...(params.reconciledAt ? { reconciled_at: params.reconciledAt } : {}),
      },
    });

    const order = await tx.order.findUnique({
      where: { id: params.orderId },
      include: { items: true },
    });

    assertConfirmedOnlineCollection(
      updatedTx,
      order,
      'Cannot settle paid order',
    );

    // 1. Convert HELD stock reservations or deduct inventory once (idempotent)
    const existingHolds = tx.stockHold
      ? await tx.stockHold.findMany({
          where: {
            order_id: params.orderId,
            status: { in: ['HELD', 'CONVERTED'] },
          },
          select: { id: true, status: true },
        })
      : [];

    if (existingHolds.some((h) => h.status === 'HELD')) {
      await tx.stockHold.updateMany({
        where: { order_id: params.orderId, status: 'HELD' },
        data: { status: 'CONVERTED' },
      });
    } else if (
      order &&
      order.status === 'AWAITING_PAYMENT' &&
      existingHolds.length === 0
    ) {
      for (const item of order.items) {
        if (item.variant_id) {
          const updatedVar = await tx.productVariant.updateMany({
            where: {
              id: item.variant_id,
              quantity_available: { gte: item.quantity },
            },
            data: { quantity_available: { decrement: item.quantity } },
          });
          if (updatedVar.count === 0) {
            await tx.productVariant.update({
              where: { id: item.variant_id },
              data: { quantity_available: 0 },
            });
          }
        } else if (item.product_id) {
          const updatedProd = await tx.product.updateMany({
            where: {
              id: item.product_id,
              quantity_available: { gte: item.quantity },
            },
            data: { quantity_available: { decrement: item.quantity } },
          });
          if (updatedProd.count === 0) {
            await tx.product.update({
              where: { id: item.product_id },
              data: { quantity_available: 0 },
            });
          }
        }
      }
    }

    // 2. Transition Order -> PAID idempotently (supports recovery from late CANCELLED too)
    if (
      order &&
      ['AWAITING_PAYMENT', 'PENDING', 'CANCELLED'].includes(
        String(order.status).toUpperCase(),
      )
    ) {
      await tx.order.update({
        where: { id: params.orderId },
        data: { status: 'PAID' },
      });
    }

    // 3. Atomic, idempotent seller ledger & balance snapshot posting
    let sellerId: string | undefined =
      order?.items?.[0]?.seller_id ?? undefined;
    if (!sellerId) {
      const firstItem = await tx.orderItem.findFirst({
        where: { order_id: params.orderId },
        include: { product: { select: { seller_id: true } } },
      });
      sellerId = firstItem?.seller_id ?? firstItem?.product?.seller_id;
    }

    let ledgerApplied = false;
    if (sellerId) {
      const gross = computeSellerGrossFromTx(
        updatedTx.amount,
        (order as any)?.escrow_fee,
      );
      const fee = gross.mul(params.platformFeePercent).div(100);
      const net = gross.sub(fee);

      const primaryInsert = await tx.paymentLedgerEntry.createMany({
        data: [
          {
            seller_id: sellerId,
            transaction_id: params.transactionId,
            reference: `LEDGER_ORDER_CREDIT_${params.reference}`,
            type: 'CREDIT',
            source_type: 'ORDER',
            amount: gross as any,
            description: 'Order payment received',
            metadata: {},
          },
        ],
        skipDuplicates: true,
      });

      if (primaryInsert.count === 1) {
        await tx.paymentLedgerEntry.createMany({
          data: [
            {
              seller_id: sellerId,
              transaction_id: params.transactionId,
              reference: `LEDGER_FEE_${params.reference}`,
              type: 'DEBIT',
              source_type: 'FEE',
              amount: fee as any,
              description: 'Platform fee',
              metadata: {},
            },
          ],
          skipDuplicates: true,
        });
        await this.upsertVendorBalanceSnapshot(
          {
            sellerId,
            pendingDelta: net,
            earnedDelta: gross,
          },
          tx,
        );
        ledgerApplied = true;
      }
    }

    // 4. Persist notification outbox jobs inside the same ACID transaction
    const outboxJobs = await this.enqueueOutboxJobsInTx(tx, params.outboxJobs);

    return {
      ledgerApplied,
      outboxJobs,
      escrowEnabled: (order as any)?.escrow_enabled !== false,
    };
  }

  async settlePaidOrderAtomically(params: {
    orderId: string;
    transactionId: string;
    reference: string;
    providerRef: string;
    verifiedAmount: Prisma.Decimal | number;
    verifiedCurrency: string;
    verifiedAt: Date;
    reconciledAt?: Date;
    platformFeePercent: number;
    outboxJobs?: PaymentNotificationOutboxDescriptor[];
  }) {
    return this.prisma.$transaction((tx) =>
      this.settleOrderInTransaction(tx, params),
    );
  }

  async settleGuestPaymentAtomically(params: {
    paymentId: string;
    providerRef: string;
    verifiedCurrency: string;
    verifiedAt: Date;
    platformFeePercent: number;
    orders: Array<{
      orderId: string;
      transactionId: string;
      reference: string;
      amount: Prisma.Decimal | number;
      outboxJobs?: PaymentNotificationOutboxDescriptor[];
    }>;
    paymentOutboxJobs?: PaymentNotificationOutboxDescriptor[];
  }): Promise<{
    ordersSettled: number;
    outboxJobs: PaymentNotificationOutboxDescriptor[];
    directReleaseOrderIds: string[];
  }> {
    return this.prisma.$transaction(async (tx) => {
      const allOutboxJobs: PaymentNotificationOutboxDescriptor[] = [];
      const directReleaseOrderIds: string[] = [];

      // Settle every seller order first inside the same transaction so a failure
      // on seller #2 rolls back seller #1 and never leaves parent `paid`!
      for (const ord of params.orders) {
        const res = await this.settleOrderInTransaction(tx, {
          orderId: ord.orderId,
          transactionId: ord.transactionId,
          reference: ord.reference,
          providerRef: params.providerRef,
          verifiedAmount: ord.amount,
          verifiedCurrency: params.verifiedCurrency,
          verifiedAt: params.verifiedAt,
          platformFeePercent: params.platformFeePercent,
          outboxJobs: ord.outboxJobs,
        });
        allOutboxJobs.push(...res.outboxJobs);
        if (res.escrowEnabled === false) {
          directReleaseOrderIds.push(ord.orderId);
        }
      }

      await tx.payment.update({
        where: { id: params.paymentId },
        data: {
          state: 'paid',
          paid_at: params.verifiedAt,
          provider_ref: params.providerRef,
          display_text: 'Payment confirmed.',
        },
      });

      const parentOutbox = await this.enqueueOutboxJobsInTx(
        tx,
        params.paymentOutboxJobs,
      );
      allOutboxJobs.push(...parentOutbox);

      return {
        ordersSettled: params.orders.length,
        outboxJobs: allOutboxJobs,
        directReleaseOrderIds,
      };
    });
  }

  async isOrderSettlementComplete(
    orderId: string,
    reference: string,
  ): Promise<boolean> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { status: true },
    });
    if (!order) return false;
    const settledOrderStatuses = [
      'PAID',
      'PROCESSING',
      'SHIPPED',
      'DELIVERED',
      'COMPLETED',
      'REFUNDED',
    ];
    if (!settledOrderStatuses.includes(String(order.status).toUpperCase())) {
      return false;
    }

    if (this.prisma.stockHold?.findMany) {
      const held = await this.prisma.stockHold.findMany({
        where: { order_id: orderId, status: 'HELD' },
        select: { id: true },
      });
      if (held.length > 0) return false;
    }

    if (this.prisma.paymentLedgerEntry?.findUnique) {
      const credit = await this.prisma.paymentLedgerEntry.findUnique({
        where: { reference: `LEDGER_ORDER_CREDIT_${reference}` },
      });
      if (!credit) return false;
    }

    return true;
  }

  async findOrderWithDetails(orderId: string) {
    return this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        buyer: true,
        transaction: {
          include: {
            payout: true,
          },
        },
        items: {
          include: {
            product: {
              include: {
                seller: {
                  include: {
                    user: true,
                  },
                },
              },
            },
            variant: true,
          },
        },
      },
    });
  }

  async findSellerByProfileId(sellerProfileId: string) {
    return this.prisma.sellerProfile.findUnique({
      where: { id: sellerProfileId },
      include: { user: true },
    });
  }

  async findUserById(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, full_name: true },
    });
  }

  /**
   * Returns products from an order whose remaining stock has fallen at or
   * below `threshold`. Used after inventory decrement to ping sellers about
   * items that need restocking. Includes seller email + store name.
   */
  async findLowStockProductsForOrder(orderId: string, threshold = 5) {
    const items = await this.prisma.orderItem.findMany({
      where: { order_id: orderId },
      include: {
        product: {
          select: {
            id: true,
            title: true,
            quantity_available: true,
            image_urls: true,
            seller: {
              select: {
                store_name: true,
                user: { select: { email: true } },
              },
            },
          },
        },
      },
    });

    return items
      .map((it) => it.product)
      .filter((p) => p != null && p.quantity_available <= threshold) as Array<{
      id: string;
      title: string;
      quantity_available: number;
      image_urls: string[];
      seller: {
        store_name: string;
        user: { email: string | null } | null;
      } | null;
    }>;
  }

  async findUserByEmail(email: string) {
    return this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        full_name: true,
        pro_expires_at: true,
        is_pro: true,
      },
    });
  }

  async upgradeUserToPro(userId: string, durationDays: number) {
    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { pro_expires_at: true },
    });
    const now = new Date();
    const base =
      existing?.pro_expires_at &&
      existing.pro_expires_at.getTime() > now.getTime()
        ? existing.pro_expires_at
        : now;
    const nextExpiry = new Date(
      base.getTime() + durationDays * 24 * 60 * 60 * 1000,
    );
    return this.prisma.user.update({
      where: { id: userId },
      data: { is_pro: true, pro_expires_at: nextExpiry },
      select: { id: true, is_pro: true, pro_expires_at: true },
    });
  }

  async createPaymentLog(event: string, payload: any, eventId?: string) {
    return this.prisma.paymentLog.create({
      data: {
        event,
        payload,
        ...(eventId ? { event_id: eventId } : {}),
        status: 'PROCESSING',
        attempts: 1,
        locked_at: new Date(),
      },
    });
  }

  /**
   * Separates webhook receipt from processing completion.
   * - Unseen event_id -> inserts row with status='PROCESSING' and returns action='process'.
   * - Already PROCESSED -> returns action='duplicate'.
   * - Actively PROCESSING within lease -> returns action='in_progress'.
   * - FAILED, RECEIVED, or stale PROCESSING lease -> atomically re-claims and returns action='process'.
   */
  async beginWebhookProcessing(
    event: string,
    payload: any,
    eventId: string,
    staleLeaseMs = 2 * 60 * 1000,
  ): Promise<{
    action: 'process' | 'duplicate' | 'in_progress';
    log: {
      id: string;
      event: string;
      event_id: string | null;
      status?: string;
      attempts?: number;
    } | null;
  }> {
    const now = new Date();
    try {
      const created = await this.prisma.paymentLog.create({
        data: {
          event,
          payload,
          event_id: eventId,
          status: 'PROCESSING',
          attempts: 1,
          locked_at: now,
        },
      });
      return { action: 'process', log: created };
    } catch (err: any) {
      if (err?.code !== 'P2002') {
        throw err;
      }
    }

    if (typeof this.prisma.paymentLog.findUnique !== 'function') {
      return { action: 'duplicate', log: null };
    }

    const existing = await this.prisma.paymentLog.findUnique({
      where: { event_id: eventId },
    });
    if (!existing) {
      return { action: 'duplicate', log: null };
    }

    if (existing.status === 'PROCESSED') {
      return { action: 'duplicate', log: existing };
    }

    const staleBefore = new Date(now.getTime() - staleLeaseMs);
    const leaseActive =
      existing.status === 'PROCESSING' &&
      existing.locked_at != null &&
      existing.locked_at.getTime() > staleBefore.getTime();
    if (leaseActive) {
      return { action: 'in_progress', log: existing };
    }

    if (typeof this.prisma.paymentLog.updateMany !== 'function') {
      return { action: 'process', log: existing };
    }

    const claimed = await this.prisma.paymentLog.updateMany({
      where: {
        id: existing.id,
        OR: [
          { status: { in: ['FAILED', 'RECEIVED'] } },
          { status: 'PROCESSING', locked_at: { lte: staleBefore } },
          { status: 'PROCESSING', locked_at: null },
        ],
      },
      data: {
        status: 'PROCESSING',
        attempts: { increment: 1 },
        locked_at: now,
        last_error: null,
        payload,
      },
    });

    if (claimed.count === 1) {
      return {
        action: 'process',
        log: {
          ...existing,
          status: 'PROCESSING',
          attempts: (existing.attempts ?? 1) + 1,
        },
      };
    }

    return { action: 'in_progress', log: existing };
  }

  async markWebhookProcessed(logId: string) {
    if (typeof this.prisma.paymentLog.update !== 'function') return null;
    return this.prisma.paymentLog.update({
      where: { id: logId },
      data: {
        status: 'PROCESSED',
        processed_at: new Date(),
        locked_at: null,
        last_error: null,
      },
    });
  }

  async markWebhookFailed(logId: string, errorMessage: string) {
    if (typeof this.prisma.paymentLog.update !== 'function') return null;
    return this.prisma.paymentLog.update({
      where: { id: logId },
      data: {
        status: 'FAILED',
        locked_at: null,
        last_error: errorMessage.slice(0, 2000),
      },
    });
  }

  async findRetryableWebhookLogs(
    staleLeaseMs = 2 * 60 * 1000,
    maxAttempts = 5,
    take = 50,
  ) {
    if (typeof this.prisma.paymentLog.findMany !== 'function') return [];
    const staleBefore = new Date(Date.now() - staleLeaseMs);
    return this.prisma.paymentLog.findMany({
      where: {
        attempts: { lt: maxAttempts },
        OR: [
          { status: { in: ['FAILED', 'RECEIVED'] } },
          { status: 'PROCESSING', locked_at: { lte: staleBefore } },
          { status: 'PROCESSING', locked_at: null },
        ],
      },
      orderBy: { created_at: 'asc' },
      take,
    });
  }

  async findPendingOutboxJobs(limit = 50) {
    const outboxClient = (this.prisma as any).paymentNotificationOutbox;
    if (!outboxClient?.findMany) return [];
    return outboxClient.findMany({
      where: {
        OR: [{ status: 'PENDING' }, { status: 'FAILED', attempts: { lt: 5 } }],
      },
      orderBy: { created_at: 'asc' },
      take: limit,
    });
  }

  async markOutboxJobEnqueued(id: string) {
    const outboxClient = (this.prisma as any).paymentNotificationOutbox;
    if (!outboxClient?.update) return null;
    return outboxClient.update({
      where: { id },
      data: {
        status: 'ENQUEUED',
        enqueued_at: new Date(),
      },
    });
  }

  async markOutboxJobCompleted(id: string) {
    const outboxClient = (this.prisma as any).paymentNotificationOutbox;
    if (!outboxClient?.update) return null;
    return outboxClient.update({
      where: { id },
      data: {
        status: 'COMPLETED',
        completed_at: new Date(),
        last_error: null,
      },
    });
  }

  async markOutboxJobAttemptFailed(
    id: string,
    lastError: string,
    isDeadLetter: boolean,
  ) {
    const outboxClient = (this.prisma as any).paymentNotificationOutbox;
    if (!outboxClient?.update) return null;
    return outboxClient.update({
      where: { id },
      data: {
        status: isDeadLetter ? 'DEAD_LETTER' : 'FAILED',
        attempts: { increment: 1 },
        last_error: lastError.slice(0, 2000),
      },
    });
  }

  async getSellerProfile(id: string) {
    return this.prisma.sellerProfile.findUnique({
      where: { id },
    });
  }

  async getSellerProfileByUserId(userId: string) {
    return this.prisma.sellerProfile.findUnique({
      where: { user_id: userId },
    });
  }

  async updateSellerSubaccount(id: string, subaccountCode: string) {
    return this.prisma.sellerProfile.update({
      where: { id },
      data: { paystack_subaccount_code: subaccountCode },
    });
  }

  async createSubaccountRetry(sellerId: string, lastError: string) {
    return this.prisma.subaccountRetry.create({
      data: {
        seller_id: sellerId,
        last_error: lastError,
        status: 'PENDING',
        attempts: 1,
      },
    });
  }

  async updateSubaccountRetry(
    id: string,
    data: { attempts?: number; last_error?: string; status?: string },
  ) {
    return this.prisma.subaccountRetry.update({
      where: { id },
      data,
    });
  }

  async findPendingSubaccountRetry(sellerId: string) {
    return this.prisma.subaccountRetry.findFirst({
      where: { seller_id: sellerId, status: 'PENDING' },
    });
  }

  async findPromotionPaymentByReference(reference: string) {
    return this.prisma.productPromotionPayment.findUnique({
      where: { reference },
      include: { product: true },
    });
  }

  async markPromotionPaymentSuccessful(
    reference: string,
    providerRef?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const payment = await tx.productPromotionPayment.findUnique({
        where: { reference },
      });

      if (!payment) return null;
      if (payment.status === 'SUCCESS') return payment;

      const updatedPayment = await tx.productPromotionPayment.update({
        where: { reference },
        data: {
          status: 'SUCCESS',
          paid_at: new Date(),
          consumed_at: new Date(),
          provider_ref: providerRef,
        },
      });

      if (payment.product_id) {
        await tx.product.update({
          where: { id: payment.product_id },
          data: { is_featured: true },
        });
      }

      return updatedPayment;
    });
  }

  async markPromotionPaymentFailed(reference: string, providerRef?: string) {
    return this.prisma.productPromotionPayment.updateMany({
      where: { reference, status: 'PENDING' },
      data: {
        status: 'FAILED',
        provider_ref: providerRef,
      },
    });
  }

  async findSellerByOrder(orderId: string) {
    const item = await this.prisma.orderItem.findFirst({
      where: { order_id: orderId },
      include: {
        product: {
          select: { seller_id: true },
        },
      },
    });

    return item?.seller_id ?? item?.product?.seller_id;
  }

  async createLedgerEntry(data: {
    seller_id: string;
    transaction_id?: string;
    payout_id?: string;
    reference: string;
    type: 'CREDIT' | 'DEBIT';
    source_type:
      | 'ORDER'
      | 'PROMOTION'
      | 'ADJUSTMENT'
      | 'FEE'
      | 'PAYOUT'
      | 'REFUND';
    amount: Prisma.Decimal | number;
    description?: string;
    metadata?: Prisma.InputJsonValue;
  }) {
    return this.prisma.paymentLedgerEntry.create({
      data: {
        seller_id: data.seller_id,
        transaction_id: data.transaction_id,
        payout_id: data.payout_id,
        reference: data.reference,
        type: data.type,
        source_type: data.source_type,
        amount: data.amount as any,
        description: data.description,
        metadata: data.metadata ?? {},
      },
    });
  }

  async findLedgerEntryByReference(reference: string) {
    return this.prisma.paymentLedgerEntry.findUnique({
      where: { reference },
    });
  }

  async findPayoutByTransactionId(transactionId: string) {
    return this.prisma.payout.findUnique({
      where: { transaction_id: transactionId },
    });
  }

  /**
   * Atomically claims an order's online escrow transaction under a row-level
   * lock (`SELECT ... FOR UPDATE`), rechecks disputes, active refunds, and
   * confirmed online collection invariants under that lock, creates the unique
   * `Payout` intent row with a stable deterministic reference
   * (`PAYOUT_TXN_<transactionId>`), records `LEDGER_ESCROW_RELEASE_<txId>`,
   * moves `pending_balance -> available_balance`, updates `payout_status`, and
   * optionally transitions `Order -> COMPLETED` — ALL in ONE database
   * transaction.
   */
  async claimAndReleaseEscrowAtomically(params: {
    orderId: string;
    platformFeePercent: number;
    releaseReason?:
      | 'BUYER_CONFIRMED'
      | 'AUTO_RELEASED_3D'
      | 'ADMIN_RELEASED'
      | 'DIRECT_NO_ESCROW';
    buyerConfirmedAt?: Date;
    completeOrder?: boolean;
    mode?: 'AUTO' | 'MANUAL';
  }): Promise<EscrowReleaseResult> {
    return this.prisma.$transaction(async (tx) => {
      // 1. Serialize concurrent callers (buyer confirmation, scheduled sweep,
      //    admin action) on the transaction row using FOR UPDATE.
      if (typeof (tx as any).$queryRaw === 'function') {
        if (UUID_RE.test(params.orderId)) {
          await (tx as any).$queryRaw(
            Prisma.sql`SELECT id FROM transactions WHERE order_id = ${params.orderId}::uuid FOR UPDATE`,
          );
        } else {
          await (tx as any).$queryRaw(
            Prisma.sql`SELECT id FROM transactions WHERE order_id::text = ${params.orderId} FOR UPDATE`,
          );
        }
      }

      // 2. Re-read order, transaction, payout, and dispute state under the lock
      const order = await tx.order.findUnique({
        where: { id: params.orderId },
        include: {
          transaction: {
            include: {
              payout: true,
            },
          },
          return_request: true,
          items: {
            include: {
              product: { select: { seller_id: true } },
            },
          },
        },
      });

      if (!order || !order.transaction) {
        return {
          outcome: 'SKIPPED_NOT_FOUND',
          orderId: params.orderId,
          reason: 'Order or payment transaction not found.',
        };
      }

      const txn = order.transaction;

      if (isCashTransactionLike(txn)) {
        return {
          outcome: 'SKIPPED_CASH',
          orderId: order.id,
          transactionId: txn.id,
          reason: 'Cash/seller-direct order is not held by platform escrow.',
        };
      }

      // 3. Check if payout intent already exists under the lock
      const existingPayout =
        txn.payout ??
        (tx.payout?.findUnique
          ? await tx.payout.findUnique({
              where: { transaction_id: txn.id },
            })
          : null);
      if (existingPayout) {
        if (
          params.completeOrder &&
          !['COMPLETED', 'CANCELLED', 'REFUNDED'].includes(
            String(order.status).toUpperCase(),
          )
        ) {
          await tx.order.update({
            where: { id: order.id },
            data: {
              status: 'COMPLETED',
              ...(params.buyerConfirmedAt && !order.buyer_confirmed_at
                ? { buyer_confirmed_at: params.buyerConfirmedAt }
                : {}),
              ...(params.releaseReason && !order.escrow_release_reason
                ? { escrow_release_reason: params.releaseReason }
                : {}),
            },
          });
        }
        return {
          outcome: 'ALREADY_RELEASED',
          orderId: order.id,
          transactionId: txn.id,
          sellerId: existingPayout.seller_id,
          payout: existingPayout,
          shouldDispatchTransfer: false,
          reason: 'Escrow has already been released for this order.',
        };
      }

      // 4. Recheck order status under the lock
      const upperOrderStatus = String(order.status || '').toUpperCase();
      if (
        ['CANCELLED', 'REFUNDED', 'AWAITING_PAYMENT'].includes(upperOrderStatus)
      ) {
        return {
          outcome: 'SKIPPED_UNELIGIBLE',
          orderId: order.id,
          transactionId: txn.id,
          reason: `Cannot release escrow for an order in status ${order.status}.`,
        };
      }

      // 5. Recheck disputes under the same lock
      const returnRequest =
        order.return_request ??
        (tx.returnRequest?.findUnique
          ? await tx.returnRequest.findUnique({
              where: { order_id: order.id },
            })
          : null);
      if (
        returnRequest &&
        DISPUTE_BLOCKING_STATUSES.has(
          String(returnRequest.status || '').toUpperCase(),
        )
      ) {
        return {
          outcome: 'SKIPPED_DISPUTE_HOLD',
          orderId: order.id,
          transactionId: txn.id,
          reason: `Escrow release blocked by active return/dispute (${returnRequest.status}).`,
        };
      }

      // 6. Recheck active or completed refunds under the same lock
      if (tx.refund?.findFirst) {
        const activeRefund = await tx.refund.findFirst({
          where: {
            transaction_id: txn.id,
            status: { in: ['PENDING', 'PROCESSING', 'SUCCESS'] },
          },
        });
        if (activeRefund) {
          return {
            outcome: 'SKIPPED_REFUND_ACTIVE',
            orderId: order.id,
            transactionId: txn.id,
            reason: `Escrow release blocked by refund ${activeRefund.reference} (${activeRefund.status}).`,
          };
        }
      }

      // 7. Enforce confirmed online collection & funding ledger entry under the lock
      const collectionCheck = validateConfirmedOnlineCollection(txn, order);
      if (!collectionCheck.ok) {
        return {
          outcome: 'SKIPPED_UNELIGIBLE',
          orderId: order.id,
          transactionId: txn.id,
          reason: collectionCheck.reason,
        };
      }

      if (tx.paymentLedgerEntry?.findUnique) {
        const fundingEntry = await tx.paymentLedgerEntry.findUnique({
          where: { reference: `LEDGER_ORDER_CREDIT_${txn.reference}` },
        });
        if (!fundingEntry) {
          return {
            outcome: 'SKIPPED_UNELIGIBLE',
            orderId: order.id,
            transactionId: txn.id,
            reason:
              'Order has no confirmed online escrow funding ledger entry.',
          };
        }
      }

      // 8. Resolve seller and compute net release amount
      let sellerId: string | undefined =
        order.items?.[0]?.seller_id ??
        order.items?.[0]?.product?.seller_id ??
        undefined;
      if (!sellerId && tx.orderItem?.findFirst) {
        const firstItem = await tx.orderItem.findFirst({
          where: { order_id: order.id },
          include: { product: { select: { seller_id: true } } },
        });
        sellerId = firstItem?.seller_id ?? firstItem?.product?.seller_id;
      }
      if (!sellerId) {
        return {
          outcome: 'SKIPPED_UNELIGIBLE',
          orderId: order.id,
          transactionId: txn.id,
          reason: 'Seller not found for order.',
        };
      }

      const gross = computeSellerGrossFromTx(
        txn.amount,
        (order as any)?.escrow_fee,
      );
      const fee = gross.mul(params.platformFeePercent).div(100);
      const net = gross.sub(fee);

      const seller = tx.sellerProfile?.findUnique
        ? await tx.sellerProfile.findUnique({ where: { id: sellerId } })
        : null;
      const requestedMode = params.mode ?? 'AUTO';
      const isEligibleForAuto =
        requestedMode === 'AUTO' &&
        Boolean(
          seller?.paystack_subaccount_code &&
          seller?.bank_code &&
          seller?.account_number,
        );

      // 9. Create the unique Payout intent row FIRST with a stable deterministic
      //    reference (`PAYOUT_TXN_<transactionId>`) inside this transaction.
      const stableReference = `PAYOUT_TXN_${txn.id}`;
      const payout = await tx.payout.create({
        data: {
          seller_id: sellerId,
          transaction_id: txn.id,
          reference: stableReference,
          amount: net as any,
          mode: isEligibleForAuto ? 'AUTO' : 'MANUAL',
          status: isEligibleForAuto ? 'PROCESSING' : 'PENDING',
          ...(isEligibleForAuto
            ? {}
            : {
                failure_reason:
                  'Seller payout setup incomplete; queued for manual processing',
              }),
        },
      });

      // 10. Record unique escrow-release ledger entry and move pending -> available
      //     atomically in the SAME transaction as the Payout intent creation.
      const ledgerInsert = await tx.paymentLedgerEntry.createMany({
        data: [
          {
            seller_id: sellerId,
            transaction_id: txn.id,
            payout_id: payout.id,
            reference: `LEDGER_ESCROW_RELEASE_${txn.id}`,
            type: 'CREDIT',
            source_type: 'ADJUSTMENT',
            amount: net as any,
            description: 'Escrow released from pending to available balance',
            metadata: {
              action: 'escrow_release',
              bucket_transfer: true,
              payout_reference: stableReference,
            },
          },
        ],
        skipDuplicates: true,
      });

      if (ledgerInsert.count === 1) {
        await this.upsertVendorBalanceSnapshot(
          {
            sellerId,
            pendingDelta: net.negated(),
            availableDelta: net,
          },
          tx,
        );
      }

      // 11. Update Transaction.payout_status and Order completion atomically
      await tx.transaction.update({
        where: { id: txn.id },
        data: { payout_status: isEligibleForAuto ? 'PROCESSING' : 'PENDING' },
      });

      if (params.completeOrder) {
        const orderUpdate: Record<string, any> = {};
        if (upperOrderStatus !== 'COMPLETED') {
          orderUpdate.status = 'COMPLETED';
        }
        if (params.buyerConfirmedAt && !order.buyer_confirmed_at) {
          orderUpdate.buyer_confirmed_at = params.buyerConfirmedAt;
        }
        if (params.releaseReason && !order.escrow_release_reason) {
          orderUpdate.escrow_release_reason = params.releaseReason;
        }
        if (Object.keys(orderUpdate).length > 0) {
          await tx.order.update({
            where: { id: order.id },
            data: orderUpdate,
          });
        }
      }

      return {
        outcome: 'RELEASED',
        orderId: order.id,
        transactionId: txn.id,
        sellerId,
        payout,
        shouldDispatchTransfer: isEligibleForAuto,
      };
    });
  }

  async findVendorBalanceSnapshot(
    sellerId: string,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    return client.vendorBalanceSnapshot.findUnique({
      where: { seller_id: sellerId },
    });
  }

  async upsertVendorBalanceSnapshot(
    input: {
      sellerId: string;
      availableDelta?: Prisma.Decimal | number;
      pendingDelta?: Prisma.Decimal | number;
      earnedDelta?: Prisma.Decimal | number;
      withdrawnDelta?: Prisma.Decimal | number;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    const availableDec = new Prisma.Decimal(input.availableDelta ?? 0);
    const pendingDec = new Prisma.Decimal(input.pendingDelta ?? 0);
    const earnedDec = new Prisma.Decimal(input.earnedDelta ?? 0);
    const withdrawnDec = new Prisma.Decimal(input.withdrawnDelta ?? 0);

    const hasAvailable = !availableDec.isZero();
    const hasPending = !pendingDec.isZero();
    const hasEarned = !earnedDec.isZero();
    const hasWithdrawn = !withdrawnDec.isZero();

    // Use a single atomic PostgreSQL INSERT ... ON CONFLICT DO UPDATE so
    // first-snapshot creation and concurrent credits/debits never lose updates
    // or clobber unchanged balance columns.
    if (typeof (client as any).$queryRaw === 'function') {
      const updateClauses: Prisma.Sql[] = [];
      if (hasAvailable) {
        updateClauses.push(
          Prisma.sql`available_balance = vendor_balance_snapshots.available_balance + ${availableDec}`,
        );
      }
      if (hasPending) {
        updateClauses.push(
          Prisma.sql`pending_balance = vendor_balance_snapshots.pending_balance + ${pendingDec}`,
        );
      }
      if (hasEarned) {
        updateClauses.push(
          Prisma.sql`total_earned = vendor_balance_snapshots.total_earned + ${earnedDec}`,
        );
      }
      if (hasWithdrawn) {
        updateClauses.push(
          Prisma.sql`total_withdrawn = vendor_balance_snapshots.total_withdrawn + ${withdrawnDec}`,
        );
      }
      updateClauses.push(Prisma.sql`updated_at = NOW()`);

      const rows = await client.$queryRaw<
        Array<{
          id: string;
          seller_id: string;
          available_balance: Prisma.Decimal | string | number;
          pending_balance: Prisma.Decimal | string | number;
          total_earned: Prisma.Decimal | string | number;
          total_withdrawn: Prisma.Decimal | string | number;
          currency: string;
          updated_at: Date;
        }>
      >(Prisma.sql`
        INSERT INTO vendor_balance_snapshots (
          id,
          seller_id,
          available_balance,
          pending_balance,
          total_earned,
          total_withdrawn,
          currency,
          updated_at
        )
        VALUES (
          gen_random_uuid(),
          ${input.sellerId}::uuid,
          ${availableDec},
          ${pendingDec},
          ${earnedDec},
          ${withdrawnDec},
          'GHS',
          NOW()
        )
        ON CONFLICT (seller_id) DO UPDATE SET
          ${Prisma.join(updateClauses, ', ')}
        RETURNING
          id,
          seller_id,
          available_balance,
          pending_balance,
          total_earned,
          total_withdrawn,
          currency,
          updated_at
      `);

      const row = rows[0];
      return {
        ...row,
        available_balance: new Prisma.Decimal(row.available_balance),
        pending_balance: new Prisma.Decimal(row.pending_balance),
        total_earned: new Prisma.Decimal(row.total_earned),
        total_withdrawn: new Prisma.Decimal(row.total_withdrawn),
      };
    }

    // Fallback for lightweight unit-test Prisma mocks without $queryRaw
    return client.vendorBalanceSnapshot.upsert({
      where: { seller_id: input.sellerId },
      create: {
        seller_id: input.sellerId,
        available_balance: availableDec,
        pending_balance: pendingDec,
        total_earned: earnedDec,
        total_withdrawn: withdrawnDec,
      },
      update: {
        ...(hasAvailable
          ? { available_balance: { increment: availableDec } }
          : {}),
        ...(hasPending ? { pending_balance: { increment: pendingDec } } : {}),
        ...(hasEarned ? { total_earned: { increment: earnedDec } } : {}),
        ...(hasWithdrawn
          ? { total_withdrawn: { increment: withdrawnDec } }
          : {}),
      },
    });
  }

  async postLedgerEntriesAndApplyBalance(input: {
    entries: Array<{
      seller_id: string;
      transaction_id?: string;
      payout_id?: string;
      reference: string;
      type: 'CREDIT' | 'DEBIT';
      source_type:
        | 'ORDER'
        | 'PROMOTION'
        | 'ADJUSTMENT'
        | 'FEE'
        | 'PAYOUT'
        | 'REFUND';
      amount: Prisma.Decimal | number;
      description?: string;
      metadata?: Prisma.InputJsonValue;
    }>;
    balanceDelta: {
      sellerId: string;
      availableDelta?: Prisma.Decimal | number;
      pendingDelta?: Prisma.Decimal | number;
      earnedDelta?: Prisma.Decimal | number;
      withdrawnDelta?: Prisma.Decimal | number;
    };
  }): Promise<{
    applied: boolean;
    snapshot: {
      id?: string;
      seller_id: string;
      available_balance: Prisma.Decimal;
      pending_balance: Prisma.Decimal;
      total_earned: Prisma.Decimal;
      total_withdrawn: Prisma.Decimal;
      currency?: string;
      updated_at?: Date;
    } | null;
  }> {
    if (!input.entries.length) {
      const snapshot = await this.upsertVendorBalanceSnapshot(
        input.balanceDelta,
      );
      return { applied: true, snapshot };
    }

    return this.prisma.$transaction(async (tx) => {
      const [primary, ...secondary] = input.entries;
      const toRow = (entry: (typeof input.entries)[number]) => ({
        seller_id: entry.seller_id,
        transaction_id: entry.transaction_id,
        payout_id: entry.payout_id,
        reference: entry.reference,
        type: entry.type,
        source_type: entry.source_type,
        amount: entry.amount as any,
        description: entry.description,
        metadata: entry.metadata ?? {},
      });

      const primaryInsert = await tx.paymentLedgerEntry.createMany({
        data: [toRow(primary)],
        skipDuplicates: true,
      });

      if (primaryInsert.count === 0) {
        const existingSnapshot = await tx.vendorBalanceSnapshot.findUnique({
          where: { seller_id: input.balanceDelta.sellerId },
        });
        return { applied: false, snapshot: existingSnapshot };
      }

      if (secondary.length > 0) {
        await tx.paymentLedgerEntry.createMany({
          data: secondary.map(toRow),
          skipDuplicates: true,
        });
      }

      const snapshot = await this.upsertVendorBalanceSnapshot(
        input.balanceDelta,
        tx,
      );

      return { applied: true, snapshot };
    });
  }

  async releasePendingBalanceAtomically(input: {
    sellerId: string;
    requestedAmount?: number;
    reference: string;
    reason: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      let pendingNow = new Prisma.Decimal(0);
      if (typeof (tx as any).$queryRaw === 'function') {
        const locked = await tx.$queryRaw<
          Array<{ pending_balance: Prisma.Decimal | string | number }>
        >(Prisma.sql`
          SELECT pending_balance
          FROM vendor_balance_snapshots
          WHERE seller_id = ${input.sellerId}::uuid
          FOR UPDATE
        `);
        if (locked[0]) {
          pendingNow = new Prisma.Decimal(locked[0].pending_balance);
        }
      } else {
        const snap = await tx.vendorBalanceSnapshot.findUnique({
          where: { seller_id: input.sellerId },
        });
        if (snap) {
          pendingNow = new Prisma.Decimal(snap.pending_balance);
        }
      }

      if (pendingNow.lte(0)) {
        return { releasedAmount: new Prisma.Decimal(0), snapshot: null };
      }

      const requested =
        input.requestedAmount !== undefined && input.requestedAmount > 0
          ? new Prisma.Decimal(input.requestedAmount.toFixed(2))
          : pendingNow;
      const releaseDec = requested.gt(pendingNow) ? pendingNow : requested;

      const inserted = await tx.paymentLedgerEntry.createMany({
        data: [
          {
            seller_id: input.sellerId,
            reference: input.reference,
            type: 'CREDIT',
            source_type: 'ADJUSTMENT',
            amount: releaseDec as any,
            description: `Pending escrow released to available: ${input.reason}`,
            metadata: { action: 'release_pending', reason: input.reason },
          },
        ],
        skipDuplicates: true,
      });

      if (inserted.count === 0) {
        const existing = await tx.vendorBalanceSnapshot.findUnique({
          where: { seller_id: input.sellerId },
        });
        return { releasedAmount: new Prisma.Decimal(0), snapshot: existing };
      }

      const snapshot = await this.upsertVendorBalanceSnapshot(
        {
          sellerId: input.sellerId,
          pendingDelta: releaseDec.negated(),
          availableDelta: releaseDec,
        },
        tx,
      );

      return { releasedAmount: releaseDec, snapshot };
    });
  }

  async createPayout(data: {
    seller_id: string;
    transaction_id?: string;
    reference: string;
    amount: Prisma.Decimal;
    mode: 'AUTO' | 'MANUAL';
    status?: 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'FAILED';
    failure_reason?: string;
    metadata?: Prisma.InputJsonValue;
  }) {
    return this.prisma.payout.create({
      data: {
        seller_id: data.seller_id,
        transaction_id: data.transaction_id,
        reference: data.reference,
        amount: data.amount,
        mode: data.mode,
        status: data.status ?? 'PENDING',
        failure_reason: data.failure_reason,
        metadata: data.metadata ?? {},
      },
    });
  }

  async updatePayoutStatus(
    id: string,
    status: 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'FAILED',
    payload?: {
      provider_ref?: string;
      failure_reason?: string | null;
      processed_at?: Date;
      metadata?: Record<string, any>;
    },
  ) {
    return this.prisma.payout.update({
      where: { id },
      data: {
        status,
        ...(payload?.provider_ref !== undefined
          ? { provider_ref: payload.provider_ref }
          : {}),
        ...(payload?.failure_reason !== undefined
          ? { failure_reason: payload.failure_reason }
          : {}),
        ...(payload?.processed_at !== undefined
          ? { processed_at: payload.processed_at }
          : {}),
        ...(payload?.metadata !== undefined
          ? { metadata: payload.metadata as any }
          : {}),
      },
    });
  }

  async listSellerSubaccounts(params: {
    search?: string;
    status?: string;
    page: number;
    limit: number;
  }) {
    const where: any = {};
    if (params.search && params.search.trim()) {
      const q = params.search.trim();
      where.OR = [
        { store_name: { contains: q, mode: 'insensitive' } },
        { store_link: { contains: q, mode: 'insensitive' } },
        { bank_name: { contains: q, mode: 'insensitive' } },
        { account_number: { contains: q, mode: 'insensitive' } },
        { paystack_subaccount_code: { contains: q, mode: 'insensitive' } },
        { user: { email: { contains: q, mode: 'insensitive' } } },
      ];
    }
    if (params.status === 'ACTIVE') {
      where.paystack_subaccount_code = { not: null };
    } else if (params.status === 'MISSING') {
      where.paystack_subaccount_code = null;
      where.bank_code = { not: null };
      where.account_number = { not: null };
    } else if (params.status === 'UNCONFIGURED') {
      where.OR = [{ bank_code: null }, { account_number: null }];
    }

    const skip = (params.page - 1) * params.limit;
    const [sellers, total, retries] = await Promise.all([
      this.prisma.sellerProfile.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              full_name: true,
              email: true,
              is_verified: true,
              is_suspended: true,
            },
          },
          balance_snapshot: true,
        },
        orderBy: { updated_at: 'desc' },
        skip,
        take: params.limit,
      }),
      this.prisma.sellerProfile.count({ where }),
      this.prisma.subaccountRetry.findMany({
        orderBy: { updated_at: 'desc' },
        take: 500,
      }),
    ]);

    const retryBySeller = new Map<string, (typeof retries)[number]>();
    for (const r of retries) {
      if (!retryBySeller.has(r.seller_id)) {
        retryBySeller.set(r.seller_id, r);
      }
    }

    const items = sellers.map((s) => {
      const retry = retryBySeller.get(s.id) || null;
      const hasBank = Boolean(s.bank_code && s.account_number);
      const subaccount_status = s.paystack_subaccount_code
        ? 'ACTIVE'
        : !hasBank
          ? 'UNCONFIGURED'
          : retry?.status === 'FAILED'
            ? 'FAILED'
            : 'PENDING_RETRY';

      return {
        seller_id: s.id,
        user_id: s.user_id,
        store_name: s.store_name,
        store_link: s.store_link,
        is_seller_verified: s.is_seller_verified,
        onboarding_completed: s.onboarding_completed,
        bank_name: s.bank_name,
        bank_code: s.bank_code,
        account_number: s.account_number,
        paystack_subaccount_code: s.paystack_subaccount_code,
        subaccount_status,
        retry: retry
          ? {
              id: retry.id,
              attempts: retry.attempts,
              last_error: retry.last_error,
              status: retry.status,
              updated_at: retry.updated_at,
            }
          : null,
        balance: s.balance_snapshot
          ? {
              available: Number(s.balance_snapshot.available_balance || 0),
              pending: Number(s.balance_snapshot.pending_balance || 0),
              withdrawn: Number(s.balance_snapshot.total_withdrawn || 0),
            }
          : { available: 0, pending: 0, withdrawn: 0 },
        owner: s.user,
      };
    });

    return { items, total };
  }

  async findRetryableSubaccounts() {
    return this.prisma.sellerProfile.findMany({
      where: {
        paystack_subaccount_code: null,
        bank_code: { not: null },
        account_number: { not: null },
      },
      select: { id: true, store_name: true },
      take: 100,
    });
  }

  async getPayoutById(id: string) {
    return this.prisma.payout.findUnique({
      where: { id },
      include: {
        seller: {
          include: {
            user: {
              select: { id: true, email: true, full_name: true },
            },
          },
        },
        transaction: {
          include: {
            order: {
              select: {
                id: true,
                total_amount: true,
                customer_name: true,
                customer_phone: true,
                created_at: true,
              },
            },
          },
        },
      },
    });
  }

  async getPayoutByReference(reference: string) {
    return this.prisma.payout.findUnique({
      where: { reference },
      include: {
        seller: {
          include: {
            user: {
              select: { id: true, email: true, full_name: true },
            },
          },
        },
        transaction: {
          include: {
            order: {
              select: {
                id: true,
                total_amount: true,
                customer_name: true,
                customer_phone: true,
                created_at: true,
              },
            },
          },
        },
      },
    });
  }

  async listPayouts(params: {
    sellerId?: string;
    status?: string;
    page: number;
    limit: number;
  }) {
    const where: any = {
      ...(params.sellerId ? { seller_id: params.sellerId } : {}),
      ...(params.status ? { status: params.status } : {}),
    };
    const skip = (params.page - 1) * params.limit;
    const [items, total] = await Promise.all([
      this.prisma.payout.findMany({
        where,
        include: {
          transaction: {
            include: {
              order: {
                select: {
                  id: true,
                  customer_name: true,
                  customer_phone: true,
                },
              },
            },
          },
          seller: {
            select: {
              id: true,
              store_name: true,
              bank_name: true,
              bank_code: true,
              account_number: true,
              paystack_subaccount_code: true,
              user: {
                select: {
                  email: true,
                  full_name: true,
                },
              },
            },
          },
        },
        orderBy: { created_at: 'desc' },
        skip,
        take: params.limit,
      }),
      this.prisma.payout.count({ where }),
    ]);

    const enriched = items.map((p) => {
      const net = Number(p.amount || 0);
      const gross = p.transaction?.amount
        ? Number(p.transaction.amount)
        : Number((net / 0.96).toFixed(2));
      const fee = Number((gross * 0.04).toFixed(2));
      return {
        ...p,
        net_amount: net,
        gross_amount: gross,
        platform_fee_percent: 4,
        platform_fee: fee,
      };
    });

    return { items: enriched, total };
  }

  async listTransactions(params: {
    sellerId?: string;
    status?: string;
    page: number;
    limit: number;
  }) {
    const where: any = {
      ...(params.status ? { status: params.status } : {}),
    };
    if (params.sellerId) {
      where.order = {
        items: {
          some: {
            seller_id: params.sellerId,
          },
        },
      };
    }
    const skip = (params.page - 1) * params.limit;
    let rawItems: any[] = [];
    let total = 0;
    try {
      [rawItems, total] = await Promise.all([
        this.prisma.transaction.findMany({
          where,
          include: {
            order: {
              include: {
                buyer: {
                  select: {
                    id: true,
                    full_name: true,
                    email: true,
                    phone_e164: true,
                  },
                },
                items: {
                  include: {
                    product: {
                      select: {
                        id: true,
                        title: true,
                        seller_id: true,
                        seller: {
                          select: {
                            id: true,
                            store_name: true,
                            store_link: true,
                            paystack_subaccount_code: true,
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            payout: true,
          },
          orderBy: { created_at: 'desc' },
          skip,
          take: params.limit,
        }),
        this.prisma.transaction.count({ where }),
      ]);
    } catch (error) {
      if (!this.isMissingColumnError(error)) throw error;
      [rawItems, total] = await Promise.all([
        this.prisma.transaction.findMany({
          where,
          select: {
            id: true,
            order_id: true,
            reference: true,
            amount: true,
            status: true,
            provider: true,
            provider_ref: true,
            metadata: true,
            created_at: true,
            updated_at: true,
            order: true,
          },
          orderBy: { created_at: 'desc' },
          skip,
          take: params.limit,
        }),
        this.prisma.transaction.count({ where }),
      ]);
    }

    const items = rawItems.map((tx) => {
      const isCash = isCashTransactionLike(tx);
      const gross = Number(tx.amount || 0);
      const fee = isCash ? 0 : Number((gross * 0.04).toFixed(2));
      const net = isCash ? gross : Number((gross - fee).toFixed(2));
      const firstItem = tx.order?.items?.[0];
      const seller = firstItem?.product?.seller;
      const payerName =
        tx.order?.customer_name || tx.order?.buyer?.full_name || 'Customer';
      const payerPhone =
        tx.order?.customer_phone || tx.order?.buyer?.phone_e164 || null;

      return {
        ...tx,
        custody: isCash
          ? CUSTODY_SELLER_DIRECT
          : tx.custody || CUSTODY_PLATFORM_ESCROW,
        escrow_released: isCash ? false : Boolean(tx.payout),
        gross_amount: gross,
        platform_fee_percent: isCash ? 0 : 4,
        platform_fee: fee,
        net_amount: net,
        payer: {
          name: payerName,
          phone: payerPhone,
        },
        receiver: {
          store_name: seller?.store_name || 'Verndly Store',
          subaccount: seller?.paystack_subaccount_code || null,
        },
      };
    });

    return { items, total };
  }

  async getTransactionById(id: string) {
    try {
      return await this.prisma.transaction.findUnique({
        where: { id },
        include: { order: true, payout: true, ledger_entries: true },
      });
    } catch (error) {
      if (!this.isMissingColumnError(error)) throw error;
      return this.prisma.transaction.findUnique({
        where: { id },
        select: {
          id: true,
          order_id: true,
          reference: true,
          amount: true,
          status: true,
          provider: true,
          provider_ref: true,
          metadata: true,
          created_at: true,
          updated_at: true,
          order: true,
        },
      });
    }
  }

  async reconcileTransaction(id: string, status: string) {
    try {
      return await this.prisma.transaction.update({
        where: { id },
        data: { status, reconciled_at: new Date() },
      });
    } catch (error) {
      if (!this.isMissingColumnError(error)) throw error;
      return this.prisma.transaction.update({
        where: { id },
        data: { status },
        select: {
          id: true,
          order_id: true,
          reference: true,
          amount: true,
          status: true,
          provider: true,
          provider_ref: true,
          metadata: true,
          created_at: true,
          updated_at: true,
        },
      });
    }
  }

  async listHistory(params: {
    sellerId?: string;
    page: number;
    limit: number;
  }) {
    const skip = (params.page - 1) * params.limit;
    const whereLedger = params.sellerId ? { seller_id: params.sellerId } : {};
    const wherePayout = params.sellerId ? { seller_id: params.sellerId } : {};
    const whereTx: any = {};
    if (params.sellerId) {
      whereTx.order = {
        items: { some: { seller_id: params.sellerId } },
      };
    }

    let ledger: any[] = [];
    let payouts: any[] = [];
    let transactions: any[] = [];
    try {
      [ledger, payouts, transactions] = await Promise.all([
        this.prisma.paymentLedgerEntry.findMany({
          where: whereLedger,
          orderBy: { created_at: 'desc' },
          skip,
          take: params.limit,
        }),
        this.prisma.payout.findMany({
          where: wherePayout,
          orderBy: { created_at: 'desc' },
          skip,
          take: params.limit,
        }),
        this.prisma.transaction.findMany({
          where: whereTx,
          orderBy: { created_at: 'desc' },
          skip,
          take: params.limit,
        }),
      ]);
    } catch (error) {
      if (!this.isMissingColumnError(error)) throw error;
      transactions = await this.prisma.transaction.findMany({
        where: whereTx,
        select: {
          id: true,
          order_id: true,
          reference: true,
          amount: true,
          status: true,
          provider: true,
          provider_ref: true,
          metadata: true,
          created_at: true,
          updated_at: true,
        },
        orderBy: { created_at: 'desc' },
        skip,
        take: params.limit,
      });
    }

    return { ledger, payouts, transactions };
  }

  async listPromotionPayments(params: {
    sellerId?: string;
    status?: string;
    page: number;
    limit: number;
  }) {
    const where: any = {
      ...(params.sellerId ? { seller_id: params.sellerId } : {}),
      ...(params.status ? { status: params.status } : {}),
    };
    const skip = (params.page - 1) * params.limit;
    const [items, total] = await Promise.all([
      this.prisma.productPromotionPayment.findMany({
        where,
        include: { product: true },
        orderBy: { created_at: 'desc' },
        skip,
        take: params.limit,
      }),
      this.prisma.productPromotionPayment.count({ where }),
    ]);

    return { items, total };
  }

  async createRefund(data: {
    order_id: string;
    transaction_id: string;
    reference: string;
    idempotency_key?: string;
    amount: Prisma.Decimal | number;
    currency?: string;
    status?: 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'FAILED';
    reason?: string;
    provider?: string;
    provider_ref?: string;
    provider_status?: string;
    failure_reason?: string;
    finalized_at?: Date;
    customer_note?: string;
    merchant_note?: string;
  }) {
    return this.prisma.refund.create({
      data: {
        order_id: data.order_id,
        transaction_id: data.transaction_id,
        reference: data.reference,
        ...(data.idempotency_key
          ? { idempotency_key: data.idempotency_key }
          : {}),
        amount: data.amount as any,
        currency: data.currency || 'GHS',
        status: data.status ?? 'PENDING',
        reason: data.reason,
        provider: data.provider || 'PAYSTACK',
        provider_ref: data.provider_ref,
        provider_status: data.provider_status,
        failure_reason: data.failure_reason,
        finalized_at: data.finalized_at,
        customer_note: data.customer_note,
        merchant_note: data.merchant_note,
      },
    });
  }

  async findRefundById(id: string) {
    return this.prisma.refund.findUnique({
      where: { id },
      include: {
        order: true,
        transaction: true,
      },
    });
  }

  async findRefundByReference(reference: string) {
    return this.prisma.refund.findUnique({
      where: { reference },
      include: {
        order: true,
        transaction: true,
      },
    });
  }

  async findRefundByIdempotencyKey(idempotencyKey: string) {
    return this.prisma.refund.findUnique({
      where: { idempotency_key: idempotencyKey },
      include: {
        order: true,
        transaction: true,
      },
    });
  }

  async findRefundsByProviderRef(providerRef: string) {
    return this.prisma.refund.findMany({
      where: { provider_ref: providerRef },
      include: {
        order: true,
        transaction: true,
      },
      orderBy: { created_at: 'desc' },
    });
  }

  async findPendingRefundsByTransactionRefAndAmount(
    transactionRef: string,
    amountGhs: number,
  ) {
    return this.prisma.refund.findMany({
      where: {
        status: { in: ['PENDING', 'PROCESSING'] },
        provider_ref: null,
        amount: new Prisma.Decimal(amountGhs.toFixed(2)),
        transaction: {
          OR: [{ provider_ref: transactionRef }, { reference: transactionRef }],
        },
      },
      include: {
        order: true,
        transaction: true,
      },
      orderBy: { created_at: 'desc' },
    });
  }

  async findRefundsByTransactionId(transactionId: string) {
    return this.prisma.refund.findMany({
      where: { transaction_id: transactionId },
      orderBy: { created_at: 'desc' },
    });
  }

  async updateRefundProviderState(
    id: string,
    data: {
      status?: 'PENDING' | 'PROCESSING' | 'FAILED';
      provider_ref?: string;
      provider_status?: string;
      failure_reason?: string | null;
    },
  ) {
    return this.prisma.refund.update({
      where: { id },
      data: {
        ...(data.status ? { status: data.status } : {}),
        ...(data.provider_ref ? { provider_ref: data.provider_ref } : {}),
        ...(data.provider_status !== undefined
          ? { provider_status: data.provider_status }
          : {}),
        ...(data.failure_reason !== undefined
          ? { failure_reason: data.failure_reason }
          : {}),
      },
    });
  }

  async claimRefundFinalization(
    id: string,
    details?: {
      provider_ref?: string;
      provider_status?: string;
      finalized_at?: Date;
    },
  ): Promise<boolean> {
    const res = await this.prisma.refund.updateMany({
      where: {
        id,
        status: { in: ['PENDING', 'PROCESSING'] },
        finalized_at: null,
      },
      data: {
        status: 'SUCCESS',
        finalized_at: details?.finalized_at ?? new Date(),
        failure_reason: null,
        ...(details?.provider_ref
          ? { provider_ref: details.provider_ref }
          : {}),
        ...(details?.provider_status
          ? { provider_status: details.provider_status }
          : {}),
      },
    });
    return res.count === 1;
  }

  async markRefundFailed(
    id: string,
    details: {
      failure_reason: string;
      provider_ref?: string;
      provider_status?: string;
    },
  ): Promise<boolean> {
    const res = await this.prisma.refund.updateMany({
      where: {
        id,
        status: { in: ['PENDING', 'PROCESSING'] },
      },
      data: {
        status: 'FAILED',
        failure_reason: details.failure_reason,
        ...(details.provider_ref ? { provider_ref: details.provider_ref } : {}),
        ...(details.provider_status
          ? { provider_status: details.provider_status }
          : {}),
      },
    });
    return res.count === 1;
  }

  async createLedgerEntryIfAbsent(data: {
    seller_id: string;
    transaction_id?: string;
    payout_id?: string;
    reference: string;
    type: 'CREDIT' | 'DEBIT';
    source_type:
      | 'ORDER'
      | 'PROMOTION'
      | 'ADJUSTMENT'
      | 'FEE'
      | 'PAYOUT'
      | 'REFUND';
    amount: Prisma.Decimal | number;
    description?: string;
    metadata?: Prisma.InputJsonValue;
  }): Promise<{ created: boolean }> {
    try {
      await this.createLedgerEntry(data);
      return { created: true };
    } catch (err: any) {
      if (err?.code === 'P2002') {
        return { created: false };
      }
      throw err;
    }
  }

  async holdPendingPayoutsForRefund(
    transactionId: string,
    refundRef: string,
    reason = 'Refund pending reconciliation',
  ) {
    const payouts = await this.prisma.payout.findMany({
      where: {
        transaction_id: transactionId,
        status: { in: ['PENDING', 'PROCESSING'] },
      },
    });

    for (const payout of payouts) {
      const prevMeta = ((payout as any).metadata || {}) as Record<
        string,
        unknown
      >;
      if (prevMeta.on_hold && prevMeta.refund_hold_ref !== refundRef) {
        continue;
      }
      await this.prisma.payout.update({
        where: { id: payout.id },
        data: {
          metadata: {
            ...prevMeta,
            on_hold: true,
            on_hold_reason: reason,
            refund_hold_ref: refundRef,
          },
        },
      });
    }

    return payouts;
  }

  async releaseRefundPayoutHold(transactionId: string, refundRef: string) {
    const remainingActive = await this.prisma.refund.count({
      where: {
        transaction_id: transactionId,
        status: { in: ['PENDING', 'PROCESSING'] },
      },
    });
    if (remainingActive > 0) {
      return [];
    }

    const payouts = await this.prisma.payout.findMany({
      where: {
        transaction_id: transactionId,
        status: { in: ['PENDING', 'PROCESSING'] },
      },
    });

    const released: typeof payouts = [];
    for (const payout of payouts) {
      const prevMeta = ((payout as any).metadata || {}) as Record<
        string,
        unknown
      >;
      if (prevMeta.refund_hold_ref !== refundRef) {
        continue;
      }
      const nextMeta: Record<string, unknown> = {
        ...prevMeta,
        on_hold: false,
      };
      delete nextMeta.refund_hold_ref;
      delete nextMeta.on_hold_reason;
      await this.prisma.payout.update({
        where: { id: payout.id },
        data: {
          metadata: nextMeta as Prisma.InputJsonValue,
        },
      });
      released.push(payout);
    }

    return released;
  }

  async updateRefundStatus(
    reference: string,
    status: 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'FAILED',
    providerRef?: string,
  ) {
    return this.prisma.refund.update({
      where: { reference },
      data: {
        status,
        ...(providerRef && { provider_ref: providerRef }),
      },
    });
  }

  async findRefundsByOrderId(orderId: string) {
    return this.prisma.refund.findMany({
      where: { order_id: orderId },
      orderBy: { created_at: 'desc' },
    });
  }

  async cancelPendingPayoutsForTransaction(
    transactionId: string,
    reason = 'Order refunded',
  ) {
    const payouts = await this.prisma.payout.findMany({
      where: {
        transaction_id: transactionId,
        status: { in: ['PENDING', 'PROCESSING'] },
      },
    });

    for (const payout of payouts) {
      await this.prisma.payout.update({
        where: { id: payout.id },
        data: {
          status: 'FAILED',
          failure_reason: `Cancelled: ${reason}`,
          processed_at: new Date(),
        },
      });
    }

    return payouts;
  }

  async restoreOrderInventory(orderId: string) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      });

      if (!order) return;

      for (const item of order.items) {
        if (item.product_id) {
          await tx.product.update({
            where: { id: item.product_id },
            data: {
              quantity_available: {
                increment: item.quantity,
              },
            },
          });
        }

        if (item.variant_id) {
          await tx.productVariant.update({
            where: { id: item.variant_id },
            data: {
              quantity_available: {
                increment: item.quantity,
              },
            },
          });
        }
      }
    });
  }

  async listRefunds(params: {
    status?: string;
    search?: string;
    page: number;
    limit: number;
  }) {
    const where: Prisma.RefundWhereInput = {};
    if (params.status && params.status !== 'ALL') {
      where.status = params.status as any;
    }
    if (params.search && params.search.trim()) {
      const q = params.search.trim();
      where.OR = [
        { reference: { contains: q, mode: 'insensitive' } },
        { provider_ref: { contains: q, mode: 'insensitive' } },
        { reason: { contains: q, mode: 'insensitive' } },
        { transaction: { reference: { contains: q, mode: 'insensitive' } } },
        { order: { customer_name: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const skip = (params.page - 1) * params.limit;
    const [items, total, agg, successCount, pendingCount, failedCount] =
      await Promise.all([
        this.prisma.refund.findMany({
          where,
          include: {
            transaction: {
              select: {
                id: true,
                reference: true,
                amount: true,
                provider: true,
              },
            },
            order: {
              select: {
                id: true,
                status: true,
                customer_name: true,
                buyer: { select: { id: true, full_name: true, email: true } },
                items: {
                  take: 1,
                  include: {
                    product: {
                      select: {
                        seller: { select: { id: true, store_name: true } },
                      },
                    },
                  },
                },
              },
            },
          },
          orderBy: { created_at: 'desc' },
          skip,
          take: params.limit,
        }),
        this.prisma.refund.count({ where }),
        this.prisma.refund.aggregate({
          where: { status: 'SUCCESS' },
          _sum: { amount: true },
        }),
        this.prisma.refund.count({ where: { status: 'SUCCESS' } }),
        this.prisma.refund.count({
          where: { status: { in: ['PENDING', 'PROCESSING'] } },
        }),
        this.prisma.refund.count({ where: { status: 'FAILED' } }),
      ]);

    return {
      items,
      total,
      page: params.page,
      limit: params.limit,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
      summary: {
        total_refunded_amount: Number(agg._sum.amount || 0),
        success_count: successCount,
        pending_count: pendingCount,
        failed_count: failedCount,
      },
    };
  }

  async listVendorWallets(params: {
    search?: string;
    page: number;
    limit: number;
  }) {
    const where: Prisma.SellerProfileWhereInput = {};
    if (params.search && params.search.trim()) {
      const q = params.search.trim();
      where.OR = [
        { store_name: { contains: q, mode: 'insensitive' } },
        { store_link: { contains: q, mode: 'insensitive' } },
        { bank_name: { contains: q, mode: 'insensitive' } },
        { account_number: { contains: q, mode: 'insensitive' } },
        { user: { full_name: { contains: q, mode: 'insensitive' } } },
        { user: { email: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const skip = (params.page - 1) * params.limit;
    const [sellers, total, totalsAgg] = await Promise.all([
      this.prisma.sellerProfile.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              full_name: true,
              email: true,
              is_suspended: true,
            },
          },
          balance_snapshot: true,
          _count: {
            select: { payouts: true, ledger_entries: true },
          },
        },
        orderBy: { created_at: 'desc' },
        skip,
        take: params.limit,
      }),
      this.prisma.sellerProfile.count({ where }),
      this.prisma.vendorBalanceSnapshot.aggregate({
        _sum: {
          available_balance: true,
          pending_balance: true,
          total_earned: true,
          total_withdrawn: true,
        },
      }),
    ]);

    const items = sellers.map((s) => ({
      seller_id: s.id,
      user_id: s.user_id,
      store_name: s.store_name,
      store_link: s.store_link,
      is_seller_verified: s.is_seller_verified,
      bank_name: s.bank_name,
      bank_code: s.bank_code,
      account_number: s.account_number,
      paystack_subaccount_code: s.paystack_subaccount_code,
      owner: s.user,
      available_balance: Number(s.balance_snapshot?.available_balance || 0),
      pending_balance: Number(s.balance_snapshot?.pending_balance || 0),
      total_earned: Number(s.balance_snapshot?.total_earned || 0),
      total_withdrawn: Number(s.balance_snapshot?.total_withdrawn || 0),
      payouts_count: s._count.payouts,
      ledger_count: s._count.ledger_entries,
    }));

    return {
      items,
      total,
      page: params.page,
      limit: params.limit,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
      summary: {
        total_available: Number(totalsAgg._sum.available_balance || 0),
        total_pending: Number(totalsAgg._sum.pending_balance || 0),
        total_earned: Number(totalsAgg._sum.total_earned || 0),
        total_withdrawn: Number(totalsAgg._sum.total_withdrawn || 0),
      },
    };
  }

  async listLedgerEntries(params: {
    sellerId?: string;
    type?: string;
    sourceType?: string;
    search?: string;
    page: number;
    limit: number;
  }) {
    const where: Prisma.PaymentLedgerEntryWhereInput = {};
    if (params.sellerId && params.sellerId !== 'ALL') {
      where.seller_id = params.sellerId;
    }
    if (params.type && params.type !== 'ALL') {
      where.type = params.type as any;
    }
    if (params.sourceType && params.sourceType !== 'ALL') {
      where.source_type = params.sourceType as any;
    }
    if (params.search && params.search.trim()) {
      const q = params.search.trim();
      where.OR = [
        { reference: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { seller: { store_name: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const skip = (params.page - 1) * params.limit;
    const [items, total] = await Promise.all([
      this.prisma.paymentLedgerEntry.findMany({
        where,
        include: {
          seller: { select: { id: true, store_name: true } },
          transaction: { select: { id: true, reference: true } },
          payout: { select: { id: true, reference: true, status: true } },
        },
        orderBy: { created_at: 'desc' },
        skip,
        take: params.limit,
      }),
      this.prisma.paymentLedgerEntry.count({ where }),
    ]);

    return {
      items,
      total,
      page: params.page,
      limit: params.limit,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
    };
  }

  async listPaymentLogs(params: {
    event?: string;
    search?: string;
    page: number;
    limit: number;
  }) {
    const where: Prisma.PaymentLogWhereInput = {};
    if (params.event && params.event !== 'ALL') {
      where.event = { contains: params.event, mode: 'insensitive' };
    }
    if (params.search && params.search.trim()) {
      const q = params.search.trim();
      where.OR = [
        { event: { contains: q, mode: 'insensitive' } },
        { event_id: { contains: q, mode: 'insensitive' } },
      ];
    }

    const skip = (params.page - 1) * params.limit;
    const [items, total] = await Promise.all([
      this.prisma.paymentLog.findMany({
        where,
        orderBy: { created_at: 'desc' },
        skip,
        take: params.limit,
      }),
      this.prisma.paymentLog.count({ where }),
    ]);

    return {
      items,
      total,
      page: params.page,
      limit: params.limit,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
    };
  }

  async getPromotionPaymentById(id: string) {
    return this.prisma.productPromotionPayment.findUnique({
      where: { id },
      include: {
        product: true,
        seller: { include: { user: true } },
      },
    });
  }

  async updatePromotionPaymentById(
    id: string,
    status: 'PENDING' | 'SUCCESS' | 'FAILED',
    providerRef?: string,
  ) {
    return this.prisma.productPromotionPayment.update({
      where: { id },
      data: {
        status,
        ...(providerRef ? { provider_ref: providerRef } : {}),
        ...(status === 'SUCCESS'
          ? { paid_at: new Date(), consumed_at: new Date() }
          : {}),
      },
      include: { product: true },
    });
  }

  async featureProductById(productId: string) {
    return this.prisma.product.update({
      where: { id: productId },
      data: { is_featured: true },
    });
  }

  async updateSellerBankDetails(
    sellerId: string,
    data: {
      bank_name: string | null;
      bank_code: string | null;
      account_number: string | null;
    },
  ) {
    return this.prisma.sellerProfile.update({
      where: { id: sellerId },
      data,
    });
  }
}
