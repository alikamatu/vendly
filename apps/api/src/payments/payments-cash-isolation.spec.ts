import { BadRequestException } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { Prisma } from '@prisma/client';
import { of, throwError } from 'rxjs';
import { PaymentsService } from './payments.service';
import { PaymentsRepository } from './payments.repository';
import { OrderService } from '../order/order.service';
import { AdminOrderService } from '../order/admin-order.service';
import { EmailService } from '../email/email.service';
import { AuditLogService } from '../audit/audit-log.service';
import { OrderEventsService } from '../events/order-events.service';
import { NotificationService } from '../notification/notification.service';
import { SmsClient } from '../auth/arkesel.client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CASH_COLLECTED_STATUS,
  CUSTODY_PLATFORM_ESCROW,
  CUSTODY_SELLER_DIRECT,
} from './payment-custody.util';

describe('Cash & Manual Payment Isolation from Platform Escrow & Payouts (P0)', () => {
  function createStatefulHarness() {
    let seq = 0;
    const nextId = (prefix: string) => `${prefix}-${++seq}`;

    const sellerUser = {
      id: 'seller-user-1',
      role: 'SELLER',
      full_name: 'Kofi Seller',
      email: 'seller@verndly.com',
      phone_e164: '+233241112222',
    };
    const adminUser = {
      id: 'admin-user-1',
      role: 'ADMIN',
      full_name: 'Super Admin',
      email: 'admin@verndly.com',
    };
    const buyerUser = {
      id: 'buyer-user-1',
      role: 'USER',
      full_name: 'Ama Buyer',
      email: 'ama@verndly.com',
      phone_e164: '+233209998888',
    };

    const sellerProfile = {
      id: 'seller-1',
      user_id: sellerUser.id,
      store_name: 'Accra Essentials',
      store_link: 'accra-essentials',
      bank_name: 'MTN Mobile Money',
      bank_code: 'MTN',
      account_number: '0241112222',
      paystack_subaccount_code: 'ACCT_accra_1',
      whatsapp_number: '+233241112222',
      user: sellerUser,
    };

    const orders = new Map<string, Record<string, any>>();
    const transactions = new Map<string, Record<string, any>>();
    const payouts = new Map<string, Record<string, any>>();
    const ledgerEntries = new Map<string, Record<string, any>>();
    const walletSnapshots = new Map<
      string,
      {
        available_balance: Prisma.Decimal;
        pending_balance: Prisma.Decimal;
        total_earned: Prisma.Decimal;
        total_withdrawn: Prisma.Decimal;
      }
    >();

    const getWallet = (sellerId = sellerProfile.id) =>
      walletSnapshots.get(sellerId) ?? {
        available_balance: new Prisma.Decimal(0),
        pending_balance: new Prisma.Decimal(0),
        total_earned: new Prisma.Decimal(0),
        total_withdrawn: new Prisma.Decimal(0),
      };

    const seedOrder = (opts: {
      id: string;
      amountGhs: string;
      status?: string;
      tx?: Partial<Record<string, any>> | null;
    }) => {
      const orderRow: Record<string, any> = {
        id: opts.id,
        buyer_id: buyerUser.id,
        total_amount: new Prisma.Decimal(opts.amountGhs),
        status: opts.status ?? 'PENDING',
        customer_name: buyerUser.full_name,
        customer_phone: '0209998888',
        contact_phone_e164: buyerUser.phone_e164,
        delivery_method: 'DELIVERY',
        delivery_location: 'East Legon, Accra',
        delivery_notes: null,
        delivered_at: null,
        buyer_confirmed_at: null,
        escrow_hold_until: null,
        escrow_release_reason: null,
        created_at: new Date('2026-12-12T10:00:00Z'),
        updated_at: new Date('2026-12-12T10:00:00Z'),
        return_request: null,
        buyer: buyerUser,
        items: [
          {
            id: `item-${opts.id}`,
            order_id: opts.id,
            product_id: 'prod-1',
            variant_id: null,
            seller_id: sellerProfile.id,
            quantity: 1,
            price: new Prisma.Decimal(opts.amountGhs),
            product: {
              id: 'prod-1',
              title: 'Wireless Speaker',
              seller_id: sellerProfile.id,
              image_urls: [],
              seller: sellerProfile,
            },
          },
        ],
      };
      orders.set(orderRow.id, orderRow);

      if (opts.tx) {
        const txId = opts.tx.id ?? nextId('txn');
        const txRow: Record<string, any> = {
          id: txId,
          order_id: orderRow.id,
          reference: opts.tx.reference ?? `ORD_${orderRow.id}_1`,
          amount: opts.tx.amount ?? new Prisma.Decimal(opts.amountGhs),
          status: opts.tx.status ?? 'PENDING',
          provider: opts.tx.provider ?? 'PAYSTACK',
          provider_ref: opts.tx.provider_ref ?? null,
          custody: opts.tx.custody ?? CUSTODY_PLATFORM_ESCROW,
          verified_at: opts.tx.verified_at ?? null,
          verified_amount: opts.tx.verified_amount ?? null,
          verified_currency: opts.tx.verified_currency ?? null,
          payout_status: 'PENDING',
          reconciled_at: null,
          created_at: new Date('2026-12-12T10:00:00Z'),
          updated_at: new Date('2026-12-12T10:00:00Z'),
        };
        transactions.set(txRow.id, txRow);
      }

      return orderRow;
    };

    const hydrateTx = (tx: Record<string, any> | undefined | null) => {
      if (!tx) return null;
      const order = orders.get(tx.order_id) ?? null;
      const payout =
        Array.from(payouts.values()).find((p) => p.transaction_id === tx.id) ??
        null;
      return {
        ...tx,
        order,
        payout,
        ledger_entries: Array.from(ledgerEntries.values()).filter(
          (l) => l.transaction_id === tx.id,
        ),
      };
    };

    const hydrateOrder = (order: Record<string, any> | undefined | null) => {
      if (!order) return null;
      const tx =
        Array.from(transactions.values()).find(
          (t) => t.order_id === order.id,
        ) ?? null;
      return {
        ...order,
        transaction: tx ? hydrateTx(tx) : null,
      };
    };

    const prismaMock: Record<string, any> = {
      platformSetting: {
        findUnique: jest.fn(async () => null),
      },
      sellerProfile: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (
            where?.user_id === sellerUser.id ||
            where?.id === sellerProfile.id
          ) {
            return sellerProfile;
          }
          return null;
        }),
      },
      user: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where?.id === sellerUser.id) return sellerUser;
          if (where?.id === adminUser.id) return adminUser;
          if (where?.id === buyerUser.id) return buyerUser;
          return null;
        }),
      },
      order: {
        findUnique: jest.fn(async ({ where }: any) =>
          hydrateOrder(orders.get(where.id)),
        ),
        findMany: jest.fn(async () => []),
        count: jest.fn(async () => 0),
        groupBy: jest.fn(async () => []),
        aggregate: jest.fn(async () => ({
          _count: { _all: 0 },
          _sum: { total_amount: new Prisma.Decimal(0) },
        })),
        update: jest.fn(async ({ where, data }: any) => {
          const ord = orders.get(where.id);
          if (!ord) throw new Error(`Order ${where.id} not found`);
          Object.assign(ord, data, { updated_at: new Date() });
          return hydrateOrder(ord);
        }),
      },
      orderItem: {
        findFirst: jest.fn(async ({ where }: any) => {
          const ord = orders.get(where.order_id);
          return ord?.items?.[0] ?? null;
        }),
        findMany: jest.fn(async () => []),
      },
      product: {
        findMany: jest.fn(async () => []),
        updateMany: jest.fn(async () => ({ count: 1 })),
        update: jest.fn(async () => ({})),
      },
      productVariant: {
        findMany: jest.fn(async () => []),
        updateMany: jest.fn(async () => ({ count: 1 })),
        update: jest.fn(async () => ({})),
      },
      stockHold: {
        findMany: jest.fn(async () => []),
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      transaction: {
        findUnique: jest.fn(async ({ where }: any) => {
          const found = Array.from(transactions.values()).find(
            (t) =>
              (where.id && t.id === where.id) ||
              (where.reference && t.reference === where.reference) ||
              (where.order_id && t.order_id === where.order_id),
          );
          return hydrateTx(found);
        }),
        findFirst: jest.fn(async ({ where }: any) => {
          const found = Array.from(transactions.values()).find((t) => {
            if (where.provider_ref && t.provider_ref !== where.provider_ref) {
              return false;
            }
            if (where.order_id?.not && t.order_id === where.order_id.not) {
              return false;
            }
            return true;
          });
          return hydrateTx(found);
        }),
        findMany: jest.fn(async () =>
          Array.from(transactions.values()).map((t) => hydrateTx(t)),
        ),
        count: jest.fn(async () => transactions.size),
        create: jest.fn(async ({ data }: any) => {
          const row = {
            id: nextId('txn'),
            status: 'PENDING',
            provider: 'PAYSTACK',
            custody: CUSTODY_PLATFORM_ESCROW,
            provider_ref: null,
            verified_at: null,
            verified_amount: null,
            verified_currency: null,
            payout_status: 'PENDING',
            created_at: new Date(),
            updated_at: new Date(),
            ...data,
          };
          transactions.set(row.id, row);
          return hydrateTx(row);
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const row = transactions.get(where.id);
          if (!row) throw new Error(`Transaction ${where.id} not found`);
          Object.assign(row, data, { updated_at: new Date() });
          return hydrateTx(row);
        }),
        upsert: jest.fn(async ({ where, create, update }: any) => {
          const existing = Array.from(transactions.values()).find(
            (t) => t.order_id === where.order_id,
          );
          if (existing) {
            Object.assign(existing, update, { updated_at: new Date() });
            return hydrateTx(existing);
          }
          const row = {
            id: nextId('txn'),
            created_at: new Date(),
            updated_at: new Date(),
            ...create,
          };
          transactions.set(row.id, row);
          return hydrateTx(row);
        }),
      },
      paymentLedgerEntry: {
        findUnique: jest.fn(
          async ({ where }: any) => ledgerEntries.get(where.reference) ?? null,
        ),
        create: jest.fn(async ({ data }: any) => {
          if (ledgerEntries.has(data.reference)) {
            const dup: any = new Error('Unique violation');
            dup.code = 'P2002';
            throw dup;
          }
          const row = { id: nextId('led'), created_at: new Date(), ...data };
          ledgerEntries.set(row.reference, row);
          return row;
        }),
        createMany: jest.fn(
          async ({
            data,
            skipDuplicates,
          }: {
            data: Array<Record<string, any>>;
            skipDuplicates?: boolean;
          }) => {
            let count = 0;
            for (const entry of data) {
              if (ledgerEntries.has(entry.reference)) {
                if (skipDuplicates) continue;
                const dup: any = new Error('Unique violation');
                dup.code = 'P2002';
                throw dup;
              }
              const row: Record<string, any> = {
                id: nextId('led'),
                created_at: new Date(),
                ...entry,
              };
              ledgerEntries.set(row.reference, row);
              count++;
            }
            return { count };
          },
        ),
      },
      vendorBalanceSnapshot: {
        findUnique: jest.fn(
          async ({ where }: any) =>
            walletSnapshots.get(where.seller_id) ?? null,
        ),
        upsert: jest.fn(async ({ where, create, update }: any) => {
          const existing = walletSnapshots.get(where.seller_id);
          if (!existing) {
            const snap = {
              available_balance: new Prisma.Decimal(
                create.available_balance ?? 0,
              ),
              pending_balance: new Prisma.Decimal(create.pending_balance ?? 0),
              total_earned: new Prisma.Decimal(create.total_earned ?? 0),
              total_withdrawn: new Prisma.Decimal(create.total_withdrawn ?? 0),
            };
            walletSnapshots.set(where.seller_id, snap);
            return snap;
          }
          if (update.available_balance?.increment) {
            existing.available_balance = existing.available_balance.add(
              update.available_balance.increment,
            );
          }
          if (update.pending_balance?.increment) {
            existing.pending_balance = existing.pending_balance.add(
              update.pending_balance.increment,
            );
          }
          if (update.total_earned?.increment) {
            existing.total_earned = existing.total_earned.add(
              update.total_earned.increment,
            );
          }
          if (update.total_withdrawn?.increment) {
            existing.total_withdrawn = existing.total_withdrawn.add(
              update.total_withdrawn.increment,
            );
          }
          return existing;
        }),
      },
      payout: {
        findUnique: jest.fn(async ({ where }: any) => {
          return (
            Array.from(payouts.values()).find(
              (p) =>
                (where.id && p.id === where.id) ||
                (where.reference && p.reference === where.reference) ||
                (where.transaction_id &&
                  p.transaction_id === where.transaction_id),
            ) ?? null
          );
        }),
        create: jest.fn(async ({ data }: any) => {
          const row = {
            id: nextId('payout'),
            created_at: new Date(),
            updated_at: new Date(),
            ...data,
          };
          payouts.set(row.id, row);
          return row;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const row = payouts.get(where.id);
          if (!row) throw new Error(`Payout ${where.id} not found`);
          Object.assign(row, data, { updated_at: new Date() });
          return row;
        }),
      },
      promotionPayment: {
        findUnique: jest.fn(async () => null),
      },
      productPromotionPayment: {
        findUnique: jest.fn(async () => null),
      },
    };
    prismaMock.$transaction = jest.fn(async (fn: any) => fn(prismaMock));

    const httpGet = jest.fn();
    const httpPost = jest.fn();
    const httpService = {
      get: httpGet,
      post: httpPost,
    } as unknown as HttpService;

    const paymentsRepository = new PaymentsRepository(
      prismaMock as unknown as PrismaService,
    );
    const emailService = {
      sendOrderConfirmation: jest.fn().mockResolvedValue(null),
      sendPaymentReceiptEmail: jest.fn().mockResolvedValue(null),
      sendSellerOrderNotification: jest.fn().mockResolvedValue(null),
    } as unknown as EmailService;
    const auditLogs = {
      record: jest.fn().mockResolvedValue(undefined),
    } as unknown as AuditLogService;
    const orderEvents = {
      emit: jest.fn(),
    } as unknown as OrderEventsService;
    const notifications = {
      create: jest.fn().mockResolvedValue({}),
    } as unknown as NotificationService;
    const sms = {
      sendSms: jest.fn().mockResolvedValue({ sent: true, id: 'sms-1' }),
    } as unknown as SmsClient;

    const paymentsService = new PaymentsService(
      httpService,
      paymentsRepository,
      emailService,
      auditLogs,
      orderEvents,
      notifications,
      { secretKey: 'sk_test_cash_iso', baseUrl: 'https://api.paystack.co' },
      sms,
    );

    const orderService = new OrderService(
      prismaMock as unknown as PrismaService,
      paymentsService,
      notifications,
      sms,
      emailService,
      orderEvents,
    );
    jest
      .spyOn(orderService as any, 'sendOrderStatusEmails')
      .mockResolvedValue(undefined);
    jest
      .spyOn(orderService, 'sendDeliveryPromptSms')
      .mockResolvedValue({ sent: true });
    jest
      .spyOn(orderService, 'sendSellerBuyerConfirmedEmail')
      .mockResolvedValue(undefined);

    const adminOrderService = new AdminOrderService(
      prismaMock as unknown as PrismaService,
      emailService,
      notifications,
      auditLogs,
      orderEvents,
      paymentsService,
      orderService,
    );

    return {
      sellerUser,
      adminUser,
      buyerUser,
      sellerProfile,
      orders,
      transactions,
      payouts,
      ledgerEntries,
      getWallet,
      seedOrder,
      prismaMock,
      httpGet,
      httpPost,
      paymentsRepository,
      paymentsService,
      orderService,
      adminOrderService,
    };
  }

  it('records CASH and CASH_ON_DELIVERY payments as CASH_COLLECTED / SELLER_DIRECT and never increases platform-held balances or creates payouts', async () => {
    const h = createStatefulHarness();
    h.seedOrder({ id: 'ord-cash-100', amountGhs: '100.00', status: 'PENDING' });
    h.seedOrder({ id: 'ord-cod-250', amountGhs: '250.00', status: 'PENDING' });

    const cashRes = await h.orderService.updateOrderPaymentStatus(
      h.sellerUser.id,
      'ord-cash-100',
      {
        payment_status: 'PAID',
        payment_method: 'CASH',
      },
    );
    const codRes = await h.orderService.updateOrderPaymentStatus(
      h.sellerUser.id,
      'ord-cod-250',
      {
        payment_status: 'PAID',
        payment_method: 'CASH_ON_DELIVERY',
      },
    );

    expect(cashRes.order.status).toBe('PAID');
    expect(cashRes.order.payment_info.status).toBe(CASH_COLLECTED_STATUS);
    expect(cashRes.order.payment_info.custody).toBe(CUSTODY_SELLER_DIRECT);
    expect(codRes.order.payment_info.status).toBe(CASH_COLLECTED_STATUS);
    expect(codRes.order.payment_info.custody).toBe(CUSTODY_SELLER_DIRECT);

    // Move cash order through DELIVERED -> buyer confirms receipt
    await h.orderService.updateOrderStatus(
      h.sellerUser.id,
      'ord-cash-100',
      'DELIVERED',
    );
    await h.orderService.confirmDeliveryByBuyer(h.buyerUser.id, 'ord-cash-100');

    // Also attempt direct releaseEscrowForOrder on both cash orders
    await h.paymentsService.releaseEscrowForOrder('ord-cash-100');
    await h.paymentsService.releaseEscrowForOrder('ord-cod-250');

    // Platform wallet, ledger, payouts, and Paystack transfers MUST remain completely untouched
    const wallet = h.getWallet();
    expect(wallet.pending_balance.toFixed(2)).toBe('0.00');
    expect(wallet.available_balance.toFixed(2)).toBe('0.00');
    expect(wallet.total_earned.toFixed(2)).toBe('0.00');
    expect(wallet.total_withdrawn.toFixed(2)).toBe('0.00');
    expect(h.ledgerEntries.size).toBe(0);
    expect(h.payouts.size).toBe(0);
    expect(h.httpPost).not.toHaveBeenCalled();
  });

  it('rejects manual PAYSTACK paid updates without a confirmed Paystack collection matching order, amount, currency, and reference', async () => {
    const h = createStatefulHarness();
    h.seedOrder({
      id: 'ord-online-100',
      amountGhs: '100.00',
      status: 'AWAITING_PAYMENT',
    });

    // 1. Missing reference (must NOT fabricate ORD_...)
    await expect(
      h.orderService.updateOrderPaymentStatus(
        h.sellerUser.id,
        'ord-online-100',
        {
          payment_status: 'PAID',
          payment_method: 'PAYSTACK',
        },
      ),
    ).rejects.toThrow(BadRequestException);

    // 2. Paystack verification network/HTTP error (must NOT swallow and continue)
    h.httpGet.mockReturnValueOnce(
      throwError(() => new Error('Paystack 404 reference not found')),
    );
    await expect(
      h.orderService.updateOrderPaymentStatus(
        h.sellerUser.id,
        'ord-online-100',
        {
          payment_status: 'PAID',
          payment_method: 'PAYSTACK',
          reference: 'ORD_FAKE_REF_1',
        },
      ),
    ).rejects.toThrow(BadRequestException);

    // 3. Paystack returns non-success status (abandoned)
    h.httpGet.mockReturnValueOnce(
      of({
        data: {
          status: true,
          data: {
            id: 90001,
            status: 'abandoned',
            reference: 'ORD_ABANDONED_1',
            amount: 10000,
            currency: 'GHS',
          },
        },
      }),
    );
    await expect(
      h.orderService.updateOrderPaymentStatus(
        h.sellerUser.id,
        'ord-online-100',
        {
          payment_status: 'PAID',
          payment_method: 'PAYSTACK',
          reference: 'ORD_ABANDONED_1',
        },
      ),
    ).rejects.toThrow(BadRequestException);

    // 4. Amount mismatch (GH₵50 paid for a GH₵100 order)
    h.httpGet.mockReturnValueOnce(
      of({
        data: {
          status: true,
          data: {
            id: 90002,
            status: 'success',
            reference: 'ORD_UNDERPAID_1',
            amount: 5000,
            currency: 'GHS',
          },
        },
      }),
    );
    await expect(
      h.orderService.updateOrderPaymentStatus(
        h.sellerUser.id,
        'ord-online-100',
        {
          payment_status: 'PAID',
          payment_method: 'PAYSTACK',
          reference: 'ORD_UNDERPAID_1',
        },
      ),
    ).rejects.toThrow(/amount/i);

    // 5. Currency mismatch (NGN instead of GHS)
    h.httpGet.mockReturnValueOnce(
      of({
        data: {
          status: true,
          data: {
            id: 90003,
            status: 'success',
            reference: 'ORD_WRONG_CUR_1',
            amount: 10000,
            currency: 'NGN',
          },
        },
      }),
    );
    await expect(
      h.orderService.updateOrderPaymentStatus(
        h.sellerUser.id,
        'ord-online-100',
        {
          payment_status: 'PAID',
          payment_method: 'PAYSTACK',
          reference: 'ORD_WRONG_CUR_1',
        },
      ),
    ).rejects.toThrow(/currency/i);

    // 6. Order metadata bound to a different order
    h.httpGet.mockReturnValueOnce(
      of({
        data: {
          status: true,
          data: {
            id: 90004,
            status: 'success',
            reference: 'ORD_OTHER_ORDER_1',
            amount: 10000,
            currency: 'GHS',
            metadata: { order_id: 'ord-different-999' },
          },
        },
      }),
    );
    await expect(
      h.orderService.updateOrderPaymentStatus(
        h.sellerUser.id,
        'ord-online-100',
        {
          payment_status: 'PAID',
          payment_method: 'PAYSTACK',
          reference: 'ORD_OTHER_ORDER_1',
        },
      ),
    ).rejects.toThrow(/different order/i);

    // Zero funds credited across every rejected attempt
    const wallet = h.getWallet();
    expect(wallet.pending_balance.toFixed(2)).toBe('0.00');
    expect(wallet.available_balance.toFixed(2)).toBe('0.00');
    expect(wallet.total_earned.toFixed(2)).toBe('0.00');
    expect(h.ledgerEntries.size).toBe(0);
    expect(h.orders.get('ord-online-100')?.status).toBe('AWAITING_PAYMENT');
  });

  it('blocks replaying an already-used Paystack provider_ref onto a second order', async () => {
    const h = createStatefulHarness();
    h.seedOrder({
      id: 'ord-first',
      amountGhs: '100.00',
      status: 'PAID',
      tx: {
        id: 'txn-first',
        reference: 'ORD_FIRST_1',
        status: 'SUCCESS',
        provider: 'PAYSTACK',
        provider_ref: '777888',
        custody: CUSTODY_PLATFORM_ESCROW,
        verified_at: new Date(),
        verified_amount: new Prisma.Decimal('100.00'),
        verified_currency: 'GHS',
      },
    });
    h.seedOrder({
      id: 'ord-second',
      amountGhs: '100.00',
      status: 'AWAITING_PAYMENT',
    });

    h.httpGet.mockReturnValueOnce(
      of({
        data: {
          status: true,
          data: {
            id: 777888,
            status: 'success',
            reference: 'ORD_REPLAY_ATTEMPT',
            amount: 10000,
            currency: 'GHS',
          },
        },
      }),
    );

    await expect(
      h.orderService.updateOrderPaymentStatus(h.sellerUser.id, 'ord-second', {
        payment_status: 'PAID',
        payment_method: 'PAYSTACK',
        reference: 'ORD_REPLAY_ATTEMPT',
      }),
    ).rejects.toThrow(/already bound to another order/i);

    expect(h.getWallet().pending_balance.toFixed(2)).toBe('0.00');
  });

  it('enforces online collection invariant at settlement, reconciliation, admin escrow release, hourly sweep, and payout execution', async () => {
    const h = createStatefulHarness();

    // Seed a malformed legacy cash transaction marked SUCCESS in DB
    h.seedOrder({
      id: 'ord-legacy-cash',
      amountGhs: '150.00',
      status: 'DELIVERED',
      tx: {
        id: 'txn-legacy-cash',
        reference: 'CASH_ord-legacy-cash_1',
        status: 'SUCCESS',
        provider: 'CASH',
        provider_ref: null,
        custody: CUSTODY_SELLER_DIRECT,
      },
    });

    // 1. Direct settlement call must refuse cash transaction
    await expect(
      h.paymentsService.createOrderSettlementRecords(
        'txn-legacy-cash',
        'CASH_ord-legacy-cash_1',
      ),
    ).rejects.toThrow(BadRequestException);

    // 2. Admin reconcileTransaction('SUCCESS') must refuse cash transaction
    await expect(
      h.paymentsService.reconcileTransaction('txn-legacy-cash', 'SUCCESS'),
    ).rejects.toThrow(/Cash transactions/i);

    // 3. Admin escrow release endpoints must refuse cash transaction
    await expect(
      h.paymentsService.adminReleaseEscrowForOrder('ord-legacy-cash'),
    ).rejects.toThrow(/Cash orders/i);
    await expect(
      h.adminOrderService.releaseEscrowNow('ord-legacy-cash', 'Force', {
        id: h.adminUser.id,
        role: 'ADMIN',
      }),
    ).rejects.toThrow(/Cash orders/i);

    // 4. Payout execution must refuse any payout linked to a cash or unverified transaction
    const roguePayout = await h.prismaMock.payout.create({
      data: {
        seller_id: h.sellerProfile.id,
        transaction_id: 'txn-legacy-cash',
        reference: 'PAYOUT_TXN_ROGUE_1',
        amount: new Prisma.Decimal('144.00'),
        mode: 'MANUAL',
        status: 'PENDING',
      },
    });
    await expect(
      h.paymentsService.processManualPayout(roguePayout.id),
    ).rejects.toThrow(BadRequestException);
    await expect(h.paymentsService.retryPayout(roguePayout.id)).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      h.paymentsService.markPayoutSettledOffline(roguePayout.id, {}),
    ).rejects.toThrow(BadRequestException);

    // 5. Hourly matured-escrow sweep query MUST explicitly require PAYSTACK + PLATFORM_ESCROW + provider_ref + verified_at
    await h.orderService.sweepMaturedEscrowOrders();
    const sweepCalls = h.prismaMock.order.findMany.mock.calls;
    expect(sweepCalls.length).toBeGreaterThanOrEqual(2);
    for (const [queryArg] of sweepCalls) {
      expect(queryArg.where.transaction).toEqual({
        is: {
          status: 'SUCCESS',
          provider: 'PAYSTACK',
          custody: CUSTODY_PLATFORM_ESCROW,
          provider_ref: { not: null },
          verified_at: { not: null },
          payout: { is: null },
        },
      });
    }

    expect(h.getWallet().pending_balance.toFixed(2)).toBe('0.00');
    expect(h.getWallet().available_balance.toFixed(2)).toBe('0.00');
    expect(h.httpPost).not.toHaveBeenCalled();
  });

  it('requires live Paystack confirmation during admin reconcileTransaction("SUCCESS") rather than blindly flipping DB status', async () => {
    const h = createStatefulHarness();
    h.seedOrder({
      id: 'ord-recon-1',
      amountGhs: '80.00',
      status: 'AWAITING_PAYMENT',
      tx: {
        id: 'txn-recon-1',
        reference: 'ORD_ord-recon-1_1',
        status: 'PENDING',
        provider: 'PAYSTACK',
        custody: CUSTODY_PLATFORM_ESCROW,
      },
    });

    // Gateway says payment was not completed -> reconcileTransaction must throw and keep wallet at 0
    h.httpGet.mockReturnValueOnce(
      of({
        data: {
          status: true,
          data: {
            id: 444001,
            status: 'failed',
            reference: 'ORD_ord-recon-1_1',
            amount: 8000,
            currency: 'GHS',
          },
        },
      }),
    );
    await expect(
      h.paymentsService.reconcileTransaction('txn-recon-1', 'SUCCESS'),
    ).rejects.toThrow(BadRequestException);
    expect(h.getWallet().pending_balance.toFixed(2)).toBe('0.00');
    expect(h.transactions.get('txn-recon-1')?.status).toBe('PENDING');

    // Gateway confirms paid -> reconcileTransaction settles once with verified metadata
    h.httpGet.mockReturnValueOnce(
      of({
        data: {
          status: true,
          data: {
            id: 444002,
            status: 'success',
            reference: 'ORD_ord-recon-1_1',
            amount: 8000,
            currency: 'GHS',
          },
        },
      }),
    );
    const reconciled = await h.paymentsService.reconcileTransaction(
      'txn-recon-1',
      'SUCCESS',
    );
    expect((reconciled as any).status).toBe('SUCCESS');
    expect((reconciled as any).provider_ref).toBe('444002');
    expect((reconciled as any).verified_currency).toBe('GHS');
    expect(h.getWallet().pending_balance.toFixed(2)).toBe('76.80');
  });

  it('settles and releases payout cleanly when Paystack confirms a matching GHS online collection', async () => {
    const h = createStatefulHarness();
    h.seedOrder({
      id: 'ord-verified-200',
      amountGhs: '200.00',
      status: 'AWAITING_PAYMENT',
      tx: {
        id: 'txn-verified-200',
        reference: 'ORD_ord-verified-200_1',
        status: 'PENDING',
        provider: 'PAYSTACK',
        custody: CUSTODY_PLATFORM_ESCROW,
      },
    });

    h.httpGet.mockReturnValue(
      of({
        data: {
          status: true,
          data: {
            id: 555777,
            status: 'success',
            reference: 'ORD_ord-verified-200_1',
            amount: 20000,
            currency: 'GHS',
            metadata: { order_id: 'ord-verified-200' },
          },
        },
      }),
    );
    h.httpPost
      .mockReturnValueOnce(
        of({ data: { data: { recipient_code: 'RCP_accra_1' } } }),
      )
      .mockReturnValueOnce(
        of({ data: { data: { transfer_code: 'TRF_accra_1' } } }),
      );

    const paidRes = await h.orderService.updateOrderPaymentStatus(
      h.sellerUser.id,
      'ord-verified-200',
      {
        payment_status: 'PAID',
        payment_method: 'PAYSTACK',
        reference: 'ORD_ord-verified-200_1',
      },
    );

    expect(paidRes.order.status).toBe('PAID');
    expect(paidRes.order.payment_info.status).toBe('SUCCESS');
    expect(paidRes.order.payment_info.provider_ref).toBe('555777');
    expect(h.getWallet().pending_balance.toFixed(2)).toBe('192.00');
    expect(h.getWallet().available_balance.toFixed(2)).toBe('0.00');
    expect(h.getWallet().total_earned.toFixed(2)).toBe('200.00');

    // Buyer confirms delivery -> pending moves to available and auto-payout initiates once
    await h.orderService.confirmDeliveryByBuyer(
      h.buyerUser.id,
      'ord-verified-200',
    );

    expect(h.getWallet().pending_balance.toFixed(2)).toBe('0.00');
    expect(h.getWallet().available_balance.toFixed(2)).toBe('192.00');
    expect(h.payouts.size).toBe(1);
    expect(h.httpPost).toHaveBeenCalledWith(
      '/transfer',
      expect.objectContaining({
        amount: 19200,
        recipient: 'RCP_accra_1',
      }),
    );
  });
});
