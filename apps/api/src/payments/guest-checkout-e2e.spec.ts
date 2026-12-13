import * as crypto from 'crypto';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import type { Cache } from 'cache-manager';
import { of } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { AuditLogService } from '../audit/audit-log.service';
import { OrderEventsService } from '../events/order-events.service';
import { NotificationService } from '../notification/notification.service';
import { SmsClient } from '../auth/arkesel.client';
import { SmsGatewayService } from '../sms/sms-gateway.service';
import { OtpService } from '../sms/otp.service';
import { PhoneAuthService } from '../auth/phone-auth.service';
import { PaymentStateMachineService } from './payment-state-machine.service';
import { PaystackChargeService } from './paystack-charge.service';
import { StockHoldsService } from './stock-holds.service';
import { GuestCheckoutService } from './guest-checkout.service';
import { GuestPaymentsService } from './guest-payments.service';
import { PaymentsRepository } from './payments.repository';
import { PaymentsService } from './payments.service';
import { PaymentReconciliationService } from './payment-reconciliation.service';

/**
 * Full end-to-end integration test suite (T7.2) wiring real NestJS services
 * against an in-memory stateful store and mocked Paystack HTTP gateway.
 */
describe('Guest Checkout End-to-End Flows (T7.2)', () => {
  const webhookSecret = 'sk_test_e2e_secret';

  function signWebhook(body: Record<string, unknown>) {
    const raw = Buffer.from(JSON.stringify(body), 'utf8');
    const sig = crypto
      .createHmac('sha512', webhookSecret)
      .update(raw)
      .digest('hex');
    return { raw, sig };
  }

  function createHarness(initialStock = 5) {
    let idSeq = 0;
    const nextUuid = () =>
      `00000000-0000-4000-8000-${String(++idSeq).padStart(12, '0')}`;

    const seller = {
      id: 'seller-e2e-1',
      user_id: 'seller-user-1',
      store_name: 'Verndly Test Store',
      is_seller_verified: true,
      is_shop_open: true,
      shop_reopens_at: null,
      shop_closed_message: null,
      fulfillment_mode: 'BOTH',
      delivery_free: true,
      delivery_bands: [],
      latitude: null,
      longitude: null,
      whatsapp_number: '+233501112222',
      user: {
        is_suspended: false,
        disabled_at: null,
        deletion_scheduled_for: null,
        phone_e164: '+233501112222',
        email: 'seller@example.com',
      },
    };

    const product = {
      id: 'prod-e2e-1',
      title: 'Canvas Sneakers',
      price: new Prisma.Decimal('100.00'),
      status: 'published',
      quantity_available: initialStock,
      seller_id: seller.id,
      seller,
    };

    const payments = new Map<string, Record<string, unknown>>();
    const orders = new Map<string, Record<string, unknown>>();
    const transactions = new Map<string, Record<string, unknown>>();
    const stockHolds = new Map<string, Record<string, unknown>>();
    const users = new Map<string, Record<string, unknown>>();
    const otpChallenges: Array<Record<string, unknown>> = [];
    const ledgerEntries: Array<Record<string, unknown>> = [];
    const refunds: Array<Record<string, unknown>> = [];
    const seenWebhookIds = new Set<string>();
    const sentSmsMessages: Array<{ to: string; body: string }> = [];
    const cacheMap = new Map<string, unknown>();

    const attachOrderRelations = (o: Record<string, unknown>) => {
      const tx = Array.from(transactions.values()).find(
        (t) => t.order_id === o.id,
      );
      const holds = Array.from(stockHolds.values()).filter(
        (h) => h.order_id === o.id,
      );
      return {
        ...o,
        transaction: tx ?? null,
        stock_holds: holds,
        items: [
          {
            product_id: product.id,
            seller_id: seller.id,
            product_title: product.title,
            variant_id: null,
            quantity: (o.qty as number) || 1,
            price: product.price,
            product,
            seller,
          },
        ],
      };
    };

    const attachPaymentRelations = (p: Record<string, unknown>) => ({
      ...p,
      orders: Array.from(orders.values())
        .filter((o) => o.payment_id === p.id)
        .map(attachOrderRelations),
    });

    const prismaMock: Record<string, unknown> = {
      product: {
        findMany: jest.fn(async () => [product]),
        updateMany: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string; quantity_available?: { gte: number } };
            data: {
              quantity_available: { decrement?: number; increment?: number };
            };
          }) => {
            if (data.quantity_available.decrement != null) {
              const need = where.quantity_available?.gte ?? 0;
              if (product.quantity_available < need) return { count: 0 };
              product.quantity_available -= data.quantity_available.decrement;
              return { count: 1 };
            }
            if (data.quantity_available.increment != null) {
              product.quantity_available += data.quantity_available.increment;
              return { count: 1 };
            }
            return { count: 0 };
          },
        ),
      },
      productVariant: {
        findMany: jest.fn(async () => []),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      payment: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = {
            id: nextUuid(),
            otp_attempts: 0,
            provider_ref: null,
            failure_code: null,
            display_text: null,
            paid_at: null,
            refund_ref: null,
            ...data,
          };
          payments.set(row.id, row);
          return row;
        }),
        findUnique: jest.fn(
          async ({
            where,
          }: {
            where: {
              id?: string;
              reference?: string;
              idempotency_key?: string;
            };
          }) => {
            for (const p of payments.values()) {
              if (
                (where.id && p.id === where.id) ||
                (where.reference && p.reference === where.reference) ||
                (where.idempotency_key &&
                  p.idempotency_key === where.idempotency_key)
              ) {
                return attachPaymentRelations(p);
              }
            }
            return null;
          },
        ),
        findMany: jest.fn(
          async ({
            where,
          }: {
            where: { state?: { in: string[] }; expires_at?: { lte: Date } };
          }) => {
            return Array.from(payments.values())
              .filter((p) => {
                if (where.state && !where.state.in.includes(p.state as string))
                  return false;
                if (
                  where.expires_at &&
                  (p.expires_at as Date).getTime() >
                    where.expires_at.lte.getTime()
                )
                  return false;
                return true;
              })
              .map(attachPaymentRelations);
          },
        ),
        update: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Record<string, unknown>;
          }) => {
            const p = payments.get(where.id)!;
            if ((data.otp_attempts as { increment?: number })?.increment) {
              p.otp_attempts = (p.otp_attempts as number) + 1;
            } else {
              Object.assign(p, data);
            }
            return p;
          },
        ),
      },
      order: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const itemsCreate = (
            data.items as { create: Array<{ quantity: number }> }
          )?.create;
          const row = {
            id: nextUuid(),
            qty: itemsCreate?.[0]?.quantity ?? 1,
            ...data,
          };
          orders.set(row.id, row);
          return row;
        }),
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
          const o = orders.get(where.id);
          return o ? attachOrderRelations(o) : null;
        }),
        update: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Record<string, unknown>;
          }) => {
            const o = orders.get(where.id)!;
            Object.assign(o, data);
            return o;
          },
        ),
        updateMany: jest.fn(
          async ({
            where,
            data,
          }: {
            where: Record<string, unknown>;
            data: Record<string, unknown>;
          }) => {
            let count = 0;
            for (const o of orders.values()) {
              if (
                where.buyer_id === null &&
                o.buyer_id === null &&
                o.contact_phone_e164 === where.contact_phone_e164
              ) {
                Object.assign(o, data);
                count++;
              }
            }
            return { count };
          },
        ),
      },
      transaction: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: nextUuid(), ...data };
          transactions.set(row.id, row);
          return row;
        }),
        findUnique: jest.fn(
          async ({ where }: { where: { reference: string } }) => {
            return (
              Array.from(transactions.values()).find(
                (t) => t.reference === where.reference,
              ) ?? null
            );
          },
        ),
        update: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Record<string, unknown>;
          }) => {
            const t = transactions.get(where.id)!;
            Object.assign(t, data);
            return t;
          },
        ),
      },
      stockHold: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: nextUuid(), ...data };
          stockHolds.set(row.id, row);
          return row;
        }),
        findMany: jest.fn(
          async ({
            where,
          }: {
            where: {
              order_id?: string | { in: string[] };
              status?: string | { in: string[] };
            };
          }) => {
            return Array.from(stockHolds.values()).filter((h) => {
              if (
                typeof where.order_id === 'string' &&
                h.order_id !== where.order_id
              )
                return false;
              if (
                typeof where.order_id === 'object' &&
                where.order_id?.in &&
                !where.order_id.in.includes(h.order_id as string)
              )
                return false;
              if (typeof where.status === 'string' && h.status !== where.status)
                return false;
              if (
                typeof where.status === 'object' &&
                where.status?.in &&
                !where.status.in.includes(h.status as string)
              )
                return false;
              return true;
            });
          },
        ),
        updateMany: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id?: string; order_id?: string; status?: string };
            data: Record<string, unknown>;
          }) => {
            let count = 0;
            for (const h of stockHolds.values()) {
              if (where.id && h.id !== where.id) continue;
              if (where.order_id && h.order_id !== where.order_id) continue;
              if (where.status && h.status !== where.status) continue;
              Object.assign(h, data);
              count++;
            }
            return { count };
          },
        ),
      },
      paymentLog: {
        create: jest.fn(async ({ data }: { data: { event_id?: string } }) => {
          if (data.event_id && seenWebhookIds.has(data.event_id)) {
            throw Object.assign(new Error('Unique constraint violation'), {
              code: 'P2002',
            });
          }
          if (data.event_id) seenWebhookIds.add(data.event_id);
          return { id: nextUuid() };
        }),
      },
      paymentLedgerEntry: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          ledgerEntries.push(data);
          return { id: nextUuid(), ...data };
        }),
        createMany: jest.fn(
          async ({
            data,
            skipDuplicates,
          }: {
            data: Array<Record<string, unknown>>;
            skipDuplicates?: boolean;
          }) => {
            let count = 0;
            for (const row of data) {
              const dup =
                skipDuplicates &&
                ledgerEntries.some((e) => e.reference === row.reference);
              if (!dup) {
                ledgerEntries.push(row);
                count += 1;
              }
            }
            return { count };
          },
        ),
      },
      vendorBalanceSnapshot: {
        findUnique: jest.fn(async () => null),
        create: jest.fn(
          async ({ data }: { data: Record<string, unknown> }) => data,
        ),
        update: jest.fn(
          async ({ data }: { data: Record<string, unknown> }) => data,
        ),
        upsert: jest.fn(
          async ({ create }: { create: Record<string, unknown> }) => create,
        ),
      },
      orderItem: {
        findFirst: jest.fn(async () => ({ seller_id: seller.id })),
        findMany: jest.fn(async () => []),
      },
      refund: {
        findUnique: jest.fn(
          async ({ where }: { where: Record<string, unknown> }) => {
            return (
              refunds.find(
                (r) =>
                  (where.idempotency_key &&
                    r.idempotency_key === where.idempotency_key) ||
                  (where.reference && r.reference === where.reference) ||
                  (where.id && r.id === where.id),
              ) || null
            );
          },
        ),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: nextUuid(), ...data };
          refunds.push(row);
          return row;
        }),
        update: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id?: string; reference?: string };
            data: Record<string, unknown>;
          }) => {
            const row = refunds.find(
              (r) =>
                (where.id && r.id === where.id) ||
                (where.reference && r.reference === where.reference),
            );
            if (row) Object.assign(row, data);
            return row || data;
          },
        ),
        updateMany: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id?: string };
            data: Record<string, unknown>;
          }) => {
            const row = refunds.find((r) => where.id && r.id === where.id);
            if (row) {
              Object.assign(row, data);
              return { count: 1 };
            }
            return { count: 0 };
          },
        ),
      },
      user: {
        findFirst: jest.fn(
          async ({
            where,
          }: {
            where: {
              phone_e164?: string;
              phone_verified_at?: { not: null };
              is_suspended?: boolean;
            };
          }) => {
            for (const u of users.values()) {
              if (where.phone_e164 && u.phone_e164 !== where.phone_e164)
                continue;
              if (where.phone_verified_at?.not === null && !u.phone_verified_at)
                continue;
              if (
                where.is_suspended !== undefined &&
                Boolean(u.is_suspended) !== where.is_suspended
              )
                continue;
              return u;
            }
            return null;
          },
        ),
        findUnique: jest.fn(
          async ({
            where,
          }: {
            where: { phone_e164?: string; email?: string };
          }) => {
            for (const u of users.values()) {
              if (where.phone_e164 && u.phone_e164 === where.phone_e164)
                return u;
              if (where.email && u.email === where.email) return u;
            }
            return null;
          },
        ),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = {
            id: nextUuid(),
            role: 'USER',
            verification_doc: null,
            ...data,
          };
          users.set(row.id, row);
          return row;
        }),
        update: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Record<string, unknown>;
          }) => {
            const u = users.get(where.id)!;
            Object.assign(u, data);
            return u;
          },
        ),
      },
      otpChallenge: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = {
            id: nextUuid(),
            consumed_at: null,
            created_at: new Date(),
            ...data,
          };
          otpChallenges.push(row);
          return row;
        }),
        findFirst: jest.fn(
          async ({
            where,
          }: {
            where: { phone_e164: string; purpose: string };
          }) => {
            const matches = otpChallenges.filter(
              (c) =>
                c.phone_e164 === where.phone_e164 &&
                c.purpose === where.purpose,
            );
            return matches[matches.length - 1] ?? null;
          },
        ),
        update: jest.fn(async ({ where }: { where: { id: string } }) => {
          const c = otpChallenges.find((x) => x.id === where.id)!;
          c.attempts = (c.attempts as number) + 1;
          return { attempts: c.attempts };
        }),
        updateMany: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string; consumed_at: null };
            data: Record<string, unknown>;
          }) => {
            const c = otpChallenges.find(
              (x) => x.id === where.id && x.consumed_at === null,
            );
            if (!c) return { count: 0 };
            Object.assign(c, data);
            return { count: 1 };
          },
        ),
      },
      smsDeliveryLog: { create: jest.fn(async () => ({ id: nextUuid() })) },
    };
    prismaMock.$transaction = jest.fn(
      async (fn: (tx: unknown) => Promise<unknown>) => fn(prismaMock),
    );

    const cacheMock = {
      get: jest.fn(async (k: string) => cacheMap.get(k)),
      set: jest.fn(async (k: string, v: unknown) => {
        cacheMap.set(k, v);
      }),
    };

    const httpPostMock = jest.fn();
    const httpGetMock = jest.fn();
    const httpService = {
      post: httpPostMock,
      get: httpGetMock,
    } as unknown as HttpService;

    const smsAdapter = {
      name: 'mock-sms',
      isConfigured: () => true,
      send: jest.fn(
        async ({ toE164, body }: { toE164: string; body: string }) => {
          sentSmsMessages.push({ to: toE164, body });
          return {
            sent: true,
            provider: 'mock-sms',
            providerMessageId: 'msg-1',
          };
        },
      ),
    };
    const smsClientMock = {
      sendSms: jest.fn(async (to: string, body: string) => {
        sentSmsMessages.push({ to, body });
        return { sent: true, id: 'ark-1' };
      }),
    } as unknown as SmsClient;

    const stateMachine = new PaymentStateMachineService();
    const stockHoldsService = new StockHoldsService(
      prismaMock as unknown as PrismaService,
    );
    const chargeService = new PaystackChargeService(httpService);
    const guestCheckoutService = new GuestCheckoutService(
      prismaMock as unknown as PrismaService,
      stateMachine,
      chargeService,
      stockHoldsService,
      cacheMock as unknown as Cache,
    );
    const guestPaymentsService = new GuestPaymentsService(
      prismaMock as unknown as PrismaService,
      stateMachine,
      chargeService,
    );
    const repo = new PaymentsRepository(prismaMock as unknown as PrismaService);
    const paymentsService = new PaymentsService(
      httpService,
      repo,
      {
        sendOrderConfirmation: jest.fn().mockResolvedValue(null),
        sendPaymentReceiptEmail: jest.fn().mockResolvedValue(null),
        sendSellerOrderNotification: jest.fn().mockResolvedValue(null),
      } as unknown as EmailService,
      { record: jest.fn() } as unknown as AuditLogService,
      { emit: jest.fn() } as unknown as OrderEventsService,
      {
        create: jest.fn().mockResolvedValue({}),
      } as unknown as NotificationService,
      { secretKey: webhookSecret, baseUrl: 'https://api.paystack.co' },
      smsClientMock,
      stateMachine,
      stockHoldsService,
    );
    const reconciliationService = new PaymentReconciliationService(
      prismaMock as unknown as PrismaService,
      httpService,
      paymentsService,
    );
    const smsGateway = new SmsGatewayService(
      smsAdapter,
      null,
      prismaMock as unknown as PrismaService,
      { maxAttempts: 1, baseDelayMs: 0 },
    );
    const otpService = new OtpService(
      prismaMock as unknown as PrismaService,
      smsGateway,
      new ConfigService({}),
      cacheMock as unknown as Cache,
    );
    const phoneAuthService = new PhoneAuthService(
      prismaMock as unknown as PrismaService,
      new JwtService({ secret: 'e2e_jwt_secret' }),
      otpService,
    );

    return {
      product,
      payments,
      orders,
      ledgerEntries,
      refunds,
      sentSmsMessages,
      httpPostMock,
      httpGetMock,
      guestCheckoutService,
      guestPaymentsService,
      paymentsService,
      reconciliationService,
      phoneAuthService,
    };
  }

  it.each([
    ['mtn', '0241234567'],
    ['vod', '0201234567'],
    ['atl', '0261234567'],
  ] as const)(
    'happy path for %s network: checkout -> webhook paid -> escrow created -> one-tap claim',
    async (network, phone) => {
      const h = createHarness(3);
      h.httpPostMock.mockReturnValueOnce(
        of({
          data: {
            status: true,
            data: {
              id: 1001,
              status: 'pay_offline',
              display_text: 'Approve prompt',
            },
          },
        }),
      );

      const checkout = await h.guestCheckoutService.checkout(
        {
          items: [{ productId: 'prod-e2e-1', quantity: 1 }],
          contactPhone: phone,
          walletPhone: phone,
          network,
          name: 'Ama Mensah',
          deliveryMethod: 'PICKUP',
          deliveryLocation: 'Store Pickup',
        },
        `idem-${network}-happy-1`,
      );

      expect(checkout.state).toBe('awaiting_approval');
      expect(h.product.quantity_available).toBe(2); // stock reserved

      const webhookBody = {
        event: 'charge.success',
        data: {
          id: 1001,
          reference: checkout.reference,
          amount: 10000,
          currency: 'GHS',
        },
      };
      const { raw, sig } = signWebhook(webhookBody);
      await h.paymentsService.handleWebhook(webhookBody, sig, raw);

      const status = await h.guestPaymentsService.getPaymentStatus(
        checkout.paymentId,
        checkout.paymentToken!,
      );
      expect(status.state).toBe('paid');
      expect(status.canOneTapClaim).toBe(true);
      expect(h.ledgerEntries.length).toBe(2); // credit + fee escrow entries
      expect(h.product.quantity_available).toBe(2); // NOT double deducted!

      // One-tap account claim (wallet === contact)
      const claimed = await h.phoneAuthService.claimGuestAccount({
        paymentId: checkout.paymentId,
        paymentToken: checkout.paymentToken!,
      });
      expect(claimed.verifiedBy).toBe('payment');
      expect(claimed.attachedOrdersCount).toBe(1);
      expect(claimed.access_token).toBeTruthy();
    },
  );

  it('wrong OTP code returns retryable error, then valid code transitions to awaiting_approval and settles', async () => {
    const h = createHarness(2);
    h.httpPostMock
      .mockReturnValueOnce(
        of({ data: { status: true, data: { id: 2001, status: 'send_otp' } } }),
      )
      .mockReturnValueOnce(
        of({ data: { status: false, message: 'Invalid OTP' } }),
      )
      .mockReturnValueOnce(
        of({ data: { status: true, data: { status: 'pay_offline' } } }),
      );

    const checkout = await h.guestCheckoutService.checkout(
      {
        items: [{ productId: 'prod-e2e-1', quantity: 1 }],
        contactPhone: '0201234567',
        walletPhone: '0201234567',
        network: 'vod',
        name: 'Kojo',
        deliveryMethod: 'PICKUP',
        deliveryLocation: 'Store Pickup',
      },
      'idem-otp-flow-1234',
    );
    expect(checkout.state).toBe('awaiting_otp');

    await expect(
      h.guestPaymentsService.submitPaymentOtp(
        checkout.paymentId,
        '000000',
        checkout.paymentToken!,
      ),
    ).rejects.toMatchObject({
      response: { code: 'INVALID_OTP', retryable: true },
    });

    const ok = await h.guestPaymentsService.submitPaymentOtp(
      checkout.paymentId,
      '654321',
      checkout.paymentToken!,
    );
    expect(ok.state).toBe('awaiting_approval');
  });

  it('timeout releases stock hold and allows retry, and lost webhook is recovered by reconciliation', async () => {
    const h = createHarness(1);
    h.httpPostMock.mockReturnValue(
      of({ data: { status: true, data: { id: 3001, status: 'pay_offline' } } }),
    );

    const first = await h.guestCheckoutService.checkout(
      {
        items: [{ productId: 'prod-e2e-1', quantity: 1 }],
        contactPhone: '0241234567',
        walletPhone: '0241234567',
        network: 'mtn',
        name: 'Yaa',
        deliveryMethod: 'PICKUP',
        deliveryLocation: 'Store Pickup',
      },
      'idem-timeout-1234',
    );
    expect(h.product.quantity_available).toBe(0);

    // Expire payment past grace & reconcile as abandoned -> stock returns to 1
    h.payments.get(first.paymentId)!.expires_at = new Date(Date.now() - 60_000);
    h.httpGetMock.mockReturnValueOnce(
      of({ data: { status: true, data: { status: 'abandoned' } } }),
    );
    await h.reconciliationService.reconcileExpiredPendingPayments();
    expect(h.product.quantity_available).toBe(1);

    // Retry succeeds now that stock is released, then webhook is lost -> reconciliation recovers it
    const retry = await h.guestCheckoutService.checkout(
      {
        items: [{ productId: 'prod-e2e-1', quantity: 1 }],
        contactPhone: '0241234567',
        walletPhone: '0241234567',
        network: 'mtn',
        name: 'Yaa',
        deliveryMethod: 'PICKUP',
        deliveryLocation: 'Store Pickup',
      },
      'idem-retry-5678',
    );
    h.payments.get(retry.paymentId)!.expires_at = new Date(Date.now() - 60_000);
    h.httpGetMock.mockReturnValueOnce(
      of({
        data: {
          status: true,
          data: {
            id: 3002,
            reference: retry.reference,
            status: 'success',
            amount: 10000,
            currency: 'GHS',
          },
        },
      }),
    );

    const summary =
      await h.reconciliationService.reconcileExpiredPendingPayments();
    expect(summary.recoveredPaid).toBe(1);
    expect(h.ledgerEntries.length).toBe(2);
  });

  it('duplicate submit creates single charge; late approval after stock gone auto-refunds with SMS; wallet !== contact requires SMS OTP to claim', async () => {
    const h = createHarness(1);
    h.httpPostMock.mockReturnValueOnce(
      of({ data: { status: true, data: { id: 4001, status: 'pay_offline' } } }),
    );

    // Duplicate submit with same Idempotency-Key -> 1 charge only
    const a = await h.guestCheckoutService.checkout(
      {
        items: [{ productId: 'prod-e2e-1', quantity: 1 }],
        contactPhone: '0509998888',
        walletPhone: '0241234567',
        network: 'mtn',
        name: 'Efua',
        deliveryMethod: 'PICKUP',
        deliveryLocation: 'Store Pickup',
      },
      'idem-dup-999999',
    );
    const b = await h.guestCheckoutService.checkout(
      {
        items: [{ productId: 'prod-e2e-1', quantity: 1 }],
        contactPhone: '0509998888',
        walletPhone: '0241234567',
        network: 'mtn',
        name: 'Efua',
        deliveryMethod: 'PICKUP',
        deliveryLocation: 'Store Pickup',
      },
      'idem-dup-999999',
    );
    expect(h.httpPostMock).toHaveBeenCalledTimes(1);
    expect(b.paymentId).toBe(a.paymentId);

    // Expire payment, someone else buys last item (stock=0), then late webhook arrives -> auto refund
    h.payments.get(a.paymentId)!.expires_at = new Date(Date.now() - 60_000);
    h.httpGetMock.mockReturnValueOnce(
      of({ data: { status: true, data: { status: 'abandoned' } } }),
    );
    await h.reconciliationService.reconcileExpiredPendingPayments();
    h.product.quantity_available = 0; // sold to another buyer

    h.httpPostMock.mockReturnValueOnce(
      of({ data: { status: true, data: { id: 9001, reference: 'REF_9001' } } }),
    );
    const lateWebhook = {
      event: 'charge.success',
      data: {
        id: 4001,
        reference: a.reference,
        amount: 10000,
        currency: 'GHS',
      },
    };
    const { raw, sig } = signWebhook(lateWebhook);
    await h.paymentsService.handleWebhook(lateWebhook, sig, raw);

    expect(h.refunds).toHaveLength(1);
    expect(h.refunds[0].provider_ref).toBe('9001');
    expect(h.ledgerEntries).toHaveLength(0);
    expect(h.payments.get(a.paymentId)!.refund_ref).toMatch(/^AUTOREF_/);

    // Now test wallet !== contact claim requiring SMS OTP on a fresh paid order
    h.product.quantity_available = 2;
    h.httpPostMock.mockReturnValueOnce(
      of({ data: { status: true, data: { id: 5001, status: 'pay_offline' } } }),
    );
    const diff = await h.guestCheckoutService.checkout(
      {
        items: [{ productId: 'prod-e2e-1', quantity: 1 }],
        contactPhone: '0509998888',
        walletPhone: '0241234567',
        network: 'mtn',
        name: 'Efua',
        deliveryMethod: 'PICKUP',
        deliveryLocation: 'Store Pickup',
      },
      'idem-diff-wallet-1',
    );
    const paidWebhook = {
      event: 'charge.success',
      data: {
        id: 5001,
        reference: diff.reference,
        amount: 10000,
        currency: 'GHS',
      },
    };
    const signedPaid = signWebhook(paidWebhook);
    await h.paymentsService.handleWebhook(
      paidWebhook,
      signedPaid.sig,
      signedPaid.raw,
    );

    // Without OTP -> rejected
    await expect(
      h.phoneAuthService.claimGuestAccount({
        paymentId: diff.paymentId,
        paymentToken: diff.paymentToken!,
      }),
    ).rejects.toMatchObject({ response: { code: 'OTP_REQUIRED_FOR_CLAIM' } });

    // Request OTP, extract 6-digit code from sent SMS, verify & claim
    await h.phoneAuthService.requestClaimOtp({
      paymentId: diff.paymentId,
      paymentToken: diff.paymentToken!,
    });
    const lastSms = h.sentSmsMessages[h.sentSmsMessages.length - 1];
    const otpCode = lastSms.body.match(/#(\d{6})$/)![1];

    const claimed = await h.phoneAuthService.claimGuestAccount({
      paymentId: diff.paymentId,
      paymentToken: diff.paymentToken!,
      otpCode,
    });
    expect(claimed.verifiedBy).toBe('otp');
    expect(claimed.access_token).toBeTruthy();
  });
});
