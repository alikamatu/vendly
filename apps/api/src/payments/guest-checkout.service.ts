import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Prisma, ProductVariant } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  GhMobileNetwork,
  maskGhPhone,
  normalizeGhPhone,
} from '../common/gh-phone';
import {
  generateOpaqueToken,
  hashOpaqueToken,
} from '../common/opaque-token.util';
import {
  formatClosedStoreMessage,
  resolveShopAvailability,
} from '../store/shop-availability';
import {
  haversineKm,
  parseDeliveryBands,
  quoteDeliveryFee,
  toCoord,
} from '../common/delivery-distance';
import { computeEscrowFee } from './escrow-fee.util';
import {
  PaymentState,
  PaymentStateMachineService,
} from './payment-state-machine.service';
import {
  PaystackChargeService,
  buildGuestPlaceholderEmail,
} from './paystack-charge.service';
import { STOCK_HOLD_TTL_MS, StockHoldsService } from './stock-holds.service';
import { Optional } from '@nestjs/common';
import { GuestAbuseControlService } from './guest-abuse-control.service';
import { GuestCheckoutDto } from './dto/guest-checkout.dto';

export const MOMO_PROMPT_TTL_MS = 180 * 1000;
const IDEM_CACHE_TTL_MS = 10 * 60 * 1000;

export interface GuestCheckoutResponse {
  paymentId: string;
  paymentToken: string | null;
  reference: string;
  state: PaymentState;
  displayText: string;
  secondsRemaining: number;
  amount: number;
  currency: 'GHS';
  network: GhMobileNetwork;
  maskedWalletPhone: string;
  orders: Array<{
    orderId: string;
    orderNumber: string;
    sellerId: string;
    storeName: string;
    total: number;
    guestToken: string | null;
  }>;
  idempotentReplay: boolean;
}

@Injectable()
export class GuestCheckoutService {
  private readonly logger = new Logger(GuestCheckoutService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stateMachine: PaymentStateMachineService,
    private readonly paystackCharge: PaystackChargeService,
    private readonly stockHolds: StockHoldsService,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
    @Optional() private readonly abuseControl?: GuestAbuseControlService,
  ) {}

  private idemCacheKey(key: string): string {
    return `guest_checkout:idem:${key}`;
  }

  async checkout(
    dto: GuestCheckoutDto,
    idempotencyKeyRaw: string | undefined,
    context?: { ip?: string; deviceId?: string },
  ): Promise<GuestCheckoutResponse> {
    const idempotencyKey = (idempotencyKeyRaw || '').trim();
    if (!idempotencyKey || idempotencyKey.length < 8) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'A valid Idempotency-Key header is required.',
      });
    }

    // 1. Validate & normalize phones early so idempotency replay binds token exposure to contactPhone
    const contactPhoneRes = normalizeGhPhone(dto.contactPhone);
    if (!contactPhoneRes.ok) {
      throw new BadRequestException({
        code: contactPhoneRes.error.code,
        message: contactPhoneRes.error.message,
      });
    }
    const walletPhoneRes = normalizeGhPhone(dto.walletPhone);
    if (!walletPhoneRes.ok) {
      throw new BadRequestException({
        code: walletPhoneRes.error.code,
        message: walletPhoneRes.error.message,
      });
    }

    // 2. Fast idempotency check (cache + DB) before touching inventory or Paystack
    const existing = await this.findExistingByIdempotencyKey(
      idempotencyKey,
      contactPhoneRes.e164,
    );
    if (existing) {
      return existing;
    }

    // 3. Load products, variants, and sellers strictly server-side
    const productIds = Array.from(new Set(dto.items.map((i) => i.productId)));
    const variantIds = Array.from(
      new Set(
        dto.items
          .map((i) => i.variantId)
          .filter((id): id is string => Boolean(id)),
      ),
    );

    const [products, variants] = await Promise.all([
      this.prisma.product.findMany({
        where: { id: { in: productIds } },
        include: {
          seller: {
            include: {
              user: {
                select: {
                  is_suspended: true,
                  disabled_at: true,
                  deletion_scheduled_for: true,
                },
              },
            },
          },
        },
      }),
      variantIds.length > 0
        ? this.prisma.productVariant.findMany({
            where: { id: { in: variantIds } },
          })
        : Promise.resolve([] as ProductVariant[]),
    ]);

    if (products.length !== productIds.length) {
      throw new BadRequestException({
        code: 'PRODUCT_NOT_FOUND',
        message: 'One or more items in your cart are no longer available.',
      });
    }

    const productMap = new Map(products.map((p) => [p.id, p]));
    const variantMap = new Map<string, ProductVariant>(
      variants.map((v) => [v.id, v]),
    );

    // Group validated items by seller for per-seller sub-orders
    type SellerBucket = {
      seller: (typeof products)[number]['seller'];
      subtotal: Prisma.Decimal;
      items: Array<{
        productId: string;
        variantId: string | null;
        title: string;
        quantity: number;
        unitPrice: Prisma.Decimal;
      }>;
    };

    const sellerBuckets = new Map<string, SellerBucket>();

    for (const reqItem of dto.items) {
      const product = productMap.get(reqItem.productId);
      if (!product) {
        throw new BadRequestException({
          code: 'PRODUCT_NOT_FOUND',
          message: 'One or more items in your cart are no longer available.',
        });
      }

      if (
        product.status &&
        product.status !== 'published' &&
        product.status !== 'active'
      ) {
        throw new BadRequestException({
          code: 'PRODUCT_UNAVAILABLE',
          message: `"${product.title}" is no longer available.`,
        });
      }

      const seller = product.seller;
      if (
        seller.user?.is_suspended ||
        seller.user?.disabled_at ||
        seller.user?.deletion_scheduled_for
      ) {
        throw new BadRequestException({
          code: 'STORE_UNAVAILABLE',
          message: `${seller.store_name} is currently unavailable.`,
        });
      }
      if (!seller.is_seller_verified) {
        throw new ForbiddenException({
          code: 'STORE_NOT_VERIFIED',
          message: `${seller.store_name} cannot accept orders right now.`,
        });
      }
      const availability = resolveShopAvailability(seller);
      if (!availability.is_shop_open) {
        throw new ForbiddenException({
          code: 'STORE_CLOSED',
          message: formatClosedStoreMessage(seller.store_name, availability),
        });
      }

      if (
        seller.fulfillment_mode === 'PICKUP_ONLY' &&
        dto.deliveryMethod !== 'PICKUP'
      ) {
        throw new BadRequestException({
          code: 'DELIVERY_METHOD_UNSUPPORTED',
          message: `${seller.store_name} only offers pickup.`,
        });
      }
      if (
        seller.fulfillment_mode === 'DELIVERY_ONLY' &&
        dto.deliveryMethod === 'PICKUP'
      ) {
        throw new BadRequestException({
          code: 'DELIVERY_METHOD_UNSUPPORTED',
          message: `${seller.store_name} only offers delivery.`,
        });
      }

      let unitPrice = new Prisma.Decimal(product.price);
      let resolvedVariantId: string | null = null;

      if (reqItem.variantId) {
        const variant = variantMap.get(reqItem.variantId);
        if (
          !variant ||
          variant.product_id !== product.id ||
          !variant.is_active
        ) {
          throw new BadRequestException({
            code: 'VARIANT_UNAVAILABLE',
            message: `The selected option for "${product.title}" is no longer available.`,
          });
        }
        if (variant.price != null) {
          unitPrice = new Prisma.Decimal(variant.price);
        }
        resolvedVariantId = variant.id;
      }

      // Reject client price tampering if caller supplied expectedUnitPrice
      if (
        reqItem.expectedUnitPrice !== undefined &&
        Math.abs(unitPrice.toNumber() - reqItem.expectedUnitPrice) > 0.01
      ) {
        throw new BadRequestException({
          code: 'PRICE_MISMATCH',
          message: `The price for "${product.title}" has changed. Please review your cart and try again.`,
        });
      }

      const bucket = sellerBuckets.get(seller.id) ?? {
        seller,
        subtotal: new Prisma.Decimal(0),
        items: [],
      };
      bucket.subtotal = bucket.subtotal.add(unitPrice.mul(reqItem.quantity));
      bucket.items.push({
        productId: product.id,
        variantId: resolvedVariantId,
        title: product.title,
        quantity: reqItem.quantity,
        unitPrice,
      });
      sellerBuckets.set(seller.id, bucket);
    }

    // Compute per-seller delivery fees and grand total
    const buyerLat = toCoord(dto.buyerLatitude);
    const buyerLng = toCoord(dto.buyerLongitude);
    let grandTotal = new Prisma.Decimal(0);

    const escrowEnabled = dto.escrowEnabled !== false;

    const sellerPlans: Array<{
      bucket: SellerBucket;
      deliveryFee: Prisma.Decimal;
      escrowFee: Prisma.Decimal;
      orderTotal: Prisma.Decimal;
      guestToken: string;
      guestTokenHash: string;
      txReference: string;
    }> = [];

    const now = Date.now();
    const paymentReference = `GPAY_${now}_${generateOpaqueToken(6)
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 8)}`;

    let sellerIndex = 0;
    for (const bucket of sellerBuckets.values()) {
      const sellerLat = toCoord(bucket.seller.latitude);
      const sellerLng = toCoord(bucket.seller.longitude);
      const km =
        dto.deliveryMethod === 'DELIVERY' &&
        sellerLat != null &&
        sellerLng != null &&
        buyerLat != null &&
        buyerLng != null
          ? haversineKm(sellerLat, sellerLng, buyerLat, buyerLng)
          : null;

      const quote = quoteDeliveryFee({
        method: dto.deliveryMethod,
        free: Boolean(bucket.seller.delivery_free),
        bands: parseDeliveryBands(bucket.seller.delivery_bands),
        km,
      });
      const deliveryFee = new Prisma.Decimal(quote.fee.toFixed(2));
      const baseTotal = bucket.subtotal.add(deliveryFee);
      const escrowFee = computeEscrowFee(baseTotal, escrowEnabled);
      const orderTotal = baseTotal.add(escrowFee);
      grandTotal = grandTotal.add(orderTotal);

      const guestToken = generateOpaqueToken(32);
      const guestTokenHash = hashOpaqueToken(guestToken);
      const txReference =
        sellerBuckets.size === 1
          ? paymentReference
          : `${paymentReference}_S${sellerIndex + 1}`;
      sellerIndex++;

      sellerPlans.push({
        bucket,
        deliveryFee,
        escrowFee,
        orderTotal,
        guestToken,
        guestTokenHash,
        txReference,
      });
    }

    if (
      dto.expectedTotal !== undefined &&
      Math.abs(grandTotal.toNumber() - dto.expectedTotal) > 0.01
    ) {
      throw new BadRequestException({
        code: 'PRICE_MISMATCH',
        message:
          'Your order total changed while checking out. Please review your summary and try again.',
      });
    }

    // Enforce abuse controls (velocity CAPTCHA, wallet failure cooldown, optional first-order cap)
    if (this.abuseControl) {
      await this.abuseControl.assertAllowed({
        contactPhoneE164: contactPhoneRes.e164,
        walletPhoneE164: walletPhoneRes.e164,
        amountGhs: grandTotal.toNumber(),
        ip: context?.ip,
        deviceId: context?.deviceId,
        captchaToken: dto.captchaToken,
      });
    }

    const paymentToken = generateOpaqueToken(32);
    const paymentTokenHash = hashOpaqueToken(paymentToken);
    const stockHoldExpiresAt = new Date(now + STOCK_HOLD_TTL_MS);
    const promptExpiresAt = new Date(now + MOMO_PROMPT_TTL_MS);
    const chargeEmail =
      dto.email && dto.email.trim()
        ? dto.email.trim().toLowerCase()
        : buildGuestPlaceholderEmail(contactPhoneRes.e164);

    // 4. Create Payment + per-seller Orders + Transactions + StockHolds in ONE transaction
    let createdPaymentId: string;
    let createdOrders: Array<{
      orderId: string;
      orderNumber: string;
      sellerId: string;
      storeName: string;
      total: number;
      guestToken: string;
    }> = [];

    try {
      const txResult = await this.prisma.$transaction(async (tx) => {
        const payment = await tx.payment.create({
          data: {
            reference: paymentReference,
            provider: 'PAYSTACK',
            network: dto.network,
            amount: grandTotal,
            currency: 'GHS',
            wallet_phone_e164: walletPhoneRes.e164,
            contact_phone_e164: contactPhoneRes.e164,
            customer_email: dto.email?.trim().toLowerCase() || null,
            state: 'created',
            payment_token_hash: paymentTokenHash,
            idempotency_key: idempotencyKey,
            expires_at: promptExpiresAt,
            metadata: {
              cartRef: dto.cartRef ?? null,
              sellerCount: sellerPlans.length,
            },
          },
        });

        const orderSummaries: typeof createdOrders = [];

        for (let idx = 0; idx < sellerPlans.length; idx++) {
          const plan = sellerPlans[idx];
          const orderIdemKey =
            sellerPlans.length === 1
              ? idempotencyKey
              : `${idempotencyKey}:s${idx + 1}`;

          const order = await tx.order.create({
            data: {
              buyer_id: null,
              payment_id: payment.id,
              total_amount: plan.orderTotal,
              delivery_fee: plan.deliveryFee,
              escrow_enabled: escrowEnabled,
              escrow_fee: plan.escrowFee,
              status: 'AWAITING_PAYMENT',
              customer_name: dto.name.trim(),
              customer_phone: contactPhoneRes.local,
              contact_phone_e164: contactPhoneRes.e164,
              wallet_phone_e164: walletPhoneRes.e164,
              guest_token_hash: plan.guestTokenHash,
              idempotency_key: orderIdemKey,
              expires_at: stockHoldExpiresAt,
              delivery_method: dto.deliveryMethod,
              delivery_location: dto.deliveryLocation.trim(),
              delivery_notes: dto.deliveryNotes?.trim() || null,
              items: {
                create: plan.bucket.items.map((it) => ({
                  product_id: it.productId,
                  seller_id: plan.bucket.seller.id,
                  product_title: it.title,
                  variant_id: it.variantId,
                  quantity: it.quantity,
                  price: it.unitPrice,
                })),
              },
            },
          });

          await tx.transaction.create({
            data: {
              order_id: order.id,
              reference: plan.txReference,
              amount: plan.orderTotal,
              status: 'PENDING',
              provider: 'PAYSTACK',
              metadata: {
                guestCheckout: true,
                paymentId: payment.id,
                paymentReference,
                network: dto.network,
              },
            },
          });

          await this.stockHolds.reserveInTransaction(
            tx,
            plan.bucket.items.map((it) => ({
              orderId: order.id,
              productId: it.productId,
              variantId: it.variantId,
              quantity: it.quantity,
              title: it.title,
            })),
            stockHoldExpiresAt,
          );

          orderSummaries.push({
            orderId: order.id,
            orderNumber: `ORD-${order.id.slice(-6).toUpperCase()}`,
            sellerId: plan.bucket.seller.id,
            storeName: plan.bucket.seller.store_name,
            total: plan.orderTotal.toNumber(),
            guestToken: plan.guestToken,
          });
        }

        return { payment, orderSummaries };
      });

      createdPaymentId = txResult.payment.id;
      createdOrders = txResult.orderSummaries;
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'P2002') {
        // Concurrent duplicate Idempotency-Key won the insert race — return winner without charging again.
        const raceWinner = await this.findExistingByIdempotencyKey(
          idempotencyKey,
          contactPhoneRes.e164,
        );
        if (raceWinner) return raceWinner;
      }
      throw err;
    }

    // 5. Initiate single Paystack Mobile Money charge
    const chargeOutcome = await this.paystackCharge.chargeMobileMoney({
      correlationId: createdPaymentId,
      amountGhs: grandTotal.toNumber(),
      reference: paymentReference,
      walletPhone: walletPhoneRes.e164,
      network: dto.network,
      email: chargeEmail,
      metadata: {
        paymentId: createdPaymentId,
        orderIds: createdOrders.map((o) => o.orderId),
      },
    });

    if (!chargeOutcome.ok) {
      if (chargeOutcome.nextState === 'failed') {
        const nextState = this.stateMachine.transition(
          'created',
          'failed',
          createdPaymentId,
        );
        await this.prisma.payment.update({
          where: { id: createdPaymentId },
          data: {
            state: nextState,
            failure_code: chargeOutcome.error.code,
            provider_ref: chargeOutcome.providerRef,
          },
        });
        await this.stockHolds.releaseForOrders(
          createdOrders.map((o) => o.orderId),
          `charge_failed:${chargeOutcome.error.code}`,
        );
        throw new BadRequestException({
          code: chargeOutcome.error.code,
          message: chargeOutcome.error.message,
          paymentId: createdPaymentId,
          retryable: chargeOutcome.retryable,
        });
      }

      // Provider timeout: move to awaiting_approval so client can poll and
      // reconciliation job will verify with Paystack — NEVER create a second charge!
      const fallbackState = this.stateMachine.transition(
        'created',
        'awaiting_approval',
        createdPaymentId,
      );
      await this.prisma.payment.update({
        where: { id: createdPaymentId },
        data: {
          state: fallbackState,
          display_text: chargeOutcome.error.message,
        },
      });

      const timeoutResponse: GuestCheckoutResponse = {
        paymentId: createdPaymentId,
        paymentToken,
        reference: paymentReference,
        state: fallbackState,
        displayText: chargeOutcome.error.message,
        secondsRemaining: Math.max(
          0,
          Math.floor((promptExpiresAt.getTime() - Date.now()) / 1000),
        ),
        amount: grandTotal.toNumber(),
        currency: 'GHS',
        network: dto.network,
        maskedWalletPhone: maskGhPhone(walletPhoneRes.e164),
        orders: createdOrders,
        idempotentReplay: false,
      };
      await this.cache
        .set(
          this.idemCacheKey(idempotencyKey),
          { contactPhoneE164: contactPhoneRes.e164, response: timeoutResponse },
          IDEM_CACHE_TTL_MS,
        )
        .catch(() => {});
      return timeoutResponse;
    }

    const nextState = this.stateMachine.transition(
      'created',
      chargeOutcome.nextState,
      createdPaymentId,
    );

    await this.prisma.payment.update({
      where: { id: createdPaymentId },
      data: {
        state: nextState,
        provider_ref: chargeOutcome.providerRef,
        display_text: chargeOutcome.displayText,
      },
    });

    this.logger.log(
      `[cid=${createdPaymentId}] Guest checkout initiated orders=${createdOrders.length} network=${dto.network} wallet=${maskGhPhone(walletPhoneRes.e164)} state=${nextState}`,
    );

    const response: GuestCheckoutResponse = {
      paymentId: createdPaymentId,
      paymentToken,
      reference: paymentReference,
      state: nextState,
      displayText: chargeOutcome.displayText,
      secondsRemaining: Math.max(
        0,
        Math.floor((promptExpiresAt.getTime() - Date.now()) / 1000),
      ),
      amount: grandTotal.toNumber(),
      currency: 'GHS',
      network: dto.network,
      maskedWalletPhone: maskGhPhone(walletPhoneRes.e164),
      orders: createdOrders,
      idempotentReplay: false,
    };

    await this.cache
      .set(
        this.idemCacheKey(idempotencyKey),
        { contactPhoneE164: contactPhoneRes.e164, response },
        IDEM_CACHE_TTL_MS,
      )
      .catch(() => {});

    return response;
  }

  private async findExistingByIdempotencyKey(
    idempotencyKey: string,
    callerContactPhoneE164: string,
  ): Promise<GuestCheckoutResponse | null> {
    const cached = await this.cache
      .get<{
        contactPhoneE164: string;
        response: GuestCheckoutResponse;
      }>(this.idemCacheKey(idempotencyKey))
      .catch(() => undefined);
    if (cached) {
      const sameOwner = cached.contactPhoneE164 === callerContactPhoneE164;
      return {
        ...cached.response,
        paymentToken: sameOwner ? cached.response.paymentToken : null,
        orders: cached.response.orders.map((o) => ({
          ...o,
          guestToken: sameOwner ? o.guestToken : null,
        })),
        idempotentReplay: true,
      };
    }

    const existingPayment = await this.prisma.payment.findUnique({
      where: { idempotency_key: idempotencyKey },
      include: {
        orders: {
          include: {
            items: {
              take: 1,
              include: {
                seller: { select: { id: true, store_name: true } },
              },
            },
          },
        },
      },
    });
    if (!existingPayment) return null;

    return {
      paymentId: existingPayment.id,
      paymentToken: null,
      reference: existingPayment.reference,
      state: existingPayment.state as PaymentState,
      displayText: existingPayment.display_text || '',
      secondsRemaining: Math.max(
        0,
        Math.floor((existingPayment.expires_at.getTime() - Date.now()) / 1000),
      ),
      amount: Number(existingPayment.amount),
      currency: 'GHS',
      network: existingPayment.network as GhMobileNetwork,
      maskedWalletPhone: maskGhPhone(existingPayment.wallet_phone_e164),
      orders: existingPayment.orders.map((o) => ({
        orderId: o.id,
        orderNumber: `ORD-${o.id.slice(-6).toUpperCase()}`,
        sellerId: o.items[0]?.seller_id || '',
        storeName: o.items[0]?.seller?.store_name || 'Verndly seller',
        total: Number(o.total_amount),
        guestToken: null,
      })),
      idempotentReplay: true,
    };
  }
}
