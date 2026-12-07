import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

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
  ) {
    return this.prisma.transaction.update({
      where: { id },
      data: {
        status,
        ...(providerRef && { provider_ref: providerRef }),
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

  async upsertVendorBalanceSnapshot(input: {
    sellerId: string;
    availableDelta?: Prisma.Decimal;
    pendingDelta?: Prisma.Decimal;
    earnedDelta?: Prisma.Decimal;
    withdrawnDelta?: Prisma.Decimal;
  }) {
    const existing = await this.prisma.vendorBalanceSnapshot.findUnique({
      where: { seller_id: input.sellerId },
    });
    if (!existing) {
      return this.prisma.vendorBalanceSnapshot.create({
        data: {
          seller_id: input.sellerId,
          available_balance: input.availableDelta ?? new Prisma.Decimal(0),
          pending_balance: input.pendingDelta ?? new Prisma.Decimal(0),
          total_earned: input.earnedDelta ?? new Prisma.Decimal(0),
          total_withdrawn: input.withdrawnDelta ?? new Prisma.Decimal(0),
        },
      });
    }

    return this.prisma.vendorBalanceSnapshot.update({
      where: { seller_id: input.sellerId },
      data: {
        available_balance: existing.available_balance.add(
          input.availableDelta ?? new Prisma.Decimal(0),
        ),
        pending_balance: existing.pending_balance.add(
          input.pendingDelta ?? new Prisma.Decimal(0),
        ),
        total_earned: existing.total_earned.add(
          input.earnedDelta ?? new Prisma.Decimal(0),
        ),
        total_withdrawn: existing.total_withdrawn.add(
          input.withdrawnDelta ?? new Prisma.Decimal(0),
        ),
      },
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
      const gross = Number(tx.amount || 0);
      const fee = Number((gross * 0.04).toFixed(2));
      const net = Number((gross - fee).toFixed(2));
      const firstItem = tx.order?.items?.[0];
      const seller = firstItem?.product?.seller;
      const payerName =
        tx.order?.customer_name || tx.order?.buyer?.full_name || 'Customer';
      const payerPhone =
        tx.order?.customer_phone || tx.order?.buyer?.phone_e164 || null;

      return {
        ...tx,
        gross_amount: gross,
        platform_fee_percent: 4,
        platform_fee: fee,
        net_amount: net,
        payer: {
          name: payerName,
          phone: payerPhone,
        },
        receiver: {
          store_name: seller?.store_name || 'Vendly Store',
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
    amount: Prisma.Decimal | number;
    currency?: string;
    status?: 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'FAILED';
    reason?: string;
    provider?: string;
    provider_ref?: string;
    customer_note?: string;
    merchant_note?: string;
  }) {
    return this.prisma.refund.create({
      data: {
        order_id: data.order_id,
        transaction_id: data.transaction_id,
        reference: data.reference,
        amount: data.amount as any,
        currency: data.currency || 'GHS',
        status: data.status ?? 'PENDING',
        reason: data.reason,
        provider: data.provider || 'PAYSTACK',
        provider_ref: data.provider_ref,
        customer_note: data.customer_note,
        merchant_note: data.merchant_note,
      },
    });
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
