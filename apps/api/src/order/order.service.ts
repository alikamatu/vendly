import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
  Optional,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { Prisma } from '@prisma/client';
import { PaymentsService } from '../payments/payments.service';
import { NotificationService } from '../notification/notification.service';
import { SmsClient } from '../auth/arkesel.client';
import { SmsGatewayService } from '../sms/sms-gateway.service';
import { normalizeGhPhone } from '../common/gh-phone';
import { EmailService } from '../email/email.service';
import { buildOrderEmailPayloads } from '../email/order-email-payload';
import { OrderEventsService } from '../events/order-events.service';
import {
  deliveryLimitKm,
  haversineKm,
  parseDeliveryBands,
  quoteDeliveryFee,
  toCoord,
} from '../common/delivery-distance';
import {
  formatClosedStoreMessage,
  resolveShopAvailability,
} from '../store/shop-availability';
import { syncProductQuantity } from '../category/catalog-apply';
import {
  CASH_COLLECTED_STATUS,
  CUSTODY_PLATFORM_ESCROW,
  CUSTODY_SELLER_DIRECT,
  assertVerifiedPaystackGatewayPayload,
  isCashProvider,
  isCashTransactionLike,
} from '../payments/payment-custody.util';
import { computeEscrowFee } from '../payments/escrow-fee.util';

export const DEFAULT_ESCROW_RELEASE_DAYS = 3;

@Injectable()
export class OrderService {
  private readonly logger = new Logger(OrderService.name);

  constructor(
    private prisma: PrismaService,
    private paymentsService: PaymentsService,
    private notifications: NotificationService,
    private sms: SmsClient,
    private emailService: EmailService,
    private orderEvents: OrderEventsService,
    @Optional() private smsGateway?: SmsGatewayService,
  ) {}

  private buildEscrowInfo(
    order: {
      status: string;
      updated_at?: Date | null;
      delivered_at?: Date | null;
      buyer_confirmed_at?: Date | null;
      escrow_enabled?: boolean | null;
      escrow_fee?: Prisma.Decimal | number | string | null;
      escrow_hold_until?: Date | null;
      escrow_release_reason?: string | null;
      transaction?: {
        provider?: string | null;
        status?: string | null;
        payout?: unknown;
      } | null;
      return_request?: { status?: string | null } | null;
    },
    releaseDays: number,
  ) {
    const upperStatus = (order.status || '').toUpperCase();
    const isOnlinePaystackSuccess =
      order.transaction?.provider === 'PAYSTACK' &&
      !isCashTransactionLike(order.transaction) &&
      order.transaction?.status === 'SUCCESS';
    const escrowEnabled = order.escrow_enabled !== false;
    const isEscrowOrder = isOnlinePaystackSuccess && escrowEnabled;
    const isDirectPay = isOnlinePaystackSuccess && !escrowEnabled;
    const escrowReleased =
      isOnlinePaystackSuccess && Boolean(order.transaction?.payout);
    const hasOpenReturn = Boolean(
      order.return_request &&
      !['REJECTED'].includes((order.return_request.status || '').toUpperCase()),
    );
    const deliveredAt =
      order.delivered_at ??
      (upperStatus === 'DELIVERED' ? order.updated_at : null);
    const holdUntil =
      order.escrow_hold_until ??
      (deliveredAt
        ? new Date(deliveredAt.getTime() + releaseDays * 24 * 60 * 60 * 1000)
        : null);
    const autoReleaseAt =
      isEscrowOrder &&
      upperStatus === 'DELIVERED' &&
      !escrowReleased &&
      !hasOpenReturn &&
      holdUntil
        ? holdUntil.toISOString()
        : null;
    const awaitingBuyerConfirmation =
      isEscrowOrder &&
      upperStatus === 'DELIVERED' &&
      !escrowReleased &&
      !hasOpenReturn;

    return {
      window_days: releaseDays,
      escrow_enabled: escrowEnabled,
      escrow_fee: Number(order.escrow_fee ?? 0),
      is_direct_pay: isDirectPay,
      is_escrow_protected: isEscrowOrder,
      escrow_released: escrowReleased,
      delivered_at: deliveredAt ? deliveredAt.toISOString() : null,
      auto_release_at: autoReleaseAt,
      buyer_confirmed_at: order.buyer_confirmed_at
        ? order.buyer_confirmed_at.toISOString()
        : null,
      escrow_release_reason: order.escrow_release_reason ?? null,
      is_dispute_paused:
        isEscrowOrder && upperStatus === 'DELIVERED' && hasOpenReturn,
      awaiting_buyer_confirmation: awaitingBuyerConfirmation,
    };
  }

  async getEscrowReleaseDays(): Promise<number> {
    try {
      const setting = await this.prisma.platformSetting?.findUnique({
        where: { key: 'escrow_release_days' },
      });
      const parsed = Number(setting?.value);
      if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 30) {
        return Math.floor(parsed);
      }
    } catch {
      // Fall back to default 3-day escrow window
    }
    return DEFAULT_ESCROW_RELEASE_DAYS;
  }

  private async assertDeliveryReach(
    userId: string,
    seller: {
      id: string;
      service_area: string | null;
      latitude: unknown;
      longitude: unknown;
      structured_location?: { city: string; region: string } | null;
    },
    dto: CreateOrderDto,
  ): Promise<number | null> {
    if ((dto.deliveryMethod || '').toUpperCase() === 'PICKUP') return null;
    const limitKm = deliveryLimitKm(seller.service_area);

    let buyerLat = toCoord(dto.buyerLatitude);
    let buyerLng = toCoord(dto.buyerLongitude);
    let buyerCity: string | null = null;
    let buyerRegion: string | null = null;

    if (dto.addressId) {
      const address = await this.prisma.address.findFirst({
        where: { id: dto.addressId, user_id: userId },
      });
      if (!address) {
        throw new BadRequestException('That delivery address was not found.');
      }
      buyerCity = address.city;
      buyerRegion = address.region;
      if (buyerLat == null || buyerLng == null) {
        buyerLat = toCoord(address.latitude);
        buyerLng = toCoord(address.longitude);
      } else if (address.latitude == null || address.longitude == null) {
        await this.prisma.address.update({
          where: { id: address.id },
          data: { latitude: buyerLat, longitude: buyerLng },
        });
      }
    }

    const sellerLat = toCoord(seller.latitude);
    const sellerLng = toCoord(seller.longitude);
    const km =
      sellerLat != null &&
      sellerLng != null &&
      buyerLat != null &&
      buyerLng != null
        ? haversineKm(sellerLat, sellerLng, buyerLat, buyerLng)
        : null;

    if (limitKm == null) return km;

    if (sellerLat != null && sellerLng != null) {
      if (buyerLat == null || buyerLng == null) {
        throw new BadRequestException(
          'Share your current location to order delivery from this store. It only delivers nearby.',
        );
      }
      if (km != null && km > limitKm) {
        throw new BadRequestException(
          `This store only delivers within ${limitKm} km. This address is about ${Math.round(km)} km away. Pickup is still available.`,
        );
      }
      return km;
    }

    const sellerCity = seller.structured_location?.city?.trim().toLowerCase();
    const sellerRegion = seller.structured_location?.region
      ?.trim()
      .toLowerCase();
    const sameCity =
      Boolean(buyerCity) &&
      Boolean(sellerCity) &&
      buyerCity!.trim().toLowerCase() === sellerCity;
    const sameRegion =
      Boolean(buyerRegion) &&
      Boolean(sellerRegion) &&
      buyerRegion!.trim().toLowerCase() === sellerRegion;

    if (seller.service_area === 'SAME_CITY' && sameCity) return km;
    if (seller.service_area === 'NEARBY_STATES' && (sameCity || sameRegion))
      return km;

    throw new BadRequestException(
      'This store only delivers nearby. Share your current location so the distance can be checked, or choose pickup.',
    );
  }

  async createOrder(userId: string, dto: CreateOrderDto) {
    // 1. Get seller/store
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { store_link: dto.storeLink },
      include: {
        user: {
          select: {
            is_suspended: true,
            disabled_at: true,
            deletion_scheduled_for: true,
          },
        },
        structured_location: true,
      },
    });

    if (!seller) {
      throw new NotFoundException('Store not found');
    }

    if (
      (seller as any).user?.is_suspended ||
      (seller as any).user?.disabled_at ||
      (seller as any).user?.deletion_scheduled_for
    ) {
      throw new BadRequestException(
        'This store is currently unavailable and not accepting new orders.',
      );
    }

    // Hard-coded backend guard: unverified stores cannot receive orders
    if (!seller.is_seller_verified) {
      throw new ForbiddenException(
        'This store has not completed seller verification and cannot receive orders yet.',
      );
    }

    const shopAvailability = resolveShopAvailability(seller);
    if (!shopAvailability.is_shop_open) {
      throw new ForbiddenException(
        formatClosedStoreMessage(seller.store_name, shopAvailability),
      );
    }

    if (seller.user_id === userId) {
      throw new ForbiddenException('You cannot purchase your own products.');
    }

    const method = (dto.deliveryMethod || '').toUpperCase();
    if (seller.fulfillment_mode === 'PICKUP_ONLY' && method !== 'PICKUP') {
      throw new BadRequestException('This store only offers pickup.');
    }
    if (seller.fulfillment_mode === 'DELIVERY_ONLY' && method === 'PICKUP') {
      throw new BadRequestException('This store only offers delivery.');
    }

    const distanceKm = await this.assertDeliveryReach(userId, seller, dto);

    const buyer = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!buyer) {
      throw new NotFoundException('Buyer not found');
    }

    // Determine if we need upfront payment
    const isUpfrontRequired = seller.payment_timing === 'UPFRONT_ONLY';
    const isUpfrontRequested = dto.paymentMethod === 'PAYSTACK';

    if (isUpfrontRequired && !isUpfrontRequested) {
      throw new BadRequestException(
        'This store requires Upfront Payment via Paystack.',
      );
    }

    const requiresPaystack = isUpfrontRequired || isUpfrontRequested;

    // 2. Validate item quantities and fetch products + any referenced variants.
    if (!Array.isArray(dto.items) || dto.items.length === 0) {
      throw new BadRequestException('Order must contain at least one item.');
    }

    for (const item of dto.items) {
      if (
        typeof item.quantity !== 'number' ||
        !Number.isInteger(item.quantity) ||
        item.quantity < 1
      ) {
        throw new BadRequestException(
          'Item quantity must be a whole number of at least 1.',
        );
      }
    }

    const productIds = Array.from(
      new Set(dto.items.map((item) => item.productId)),
    );
    const variantIds = Array.from(
      new Set(
        dto.items
          .map((i) => i.variantId)
          .filter((v): v is string => Boolean(v)),
      ),
    );

    const [products, variants] = await Promise.all([
      (this.prisma.product as any).findMany({
        where: { id: { in: productIds }, seller_id: seller.id },
      }),
      variantIds.length
        ? (this.prisma as any).productVariant.findMany({
            where: { id: { in: variantIds } },
          })
        : Promise.resolve([] as any[]),
    ]);

    if (products.length !== productIds.length) {
      throw new BadRequestException(
        'One or more products not found or do not belong to this store',
      );
    }

    // Aggregate total requested quantity per variant and per non-variant product
    // so duplicate lines in the same order cannot bypass available stock checks.
    const requestedVariantQty = new Map<string, number>();
    const requestedProductQty = new Map<string, number>();
    for (const item of dto.items) {
      if (item.variantId) {
        requestedVariantQty.set(
          item.variantId,
          (requestedVariantQty.get(item.variantId) || 0) + item.quantity,
        );
      } else {
        requestedProductQty.set(
          item.productId,
          (requestedProductQty.get(item.productId) || 0) + item.quantity,
        );
      }
    }

    let totalAmount = new Prisma.Decimal(0);
    const orderItemsData: Prisma.OrderItemCreateManyOrderInput[] = [];

    for (const item of dto.items) {
      const product = products.find((p) => p.id === item.productId);
      let unitPrice: Prisma.Decimal = product.price;
      let variantId: string | null = null;

      // Reject orders for products that have been pulled from the catalogue.
      if (
        product.status &&
        product.status !== 'published' &&
        product.status !== 'active'
      ) {
        throw new BadRequestException(
          `${product.title} is no longer available.`,
        );
      }

      if (item.variantId) {
        const variant = variants.find((v: any) => v.id === item.variantId);
        if (!variant || variant.product_id !== product.id) {
          throw new BadRequestException(
            `Variant ${item.variantId} not found for product ${product.id}`,
          );
        }
        if (!variant.is_active) {
          throw new BadRequestException(
            'Selected variant is no longer available',
          );
        }
        const totalRequestedForVariant =
          requestedVariantQty.get(item.variantId) ?? item.quantity;
        if (variant.quantity_available <= 0) {
          throw new BadRequestException(`${product.title} is out of stock.`);
        }
        if (variant.quantity_available < totalRequestedForVariant) {
          throw new BadRequestException(
            `Only ${variant.quantity_available} of "${product.title}" available in stock.`,
          );
        }
        if (variant.price) unitPrice = variant.price;
        variantId = variant.id;
      } else {
        // Product-level stock check (using aggregated total across duplicate lines).
        const totalRequestedForProduct =
          requestedProductQty.get(item.productId) ?? item.quantity;
        if (typeof product.quantity_available === 'number') {
          if (product.quantity_available <= 0) {
            throw new BadRequestException(`${product.title} is out of stock.`);
          }
          if (product.quantity_available < totalRequestedForProduct) {
            throw new BadRequestException(
              `Only ${product.quantity_available} of "${product.title}" available in stock.`,
            );
          }
        }
        // No variant chosen — if product has active variants, require selection.
        const hasActiveVariants = variants.some(
          (v: any) => v.product_id === product.id && v.is_active,
        );
        // Fall back to a fresh check only when caller passed none for this product.
        if (!hasActiveVariants && variantIds.length === 0) {
          const anyVariant = await (
            this.prisma as any
          ).productVariant.findFirst({
            where: { product_id: product.id, is_active: true },
            select: { id: true },
          });
          if (anyVariant) {
            throw new BadRequestException(
              `Product ${product.title} requires a variant selection`,
            );
          }
        }
      }

      const subtotal = unitPrice.mul(item.quantity);
      totalAmount = totalAmount.add(subtotal);

      orderItemsData.push({
        product_id: product.id,
        seller_id: product.seller_id,
        product_title: product.title,
        variant_id: variantId,
        quantity: item.quantity,
        price: unitPrice,
      });
    }

    const deliveryQuote = quoteDeliveryFee({
      method: dto.deliveryMethod,
      free: Boolean(seller.delivery_free),
      bands: parseDeliveryBands(seller.delivery_bands),
      km: distanceKm,
    });
    const deliveryFee = new Prisma.Decimal(deliveryQuote.fee.toFixed(2));
    totalAmount = totalAmount.add(deliveryFee);

    // Optional Buyer Escrow Protection (2% fee on online Paystack orders;
    // unticking is permitted ONLY when buying from a verified seller).
    const requestedEscrow = dto.escrowEnabled !== false;
    if (requiresPaystack && !requestedEscrow && !seller.is_seller_verified) {
      throw new BadRequestException(
        'Escrow protection cannot be disabled for unverified stores.',
      );
    }
    const escrowEnabled = requiresPaystack ? requestedEscrow : false;
    const escrowFee = computeEscrowFee(totalAmount, escrowEnabled);
    totalAmount = totalAmount.add(escrowFee);

    // 3. Create order in a transaction
    const order = await this.prisma.$transaction(async (tx) => {
      const newOrder = await tx.order.create({
        data: {
          buyer_id: userId,
          total_amount: totalAmount,
          delivery_fee: deliveryFee,
          escrow_enabled: escrowEnabled,
          escrow_fee: escrowFee,
          status: requiresPaystack ? 'AWAITING_PAYMENT' : 'PENDING',
          customer_name: dto.customerName,
          customer_phone: dto.customerPhone,
          delivery_method: dto.deliveryMethod,
          delivery_location: dto.deliveryLocation,
          delivery_notes: dto.deliveryNotes,
          items: {
            create: orderItemsData,
          },
        },
        include: {
          items: true,
        },
      });

      // Update quantity available only if it's NOT a Paystack order (e.g. COD).
      // For Paystack, we deduct ONLY after successful payment verification.
      //
      // Guard against negative stock under race conditions: run the atomic
      // decrement on aggregated totals scoped to rows where current quantity
      // is still >= the requested amount.
      if (!requiresPaystack) {
        for (const [vId, totalQty] of requestedVariantQty.entries()) {
          const updated = await (tx as any).productVariant.updateMany({
            where: {
              id: vId,
              quantity_available: { gte: totalQty },
            },
            data: { quantity_available: { decrement: totalQty } },
          });
          if (updated.count === 0) {
            throw new BadRequestException(
              'Sorry — someone else just bought the last of that item.',
            );
          }
        }
        for (const [pId, totalQty] of requestedProductQty.entries()) {
          const updated = await tx.product.updateMany({
            where: {
              id: pId,
              quantity_available: { gte: totalQty },
            },
            data: { quantity_available: { decrement: totalQty } },
          });
          if (updated.count === 0) {
            throw new BadRequestException(
              'Sorry — that item just sold out or has insufficient stock.',
            );
          }
        }
        const variantProductIds = new Set<string>();
        for (const variantId of requestedVariantQty.keys()) {
          const variant = variants.find(
            (row: { id: string; product_id: string }) => row.id === variantId,
          );
          if (variant) variantProductIds.add(variant.product_id);
        }
        for (const productId of variantProductIds) {
          await syncProductQuantity(tx, productId);
        }
      }

      return newOrder;
    });

    let authorization_url: string | null = null;
    let access_code: string | null = null;
    let reference: string | undefined = undefined;

    if (requiresPaystack) {
      // Create a Transaction record
      reference = `ORD_${order.id}_${Date.now()}`;
      await this.prisma.transaction.create({
        data: {
          order_id: order.id,
          reference,
          amount: totalAmount,
          provider: 'PAYSTACK',
          custody: CUSTODY_PLATFORM_ESCROW,
        },
      });

      const webBaseUrl =
        process.env.WEB_APP_URL ||
        process.env.FRONTEND_URL ||
        'http://localhost:3000';
      const callbackUrl = `${webBaseUrl}/orders?order_payment=1&reference=${reference}&order_id=${order.id.toString()}`;

      const buyerEmail =
        buyer.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyer.email.trim())
          ? buyer.email.trim()
          : 'customer@verndly.com';

      // Call Paystack
      const paystackData = await this.paymentsService.initializeTransaction({
        email: buyerEmail,
        amount: totalAmount.toNumber(),
        reference,
        callbackUrl,
      });

      if (paystackData && paystackData.data) {
        authorization_url = paystackData.data.authorization_url;
        access_code = paystackData.data.access_code || null;
      }
    }

    // In-app notifications (fire-and-forget; helper swallows errors).
    const orderNumber = `ORD-${order.id.slice(-6).toUpperCase()}`;
    await this.notifications.create({
      userId,
      type: 'ORDER_PLACED',
      title: `Order ${orderNumber} ${requiresPaystack ? 'initiated' : 'placed'}`,
      body: requiresPaystack
        ? `Complete payment to confirm your order with ${seller.store_name}.`
        : `Your order with ${seller.store_name} has been placed.`,
      link: `/orders`,
      data: { orderId: order.id, total: order.total_amount.toString() },
    });
    if (!requiresPaystack && seller.user_id) {
      // All sellers receive instant in-app + SMS order alerts.
      await this.notifySellerOfNewOrder({
        sellerUserId: seller.user_id,
        orderId: order.id,
        orderNumber,
        buyerName: dto.customerName || buyer.full_name,
        buyerId: userId,
        totalAmount: order.total_amount?.toString(),
        fallbackPhone: seller.whatsapp_number,
      });
    }

    if (!requiresPaystack) {
      // Send buyer confirmation and vendor order alert emails for Cash on Delivery / Pay on Delivery orders
      this.sendOrderPlacedEmails(order.id).catch((err) =>
        console.error(
          `Failed to send order placed emails for ${order.id}:`,
          err,
        ),
      );
    }

    // Real-time synchronization across system
    this.orderEvents.emit({
      type: 'order.created',
      orderId: order.id,
      orderNumber,
      status: order.status,
      buyerId: userId,
      sellerUserIds: [seller.user_id],
      total: order.total_amount.toString(),
      customerName: dto.customerName,
      reference: reference || undefined,
      timestamp: new Date().toISOString(),
    });

    return {
      message: requiresPaystack
        ? 'Order initiated. Complete payment to finalize.'
        : 'Order placed successfully',
      orderId: order.id.toString(),
      total: order.total_amount.toString(),
      escrow_enabled: escrowEnabled,
      escrow_fee: escrowFee.toNumber(),
      authorization_url,
      access_code,
      reference,
    };
  }

  async getBuyerOrders(userId: string) {
    const releaseDays = await this.getEscrowReleaseDays();
    const orders = await this.prisma.order.findMany({
      where: { buyer_id: userId },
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
                image_urls: true,
                video_url: true,
                seller: {
                  select: {
                    store_name: true,
                    store_link: true,
                    logo_url: true,
                  },
                },
              },
            },
          },
        },
        transaction: {
          include: {
            payout: { select: { id: true, status: true } },
          },
        },
        return_request: true,
      },
      orderBy: { created_at: 'desc' },
    });

    return orders.map((o) => ({
      ...o,
      id: o.id.toString(),
      buyer_id: o.buyer_id ? o.buyer_id.toString() : null,
      total_amount: o.total_amount.toString(),
      items: o.items.map((i) => ({
        ...i,
        id: i.id.toString(),
        order_id: i.order_id.toString(),
        product_id: i.product_id ? i.product_id.toString() : null,
        price: i.price.toString(),
      })),
      escrow_info: this.buildEscrowInfo(o, releaseDays),
      payment_info: o.transaction
        ? {
            status: o.transaction.status,
            provider: o.transaction.provider,
            custody: (o.transaction as any).custody,
            reference: o.transaction.reference,
            provider_ref: o.transaction.provider_ref,
            amount: o.transaction.amount?.toString(),
          }
        : {
            status: o.status === 'PAID' ? CASH_COLLECTED_STATUS : 'PENDING',
            provider: 'CASH_ON_DELIVERY',
            custody: CUSTODY_SELLER_DIRECT,
          },
    }));
  }

  async getSellerOrders(userId: string) {
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { user_id: userId },
    });

    if (!seller) {
      throw new NotFoundException('Seller profile not found');
    }

    // Find orders containing items sold by this seller.
    const orders = await this.prisma.order.findMany({
      where: {
        status: { not: 'AWAITING_PAYMENT' }, // Sellers only see orders ready to be processed
        items: {
          some: {
            seller_id: seller.id,
          },
        },
      },
      include: {
        items: {
          where: {
            seller_id: seller.id,
          },
          include: {
            product: {
              select: {
                id: true,
                title: true,
                image_urls: true,
                video_url: true,
              },
            },
          },
        },
        buyer: {
          select: {
            full_name: true,
            email: true,
          },
        },
        transaction: true,
        return_request: true,
      },
      orderBy: { created_at: 'desc' },
    });

    return orders.map((o) => ({
      ...o,
      id: o.id.toString(),
      buyer_id: o.buyer_id ? o.buyer_id.toString() : null,
      total_amount: o.total_amount.toString(),
      items: o.items.map((i) => ({
        ...i,
        id: i.id.toString(),
        order_id: i.order_id.toString(),
        product_id: i.product_id ? i.product_id.toString() : null,
        price: i.price.toString(),
      })),
      return_request: (o as any).return_request,
      payment_info: o.transaction
        ? {
            status: o.transaction.status,
            provider: o.transaction.provider,
            custody: (o.transaction as any).custody,
            reference: o.transaction.reference,
            provider_ref: o.transaction.provider_ref,
            amount: o.transaction.amount?.toString(),
          }
        : {
            status: o.status === 'PAID' ? CASH_COLLECTED_STATUS : 'PENDING',
            provider: 'CASH_ON_DELIVERY',
            custody: CUSTODY_SELLER_DIRECT,
          },
    }));
  }

  async getOrderById(userId: string, orderId: string) {
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { user_id: userId },
    });

    if (!seller) {
      throw new NotFoundException('Seller profile not found');
    }

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          where: {
            seller_id: seller.id,
          },
          include: {
            product: true,
          },
        },
        buyer: {
          select: {
            full_name: true,
            email: true,
            school: true,
          },
        },
        return_request: true,
        transaction: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    // Verify ownership (at least one item belongs to seller)
    if (order.items.length === 0) {
      throw new BadRequestException('Unauthorized access to this order');
    }

    return {
      ...order,
      id: order.id.toString(),
      buyer_id: order.buyer_id ? order.buyer_id.toString() : null,
      total_amount: order.total_amount.toString(),
      items: order.items.map((i) => ({
        ...i,
        id: i.id.toString(),
        order_id: i.order_id.toString(),
        product_id: i.product_id ? i.product_id.toString() : null,
        price: i.price.toString(),
      })),
      return_request: order.return_request,
      payment_info: order.transaction
        ? {
            status: order.transaction.status,
            provider: order.transaction.provider,
            custody: (order.transaction as any).custody,
            reference: order.transaction.reference,
            provider_ref: order.transaction.provider_ref,
            amount: order.transaction.amount?.toString(),
          }
        : {
            status: order.status === 'PAID' ? CASH_COLLECTED_STATUS : 'PENDING',
            provider: 'CASH_ON_DELIVERY',
            custody: CUSTODY_SELLER_DIRECT,
          },
    };
  }

  async updateOrderStatus(userId: string, orderId: string, status: string) {
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { user_id: userId },
    });

    if (!seller) {
      throw new NotFoundException('Seller profile not found');
    }

    // Check if order exists and belongs to seller
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          where: {
            seller_id: seller.id,
          },
        },
        transaction: {
          include: {
            payout: true,
          },
        },
        return_request: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.items.length === 0) {
      throw new BadRequestException('Unauthorized access to this order');
    }

    const releaseDays = await this.getEscrowReleaseDays();
    const isEscrowHeld =
      order.escrow_enabled !== false &&
      order.transaction?.provider === 'PAYSTACK' &&
      !isCashTransactionLike(order.transaction) &&
      order.transaction?.status === 'SUCCESS' &&
      !order.transaction?.payout;

    if (status === 'COMPLETED' && isEscrowHeld) {
      const hasOpenReturn =
        order.return_request &&
        !['REJECTED'].includes(order.return_request.status);
      const releaseAnchor =
        order.escrow_hold_until ??
        (order.delivered_at
          ? new Date(
              order.delivered_at.getTime() + releaseDays * 24 * 60 * 60 * 1000,
            )
          : order.updated_at
            ? new Date(
                order.updated_at.getTime() + releaseDays * 24 * 60 * 60 * 1000,
              )
            : null);
      const matured =
        order.status === 'DELIVERED' &&
        releaseAnchor !== null &&
        Date.now() >= releaseAnchor.getTime() &&
        !hasOpenReturn;

      if (!matured) {
        throw new BadRequestException(
          `Paystack escrow orders complete automatically after the ${releaseDays}-day buyer inspection window, or immediately when the buyer confirms delivery.`,
        );
      }
    }

    const now = new Date();
    let updatedOrderStatus = status;

    if (status === 'COMPLETED' && isEscrowHeld) {
      // Atomically claim the transaction, recheck disputes/refunds, create the
      // Payout intent, move balances, and mark Order COMPLETED in one DB txn.
      const releaseRes = await this.paymentsService.releaseEscrowForOrder(
        orderId,
        {
          releaseReason: 'AUTO_RELEASED_3D',
          completeOrder: true,
        },
      );
      if (
        releaseRes.outcome !== 'RELEASED' &&
        releaseRes.outcome !== 'ALREADY_RELEASED'
      ) {
        throw new BadRequestException(
          releaseRes.reason ||
            `Cannot complete escrow order (${releaseRes.outcome}).`,
        );
      }
      updatedOrderStatus = 'COMPLETED';
    } else {
      const updateData: Prisma.OrderUpdateInput = { status };
      if (status === 'DELIVERED' && order.status !== 'DELIVERED') {
        updateData.delivered_at = order.delivered_at ?? now;
        if (order.escrow_enabled !== false) {
          updateData.escrow_hold_until =
            order.escrow_hold_until ??
            new Date(now.getTime() + releaseDays * 24 * 60 * 60 * 1000);
        }
      }

      const updatedOrder = await this.prisma.order.update({
        where: { id: orderId },
        data: updateData,
      });
      updatedOrderStatus = updatedOrder.status;
    }

    const orderNumber = `ORD-${orderId.slice(-6).toUpperCase()}`;

    // In-app notification for buyer (skip for unclaimed guest orders)
    if (order.buyer_id) {
      await this.notifications.create({
        userId: order.buyer_id,
        type:
          status === 'DELIVERED' ? 'ORDER_DELIVERED' : 'ORDER_STATUS_CHANGED',
        title: `Order ${orderNumber} is now ${status.replace(/_/g, ' ')}`,
        body:
          status === 'DELIVERED'
            ? order.escrow_enabled === false
              ? 'Your order has been marked delivered. Confirm receipt or report any issue in your orders.'
              : `Your order has been marked delivered. Please confirm you received it to release payment faster, or report an issue within ${releaseDays} days.`
            : `Your order status has been updated to ${status.replace(/_/g, ' ')}.`,
        link:
          status === 'DELIVERED'
            ? `/orders/${orderId}?confirm=1`
            : `/orders/${orderId}`,
        data: { orderId, status },
      });
    }

    // SMS buyer when marked DELIVERED so they can confirm receipt or report an issue
    if (status === 'DELIVERED' && order.status !== 'DELIVERED') {
      this.sendDeliveryPromptSms(orderId).catch((err) =>
        this.logger.warn(
          `Failed to send delivery confirmation SMS for order ${orderId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        ),
      );
    }

    // Real-time synchronization event across system
    this.orderEvents.emit({
      type: 'order.status_updated',
      orderId,
      orderNumber,
      status,
      buyerId: order.buyer_id,
      sellerUserIds: [seller.user_id],
      total: order.total_amount.toString(),
      customerName: order.customer_name || undefined,
      timestamp: new Date().toISOString(),
    });

    // Trigger rich status email with product images and order details to buyer (and seller if cancelled)
    this.sendOrderStatusEmails(orderId, status).catch((err) =>
      console.error(`Failed to send status email for order ${orderId}:`, err),
    );

    return {
      message:
        status === 'DELIVERED' && isEscrowHeld
          ? `Order marked delivered. Escrow payout will release automatically after the ${releaseDays}-day buyer inspection window or upon buyer confirmation.`
          : 'Order status updated successfully',
      status: updatedOrderStatus,
    };
  }

  async confirmDeliveryByBuyer(buyerId: string, orderId: string) {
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
        transaction: { include: { payout: true } },
        return_request: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.buyer_id !== buyerId) {
      throw new BadRequestException('Unauthorized access to this order');
    }

    const upper = order.status.toUpperCase();
    if (['CANCELLED', 'REFUNDED', 'AWAITING_PAYMENT'].includes(upper)) {
      throw new BadRequestException(
        `Cannot confirm delivery for an order with status ${order.status}`,
      );
    }

    if (
      order.return_request &&
      ['PENDING', 'APPROVED', 'ESCALATED'].includes(order.return_request.status)
    ) {
      throw new BadRequestException(
        'Resolve or close your active return request before confirming delivery',
      );
    }

    const isOnlineEscrow =
      order.escrow_enabled !== false &&
      order.transaction?.provider === 'PAYSTACK' &&
      !isCashTransactionLike(order.transaction) &&
      order.transaction?.status === 'SUCCESS';

    const confirmedAt = new Date();
    if (isOnlineEscrow) {
      // Do NOT mark Order COMPLETED before claiming the transaction and recording
      // the Payout intent + balance move inside one atomic DB transaction.
      const releaseRes = await this.paymentsService.releaseEscrowForOrder(
        orderId,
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
        throw new BadRequestException(
          releaseRes.reason ||
            'Cannot confirm delivery while a return request or refund is active.',
        );
      }

      if (releaseRes.outcome === 'ALREADY_RELEASED') {
        return {
          message: 'Delivery already confirmed and escrow already released.',
          status: 'COMPLETED',
          escrow_outcome: releaseRes.outcome,
          payout_id: releaseRes.payout?.id,
        };
      }

      if (releaseRes.outcome !== 'RELEASED') {
        throw new BadRequestException(
          releaseRes.reason ||
            `Cannot release escrow for this order (${releaseRes.outcome}).`,
        );
      }
    } else if (upper !== 'COMPLETED') {
      await this.prisma.order.update({
        where: { id: orderId },
        data: {
          status: 'COMPLETED',
          buyer_confirmed_at: confirmedAt,
        },
      });
    }

    const orderNumber = `ORD-${orderId.slice(-6).toUpperCase()}`;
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
          body: isOnlineEscrow
            ? `The buyer confirmed receipt of ${orderNumber}. Escrow funds have been released for payout.`
            : `The buyer confirmed receipt of ${orderNumber}.`,
          link: `/dashboard/orders/${orderId}`,
          data: { orderId, status: 'COMPLETED' },
        })
        .catch(() => {});
    }

    // Notify seller by email that buyer confirmed receipt (escrow release email only for online escrow orders)
    if (isOnlineEscrow) {
      this.sendSellerBuyerConfirmedEmail(orderId).catch((err) =>
        this.logger.warn(
          `Failed to send buyer-confirmed email to seller for order ${orderId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        ),
      );
    }

    this.orderEvents.emit({
      type: 'order.status_updated',
      orderId,
      orderNumber,
      status: 'COMPLETED',
      buyerId: order.buyer_id,
      sellerUserIds,
      total: order.total_amount.toString(),
      customerName: order.customer_name || undefined,
      timestamp: new Date().toISOString(),
    });

    return {
      message: isOnlineEscrow
        ? 'Delivery confirmed and escrow released to seller'
        : 'Delivery confirmed',
      status: 'COMPLETED',
      escrow_outcome: isOnlineEscrow ? 'RELEASED' : 'SKIPPED_CASH',
    };
  }

  /**
   * Sends a delivery-confirmation SMS (or Day-2 24h warning reminder) to the
   * buyer so they can confirm receipt to fasten seller payout or report an issue
   * before the 3-day auto-release window elapses.
   */
  async sendDeliveryPromptSms(
    orderId: string,
    opts?: { isReminder?: boolean },
  ): Promise<{ sent: boolean }> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        buyer: { select: { phone_e164: true } },
        items: {
          take: 1,
          include: {
            product: {
              select: {
                seller: { select: { store_name: true } },
              },
            },
          },
        },
      },
    });
    if (!order) return { sent: false };
    if (opts?.isReminder && order.release_reminder_sent_at) {
      return { sent: false };
    }
    if (!opts?.isReminder && order.delivery_sms_sent_at) {
      return { sent: false };
    }

    const rawPhone =
      order.contact_phone_e164 ||
      order.buyer?.phone_e164 ||
      order.customer_phone ||
      '';
    if (!rawPhone.trim()) return { sent: false };

    const parsed = normalizeGhPhone(rawPhone);
    const toPhone = parsed.ok ? parsed.e164 : rawPhone.trim();
    const orderNumber = `ORD-${order.id.slice(-6).toUpperCase()}`;
    const storeName =
      order.items?.[0]?.product?.seller?.store_name || 'your seller';
    const amount = Number(order.total_amount).toFixed(2);
    const releaseDays = await this.getEscrowReleaseDays();
    const frontendUrl = (
      process.env.FRONTEND_URL || 'https://verndly.com'
    ).replace(/\/+$/, '');
    const actionLink = order.buyer_id
      ? `${frontendUrl}/orders/${order.id}?confirm=1`
      : `${frontendUrl}/track/${order.id}`;

    if (opts?.isReminder && order.escrow_enabled === false) {
      return { sent: false };
    }

    const body = opts?.isReminder
      ? `Verndly Reminder: Order ${orderNumber} from ${storeName} (GHc ${amount}) auto-releases to the seller tomorrow. Confirm you received it or report an issue now: ${actionLink}`
      : order.escrow_enabled === false
        ? `Verndly: Order ${orderNumber} from ${storeName} (GHc ${amount}) is marked delivered. Confirm you received it or report an issue: ${actionLink}`
        : `Verndly: Order ${orderNumber} from ${storeName} (GHc ${amount}) is marked delivered. Confirm item received to release payment faster, or report an issue within ${releaseDays} days: ${actionLink}`;

    let sent = false;
    if (this.smsGateway) {
      const res = await this.smsGateway.send({
        toE164: toPhone,
        body,
        correlationId: order.id,
      });
      sent = res.sent;
    } else if (this.sms?.isConfigured?.()) {
      const res = await this.sms.sendSms(toPhone, body);
      sent = res.sent;
    }

    if (sent) {
      await this.prisma.order
        .update({
          where: { id: order.id },
          data: opts?.isReminder
            ? { release_reminder_sent_at: new Date() }
            : { delivery_sms_sent_at: new Date() },
        })
        .catch(() => {});
    }

    return { sent };
  }

  /**
   * Sends a confirmation email to the seller when a buyer confirms delivery early
   * and Paystack escrow funds are released.
   */
  async sendSellerBuyerConfirmedEmail(orderId: string): Promise<void> {
    const fullOrder = await this.prisma.order.findUnique({
      where: { id: orderId },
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
    if (!fullOrder) return;

    const { statusOrder, sellerEmails } = buildOrderEmailPayloads(fullOrder, {
      status: 'COMPLETED',
      reason:
        'The buyer confirmed item receipt. Paystack escrow funds have been released for payout.',
      buyerStoreFallback: 'Verndly seller',
    });

    for (const email of sellerEmails) {
      await this.emailService.sendSellerOrderStatusNotification(
        email,
        statusOrder,
      );
    }
  }

  /**
   * Hourly sweep that:
   * 1. Sends a 24-hour warning reminder SMS (~Day 2) for DELIVERED escrow orders
   *    approaching auto-release with no open return/dispute.
   * 2. Automatically releases Paystack escrow for DELIVERED orders once their
   *    3-day buyer inspection window (`escrow_hold_until` or `delivered_at + 3d`)
   *    has elapsed with no open return claim.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async sweepMaturedEscrowOrders() {
    const releaseDays = await this.getEscrowReleaseDays();
    const now = new Date();
    const cutoff = new Date(now.getTime() - releaseDays * 24 * 60 * 60 * 1000);
    const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const minAgeForReminder = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    // Pass 1: 24-hour pre-release reminder SMS (best-effort, never blocks Pass 2)
    try {
      const reminderCandidates = await this.prisma.order.findMany({
        where: {
          status: 'DELIVERED',
          escrow_enabled: true,
          release_reminder_sent_at: null,
          escrow_hold_until: { gt: now, lte: in24Hours },
          delivered_at: { lte: minAgeForReminder },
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
          OR: [
            { return_request: { is: null } },
            { return_request: { is: { status: 'REJECTED' } } },
          ],
        },
        select: { id: true },
        take: 100,
      });

      for (const candidate of reminderCandidates) {
        await this.sendDeliveryPromptSms(candidate.id, {
          isReminder: true,
        }).catch(() => {});
      }
    } catch (err) {
      this.logger.warn(
        `Day-2 escrow reminder sweep skipped: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }

    // Pass 2: Auto-release matured DELIVERED orders AND recover any stranded
    // COMPLETED online escrow orders whose payout intent was never created.
    const maturedOrders = await this.prisma.order.findMany({
      where: {
        AND: [
          {
            OR: [
              {
                status: 'DELIVERED',
                OR: [
                  { escrow_hold_until: { lte: now } },
                  {
                    escrow_hold_until: null,
                    delivered_at: { lte: cutoff },
                  },
                  {
                    escrow_hold_until: null,
                    delivered_at: null,
                    updated_at: { lte: cutoff },
                  },
                ],
              },
              {
                status: 'COMPLETED',
              },
              {
                escrow_enabled: false,
                status: {
                  in: [
                    'PAID',
                    'PROCESSING',
                    'SHIPPED',
                    'DELIVERED',
                    'COMPLETED',
                  ],
                },
              },
            ],
          },
          {
            OR: [
              { return_request: { is: null } },
              { return_request: { is: { status: 'REJECTED' } } },
            ],
          },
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
      include: {
        items: {
          include: {
            product: {
              select: {
                seller: { select: { user_id: true } },
              },
            },
          },
        },
      },
      take: 100,
    });

    let released = 0;
    for (const order of maturedOrders) {
      try {
        const isDirectNoEscrow = order.escrow_enabled === false;
        const releaseReason = isDirectNoEscrow
          ? 'DIRECT_NO_ESCROW'
          : (order.escrow_release_reason as
              | 'BUYER_CONFIRMED'
              | 'AUTO_RELEASED_3D'
              | 'ADMIN_RELEASED'
              | 'DIRECT_NO_ESCROW'
              | null) ||
            (order.buyer_confirmed_at ? 'BUYER_CONFIRMED' : 'AUTO_RELEASED_3D');

        const releaseRes = await this.paymentsService.releaseEscrowForOrder(
          order.id,
          {
            releaseReason,
            completeOrder: !isDirectNoEscrow,
          },
        );
        if (releaseRes.outcome !== 'RELEASED') {
          this.logger.log(
            `Scheduled escrow sweep skipped order ${order.id}: outcome=${releaseRes.outcome}`,
          );
          continue;
        }
        released++;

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
              title: `Escrow released for ${orderNumber}`,
              body: `The ${releaseDays}-day buyer inspection window has cleared for ${orderNumber}. Funds have been released for payout.`,
              link: `/dashboard/orders/${order.id}`,
              data: { orderId: order.id, status: 'COMPLETED' },
            })
            .catch(() => {});
        }
      } catch (err) {
        this.logger.error(
          `Failed to auto-release matured escrow for order ${order.id}`,
          err,
        );
      }
    }

    if (released > 0) {
      this.logger.log(
        `Auto-released escrow for ${released} matured order(s) (${releaseDays}-day window)`,
      );
    }

    return { checked: maturedOrders.length, released, releaseDays };
  }

  async updateOrderPaymentStatus(
    userId: string,
    orderId: string,
    dto: {
      payment_status: 'PAID' | 'PENDING' | 'FAILED';
      payment_method: 'PAYSTACK' | 'CASH' | 'CASH_ON_DELIVERY';
      reference?: string;
    },
  ) {
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { user_id: userId },
    });

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    const isAdmin = user?.role === 'ADMIN';

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            product: {
              select: {
                seller_id: true,
                title: true,
                image_urls: true,
                seller: { select: { user_id: true, store_name: true } },
              },
            },
          },
        },
        transaction: true,
        buyer: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (!isAdmin) {
      if (!seller) throw new NotFoundException('Seller profile not found');
      const ownsItem = order.items.some((it) => it.seller_id === seller.id);
      if (!ownsItem)
        throw new BadRequestException('Unauthorized access to this order');
    }

    const isCashMethod = isCashProvider(dto.payment_method);

    if (
      order.transaction &&
      !isCashTransactionLike(order.transaction) &&
      order.transaction.status === 'SUCCESS' &&
      (order.transaction as any).verified_at &&
      (isCashMethod || dto.payment_status !== 'PAID')
    ) {
      throw new BadRequestException(
        'This order already has a verified online Paystack payment and cannot be overwritten manually.',
      );
    }

    let finalReference: string;
    let providerRef: string | null = null;
    let txStatus: string;
    let txCustody:
      | typeof CUSTODY_PLATFORM_ESCROW
      | typeof CUSTODY_SELLER_DIRECT;
    let verifiedAt: Date | null = null;
    let verifiedAmount: Prisma.Decimal | null = null;
    let verifiedCurrency: string | null = null;

    if (isCashMethod) {
      const existingCashRef =
        order.transaction && isCashTransactionLike(order.transaction)
          ? order.transaction.reference?.trim()
          : undefined;
      finalReference =
        dto.reference?.trim() ||
        existingCashRef ||
        `CASH_${orderId}_${Date.now()}`;

      if (dto.reference?.trim() && this.prisma.transaction?.findUnique) {
        const collision = await this.prisma.transaction.findUnique({
          where: { reference: finalReference },
        });
        if (collision && collision.order_id !== orderId) {
          throw new BadRequestException(
            'This payment reference is already attached to another order.',
          );
        }
      }

      // Cash receipts are held directly by the seller — never mark as platform SUCCESS or fund escrow.
      txStatus =
        dto.payment_status === 'PAID'
          ? CASH_COLLECTED_STATUS
          : dto.payment_status;
      txCustody = CUSTODY_SELLER_DIRECT;
      providerRef = null;
    } else if (dto.payment_method === 'PAYSTACK') {
      txCustody = CUSTODY_PLATFORM_ESCROW;
      const existingOnlineRef =
        order.transaction && !isCashTransactionLike(order.transaction)
          ? order.transaction.reference?.trim()
          : undefined;

      if (dto.payment_status === 'PAID') {
        const candidateRef = dto.reference?.trim() || existingOnlineRef;
        if (!candidateRef || /^CASH_/i.test(candidateRef)) {
          throw new BadRequestException(
            'A confirmed Paystack payment reference is required to mark an online payment as paid.',
          );
        }

        if (this.prisma.transaction?.findUnique) {
          const refCollision = await this.prisma.transaction.findUnique({
            where: { reference: candidateRef },
          });
          if (refCollision && refCollision.order_id !== orderId) {
            throw new BadRequestException(
              'This Paystack reference is already linked to a different order.',
            );
          }
        }

        let paystackVerify: any;
        try {
          paystackVerify = await this.paymentsService.verifyTransaction(
            candidateRef,
            'PAYSTACK',
          );
        } catch (err) {
          if (err instanceof BadRequestException) {
            throw err;
          }
          this.logger.warn(
            `Paystack verification failed for order ${orderId} ref=${candidateRef}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
          throw new BadRequestException(
            'Could not verify this payment with Paystack. Online orders cannot be marked paid without gateway confirmation.',
          );
        }

        const verified = assertVerifiedPaystackGatewayPayload({
          gatewayResponse: paystackVerify,
          expectedReference: candidateRef,
          expectedAmountGhs: order.total_amount,
          expectedCurrency: 'GHS',
          expectedOrderId: orderId,
        });

        if (this.prisma.transaction?.findFirst) {
          const providerRefCollision = await this.prisma.transaction.findFirst({
            where: {
              provider_ref: verified.providerRef,
              order_id: { not: orderId },
            },
          });
          if (providerRefCollision) {
            throw new BadRequestException(
              'This Paystack gateway transaction is already bound to another order.',
            );
          }
        }

        finalReference = candidateRef;
        providerRef = verified.providerRef;
        txStatus = 'SUCCESS';
        verifiedAt = verified.verifiedAt;
        verifiedAmount = verified.verifiedAmountGhs;
        verifiedCurrency = verified.verifiedCurrency;
      } else {
        finalReference =
          dto.reference?.trim() ||
          existingOnlineRef ||
          `ORD_${orderId}_${Date.now()}`;
        txStatus = dto.payment_status;
        providerRef = order.transaction?.provider_ref || null;
      }
    } else {
      throw new BadRequestException(
        `Unsupported payment method: ${String(dto.payment_method)}`,
      );
    }

    // Upsert transaction with explicit custody & verification fields
    const transaction = await this.prisma.transaction.upsert({
      where: { order_id: orderId },
      create: {
        order_id: orderId,
        reference: finalReference,
        amount: order.total_amount,
        status: txStatus,
        provider: dto.payment_method,
        provider_ref: providerRef,
        custody: txCustody,
        verified_at: verifiedAt,
        verified_amount: verifiedAmount,
        verified_currency: verifiedCurrency,
      },
      update: {
        status: txStatus,
        provider: dto.payment_method,
        reference: finalReference,
        provider_ref: providerRef,
        custody: txCustody,
        verified_at: verifiedAt,
        verified_amount: verifiedAmount,
        verified_currency: verifiedCurrency,
      },
    });

    // Update order status if marked paid
    let newOrderStatus = order.status;
    if (
      dto.payment_status === 'PAID' &&
      (order.status === 'PENDING' || order.status === 'AWAITING_PAYMENT')
    ) {
      newOrderStatus = 'PAID';
      await this.prisma.order.update({
        where: { id: orderId },
        data: { status: 'PAID' },
      });
    }

    const orderNumber = `ORD-${orderId.slice(-6).toUpperCase()}`;

    if (dto.payment_status === 'PAID') {
      // Finalize inventory ONLY when transitioning from AWAITING_PAYMENT
      // (COD orders already decremented stock atomically at order creation).
      if (order.status === 'AWAITING_PAYMENT') {
        await this.prisma.$transaction(async (tx) => {
          const variantProductIds = new Set<string>();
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
                throw new BadRequestException(
                  'Sorry — someone else just bought the last of that item.',
                );
              }
              if (item.product_id) variantProductIds.add(item.product_id);
            } else if (item.product_id) {
              const updatedProd = await tx.product.updateMany({
                where: {
                  id: item.product_id,
                  quantity_available: { gte: item.quantity },
                },
                data: { quantity_available: { decrement: item.quantity } },
              });
              if (updatedProd.count === 0) {
                throw new BadRequestException(
                  'Sorry — that item just sold out or has insufficient stock.',
                );
              }
            }
          }
          for (const productId of variantProductIds) {
            await syncProductQuantity(tx, productId);
          }
        });
      }

      // Fund platform escrow ledger + seller pending balance ONLY for confirmed online Paystack collections.
      // Cash receipts are collected directly by the seller and must NEVER credit platform-held balances.
      if (!isCashMethod && dto.payment_method === 'PAYSTACK') {
        await this.paymentsService.createOrderSettlementRecords(
          transaction.id,
          finalReference,
        );
      }

      // In-app notification for buyer
      if (order.buyer_id) {
        await this.notifications.create({
          userId: order.buyer_id,
          type: 'ORDER_STATUS_CHANGED',
          title: `Payment recorded for ${orderNumber}`,
          body: `Payment for order ${orderNumber} was marked as received (${dto.payment_method === 'PAYSTACK' ? 'Online' : 'Cash'}).`,
          link: `/orders/${orderId}`,
          data: { orderId, reference: finalReference },
        });
      }

      // Real-time event
      const sellerUserIds = Array.from(
        new Set(
          order.items
            .map((i: any) => i.product?.seller?.user_id)
            .filter((x: any): x is string => Boolean(x)),
        ),
      );

      this.orderEvents.emit({
        type: 'order.paid',
        orderId: order.id,
        orderNumber,
        status: newOrderStatus,
        buyerId: order.buyer_id,
        sellerUserIds,
        total: order.total_amount.toString(),
        customerName:
          order.customer_name || order.buyer?.full_name || 'Customer',
        reference: finalReference,
        timestamp: new Date().toISOString(),
      });

      // Send payment receipt email
      if (order.buyer?.email) {
        this.emailService
          .sendPaymentReceiptEmail(order.buyer.email, {
            orderNumber,
            date: order.created_at,
            customerName:
              order.customer_name || order.buyer?.full_name || 'Customer',
            customerEmail: order.buyer?.email,
            customerPhone: order.customer_phone || undefined,
            deliveryMethod: order.delivery_method || undefined,
            deliveryLocation: order.delivery_location || undefined,
            deliveryNotes: order.delivery_notes || undefined,
            storeName:
              order.items[0]?.product?.seller?.store_name || 'Verndly Store',
            items: order.items.map((it: any) => ({
              title: it.product?.title || 'Product',
              quantity: it.quantity,
              price: it.price.toString(),
              image_url: it.product?.image_urls?.[0] || null,
            })),
            subtotal: order.total_amount.toString(),
            total: order.total_amount.toString(),
            paymentMethod:
              dto.payment_method === 'PAYSTACK'
                ? 'Paystack (Online)'
                : 'Cash / Cash on Delivery',
            paymentReference: finalReference,
            isPaid: true,
            orderId: order.id,
            transactionId: transaction.id,
          })
          .catch((err) =>
            this.logger.error('Failed to send payment receipt email', err),
          );
      }
    }

    return {
      message: 'Order payment status updated successfully',
      order: {
        ...order,
        status: newOrderStatus,
        payment_info: {
          status: transaction.status,
          provider: transaction.provider,
          custody: (transaction as any).custody,
          reference: transaction.reference,
          provider_ref: transaction.provider_ref,
          amount: transaction.amount?.toString(),
        },
      },
    };
  }

  /**
   * Buyer-initiated cancellation. Allowed only while the order is still pending
   * or awaiting payment — once paid/processing, the buyer must use the return
   * flow or contact the seller. Restores quantity for COD orders (where stock
   * was already decremented at creation).
   */
  async cancelOrderByBuyer(userId: string, orderId: string, reason?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            product: {
              select: {
                id: true,
                seller: { select: { user_id: true, store_name: true } },
              },
            },
          },
        },
        transaction: { select: { status: true, provider: true } },
      },
    });

    if (!order) throw new NotFoundException('Order not found');
    if (order.buyer_id !== userId) {
      throw new ForbiddenException('You cannot cancel this order');
    }

    const CANCELLABLE = ['PENDING', 'AWAITING_PAYMENT'];
    if (!CANCELLABLE.includes(order.status)) {
      throw new BadRequestException(
        `Cannot cancel an order in status ${order.status}. Contact the seller or open a return.`,
      );
    }

    // Don't allow cancel if payment already succeeded or cash was collected.
    if (
      order.transaction?.status === 'SUCCESS' ||
      order.transaction?.status === CASH_COLLECTED_STATUS
    ) {
      throw new BadRequestException(
        'Payment has already been processed. Please open a return request.',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      // Restore stock only for COD orders where it was decremented.
      const isCOD =
        !order.transaction || isCashTransactionLike(order.transaction);
      if (isCOD && order.status === 'PENDING') {
        for (const item of order.items) {
          if (item.product_id) {
            await tx.product.update({
              where: { id: item.product_id },
              data: { quantity_available: { increment: item.quantity } },
            });
          }
        }
      }
      return tx.order.update({
        where: { id: orderId },
        data: { status: 'CANCELLED' },
      });
    });

    // Notify the seller(s).
    const orderNumber = `ORD-${orderId.slice(-6).toUpperCase()}`;
    const sellerUserIds = Array.from(
      new Set(
        order.items
          .map((i) => i.product?.seller?.user_id)
          .filter((x): x is string => Boolean(x)),
      ),
    );
    for (const sellerUserId of sellerUserIds) {
      await this.notifications.create({
        userId: sellerUserId,
        type: 'ORDER_CANCELLED',
        title: `Order ${orderNumber} cancelled by buyer`,
        body: reason
          ? `Buyer cancelled the order. Reason: ${reason}`
          : 'Buyer cancelled the order before it was processed.',
        link: `/dashboard/orders`,
        data: { orderId, reason: reason ?? null },
      });
    }

    // Trigger rich cancellation email to buyer and seller(s)
    this.sendOrderStatusEmails(orderId, 'CANCELLED', reason, {
      cancelledBy: 'buyer',
    }).catch((err) =>
      console.error(
        `Failed to send cancellation emails for order ${orderId}:`,
        err,
      ),
    );

    // Real-time event for cancellation
    this.orderEvents.emit({
      type: 'order.cancelled',
      orderId,
      orderNumber,
      status: 'CANCELLED',
      buyerId: userId,
      sellerUserIds,
      total: order.total_amount ? order.total_amount.toString() : '0',
      timestamp: new Date().toISOString(),
    });

    return {
      message: 'Order cancelled',
      status: updated.status,
    };
  }

  async verifyOrderPayment(userId: string, reference: string, orderId: string) {
    if (!reference || !orderId) {
      throw new BadRequestException('reference and order_id are required');
    }

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            seller: { select: { user_id: true } },
            product: {
              select: {
                seller: {
                  select: { user_id: true },
                },
              },
            },
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const isBuyer = order.buyer_id === userId;
    const isSeller = order.items.some(
      (item) =>
        item.seller?.user_id === userId ||
        item.product?.seller?.user_id === userId,
    );
    if (!isBuyer && !isSeller) {
      throw new BadRequestException('You are not authorized for this order');
    }

    const existingTransaction = await this.prisma.transaction.findUnique({
      where: { reference },
      select: { status: true },
    });
    const wasAlreadySuccess = existingTransaction?.status === 'SUCCESS';

    await this.paymentsService.verifyTransaction(reference);

    const transaction = await this.prisma.transaction.findUnique({
      where: { reference },
      select: { status: true },
    });

    const freshOrder = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { status: true },
    });

    // PaymentsService.verifyTransaction settles `ORD_*` references via
    // settlePaidOrder (which already sends emails, in-app alerts, and SMS
    // alerts to every seller). Only fall back here for non-ORD_ references
    // transitioning to SUCCESS so we never duplicate alerts on page refresh.
    const settledByPaymentsService = reference.startsWith('ORD_');
    if (
      !wasAlreadySuccess &&
      !settledByPaymentsService &&
      transaction?.status === 'SUCCESS' &&
      freshOrder?.status === 'PAID'
    ) {
      await this.notifyAllSellersForPaidOrder(orderId);
      this.sendOrderPlacedEmails(orderId).catch((err) =>
        console.error(
          `Failed to send paid order confirmation emails for ${orderId}:`,
          err,
        ),
      );

      const orderNumber = `ORD-${orderId.slice(-6).toUpperCase()}`;
      const sellerUserIds = Array.from(
        new Set(
          order.items
            .map((i: any) => i.product?.seller?.user_id)
            .filter((x): x is string => Boolean(x)),
        ),
      );
      this.orderEvents.emit({
        type: 'order.paid',
        orderId,
        orderNumber,
        status: 'PAID',
        buyerId: order.buyer_id,
        sellerUserIds,
        total: order.total_amount ? order.total_amount.toString() : '0',
        reference,
        timestamp: new Date().toISOString(),
      });
    }

    return {
      verified: transaction?.status === 'SUCCESS',
      payment_status: transaction?.status || 'PENDING',
      order_status: freshOrder?.status || order.status,
    };
  }

  /**
   * Sends in-app and SMS new-order alerts to ALL sellers (Free & Pro).
   * Falls back to the storefront's WhatsApp/contact phone when a legacy
   * seller account has not saved `user.phone_e164`.
   */
  private async notifySellerOfNewOrder(args: {
    sellerUserId: string;
    orderId: string;
    orderNumber: string;
    buyerName: string | null | undefined;
    buyerId: string | null;
    totalAmount?: string | number | null;
    fallbackPhone?: string | null;
  }) {
    const sellerUser = await this.prisma.user.findUnique({
      where: { id: args.sellerUserId },
      select: {
        phone_e164: true,
        full_name: true,
        seller_profile: {
          select: { whatsapp_number: true },
        },
      },
    });
    if (!sellerUser) return;

    await this.notifications.create({
      userId: args.sellerUserId,
      type: 'ORDER_PLACED',
      title: `New order ${args.orderNumber}`,
      body: `${args.buyerName || 'A customer'} placed an order with your store.`,
      link: `/dashboard/orders`,
      data: { orderId: args.orderId, buyerId: args.buyerId },
    });

    // SMS alert for ALL sellers. Fire-and-forget — failures never roll back
    // order processing. Uses verified signup phone first, then store WhatsApp
    // number as a fallback for legacy accounts.
    const recipientPhone =
      sellerUser.phone_e164?.trim() ||
      sellerUser.seller_profile?.whatsapp_number?.trim() ||
      args.fallbackPhone?.trim() ||
      null;

    if (recipientPhone) {
      const firstName =
        (args.buyerName || 'A customer').trim().split(/\s+/)[0] || 'A customer';
      const numericTotal = Number(args.totalAmount);
      const amountSuffix =
        Number.isFinite(numericTotal) && numericTotal > 0
          ? ` (GHS ${numericTotal.toLocaleString('en-GH', { maximumFractionDigits: 2 })})`
          : '';
      const message =
        `Verndly: New order ${args.orderNumber}${amountSuffix} from ${firstName}. ` +
        `Open your dashboard to fulfil it.`;
      this.sms
        .sendSms(recipientPhone, message)
        .catch((err) =>
          console.error('Failed to send order SMS to seller', err),
        );
    }
  }

  private async notifyAllSellersForPaidOrder(orderId: string) {
    const orderNumber = `ORD-${orderId.slice(-6).toUpperCase()}`;
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        buyer: { select: { id: true, full_name: true } },
        items: {
          include: {
            product: {
              select: {
                seller: { select: { user_id: true, whatsapp_number: true } },
              },
            },
          },
        },
      },
    });
    if (!order) return;
    const sellersByUserId = new Map<string, string | null>();
    for (const item of order.items as any[]) {
      const uid = item.product?.seller?.user_id;
      if (uid && !sellersByUserId.has(uid)) {
        sellersByUserId.set(uid, item.product?.seller?.whatsapp_number ?? null);
      }
    }
    for (const [sellerUserId, fallbackPhone] of sellersByUserId.entries()) {
      await this.notifySellerOfNewOrder({
        sellerUserId,
        orderId,
        orderNumber,
        buyerName: order.customer_name || order.buyer?.full_name || null,
        buyerId: order.buyer_id,
        totalAmount: order.total_amount?.toString(),
        fallbackPhone,
      });
    }
  }

  async reinitializeOrderPayment(userId: string, orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        buyer: true,
        items: {
          include: {
            product: {
              include: {
                seller: true,
              },
            },
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.buyer_id !== userId) {
      throw new BadRequestException('Unauthorized access to this order');
    }

    if (order.status !== 'AWAITING_PAYMENT') {
      throw new BadRequestException('This order is not awaiting payment');
    }

    // Get the seller (assuming all items in an order belong to the same seller context in this flow)
    const seller = order.items[0]?.product?.seller;
    if (!seller) {
      throw new NotFoundException('Seller profile not found');
    }

    if (!seller.is_seller_verified) {
      throw new ForbiddenException(
        'This store has not completed seller verification and cannot receive orders yet.',
      );
    }

    const shopAvailability = resolveShopAvailability(seller);
    if (!shopAvailability.is_shop_open) {
      throw new ForbiddenException(
        formatClosedStoreMessage(seller.store_name, shopAvailability),
      );
    }

    const reference = `ORD_${order.id}_${Date.now()}`;

    // Update or Create Transaction record
    await this.prisma.transaction.upsert({
      where: { order_id: order.id },
      create: {
        order_id: order.id,
        reference,
        amount: order.total_amount,
        provider: 'PAYSTACK',
        status: 'PENDING',
      },
      update: {
        reference,
        status: 'PENDING',
      },
    });

    const webBaseUrl =
      process.env.WEB_APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:3000';
    const callbackUrl = `${webBaseUrl}/orders?order_payment=1&reference=${reference}&order_id=${order.id.toString()}`;

    const buyerEmail =
      order.buyer?.email &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.buyer.email.trim())
        ? order.buyer.email.trim()
        : 'customer@verndly.com';

    // Call Paystack
    const paystackData = await this.paymentsService.initializeTransaction({
      email: buyerEmail,
      amount: order.total_amount.toNumber(),
      reference,
      callbackUrl,
    });

    if (!paystackData || !paystackData.data) {
      throw new BadRequestException(
        'Failed to initialize payment with Paystack',
      );
    }

    return {
      authorization_url: paystackData.data.authorization_url,
      access_code: paystackData.data.access_code || null,
      reference,
    };
  }

  async getBuyerOrderById(buyerId: string, orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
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
                image_urls: true,
                video_url: true,
                price: true,
                seller: {
                  select: {
                    store_name: true,
                    store_link: true,
                    logo_url: true,
                    whatsapp_number: true,
                  },
                },
              },
            },
          },
        },
        transaction: {
          include: {
            payout: { select: { id: true, status: true } },
          },
        },
        return_request: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.buyer_id !== buyerId) {
      throw new BadRequestException('Unauthorized access to this order');
    }

    const releaseDays = await this.getEscrowReleaseDays();

    return {
      ...order,
      id: order.id.toString(),
      buyer_id: order.buyer_id ? order.buyer_id.toString() : null,
      total_amount: order.total_amount.toString(),
      items: order.items.map((i) => ({
        ...i,
        id: i.id.toString(),
        order_id: i.order_id.toString(),
        product_id: i.product_id ? i.product_id.toString() : null,
        price: i.price.toString(),
      })),
      escrow_info: this.buildEscrowInfo(order, releaseDays),
      payment_info: order.transaction
        ? {
            status: order.transaction.status,
            provider: order.transaction.provider,
            custody: (order.transaction as any).custody,
            reference: order.transaction.reference,
            provider_ref: order.transaction.provider_ref,
            amount: order.transaction.amount?.toString(),
          }
        : {
            status: order.status === 'PAID' ? CASH_COLLECTED_STATUS : 'PENDING',
            provider: 'CASH_ON_DELIVERY',
            custody: CUSTODY_SELLER_DIRECT,
          },
    };
  }

  async createReturnRequest(
    buyerId: string,
    orderId: string,
    dto: {
      reason: string;
      description: string;
      photo_urls?: string[];
    },
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        return_request: true,
        items: {
          include: {
            product: { select: { seller: { select: { user_id: true } } } },
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.buyer_id !== buyerId) {
      throw new BadRequestException('Unauthorized access to this order');
    }

    const returnableStatuses = ['DELIVERED', 'COMPLETED', 'PAID', 'FULFILLED'];
    if (!returnableStatuses.includes(order.status.toUpperCase())) {
      throw new BadRequestException(
        'Returns can only be requested for delivered or completed orders',
      );
    }

    if (order.return_request) {
      throw new BadRequestException(
        'A return request already exists for this order',
      );
    }

    // Check 3-day buyer protection window (anchored on delivery when delivered, else order creation)
    const releaseDays = await this.getEscrowReleaseDays();
    const upperStatus = order.status.toUpperCase();
    const anchorDate =
      ['DELIVERED', 'COMPLETED'].includes(upperStatus) && order.updated_at
        ? order.updated_at
        : order.created_at;
    const daysElapsed = Math.floor(
      (Date.now() - anchorDate.getTime()) / (1000 * 60 * 60 * 24),
    );
    if (daysElapsed > releaseDays) {
      throw new BadRequestException(
        `Return requests must be submitted within ${releaseDays} days of delivery`,
      );
    }

    const returnRequest = await this.prisma.returnRequest.create({
      data: {
        order_id: orderId,
        buyer_id: buyerId,
        reason: dto.reason as any,
        description: dto.description,
        photo_urls: dto.photo_urls || [],
      },
    });

    if (typeof this.notifications?.create === 'function') {
      const orderNumber = `ORD-${orderId.slice(-6).toUpperCase()}`;
      const sellerUserIds: string[] = Array.from(
        new Set(
          (order.items || [])
            .map((i) => i.product?.seller?.user_id)
            .filter((x): x is string => typeof x === 'string' && x.length > 0),
        ),
      );
      for (const sellerUserId of sellerUserIds) {
        await this.notifications
          .create({
            userId: sellerUserId,
            type: 'RETURN_REQUESTED' as any,
            title: `Return / dispute opened for ${orderNumber}`,
            body: `The buyer opened a return request (${dto.reason}). Escrow release is paused until resolved.`,
            link: `/dashboard/orders/${orderId}`,
            data: { orderId, returnRequestId: returnRequest.id },
          })
          .catch(() => {});
      }
    }

    return {
      message: 'Return request submitted successfully',
      returnRequest,
    };
  }

  async updateReturnRequestStatus(
    userId: string,
    orderId: string,
    status: 'APPROVED' | 'REJECTED' | 'REFUNDED',
    sellerResponse?: string,
    refundNow?: boolean,
  ) {
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { user_id: userId },
    });

    if (!seller) {
      throw new NotFoundException('Seller profile not found');
    }

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        return_request: true,
        items: {
          where: { seller_id: seller.id },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.items.length === 0) {
      throw new BadRequestException('Unauthorized access to this order');
    }

    if (!order.return_request) {
      throw new BadRequestException('No return request exists for this order');
    }

    const wantsRefund = refundNow || status === 'REFUNDED';
    const preRefundStatus = wantsRefund ? 'APPROVED' : status;

    let returnRequest = await this.prisma.returnRequest.update({
      where: { id: order.return_request.id },
      data: {
        status: preRefundStatus,
        seller_response: sellerResponse,
      },
    });

    if (wantsRefund) {
      const refundResult = await this.paymentsService.refundTransaction({
        orderId,
        reason: sellerResponse || 'Seller approved return and refund',
        actor: { id: userId, role: 'SELLER' },
      });
      const refreshed = await this.prisma.returnRequest.findUnique({
        where: { id: order.return_request.id },
      });
      if (refreshed) returnRequest = refreshed;
      return {
        message: refundResult.success
          ? 'Return request refunded'
          : refundResult.message ||
            'Return approved; refund is awaiting provider confirmation',
        pendingReconciliation: Boolean(refundResult.pendingReconciliation),
        returnRequest,
      };
    } else if (order.buyer_id) {
      const orderNumber = `ORD-${orderId.slice(-6).toUpperCase()}`;
      await this.notifications
        .create({
          userId: order.buyer_id,
          type: 'RETURN_UPDATED' as any,
          title: `Return request ${status.toLowerCase()} for ${orderNumber}`,
          body: sellerResponse
            ? `Seller note: "${sellerResponse}"`
            : `Your return request was ${status.toLowerCase()} by the seller.`,
          link: `/orders/${orderId}`,
          data: { orderId, status },
        })
        .catch(() => {});
    }

    return {
      message: `Return request ${preRefundStatus.toLowerCase()}`,
      returnRequest,
    };
  }

  async escalateReturnRequest(
    userId: string,
    orderId: string,
    disputeReason: string,
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        return_request: true,
        items: {
          include: {
            product: { select: { seller: { select: { user_id: true } } } },
          },
        },
      },
    });

    if (!order) throw new NotFoundException('Order not found');
    if (order.buyer_id !== userId) {
      throw new ForbiddenException('Unauthorized access to this order');
    }

    if (!order.return_request) {
      throw new BadRequestException('No return request exists for this order');
    }

    const returnRequest = await this.prisma.returnRequest.update({
      where: { id: order.return_request.id },
      data: {
        status: 'ESCALATED',
        description: `${order.return_request.description}\n\n[ESCALATION NOTE]: ${disputeReason}`,
      },
    });

    const orderNumber = `ORD-${orderId.slice(-6).toUpperCase()}`;
    const sellerUserIds = Array.from(
      new Set(
        order.items
          .map((i: any) => i.product?.seller?.user_id)
          .filter((x): x is string => Boolean(x)),
      ),
    );

    for (const sUserId of sellerUserIds) {
      await this.notifications
        .create({
          userId: sUserId,
          type: 'RETURN_UPDATED' as any,
          title: `Dispute Escalated for ${orderNumber}`,
          body: `Buyer escalated return dispute to Verndly Support: "${disputeReason}"`,
          link: `/dashboard/orders/${orderId}`,
          data: { orderId, disputeReason },
        })
        .catch(() => {});
    }

    this.orderEvents.emit({
      type: 'order.return_updated',
      orderId,
      orderNumber,
      status: 'ESCALATED',
      buyerId: userId,
      sellerUserIds,
      total: order.total_amount?.toString() || '0',
      timestamp: new Date().toISOString(),
    });

    return {
      message: 'Dispute escalated to Verndly Trust & Safety',
      returnRequest,
    };
  }

  async confirmReturnReceivedAndRefund(
    userId: string,
    orderId: string,
    note?: string,
  ) {
    const seller = await this.prisma.sellerProfile.findUnique({
      where: { user_id: userId },
    });
    if (!seller) throw new NotFoundException('Seller profile not found');

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        return_request: true,
        items: { where: { seller_id: seller.id } },
      },
    });
    if (!order || order.items.length === 0) {
      throw new BadRequestException('Unauthorized access to this order');
    }

    return this.paymentsService.refundTransaction({
      orderId,
      reason:
        note || 'Seller confirmed returned item receipt and authorized refund',
      actor: { id: userId, role: 'SELLER' },
    });
  }

  /**
   * Dispatches professional order confirmation emails:
   * 1. Buyer order confirmation (with item thumbnails, variants, breakdown, delivery details)
   * 2. Vendor new sale alert (with buyer contact, WhatsApp quick action, and store items)
   */
  async sendOrderPlacedEmails(orderId: string) {
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        include: {
          buyer: true,
          transaction: true,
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

      if (!order) return;

      const { buyerOrder, sellerOrders } = buildOrderEmailPayloads(order);

      // 1. Send confirmation to buyer
      if (order.buyer?.email) {
        this.emailService
          .sendOrderConfirmation(order.buyer.email, buyerOrder)
          .catch((err) =>
            console.error(
              `Failed to send order confirmation to ${order.buyer?.email}:`,
              err,
            ),
          );
      }

      // 2. Group items per seller & send new sale alert to each vendor
      for (const sellerOrder of sellerOrders) {
        this.emailService
          .sendSellerOrderNotification(sellerOrder.email, sellerOrder.order)
          .catch((err) =>
            console.error(
              `Failed to send seller order notification to ${sellerOrder.email}:`,
              err,
            ),
          );
      }
    } catch (error) {
      console.error(
        `Error in sendOrderPlacedEmails for order ${orderId}:`,
        error,
      );
    }
  }

  /**
   * Dispatches rich status update emails:
   * 1. Buyer status email (with product thumbnails, details, delivery info, and tracking CTA)
   * 2. Vendor status alert (especially when cancelled by buyer or admin)
   */
  async sendOrderStatusEmails(
    orderId: string,
    status: string,
    reason?: string | null,
    opts?: { cancelledBy?: 'buyer' | 'seller' | 'admin' },
  ) {
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        include: {
          buyer: true,
          transaction: true,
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

      if (!order) return;

      const { statusOrder, sellerEmails } = buildOrderEmailPayloads(order, {
        status,
        reason: reason ?? null,
        cancelledBy: opts?.cancelledBy,
      });

      // 1. Notify buyer
      if (order.buyer?.email) {
        this.emailService
          .sendOrderStatusUpdate(order.buyer.email, statusOrder)
          .catch((err) =>
            console.error(
              `Failed to send order status email to ${order.buyer?.email}:`,
              err,
            ),
          );
      }

      // 2. If cancelled (by buyer or admin), notify vendor(s)
      const normStatus = status.trim().toUpperCase();
      if (normStatus === 'CANCELLED') {
        for (const email of sellerEmails) {
          this.emailService
            .sendSellerOrderStatusNotification(email, statusOrder)
            .catch((err) =>
              console.error(
                `Failed to send cancellation alert to seller ${email}:`,
                err,
              ),
            );
        }
      }
    } catch (error) {
      console.error(
        `Error in sendOrderStatusEmails for order ${orderId}:`,
        error,
      );
    }
  }
}
