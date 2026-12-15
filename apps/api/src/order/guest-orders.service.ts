import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { maskGhPhone } from '../common/gh-phone';
import { verifyOpaqueToken } from '../common/opaque-token.util';
import { PaymentsService } from '../payments/payments.service';
import { isCashTransactionLike } from '../payments/payment-custody.util';
import { NotificationService } from '../notification/notification.service';
import { OrderEventsService } from '../events/order-events.service';
import { OtpService } from '../sms/otp.service';
import {
  GuestConfirmDeliveryDto,
  GuestOpenDisputeDto,
} from './dto/guest-order.dto';

@Injectable()
export class GuestOrdersService {
  private readonly logger = new Logger(GuestOrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly paymentsService: PaymentsService,
    private readonly notifications: NotificationService,
    private readonly orderEvents: OrderEventsService,
    private readonly otpService: OtpService,
  ) {}

  /**
   * Read-only tracking view authorized solely by the high-entropy guest token.
   * Shows status and minimal non-sensitive summary only (recycled-number / forwarded-link safe).
   */
  async getGuestOrderStatus(orderId: string, rawToken: string | undefined) {
    const order = await this.loadAuthorizedGuestOrder(orderId, rawToken);

    const upper = order.status.toUpperCase();
    const hasOpenReturn = Boolean(
      order.return_request &&
      ['PENDING', 'APPROVED', 'ESCALATED'].includes(
        order.return_request.status,
      ),
    );

    return {
      orderId: order.id,
      orderNumber: `ORD-${order.id.slice(-6).toUpperCase()}`,
      status: order.status,
      escrowState:
        upper === 'COMPLETED'
          ? 'RELEASED'
          : upper === 'REFUNDED'
            ? 'REFUNDED'
            : ['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'].includes(upper)
              ? 'HELD_IN_ESCROW'
              : 'UNPAID',
      total: Number(order.total_amount),
      currency: 'GHS',
      deliveryMethod: order.delivery_method,
      maskedContactPhone: maskGhPhone(order.contact_phone_e164),
      storeName:
        order.items[0]?.product?.seller?.store_name || 'Verndly seller',
      items: order.items.map((it) => ({
        title: it.product_title || 'Item',
        quantity: it.quantity,
      })),
      canConfirmDelivery:
        ['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'].includes(upper) &&
        !hasOpenReturn,
      canOpenDispute:
        ['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'].includes(upper) &&
        !order.return_request,
      disputeStatus: order.return_request?.status ?? null,
      createdAt: order.created_at.toISOString(),
      updatedAt: order.updated_at.toISOString(),
    };
  }

  async requestEscrowActionOtp(
    orderId: string,
    rawToken: string | undefined,
    ctx?: { ip?: string; deviceId?: string },
  ) {
    const order = await this.loadAuthorizedGuestOrder(orderId, rawToken);
    if (!order.contact_phone_e164) {
      throw new BadRequestException({
        code: 'ORDER_MISSING_PHONE',
        message: 'No contact phone is associated with this order.',
      });
    }

    return this.otpService.requestOtp({
      phone: order.contact_phone_e164,
      purpose: 'escrow_action',
      ip: ctx?.ip,
      deviceId: ctx?.deviceId,
      correlationId: order.id,
    });
  }

  /**
   * Confirms delivery and releases Paystack escrow through the exact same
   * `PaymentsService.releaseEscrowForOrder()` used by signed-in buyers.
   * Requires BOTH the guest tracking token AND a verified SMS OTP.
   */
  async confirmDelivery(
    orderId: string,
    rawToken: string | undefined,
    dto: GuestConfirmDeliveryDto,
  ) {
    const order = await this.loadAuthorizedGuestOrder(orderId, rawToken);

    if (!dto?.otpCode) {
      throw new BadRequestException({
        code: 'OTP_REQUIRED',
        message:
          'Enter the SMS verification code sent to your phone to confirm delivery.',
      });
    }
    if (!order.contact_phone_e164) {
      throw new BadRequestException({
        code: 'ORDER_MISSING_PHONE',
        message: 'No contact phone is associated with this order.',
      });
    }

    await this.otpService.verifyOtp({
      phone: order.contact_phone_e164,
      purpose: 'escrow_action',
      code: dto.otpCode,
      correlationId: order.id,
    });

    const upper = order.status.toUpperCase();
    if (['CANCELLED', 'REFUNDED', 'AWAITING_PAYMENT'].includes(upper)) {
      throw new BadRequestException({
        code: 'INVALID_ORDER_STATE',
        message: `Cannot confirm delivery for an order with status ${order.status}.`,
      });
    }

    if (
      order.return_request &&
      ['PENDING', 'APPROVED', 'ESCALATED'].includes(order.return_request.status)
    ) {
      throw new ConflictException({
        code: 'ACTIVE_DISPUTE_EXISTS',
        message: 'Resolve your open dispute before confirming delivery.',
      });
    }

    const isCashOrder = isCashTransactionLike((order as any).transaction);
    const isEscrowProtected =
      !isCashOrder && (order as any).escrow_enabled !== false;
    const confirmedAt = new Date();

    if (isEscrowProtected) {
      // Atomically claim the transaction, recheck disputes/refunds, create the
      // Payout intent, move balances, and mark Order COMPLETED in one DB txn.
      const releaseRes = await this.paymentsService.releaseEscrowForOrder(
        order.id,
        {
          releaseReason: 'BUYER_CONFIRMED',
          buyerConfirmedAt: confirmedAt,
          completeOrder: true,
        },
      );

      if (
        releaseRes.outcome === 'SKIPPED_DISPUTE_HOLD' ||
        releaseRes.outcome === 'SKIPPED_REFUND_ACTIVE'
      ) {
        throw new ConflictException({
          code: 'ACTIVE_DISPUTE_EXISTS',
          message:
            releaseRes.reason ||
            'Resolve your open dispute before confirming delivery.',
        });
      }

      if (releaseRes.outcome === 'ALREADY_RELEASED') {
        return {
          orderId: order.id,
          status: 'COMPLETED',
          escrow_outcome: releaseRes.outcome,
          message: 'Delivery already confirmed and escrow already released.',
        };
      }

      if (releaseRes.outcome !== 'RELEASED') {
        throw new BadRequestException({
          code: 'ESCROW_RELEASE_BLOCKED',
          message:
            releaseRes.reason ||
            `Unable to release escrow (${releaseRes.outcome}).`,
        });
      }
    } else if (upper !== 'COMPLETED') {
      await this.prisma.order.update({
        where: { id: order.id },
        data: {
          status: 'COMPLETED',
          buyer_confirmed_at: confirmedAt,
        },
      });
    }

    const orderNumber = `ORD-${order.id.slice(-6).toUpperCase()}`;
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
          title: `Buyer confirmed ${orderNumber}`,
          body: !isCashOrder
            ? `The buyer confirmed receipt of ${orderNumber}. Escrow funds have been released for payout.`
            : `The buyer confirmed receipt of ${orderNumber}.`,
          link: `/dashboard/orders/${order.id}`,
          data: { orderId: order.id, status: 'COMPLETED' },
        })
        .catch(() => {});
    }

    this.orderEvents.emit({
      type: 'order.status_updated',
      orderId: order.id,
      orderNumber,
      status: 'COMPLETED',
      buyerId: order.buyer_id,
      sellerUserIds,
      total: order.total_amount.toString(),
      customerName: order.customer_name || undefined,
      timestamp: new Date().toISOString(),
    });

    this.logger.log(
      `[cid=${order.id}] Guest confirmed delivery with OTP; escrow released`,
    );

    return {
      orderId: order.id,
      status: 'COMPLETED',
      escrow_outcome: isCashOrder ? 'SKIPPED_CASH' : 'RELEASED',
      message: isCashOrder
        ? 'Delivery confirmed.'
        : 'Delivery confirmed and escrow released to seller.',
    };
  }

  /**
   * Opens a return/dispute holding escrow funds.
   * Requires BOTH the guest tracking token AND a verified SMS OTP.
   */
  async openDispute(
    orderId: string,
    rawToken: string | undefined,
    dto: GuestOpenDisputeDto,
  ) {
    const order = await this.loadAuthorizedGuestOrder(orderId, rawToken);

    if (!dto?.otpCode) {
      throw new BadRequestException({
        code: 'OTP_REQUIRED',
        message:
          'Enter the SMS verification code sent to your phone to open a dispute.',
      });
    }
    if (!order.contact_phone_e164) {
      throw new BadRequestException({
        code: 'ORDER_MISSING_PHONE',
        message: 'No contact phone is associated with this order.',
      });
    }

    await this.otpService.verifyOtp({
      phone: order.contact_phone_e164,
      purpose: 'escrow_action',
      code: dto.otpCode,
      correlationId: order.id,
    });

    const upper = order.status.toUpperCase();
    if (!['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'].includes(upper)) {
      throw new BadRequestException({
        code: 'INVALID_ORDER_STATE',
        message: `Cannot open a dispute for an order with status ${order.status}.`,
      });
    }

    if (order.return_request) {
      throw new ConflictException({
        code: 'DISPUTE_ALREADY_OPEN',
        message: 'A dispute or return request already exists for this order.',
      });
    }

    const created = await this.prisma.returnRequest.create({
      data: {
        order_id: order.id,
        buyer_id: order.buyer_id ?? null,
        reason: dto.reason,
        description: dto.description.trim(),
        photo_urls: dto.photo_urls ?? [],
        status: 'PENDING',
      },
    });

    const orderNumber = `ORD-${order.id.slice(-6).toUpperCase()}`;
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
          type: 'RETURN_REQUESTED',
          title: `Dispute opened for ${orderNumber}`,
          body: `The buyer opened a return/dispute (${dto.reason}). Escrow release is paused until resolved.`,
          link: `/dashboard/orders/${order.id}`,
          data: { orderId: order.id, returnRequestId: created.id },
        })
        .catch(() => {});
    }

    this.logger.log(
      `[cid=${order.id}] Guest opened dispute id=${created.id} reason=${dto.reason}`,
    );

    return {
      disputeId: created.id,
      orderId: order.id,
      status: created.status,
      message:
        'Your dispute has been opened. Escrow payout is paused while we review it.',
    };
  }

  private async loadAuthorizedGuestOrder(
    orderId: string,
    rawToken: string | undefined,
  ) {
    if (!rawToken) {
      throw new ForbiddenException({
        code: 'INVALID_GUEST_TOKEN',
        message: 'A valid tracking link token is required.',
      });
    }

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            product: {
              select: {
                seller: {
                  select: { id: true, user_id: true, store_name: true },
                },
              },
            },
          },
        },
        return_request: true,
        transaction: true,
        payment: { select: { payment_token_hash: true } },
      },
    });

    if (!order) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Order not found.',
      });
    }

    const validGuestToken = verifyOpaqueToken(rawToken, order.guest_token_hash);
    const validPaymentToken = verifyOpaqueToken(
      rawToken,
      order.payment?.payment_token_hash,
    );

    if (!validGuestToken && !validPaymentToken) {
      throw new ForbiddenException({
        code: 'INVALID_GUEST_TOKEN',
        message: 'You are not authorized to access this order.',
      });
    }

    return order;
  }
}
