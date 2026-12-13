import { BadRequestException, ConflictException } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { Prisma } from '@prisma/client';
import { of, throwError } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsRepository } from './payments.repository';
import { PaymentsService } from './payments.service';
import { OrderService } from '../order/order.service';
import { GuestOrdersService } from '../order/guest-orders.service';
import { AdminOrderService } from '../order/admin-order.service';
import { EmailService } from '../email/email.service';
import { AuditLogService } from '../audit/audit-log.service';
import { OrderEventsService } from '../events/order-events.service';
import { NotificationService } from '../notification/notification.service';
import { SmsClient } from '../auth/arkesel.client';
import { OtpService } from '../sms/otp.service';
import { hashOpaqueToken } from '../common/opaque-token.util';
import { CUSTODY_PLATFORM_ESCROW } from './payment-custody.util';

describe('Atomic Escrow Release, Concurrency Locking & Distinct Outcomes', () => {
  function createTransactionalEscrowHarness(opts?: {
    failPayoutCreateOnce?: boolean;
    failTransferCall?: boolean;
    withActiveDisputeStatus?: string | null;
    withActiveRefundStatus?: string | null;
    initialOrderStatus?: string;
    buyerConfirmedAt?: Date | null;
  }) {
    let seq = 0;
    const nextId = (prefix: string) => `${prefix}-${++seq}`;
    const guestToken = 'guest-tracking-token-xyz-999';
    const guestTokenHash = hashOpaqueToken(guestToken);

    const sellerProfile = {
      id: 'seller-escrow-1',
      user_id: 'seller-user-1',
      store_name: 'Kumasi Gadgets',
      store_link: 'kumasi-gadgets',
      bank_name: 'MTN Mobile Money',
      bank_code: 'MTN',
      account_number: '0245556666',
      paystack_subaccount_code: 'ACCT_kumasi_1',
      whatsapp_number: '+233245556666',
    };

    const orderId = '11111111-1111-4111-8111-111111111111';
    const txId = '22222222-2222-4222-8222-222222222222';
    const txRef = 'ORD_ESCROW_LOCK_1';

    interface Store {
      order: Record<string, any>;
      transaction: Record<string, any>;
      returnRequest: Record<string, any> | null;
      refunds: Array<Record<string, any>>;
      payouts: Array<Record<string, any>>;
      ledgerEntries: Map<string, Record<string, any>>;
      wallet: {
        available_balance: Prisma.Decimal;
        pending_balance: Prisma.Decimal;
        total_earned: Prisma.Decimal;
        total_withdrawn: Prisma.Decimal;
      };
    }

    const cloneVal = <T>(v: T): T => {
      if (v instanceof Prisma.Decimal) {
        return new Prisma.Decimal(v.toString()) as unknown as T;
      }
      if (v instanceof Date) return new Date(v.getTime()) as unknown as T;
      if (Array.isArray(v)) return v.map(cloneVal) as unknown as T;
      if (v && typeof v === 'object') {
        const res: Record<string, any> = {};
        for (const [k, val] of Object.entries(v)) res[k] = cloneVal(val);
        return res as T;
      }
      return v;
    };

    const fourDaysAgo = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000);
    let store: Store = {
      order: {
        id: orderId,
        buyer_id: 'buyer-1',
        status: opts?.initialOrderStatus ?? 'DELIVERED',
        total_amount: new Prisma.Decimal('200.00'),
        customer_name: 'Ama Buyer',
        contact_phone_e164: '+233241234567',
        guest_token_hash: guestTokenHash,
        delivered_at: fourDaysAgo,
        escrow_hold_until: new Date(Date.now() - 24 * 60 * 60 * 1000),
        buyer_confirmed_at: opts?.buyerConfirmedAt ?? null,
        escrow_release_reason: null,
        created_at: fourDaysAgo,
        updated_at: fourDaysAgo,
        payment: null,
        items: [
          {
            id: 'item-1',
            order_id: orderId,
            product_id: 'prod-1',
            seller_id: sellerProfile.id,
            quantity: 1,
            price: new Prisma.Decimal('200.00'),
            product: {
              id: 'prod-1',
              title: 'Bluetooth Speaker',
              seller_id: sellerProfile.id,
              seller: sellerProfile,
            },
          },
        ],
      },
      transaction: {
        id: txId,
        order_id: orderId,
        reference: txRef,
        amount: new Prisma.Decimal('200.00'),
        status: 'SUCCESS',
        provider: 'PAYSTACK',
        provider_ref: '909090',
        custody: CUSTODY_PLATFORM_ESCROW,
        verified_at: fourDaysAgo,
        verified_amount: new Prisma.Decimal('200.00'),
        verified_currency: 'GHS',
        payout_status: 'PENDING',
      },
      returnRequest: opts?.withActiveDisputeStatus
        ? {
            id: 'ret-1',
            order_id: orderId,
            status: opts.withActiveDisputeStatus,
            reason: 'DAMAGED',
          }
        : null,
      refunds: opts?.withActiveRefundStatus
        ? [
            {
              id: 'ref-1',
              order_id: orderId,
              transaction_id: txId,
              reference: 'REF_ACTIVE_1',
              status: opts.withActiveRefundStatus,
              amount: new Prisma.Decimal('200.00'),
            },
          ]
        : [],
      payouts: [],
      ledgerEntries: new Map([
        [
          `LEDGER_ORDER_CREDIT_${txRef}`,
          {
            id: 'led-credit-1',
            seller_id: sellerProfile.id,
            transaction_id: txId,
            reference: `LEDGER_ORDER_CREDIT_${txRef}`,
            type: 'CREDIT',
            source_type: 'ORDER',
            amount: new Prisma.Decimal('200.00'),
          },
        ],
      ]),
      wallet: {
        available_balance: new Prisma.Decimal('0.00'),
        pending_balance: new Prisma.Decimal('192.00'),
        total_earned: new Prisma.Decimal('200.00'),
        total_withdrawn: new Prisma.Decimal('0.00'),
      },
    };

    let failPayoutCreateArmed = Boolean(opts?.failPayoutCreateOnce);
    const eventsTimeline: string[] = [];

    // Async mutex simulating PostgreSQL `SELECT ... FOR UPDATE` row lock inside `$transaction`
    let txLockChain: Promise<void> = Promise.resolve();

    const hydrateOrder = (): Record<string, any> => {
      const payout =
        store.payouts.find((p) => p.transaction_id === store.transaction.id) ??
        null;
      return {
        ...store.order,
        return_request: store.returnRequest,
        transaction: {
          ...store.transaction,
          payout,
        },
      };
    };

    const prismaMock: Record<string, any> = {
      platformSetting: { findUnique: jest.fn(async () => null) },
      sellerProfile: {
        findUnique: jest.fn(async ({ where }: any) =>
          where?.id === sellerProfile.id ||
          where?.user_id === sellerProfile.user_id
            ? sellerProfile
            : null,
        ),
      },
      order: {
        findUnique: jest.fn(async ({ where }: any) =>
          where.id === orderId ? hydrateOrder() : null,
        ),
        findMany: jest.fn(async ({ where }: any) => {
          // Only match Pass 2 (not Pass 1 reminder where release_reminder_sent_at === null)
          if (where?.release_reminder_sent_at === null) return [];
          const ord = hydrateOrder();
          if (ord.transaction?.payout) return [];
          if (ord.return_request && ord.return_request.status !== 'REJECTED') {
            return [];
          }
          if (ord.status === 'DELIVERED' || ord.status === 'COMPLETED') {
            return [ord];
          }
          return [];
        }),
        update: jest.fn(async ({ where, data }: any) => {
          if (where.id !== orderId) throw new Error('Order not found');
          Object.assign(store.order, data, { updated_at: new Date() });
          eventsTimeline.push(`order.update:${data.status ?? 'fields'}`);
          return hydrateOrder();
        }),
      },
      orderItem: {
        findFirst: jest.fn(async () => store.order.items[0]),
      },
      transaction: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.id === txId || where.reference === txRef) {
            return {
              ...store.transaction,
              order: store.order,
              payout:
                store.payouts.find((p) => p.transaction_id === txId) ?? null,
            };
          }
          return null;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          if (where.id !== txId) throw new Error('Tx not found');
          Object.assign(store.transaction, data);
          return store.transaction;
        }),
      },
      returnRequest: {
        findUnique: jest.fn(async ({ where }: any) =>
          where.order_id === orderId ? store.returnRequest : null,
        ),
      },
      refund: {
        findFirst: jest.fn(async ({ where }: any) => {
          return (
            store.refunds.find(
              (r) =>
                r.transaction_id === where.transaction_id &&
                where.status?.in?.includes(r.status),
            ) ?? null
          );
        }),
      },
      payout: {
        findUnique: jest.fn(async ({ where }: any) => {
          return (
            store.payouts.find(
              (p) =>
                (where.id && p.id === where.id) ||
                (where.transaction_id &&
                  p.transaction_id === where.transaction_id) ||
                (where.reference && p.reference === where.reference),
            ) ?? null
          );
        }),
        create: jest.fn(async ({ data }: any) => {
          if (failPayoutCreateArmed) {
            failPayoutCreateArmed = false;
            throw new Error('Injected DB failure during payout.create');
          }
          const dup = store.payouts.find(
            (p) =>
              p.transaction_id === data.transaction_id ||
              p.reference === data.reference,
          );
          if (dup) {
            const err: any = new Error('Unique violation on payout');
            err.code = 'P2002';
            throw err;
          }
          const row = {
            id: nextId('payout'),
            created_at: new Date(),
            updated_at: new Date(),
            ...data,
          };
          store.payouts.push(row);
          eventsTimeline.push(`payout.create:${row.reference}`);
          return cloneVal(row);
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const row = store.payouts.find((p) => p.id === where.id);
          if (!row) throw new Error('Payout not found');
          Object.assign(row, data, { updated_at: new Date() });
          return cloneVal(row);
        }),
      },
      paymentLedgerEntry: {
        findUnique: jest.fn(
          async ({ where }: any) =>
            store.ledgerEntries.get(where.reference) ?? null,
        ),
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
              if (store.ledgerEntries.has(entry.reference)) {
                if (skipDuplicates) continue;
                const err: any = new Error('Unique violation');
                err.code = 'P2002';
                throw err;
              }
              store.ledgerEntries.set(entry.reference, {
                id: nextId('led'),
                ...entry,
              });
              count++;
            }
            return { count };
          },
        ),
      },
      vendorBalanceSnapshot: {
        upsert: jest.fn(async ({ update }: any) => {
          if (update.pending_balance?.increment) {
            store.wallet.pending_balance = store.wallet.pending_balance.add(
              update.pending_balance.increment,
            );
          }
          if (update.available_balance?.increment) {
            store.wallet.available_balance = store.wallet.available_balance.add(
              update.available_balance.increment,
            );
          }
          if (update.total_earned?.increment) {
            store.wallet.total_earned = store.wallet.total_earned.add(
              update.total_earned.increment,
            );
          }
          if (update.total_withdrawn?.increment) {
            store.wallet.total_withdrawn = store.wallet.total_withdrawn.add(
              update.total_withdrawn.increment,
            );
          }
          eventsTimeline.push('balance.move');
          return cloneVal(store.wallet);
        }),
      },
    };

    prismaMock.$transaction = jest.fn(async (fn: (tx: any) => Promise<any>) => {
      // Serialize transactions just like PostgreSQL row locking + rollback on error
      let releaseMutex!: () => void;
      const prev = txLockChain;
      txLockChain = new Promise<void>((resolve) => {
        releaseMutex = resolve;
      });
      await prev;

      const snapshot: Store = {
        order: cloneVal(store.order),
        transaction: cloneVal(store.transaction),
        returnRequest: cloneVal(store.returnRequest),
        refunds: cloneVal(store.refunds),
        payouts: cloneVal(store.payouts),
        ledgerEntries: new Map(
          Array.from(store.ledgerEntries.entries()).map(([k, v]) => [
            k,
            cloneVal(v),
          ]),
        ),
        wallet: cloneVal(store.wallet),
      };

      try {
        const res = await fn(prismaMock);
        eventsTimeline.push('db.commit');
        return res;
      } catch (err) {
        store = snapshot;
        eventsTimeline.push('db.rollback');
        throw err;
      } finally {
        releaseMutex();
      }
    });

    const httpPostMock = jest.fn((path: string, _body?: any) => {
      eventsTimeline.push(`paystack:${path}`);
      if (path === '/transferrecipient') {
        return of({ data: { data: { recipient_code: 'RCP_kumasi_1' } } });
      }
      if (path === '/transfer') {
        if (opts?.failTransferCall) {
          return throwError(() => new Error('Paystack transfer gateway 502'));
        }
        return of({ data: { data: { transfer_code: 'TRF_kumasi_1' } } });
      }
      return of({ data: {} });
    });

    const httpService = {
      get: jest.fn(),
      post: httpPostMock,
    } as unknown as HttpService;
    const emailService = {
      sendOrderConfirmation: jest.fn().mockResolvedValue(null),
      sendPaymentReceiptEmail: jest.fn().mockResolvedValue(null),
      sendSellerOrderNotification: jest.fn().mockResolvedValue(null),
    } as unknown as EmailService;
    const auditRecordMock = jest.fn().mockResolvedValue(undefined);
    const auditLogs = { record: auditRecordMock } as unknown as AuditLogService;
    const orderEvents = { emit: jest.fn() } as unknown as OrderEventsService;
    const notifCreateMock = jest.fn().mockResolvedValue({});
    const notifications = {
      create: notifCreateMock,
    } as unknown as NotificationService;
    const sms = {
      sendSms: jest.fn().mockResolvedValue({ sent: true, id: 'sms-1' }),
    } as unknown as SmsClient;
    const otpService = {
      verifyOtp: jest.fn().mockResolvedValue({
        verified: true,
        phoneE164: '+233241234567',
      }),
    } as unknown as OtpService;

    const repo = new PaymentsRepository(prismaMock as unknown as PrismaService);
    const paymentsService = new PaymentsService(
      httpService,
      repo,
      emailService,
      auditLogs,
      orderEvents,
      notifications,
      { secretKey: 'sk_test_escrow', baseUrl: 'https://api.paystack.co' },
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
      .spyOn(orderService, 'sendSellerBuyerConfirmedEmail')
      .mockResolvedValue(undefined);
    const guestOrdersService = new GuestOrdersService(
      prismaMock as unknown as PrismaService,
      paymentsService,
      notifications,
      orderEvents,
      otpService,
    );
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
      orderId,
      txId,
      guestToken,
      getStore: () => store,
      eventsTimeline,
      httpPostMock,
      notifCreateMock,
      auditRecordMock,
      prismaMock,
      paymentsService,
      orderService,
      guestOrdersService,
      adminOrderService,
    };
  }

  it('serializes simultaneous buyer confirmation, scheduled sweep, and admin release into exactly 1 payout, 1 balance move, and 1 post-commit transfer', async () => {
    const h = createTransactionalEscrowHarness();

    const [buyerRes, sweepRes, adminOrderRes, adminPaymentRes] =
      await Promise.all([
        h.orderService.confirmDeliveryByBuyer('buyer-1', h.orderId),
        h.orderService.sweepMaturedEscrowOrders(),
        h.adminOrderService.releaseEscrowNow(h.orderId, 'Admin override', {
          id: 'admin-1',
          role: 'ADMIN',
        }),
        h.paymentsService.adminReleaseEscrowForOrder(h.orderId, {
          id: 'admin-1',
          role: 'ADMIN',
        }),
      ]);

    // Exactly ONE winner released; all other callers got distinct ALREADY_RELEASED / released=0
    const winners = [
      buyerRes.escrow_outcome === 'RELEASED',
      sweepRes.released === 1,
      adminOrderRes.outcome === 'RELEASED',
      adminPaymentRes.outcome === 'RELEASED',
    ].filter(Boolean);
    expect(winners).toHaveLength(1);

    // Distinct ALREADY_RELEASED outcomes for non-winners
    expect(adminOrderRes.already_released).toBe(true);
    expect(adminOrderRes.outcome).toBe('ALREADY_RELEASED');
    expect(adminPaymentRes.already_released).toBe(true);
    expect(adminPaymentRes.outcome).toBe('ALREADY_RELEASED');
    expect(sweepRes.released).toBe(0);

    // Exactly 1 Payout with stable deterministic reference (no timestamp)
    const payouts = h.getStore().payouts;
    expect(payouts).toHaveLength(1);
    expect(payouts[0].reference).toBe(`PAYOUT_TXN_${h.txId}`);
    expect(payouts[0].amount.toString()).toBe('192');

    // Exactly 1 pending -> available balance shift
    expect(h.getStore().wallet.pending_balance.toFixed(2)).toBe('0.00');
    expect(h.getStore().wallet.available_balance.toFixed(2)).toBe('192.00');
    expect(h.getStore().order.status).toBe('COMPLETED');

    // Exactly 1 Paystack /transfer call, strictly AFTER db.commit
    const transferCalls = h.httpPostMock.mock.calls.filter(
      ([path]) => path === '/transfer',
    );
    expect(transferCalls).toHaveLength(1);
    expect(transferCalls[0][1]).toEqual(
      expect.objectContaining({
        reference: `PAYOUT_TXN_${h.txId}`,
        amount: 19200,
      }),
    );

    const commitIdx = h.eventsTimeline.indexOf('db.commit');
    const transferIdx = h.eventsTimeline.indexOf('paystack:/transfer');
    expect(commitIdx).toBeGreaterThan(-1);
    expect(transferIdx).toBeGreaterThan(commitIdx);

    // Exactly 1 seller notification (no duplicate spam from ALREADY_RELEASED callers)
    expect(h.notifCreateMock).toHaveBeenCalledTimes(1);
  });

  it('rolls back balance movement and order completion atomically if payout creation fails, then succeeds cleanly on retry', async () => {
    const h = createTransactionalEscrowHarness({ failPayoutCreateOnce: true });

    await expect(
      h.orderService.confirmDeliveryByBuyer('buyer-1', h.orderId),
    ).rejects.toThrow('Injected DB failure during payout.create');

    // Full rollback: NO balance moved, NO ledger entry, NO payout, Order STILL DELIVERED, NO Paystack transfer
    expect(h.getStore().wallet.pending_balance.toFixed(2)).toBe('192.00');
    expect(h.getStore().wallet.available_balance.toFixed(2)).toBe('0.00');
    expect(
      h.getStore().ledgerEntries.has(`LEDGER_ESCROW_RELEASE_${h.txId}`),
    ).toBe(false);
    expect(h.getStore().payouts).toHaveLength(0);
    expect(h.getStore().order.status).toBe('DELIVERED');
    expect(h.httpPostMock).not.toHaveBeenCalled();

    // Retry succeeds cleanly
    const retryRes = await h.orderService.confirmDeliveryByBuyer(
      'buyer-1',
      h.orderId,
    );
    expect(retryRes.escrow_outcome).toBe('RELEASED');
    expect(h.getStore().order.status).toBe('COMPLETED');
    expect(h.getStore().payouts).toHaveLength(1);
    expect(h.getStore().wallet.pending_balance.toFixed(2)).toBe('0.00');
    expect(h.getStore().wallet.available_balance.toFixed(2)).toBe('192.00');
  });

  it('blocks release under the lock when a dispute or active refund exists across buyer, guest, sweep, and admin paths', async () => {
    const hDispute = createTransactionalEscrowHarness({
      withActiveDisputeStatus: 'ESCALATED',
    });

    const directRes = await hDispute.paymentsService.releaseEscrowForOrder(
      hDispute.orderId,
      { releaseReason: 'ADMIN_RELEASED', completeOrder: true },
    );
    expect(directRes.outcome).toBe('SKIPPED_DISPUTE_HOLD');

    await expect(
      hDispute.paymentsService.adminReleaseEscrowForOrder(hDispute.orderId),
    ).rejects.toThrow(BadRequestException);
    await expect(
      hDispute.adminOrderService.releaseEscrowNow(hDispute.orderId, 'Try', {
        id: 'admin-1',
        role: 'ADMIN',
      }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      hDispute.guestOrdersService.confirmDelivery(
        hDispute.orderId,
        hDispute.guestToken,
        { otpCode: '123456' },
      ),
    ).rejects.toThrow(ConflictException);

    expect(hDispute.getStore().wallet.pending_balance.toFixed(2)).toBe(
      '192.00',
    );
    expect(hDispute.getStore().wallet.available_balance.toFixed(2)).toBe(
      '0.00',
    );
    expect(hDispute.getStore().payouts).toHaveLength(0);
    expect(hDispute.getStore().order.status).toBe('DELIVERED');

    // Active refund check under the lock
    const hRefund = createTransactionalEscrowHarness({
      withActiveRefundStatus: 'PROCESSING',
    });

    const refundDirectRes = await hRefund.paymentsService.releaseEscrowForOrder(
      hRefund.orderId,
      { releaseReason: 'AUTO_RELEASED_3D', completeOrder: true },
    );
    expect(refundDirectRes.outcome).toBe('SKIPPED_REFUND_ACTIVE');

    await expect(
      hRefund.orderService.confirmDeliveryByBuyer('buyer-1', hRefund.orderId),
    ).rejects.toThrow(BadRequestException);
    await expect(
      hRefund.paymentsService.adminReleaseEscrowForOrder(hRefund.orderId),
    ).rejects.toThrow(BadRequestException);

    const sweepBlocked = await hRefund.orderService.sweepMaturedEscrowOrders();
    expect(sweepBlocked.released).toBe(0);
    expect(hRefund.getStore().payouts).toHaveLength(0);
    expect(hRefund.getStore().wallet.available_balance.toFixed(2)).toBe('0.00');
  });

  it('recovers a stranded COMPLETED order with payout=null in the scheduled sweep', async () => {
    const h = createTransactionalEscrowHarness({
      initialOrderStatus: 'COMPLETED',
      buyerConfirmedAt: new Date(Date.now() - 60_000),
    });

    const sweepRes = await h.orderService.sweepMaturedEscrowOrders();
    expect(sweepRes.checked).toBe(1);
    expect(sweepRes.released).toBe(1);

    // Verify query included COMPLETED orders alongside DELIVERED orders
    const pass2Query = h.prismaMock.order.findMany.mock.calls[1][0];
    expect(pass2Query.where.AND[0].OR).toEqual(
      expect.arrayContaining([{ status: 'COMPLETED' }]),
    );

    expect(h.getStore().payouts).toHaveLength(1);
    expect(h.getStore().payouts[0].reference).toBe(`PAYOUT_TXN_${h.txId}`);
    expect(h.getStore().wallet.pending_balance.toFixed(2)).toBe('0.00');
    expect(h.getStore().wallet.available_balance.toFixed(2)).toBe('192.00');
  });

  it('preserves payout intent and available balance if post-commit Paystack transfer fails, preventing duplicate balance moves on retry', async () => {
    const h = createTransactionalEscrowHarness({ failTransferCall: true });

    const firstRes = await h.paymentsService.releaseEscrowForOrder(h.orderId, {
      releaseReason: 'BUYER_CONFIRMED',
      completeOrder: true,
    });
    expect(firstRes.outcome).toBe('RELEASED');
    expect(h.getStore().payouts).toHaveLength(1);
    expect(h.getStore().payouts[0].status).toBe('FAILED');
    expect(h.getStore().wallet.pending_balance.toFixed(2)).toBe('0.00');
    expect(h.getStore().wallet.available_balance.toFixed(2)).toBe('192.00');

    // Second release attempt sees existing payout and does NOT double-move balances
    const secondRes = await h.paymentsService.releaseEscrowForOrder(h.orderId, {
      releaseReason: 'BUYER_CONFIRMED',
      completeOrder: true,
    });
    expect(secondRes.outcome).toBe('ALREADY_RELEASED');
    expect(h.getStore().payouts).toHaveLength(1);
    expect(h.getStore().wallet.available_balance.toFixed(2)).toBe('192.00');
  });
});
