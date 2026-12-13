import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ReturnRequestStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService, Actor } from '../audit/audit-log.service';
import { NotificationService } from '../notification/notification.service';
import { PaymentsService } from '../payments/payments.service';

const VALID_RETURN_STATUSES = new Set<string>([
  'PENDING',
  'APPROVED',
  'REJECTED',
  'ESCALATED',
  'REFUNDED',
]);

const RETURN_INCLUDE = {
  buyer: {
    select: {
      id: true,
      full_name: true,
      email: true,
      phone_e164: true,
    },
  },
  order: {
    select: {
      id: true,
      status: true,
      total_amount: true,
      customer_name: true,
      customer_phone: true,
      contact_phone_e164: true,
      delivery_location: true,
      delivered_at: true,
      escrow_hold_until: true,
      created_at: true,
      transaction: {
        select: {
          id: true,
          reference: true,
          amount: true,
          status: true,
          provider: true,
          payout: { select: { id: true, status: true } },
        },
      },
      items: {
        select: {
          id: true,
          quantity: true,
          price: true,
          product: {
            select: {
              id: true,
              title: true,
              image_urls: true,
              seller: {
                select: {
                  id: true,
                  user_id: true,
                  store_name: true,
                  store_link: true,
                },
              },
            },
          },
        },
      },
    },
  },
} as const;

type ReturnWithRelations = Prisma.ReturnRequestGetPayload<{
  include: typeof RETURN_INCLUDE;
}>;

@Injectable()
export class AdminReturnService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogService,
    private readonly notifications: NotificationService,
    private readonly paymentsService: PaymentsService,
  ) {}

  private serialize(r: ReturnWithRelations) {
    const seller = r.order?.items?.[0]?.product?.seller || null;
    const buyerName =
      r.buyer?.full_name || r.order?.customer_name || 'Guest Buyer';
    const buyerEmail = r.buyer?.email || '';
    const buyerPhone =
      r.buyer?.phone_e164 ||
      r.order?.customer_phone ||
      r.order?.contact_phone_e164 ||
      null;

    return {
      id: r.id,
      order_id: r.order_id,
      buyer_id: r.buyer_id,
      user_id: r.buyer_id || '',
      reason: r.reason,
      description: r.description,
      details: r.description,
      status: r.status,
      seller_response: r.seller_response,
      admin_notes: r.admin_notes,
      admin_note: r.admin_notes,
      photo_urls: r.photo_urls || [],
      images: r.photo_urls || [],
      refund_amount:
        r.refund_amount !== null && r.refund_amount !== undefined
          ? Number(r.refund_amount)
          : null,
      refund_ref: r.refund_ref,
      refunded_at: r.refunded_at ? r.refunded_at.toISOString() : null,
      created_at: r.created_at.toISOString(),
      updated_at: r.updated_at.toISOString(),
      is_guest: !r.buyer_id,
      user: {
        id: r.buyer?.id || '',
        full_name: buyerName,
        email: buyerEmail || buyerPhone || 'Guest checkout',
        phone: buyerPhone,
      },
      seller: seller
        ? {
            id: seller.id,
            store_name: seller.store_name,
            store_link: seller.store_link,
          }
        : null,
      order: r.order
        ? {
            id: r.order.id,
            status: r.order.status,
            total_amount: Number(r.order.total_amount),
            customer_name: r.order.customer_name,
            customer_phone:
              r.order.customer_phone || r.order.contact_phone_e164,
            delivery_location: r.order.delivery_location,
            delivered_at: r.order.delivered_at
              ? r.order.delivered_at.toISOString()
              : null,
            escrow_hold_until: r.order.escrow_hold_until
              ? r.order.escrow_hold_until.toISOString()
              : null,
            created_at: r.order.created_at.toISOString(),
            transaction: r.order.transaction
              ? {
                  id: r.order.transaction.id,
                  reference: r.order.transaction.reference,
                  amount: Number(r.order.transaction.amount),
                  status: r.order.transaction.status,
                  provider: r.order.transaction.provider,
                  payout: r.order.transaction.payout,
                }
              : null,
            items: r.order.items.map((item) => ({
              id: item.id,
              quantity: item.quantity,
              price: Number(item.price),
              product: item.product
                ? {
                    id: item.product.id,
                    title: item.product.title,
                    image_urls: item.product.image_urls,
                    seller: item.product.seller
                      ? {
                          store_name: item.product.seller.store_name,
                          store_link: item.product.seller.store_link,
                        }
                      : null,
                  }
                : undefined,
            })),
          }
        : null,
    };
  }

  async list(params: {
    status?: string;
    search?: string;
    page?: number | string;
    limit?: number | string;
  }) {
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(params.limit) || 50));
    const skip = (page - 1) * limit;

    const where: Prisma.ReturnRequestWhereInput = {};

    const cleanStatus = (params.status || '').trim().toUpperCase();
    if (cleanStatus && VALID_RETURN_STATUSES.has(cleanStatus)) {
      where.status = cleanStatus as ReturnRequestStatus;
    }

    const q = (params.search || '').trim();
    if (q) {
      where.OR = [
        { description: { contains: q, mode: 'insensitive' } },
        { seller_response: { contains: q, mode: 'insensitive' } },
        { admin_notes: { contains: q, mode: 'insensitive' } },
        { buyer: { full_name: { contains: q, mode: 'insensitive' } } },
        { buyer: { email: { contains: q, mode: 'insensitive' } } },
        { order: { customer_name: { contains: q, mode: 'insensitive' } } },
        { order: { customer_phone: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const [rows, total, grouped] = await Promise.all([
      this.prisma.returnRequest.findMany({
        where,
        include: RETURN_INCLUDE,
        orderBy: [{ created_at: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.returnRequest.count({ where }),
      this.prisma.returnRequest.groupBy({
        by: ['status'],
        _count: { status: true },
      }),
    ]);

    const statusCounts: Record<string, number> = {
      PENDING: 0,
      ESCALATED: 0,
      APPROVED: 0,
      REJECTED: 0,
      REFUNDED: 0,
    };
    let allCount = 0;
    for (const g of grouped) {
      const c = g._count.status;
      statusCounts[g.status] = c;
      allCount += c;
    }

    const serialized = rows.map((r) => this.serialize(r));
    return {
      data: serialized,
      items: serialized,
      total,
      page,
      limit,
      counts: {
        ALL: allCount,
        ...statusCounts,
      },
    };
  }

  async getById(id: string) {
    const existing = await this.prisma.returnRequest.findUnique({
      where: { id },
      include: RETURN_INCLUDE,
    });
    if (!existing) {
      throw new NotFoundException('Return request not found');
    }
    return this.serialize(existing);
  }

  async updateStatus(
    id: string,
    body: {
      status: string;
      admin_note?: string;
      admin_notes?: string;
    },
    actor: Actor,
  ) {
    const nextStatus = (body.status || '').trim().toUpperCase();
    if (!VALID_RETURN_STATUSES.has(nextStatus)) {
      throw new BadRequestException(
        `Invalid return status "${body.status}". Expected one of PENDING, APPROVED, REJECTED, ESCALATED, REFUNDED.`,
      );
    }

    const existing = await this.prisma.returnRequest.findUnique({
      where: { id },
      include: RETURN_INCLUDE,
    });
    if (!existing) {
      throw new NotFoundException('Return request not found');
    }

    const note = (body.admin_note ?? body.admin_notes)?.trim();
    const updated = await this.prisma.returnRequest.update({
      where: { id },
      data: {
        status: nextStatus as ReturnRequestStatus,
        ...(note !== undefined ? { admin_notes: note || null } : {}),
      },
      include: RETURN_INCLUDE,
    });

    await this.auditLogs.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'return.status_update',
      entityType: 'return_request',
      entityId: id,
      reason: note || `Admin updated return dispute status to ${nextStatus}`,
      before: {
        status: existing.status,
        admin_notes: existing.admin_notes,
      },
      after: {
        status: updated.status,
        admin_notes: updated.admin_notes,
      },
      metadata: {
        order_id: existing.order_id,
        reason: existing.reason,
      },
      ip: actor.ip,
      userAgent: actor.userAgent,
    });

    const orderNumber = `ORD-${existing.order_id.slice(-6).toUpperCase()}`;

    if (existing.buyer_id) {
      await this.notifications
        .create({
          userId: existing.buyer_id,
          type: 'RETURN_UPDATED',
          title: `Dispute for ${orderNumber} ${nextStatus.toLowerCase()}`,
          body: note
            ? `Verndly Support decision (${nextStatus}): "${note}"`
            : `Your return/dispute request for ${orderNumber} was marked ${nextStatus.toLowerCase()} by Verndly Support.`,
          link: `/orders/${existing.order_id}`,
          data: {
            orderId: existing.order_id,
            returnRequestId: id,
            status: nextStatus,
          },
        })
        .catch(() => {});
    }

    const sellerUserIds = Array.from(
      new Set(
        (existing.order?.items || [])
          .map((i) => i.product?.seller?.user_id)
          .filter((x): x is string => Boolean(x)),
      ),
    );
    for (const sellerUserId of sellerUserIds) {
      await this.notifications
        .create({
          userId: sellerUserId,
          type: 'RETURN_UPDATED',
          title: `Admin updated dispute for ${orderNumber}`,
          body: note
            ? `Verndly Support marked the dispute ${nextStatus}: "${note}"`
            : `Verndly Support marked the dispute for ${orderNumber} as ${nextStatus}.`,
          link: `/dashboard/orders/${existing.order_id}`,
          data: {
            orderId: existing.order_id,
            returnRequestId: id,
            status: nextStatus,
          },
        })
        .catch(() => {});
    }

    return this.serialize(updated);
  }

  async refund(
    id: string,
    body: {
      amount?: number;
      reason?: string;
      admin_note?: string;
      admin_notes?: string;
      idempotencyKey?: string;
    },
    actor: Actor,
  ) {
    const existing = await this.prisma.returnRequest.findUnique({
      where: { id },
      include: RETURN_INCLUDE,
    });
    if (!existing) {
      throw new NotFoundException('Return request not found');
    }
    if (existing.status === 'REFUNDED') {
      throw new BadRequestException(
        'This return request has already been refunded',
      );
    }

    const note = (
      body.admin_note ??
      body.admin_notes ??
      body.reason ??
      'Dispute resolved in favor of buyer'
    ).trim();

    const refundResult = await this.paymentsService.refundTransaction({
      orderId: existing.order_id,
      amount: body.amount,
      reason: body.reason || note,
      customerNote: note,
      merchantNote: note,
      idempotencyKey: body.idempotencyKey,
      actor,
    });

    if (refundResult.success) {
      const updated = await this.prisma.returnRequest.update({
        where: { id },
        data: {
          status: 'REFUNDED',
          admin_notes: note,
        },
        include: RETURN_INCLUDE,
      });

      return {
        success: true,
        status: 'REFUNDED',
        pendingReconciliation: false,
        message: 'Buyer refunded and dispute resolved',
        refund: refundResult.refund,
        returnRequest: this.serialize(updated),
      };
    }

    // Refund is PENDING or PROCESSING (awaiting Paystack settlement/reconciliation).
    // Keep the dispute open in APPROVED state; finalization will mark it REFUNDED once confirmed.
    const pendingStatus =
      existing.status === 'ESCALATED' ? 'ESCALATED' : 'APPROVED';
    const updated = await this.prisma.returnRequest.update({
      where: { id },
      data: {
        status: pendingStatus,
        admin_notes: note,
        ...(refundResult.refund?.reference
          ? { refund_ref: refundResult.refund.reference }
          : {}),
        ...(refundResult.refund?.amount != null
          ? { refund_amount: refundResult.refund.amount }
          : {}),
      },
      include: RETURN_INCLUDE,
    });

    return {
      success: false,
      status: refundResult.status,
      pendingReconciliation: true,
      message:
        refundResult.message ||
        'Refund is awaiting payment provider confirmation before the dispute is resolved.',
      refund: refundResult.refund,
      returnRequest: this.serialize(updated),
    };
  }
}
