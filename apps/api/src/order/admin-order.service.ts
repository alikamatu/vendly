import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { buildOrderEmailPayloads } from '../email/order-email-payload';
import { NotificationService } from '../notification/notification.service';
import { Actor, AuditLogService } from '../audit/audit-log.service';
import { OrderEventsService } from '../events/order-events.service';
import { PaymentsService } from '../payments/payments.service';
import {
  CUSTODY_PLATFORM_ESCROW,
  assertConfirmedOnlineCollection,
  isCashTransactionLike,
} from '../payments/payment-custody.util';
import { DEFAULT_ESCROW_RELEASE_DAYS, OrderService } from './order.service';
import {
  ADMIN_ORDER_STATUSES,
  AdminOrderListQueryDto,
  AdminUpdateOrderStatusDto,
} from './dto/admin-order.dto';

@Injectable()
export class AdminOrderService {
  constructor(
    private prisma: PrismaService,
    private emailService: EmailService,
    private notifications: NotificationService,
    private auditLogs: AuditLogService,
    private orderEvents: OrderEventsService,
    private paymentsService: PaymentsService,
    @Optional() private orderService?: OrderService,
  ) {}

  private buildAdminEscrowTracking(order: any, releaseDays: number) {
    const upper = String(order.status || '').toUpperCase();
    const isOnlinePaystack =
      order.transaction?.provider === 'PAYSTACK' &&
      !isCashTransactionLike(order.transaction) &&
      order.transaction?.status === 'SUCCESS';
    const escrowEnabled = order.escrow_enabled !== false;
    const isEscrowOrder = isOnlinePaystack && escrowEnabled;
    const isDirectPay = isOnlinePaystack && !escrowEnabled;
    const hasPayout = isOnlinePaystack && Boolean(order.transaction?.payout);
    const openReturn =
      order.return_request &&
      !['REJECTED'].includes(
        String(order.return_request.status || '').toUpperCase(),
      );

    const deliveredAt: Date | null =
      order.delivered_at ?? (upper === 'DELIVERED' ? order.updated_at : null);
    const holdUntil: Date | null =
      order.escrow_hold_until ??
      (deliveredAt
        ? new Date(deliveredAt.getTime() + releaseDays * 24 * 60 * 60 * 1000)
        : null);

    let state:
      | 'AWAITING_CONFIRMATION'
      | 'BUYER_CONFIRMED'
      | 'AUTO_RELEASED'
      | 'ADMIN_RELEASED'
      | 'DIRECT_PAY'
      | 'DISPUTE_HOLD'
      | 'HELD'
      | 'NONE' = 'NONE';

    if (isDirectPay) {
      state = 'DIRECT_PAY';
    } else if (isEscrowOrder && upper === 'DELIVERED' && openReturn) {
      state = 'DISPUTE_HOLD';
    } else if (isEscrowOrder && upper === 'DELIVERED' && !hasPayout) {
      state = 'AWAITING_CONFIRMATION';
    } else if (
      isEscrowOrder &&
      (order.escrow_release_reason === 'BUYER_CONFIRMED' ||
        order.buyer_confirmed_at)
    ) {
      state = 'BUYER_CONFIRMED';
    } else if (
      isEscrowOrder &&
      order.escrow_release_reason === 'AUTO_RELEASED_3D'
    ) {
      state = 'AUTO_RELEASED';
    } else if (
      isEscrowOrder &&
      order.escrow_release_reason === 'ADMIN_RELEASED'
    ) {
      state = 'ADMIN_RELEASED';
    } else if (
      isEscrowOrder &&
      !hasPayout &&
      ['PAID', 'PROCESSING', 'SHIPPED'].includes(upper)
    ) {
      state = 'HELD';
    } else if (hasPayout) {
      state = 'AUTO_RELEASED';
    }

    return {
      state,
      escrow_enabled: escrowEnabled,
      escrow_fee: Number(order.escrow_fee ?? 0),
      is_escrow_protected: isEscrowOrder,
      escrow_released: hasPayout,
      delivered_at: deliveredAt ? deliveredAt.toISOString() : null,
      auto_release_at:
        isEscrowOrder &&
        upper === 'DELIVERED' &&
        !hasPayout &&
        !openReturn &&
        holdUntil
          ? holdUntil.toISOString()
          : null,
      buyer_confirmed_at: order.buyer_confirmed_at
        ? new Date(order.buyer_confirmed_at).toISOString()
        : null,
      escrow_release_reason: order.escrow_release_reason ?? null,
      delivery_sms_sent_at: order.delivery_sms_sent_at
        ? new Date(order.delivery_sms_sent_at).toISOString()
        : null,
      release_reminder_sent_at: order.release_reminder_sent_at
        ? new Date(order.release_reminder_sent_at).toISOString()
        : null,
      dispute_status: openReturn ? order.return_request.status : null,
    };
  }

  async list(query: AdminOrderListQueryDto) {
    const page = Math.max(parseInt(query.page || '1', 10) || 1, 1);
    const limit = Math.min(
      Math.max(parseInt(query.limit || '20', 10) || 20, 1),
      100,
    );
    const skip = (page - 1) * limit;

    const where: Prisma.OrderWhereInput = {};

    if (query.status) {
      where.status = query.status;
    }

    if (query.buyer_id) {
      try {
        where.buyer_id = query.buyer_id;
      } catch {
        throw new BadRequestException('Invalid buyer_id');
      }
    }

    if (query.seller_id) {
      let sellerId: string;
      try {
        sellerId = query.seller_id;
      } catch {
        throw new BadRequestException('Invalid seller_id');
      }
      where.items = {
        some: {
          product: {
            seller_id: sellerId,
          },
        },
      };
    }

    if (query.from || query.to) {
      where.created_at = {};
      if (query.from) {
        const fromDate = new Date(query.from);
        if (isNaN(fromDate.getTime())) {
          throw new BadRequestException('Invalid from date');
        }
        (where.created_at as Prisma.DateTimeFilter).gte = fromDate;
      }
      if (query.to) {
        const toDate = new Date(query.to);
        if (isNaN(toDate.getTime())) {
          throw new BadRequestException('Invalid to date');
        }
        (where.created_at as Prisma.DateTimeFilter).lte = toDate;
      }
    }

    if (query.search) {
      const search = query.search.trim();
      const orFilters: Prisma.OrderWhereInput[] = [
        {
          buyer: {
            OR: [
              { full_name: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
            ],
          },
        },
      ];

      try {
        const asId = search;
        orFilters.push({ id: asId });
      } catch {
        // not a valid string, skip id match
      }

      where.OR = orFilters;
    }

    const releaseDays =
      (await this.orderService?.getEscrowReleaseDays()) ??
      DEFAULT_ESCROW_RELEASE_DAYS;

    const [rawData, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        include: {
          buyer: {
            select: { id: true, full_name: true, email: true },
          },
          items: {
            include: {
              product: {
                select: { id: true, title: true, image_urls: true },
              },
            },
          },
          transaction: {
            select: {
              reference: true,
              status: true,
              provider: true,
              payout_status: true,
              payout: { select: { id: true, status: true } },
            },
          },
          return_request: {
            select: { id: true, status: true, reason: true, created_at: true },
          },
        },
        orderBy: { created_at: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.order.count({ where }),
    ]);

    const data = rawData.map((order) => ({
      ...order,
      escrow_tracking: this.buildAdminEscrowTracking(order, releaseDays),
    }));

    return { data, total, page, limit };
  }

  async getById(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        buyer: {
          select: { id: true, full_name: true, email: true },
        },
        items: {
          include: {
            product: {
              include: {
                seller: {
                  select: {
                    id: true,
                    store_name: true,
                    store_link: true,
                    user_id: true,
                  },
                },
              },
            },
          },
        },
        transaction: {
          include: {
            payout: true,
          },
        },
        return_request: {
          select: { id: true, status: true, reason: true, created_at: true },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const releaseDays =
      (await this.orderService?.getEscrowReleaseDays()) ??
      DEFAULT_ESCROW_RELEASE_DAYS;

    return {
      ...order,
      escrow_tracking: this.buildAdminEscrowTracking(order, releaseDays),
    };
  }

  async updateStatus(id: string, dto: AdminUpdateOrderStatusDto, actor: Actor) {
    if (!ADMIN_ORDER_STATUSES.includes(dto.status)) {
      throw new BadRequestException('Invalid status');
    }

    const existing = await this.prisma.order.findUnique({
      where: { id },
      include: {
        buyer: { select: { email: true, full_name: true } },
        items: {
          include: {
            product: {
              include: {
                seller: {
                  select: {
                    store_name: true,
                    store_link: true,
                    user: { select: { email: true } },
                  },
                },
              },
            },
            variant: true,
          },
        },
      },
    });
    if (!existing) {
      throw new NotFoundException('Order not found');
    }

    if (dto.status === 'REFUNDED') {
      return this.paymentsService.refundTransaction({
        orderId: id,
        reason: dto.reason || 'Admin marked order as REFUNDED',
        actor,
      });
    }

    const releaseDays =
      (await this.orderService?.getEscrowReleaseDays()) ??
      DEFAULT_ESCROW_RELEASE_DAYS;
    const now = new Date();
    const updateData: Prisma.OrderUpdateInput = { status: dto.status };
    if (dto.status === 'DELIVERED' && existing.status !== 'DELIVERED') {
      updateData.delivered_at = existing.delivered_at ?? now;
      updateData.escrow_hold_until =
        existing.escrow_hold_until ??
        new Date(now.getTime() + releaseDays * 24 * 60 * 60 * 1000);
    }
    if (dto.status === 'COMPLETED' && existing.status !== 'COMPLETED') {
      updateData.escrow_release_reason = 'ADMIN_RELEASED';
    }

    const updated = await this.prisma.order.update({
      where: { id },
      data: updateData,
    });

    this.auditLogs.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'order.status_change',
      entityType: 'order',
      entityId: id,
      reason: dto.reason,
      before: { status: existing.status },
      after: { status: dto.status },
      metadata: {
        buyer_email: existing.buyer?.email,
        total: existing.total_amount.toString(),
      },
      ip: actor.ip,
      userAgent: actor.userAgent,
    });

    // Notify buyer & sellers about the status change. Fire-and-forget.
    if (existing.status !== dto.status) {
      // Admin marking COMPLETED immediately settles escrow; marking DELIVERED starts the 3-day inspection window & texts buyer.
      if (dto.status === 'COMPLETED') {
        this.paymentsService
          .releaseEscrowForOrder(id)
          .catch((err) =>
            console.error(`Failed to release escrow for order ${id}:`, err),
          );
      }
      if (dto.status === 'DELIVERED') {
        this.orderService
          ?.sendDeliveryPromptSms(id)
          .catch((err) =>
            console.error(`Failed to send delivery SMS for order ${id}:`, err),
          );
      }

      const orderNumber = `ORD-${id.slice(-6).toUpperCase()}`;
      const { statusOrder, sellerEmails } = buildOrderEmailPayloads(existing, {
        status: dto.status,
        reason: dto.reason ?? null,
        cancelledBy: 'admin',
        buyerStoreFallback: 'Verndly seller',
      });

      if (existing.buyer?.email) {
        this.emailService
          .sendOrderStatusUpdate(existing.buyer.email, statusOrder)
          .catch((err) =>
            console.error('Failed to send order status email to buyer:', err),
          );
      }

      if (dto.status === 'CANCELLED') {
        for (const email of sellerEmails) {
          this.emailService
            .sendSellerOrderStatusNotification(email, statusOrder)
            .catch((err) =>
              console.error(
                'Failed to send order cancellation alert to seller:',
                err,
              ),
            );
        }
      }

      // In-app notification for the buyer.
      const buyerId = await this.prisma.order
        .findUnique({ where: { id }, select: { buyer_id: true } })
        .then((o) => o?.buyer_id);
      if (buyerId) {
        const type =
          dto.status === 'CANCELLED'
            ? 'ORDER_CANCELLED'
            : dto.status === 'DELIVERED'
              ? 'ORDER_DELIVERED'
              : 'ORDER_STATUS_CHANGED';
        await this.notifications.create({
          userId: buyerId,
          type: type,
          title: `Order ${orderNumber} ${dto.status.toLowerCase()}`,
          body: dto.reason
            ? `Status updated to ${dto.status}. ${dto.reason}`
            : `Your order status was updated to ${dto.status}.`,
          link: `/orders`,
          data: { orderId: id, status: dto.status },
        });
      }
    }

    // Emit real-time sync event across system
    const sellerUserIds = Array.from(
      new Set(
        existing.items
          .map((i: any) => i.product?.seller?.user_id)
          .filter((x): x is string => Boolean(x)),
      ),
    );
    this.orderEvents.emit({
      type: 'order.status_updated',
      orderId: id,
      orderNumber: `ORD-${id.slice(-6).toUpperCase()}`,
      status: dto.status,
      buyerId: existing.buyer_id,
      sellerUserIds,
      total: existing.total_amount.toString(),
      customerName: existing.customer_name || existing.buyer?.full_name,
      timestamp: new Date().toISOString(),
    });

    return {
      message: 'Order status updated',
      id: updated.id,
      status: updated.status,
    };
  }

  async statsSummary() {
    const excludeStatuses = ['PENDING', 'CANCELLED'];

    const [
      totalOrders,
      revenueAgg,
      pending,
      grouped,
      awaitingAgg,
      disputeHoldCount,
    ] = await Promise.all([
      this.prisma.order.count(),
      this.prisma.order.aggregate({
        _sum: { total_amount: true },
        where: { status: { notIn: excludeStatuses } },
      }),
      this.prisma.order.count({ where: { status: 'PENDING' } }),
      this.prisma.order.groupBy({
        by: ['status'],
        _count: { _all: true },
        orderBy: { status: 'asc' },
      }),
      this.prisma.order.aggregate({
        _count: { _all: true },
        _sum: { total_amount: true },
        where: {
          status: 'DELIVERED',
          OR: [
            { return_request: { is: null } },
            { return_request: { is: { status: 'REJECTED' } } },
          ],
          transaction: {
            is: {
              status: 'SUCCESS',
              provider: 'PAYSTACK',
              custody: CUSTODY_PLATFORM_ESCROW,
              provider_ref: { not: null },
              verified_at: { not: null },
              payout: { is: null },
            },
          },
        },
      }),
      this.prisma.order.count({
        where: {
          status: 'DELIVERED',
          return_request: {
            is: {
              status: { in: ['PENDING', 'APPROVED', 'ESCALATED'] },
            },
          },
        },
      }),
    ]);

    const byStatus: Record<string, number> = {};
    for (const row of grouped) {
      byStatus[row.status] = row._count?._all ?? 0;
    }

    return {
      totalOrders,
      totalRevenue: revenueAgg._sum.total_amount ?? 0,
      pending,
      byStatus,
      awaitingConfirmationCount: awaitingAgg._count?._all ?? 0,
      awaitingConfirmationAmount: Number(awaitingAgg._sum.total_amount ?? 0),
      disputeHoldCount,
    };
  }

  async releaseEscrowNow(id: string, reason: string | undefined, actor: Actor) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        items: {
          include: {
            product: {
              select: { seller: { select: { user_id: true } } },
            },
          },
        },
        transaction: { include: { payout: true } },
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (['CANCELLED', 'REFUNDED'].includes(order.status.toUpperCase())) {
      throw new BadRequestException(
        `Cannot release escrow for an order with status ${order.status}`,
      );
    }
    if (!order.transaction) {
      throw new BadRequestException('Order has no payment transaction.');
    }
    if (isCashTransactionLike(order.transaction)) {
      throw new BadRequestException(
        'Cash orders are collected directly by the seller and have no platform escrow to release.',
      );
    }
    assertConfirmedOnlineCollection(
      order.transaction,
      order,
      'Cannot release escrow',
    );

    const releaseRes = await this.paymentsService.releaseEscrowForOrder(id, {
      releaseReason: 'ADMIN_RELEASED',
      completeOrder: true,
    });

    if (releaseRes.outcome === 'ALREADY_RELEASED') {
      return {
        message: 'Escrow was already released for this order',
        id: order.id,
        status: 'COMPLETED',
        already_released: true,
        outcome: releaseRes.outcome,
        escrow_release_reason: order.escrow_release_reason || 'ADMIN_RELEASED',
      };
    }

    if (releaseRes.outcome !== 'RELEASED') {
      throw new BadRequestException(
        releaseRes.reason ||
          `Cannot release escrow for this order (${releaseRes.outcome}).`,
      );
    }

    this.auditLogs.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'order.escrow_release',
      entityType: 'order',
      entityId: id,
      reason: reason || 'Admin manually released escrow',
      before: {
        status: order.status,
        escrow_release_reason: order.escrow_release_reason,
      },
      after: { status: 'COMPLETED', escrow_release_reason: 'ADMIN_RELEASED' },
      metadata: {
        total: order.total_amount.toString(),
        payout_id: releaseRes.payout?.id,
        payout_reference: releaseRes.payout?.reference,
      },
      ip: actor.ip,
      userAgent: actor.userAgent,
    });

    const orderNumber = `ORD-${id.slice(-6).toUpperCase()}`;
    const sellerUserIds = Array.from(
      new Set(
        order.items
          .map((i) => i.product?.seller?.user_id)
          .filter((x): x is string => Boolean(x)),
      ),
    );
    for (const sellerUserId of sellerUserIds) {
      await this.notifications
        .create({
          userId: sellerUserId,
          type: 'ORDER_STATUS_CHANGED',
          title: `Escrow released for ${orderNumber}`,
          body: `Verndly Admin released escrow funds for ${orderNumber}. Funds are now available for payout.`,
          link: `/dashboard/orders/${id}`,
          data: { orderId: id, status: 'COMPLETED' },
        })
        .catch(() => {});
    }

    return {
      message: 'Escrow released and order marked COMPLETED',
      id: order.id,
      status: 'COMPLETED',
      already_released: false,
      outcome: releaseRes.outcome,
      escrow_release_reason: 'ADMIN_RELEASED',
    };
  }

  async extendEscrowHold(
    id: string,
    days: number,
    reason: string | undefined,
    actor: Actor,
  ) {
    const safeDays = Math.min(Math.max(Math.floor(Number(days) || 3), 1), 14);
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { transaction: { include: { payout: true } } },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (order.status.toUpperCase() !== 'DELIVERED') {
      throw new BadRequestException(
        'Only DELIVERED orders in the inspection window can have their hold extended.',
      );
    }
    if (order.transaction?.payout) {
      throw new BadRequestException(
        'Escrow has already been released for this order.',
      );
    }

    const baseTime = Math.max(
      Date.now(),
      order.escrow_hold_until?.getTime() ?? Date.now(),
    );
    const nextHoldUntil = new Date(baseTime + safeDays * 24 * 60 * 60 * 1000);

    const updated = await this.prisma.order.update({
      where: { id },
      data: {
        escrow_hold_until: nextHoldUntil,
        release_reminder_sent_at: null,
      },
    });

    this.auditLogs.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'order.escrow_hold_extended',
      entityType: 'order',
      entityId: id,
      reason: reason || `Admin extended escrow hold by ${safeDays} day(s)`,
      before: {
        escrow_hold_until: order.escrow_hold_until?.toISOString() ?? null,
      },
      after: {
        escrow_hold_until: nextHoldUntil.toISOString(),
        added_days: safeDays,
      },
      ip: actor.ip,
      userAgent: actor.userAgent,
    });

    return {
      message: `Escrow hold extended by ${safeDays} day${safeDays === 1 ? '' : 's'}`,
      id: updated.id,
      escrow_hold_until: nextHoldUntil.toISOString(),
    };
  }

  async refundOrder(
    id: string,
    body: {
      amount?: number;
      reason?: string;
      customer_note?: string;
      merchant_note?: string;
    },
    actor: Actor,
  ) {
    return this.paymentsService.refundTransaction({
      orderId: id,
      amount: body.amount,
      reason: body.reason,
      customerNote: body.customer_note,
      merchantNote: body.merchant_note,
      actor,
    });
  }
}
