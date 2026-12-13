import * as crypto from 'crypto';
import { HttpService } from '@nestjs/axios';
import { Prisma } from '@prisma/client';
import type { Job, Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsRepository } from './payments.repository';
import { PaymentsService } from './payments.service';
import { PaymentNotificationsQueueService } from './payment-notifications-queue.service';
import { PaymentNotificationsProcessor } from './payment-notifications.processor';
import { PaymentReconciliationService } from './payment-reconciliation.service';
import { PaymentStateMachineService } from './payment-state-machine.service';
import { StockHoldsService } from './stock-holds.service';
import { EmailService } from '../email/email.service';
import { AuditLogService } from '../audit/audit-log.service';
import { OrderEventsService } from '../events/order-events.service';
import { NotificationService } from '../notification/notification.service';
import { SmsClient } from '../auth/arkesel.client';
import { CUSTODY_PLATFORM_ESCROW } from './payment-custody.util';
import {
  parseBullMqRedisConnection,
  type PaymentNotificationJobData,
} from './bullmq-redis.config';

describe('Settlement Durability, Webhook Lifecycle, BullMQ Outbox & Drift Alerts', () => {
  const webhookSecret = 'sk_test_durability_secret';

  function signWebhook(body: Record<string, unknown>) {
    const raw = Buffer.from(JSON.stringify(body), 'utf8');
    const signature = crypto
      .createHmac('sha512', webhookSecret)
      .update(raw)
      .digest('hex');
    return { raw, signature };
  }

  /**
   * Transactional in-memory store with real snapshot-and-rollback semantics so
   * injecting a fault after ANY write inside `$transaction` accurately mirrors
   * PostgreSQL rollback behavior.
   */
  function createTransactionalHarness(opts?: {
    failAfterStep?:
      | 'transaction.update'
      | 'product.updateMany'
      | 'stockHold.updateMany'
      | 'order.update'
      | 'paymentLedgerEntry.createMany'
      | 'vendorBalanceSnapshot.upsert'
      | 'paymentNotificationOutbox.createMany'
      | 'secondSellerOrder';
    failBullMqAddOnce?: boolean;
  }) {
    let seq = 0;
    const nextId = (prefix: string) => `${prefix}-${++seq}`;

    interface StoreState {
      payments: Map<string, Record<string, any>>;
      orders: Map<string, Record<string, any>>;
      transactions: Map<string, Record<string, any>>;
      stockHolds: Map<string, Record<string, any>>;
      products: Map<string, Record<string, any>>;
      ledgerEntries: Map<string, Record<string, any>>;
      walletSnapshots: Map<string, Record<string, any>>;
      paymentLogs: Map<string, Record<string, any>>;
      outboxJobs: Map<string, Record<string, any>>;
    }

    const cloneValue = <T>(val: T): T => {
      if (val instanceof Prisma.Decimal) {
        return new Prisma.Decimal(val.toString()) as unknown as T;
      }
      if (val instanceof Date) {
        return new Date(val.getTime()) as unknown as T;
      }
      if (Array.isArray(val)) {
        return val.map(cloneValue) as unknown as T;
      }
      if (val && typeof val === 'object') {
        const out: Record<string, any> = {};
        for (const [k, v] of Object.entries(val)) {
          out[k] = cloneValue(v);
        }
        return out as T;
      }
      return val;
    };

    const cloneMap = (m: Map<string, Record<string, any>>) => {
      const next = new Map<string, Record<string, any>>();
      for (const [k, v] of m.entries()) {
        next.set(k, cloneValue(v));
      }
      return next;
    };

    let state: StoreState = {
      payments: new Map(),
      orders: new Map(),
      transactions: new Map(),
      stockHolds: new Map(),
      products: new Map(),
      ledgerEntries: new Map(),
      walletSnapshots: new Map(),
      paymentLogs: new Map(),
      outboxJobs: new Map(),
    };

    let armedFault: string | null = opts?.failAfterStep ?? null;
    let orderUpdatesSeen = 0;
    let bullAddFailedOnce = false;

    const triggerFaultIfArmed = (step: string) => {
      if (armedFault === step) {
        armedFault = null;
        throw new Error(`Injected failure after ${step}`);
      }
    };

    const hydrateOrder = (ord: Record<string, any> | undefined) => {
      if (!ord) return null;
      const tx =
        Array.from(state.transactions.values()).find(
          (t) => t.order_id === ord.id,
        ) ?? null;
      const holds = Array.from(state.stockHolds.values()).filter(
        (h) => h.order_id === ord.id,
      );
      const ledger = tx
        ? Array.from(state.ledgerEntries.values()).filter(
            (l) => l.transaction_id === tx.id,
          )
        : [];
      return {
        ...ord,
        stock_holds: holds,
        transaction: tx
          ? { ...tx, ledger_entries: ledger, payout: null }
          : null,
      };
    };

    const hydratePayment = (pay: Record<string, any> | undefined) => {
      if (!pay) return null;
      const childOrders = Array.from(state.orders.values())
        .filter((o) => o.payment_id === pay.id)
        .map((o) => hydrateOrder(o)!);
      return {
        ...pay,
        orders: childOrders,
      };
    };

    const hydrateTx = (
      tx: Record<string, any> | undefined,
    ): Record<string, any> | null => {
      if (!tx) return null;
      const ord = state.orders.get(tx.order_id);
      const holds = ord
        ? Array.from(state.stockHolds.values()).filter(
            (h) => h.order_id === ord.id,
          )
        : [];
      const ledger = Array.from(state.ledgerEntries.values()).filter(
        (l) => l.transaction_id === tx.id,
      );
      return {
        ...tx,
        order: ord ? { ...ord, stock_holds: holds } : null,
        ledger_entries: ledger,
      };
    };

    const prismaMock: Record<string, any> = {
      paymentLog: {
        create: jest.fn(async ({ data }: any) => {
          const dup = Array.from(state.paymentLogs.values()).find(
            (l) => data.event_id && l.event_id === data.event_id,
          );
          if (dup) {
            const err: any = new Error('Unique violation on event_id');
            err.code = 'P2002';
            throw err;
          }
          const row = {
            id: nextId('plog'),
            status: 'RECEIVED',
            attempts: 1,
            locked_at: null,
            processed_at: null,
            last_error: null,
            created_at: new Date(),
            updated_at: new Date(),
            ...data,
          };
          state.paymentLogs.set(row.id, row);
          return cloneValue(row);
        }),
        findUnique: jest.fn(async ({ where }: any) => {
          const found = Array.from(state.paymentLogs.values()).find(
            (l) =>
              (where.id && l.id === where.id) ||
              (where.event_id && l.event_id === where.event_id),
          );
          return found ? cloneValue(found) : null;
        }),
        findMany: jest.fn(async ({ where }: any) => {
          return Array.from(state.paymentLogs.values())
            .filter((l) => {
              if (where?.status && l.status !== where.status) return false;
              if (
                where?.attempts?.lt != null &&
                l.attempts >= where.attempts.lt
              )
                return false;
              if (
                where?.attempts?.gte != null &&
                l.attempts < where.attempts.gte
              )
                return false;
              if (where?.OR) {
                const ok = where.OR.some((clause: any) => {
                  if (clause.status?.in) {
                    return clause.status.in.includes(l.status);
                  }
                  if (clause.status === 'PROCESSING') {
                    if (l.status !== 'PROCESSING') return false;
                    if (clause.locked_at === null) return l.locked_at === null;
                    if (clause.locked_at?.lte) {
                      return (
                        l.locked_at != null &&
                        l.locked_at.getTime() <= clause.locked_at.lte.getTime()
                      );
                    }
                  }
                  return false;
                });
                if (!ok) return false;
              }
              return true;
            })
            .map(cloneValue);
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const row = state.paymentLogs.get(where.id);
          if (!row) throw new Error(`PaymentLog ${where.id} not found`);
          Object.assign(row, data, { updated_at: new Date() });
          return cloneValue(row);
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const row of state.paymentLogs.values()) {
            if (where.id && row.id !== where.id) continue;
            if (where.OR) {
              const ok = where.OR.some((clause: any) => {
                if (clause.status?.in) {
                  return clause.status.in.includes(row.status);
                }
                if (clause.status === 'PROCESSING') {
                  if (row.status !== 'PROCESSING') return false;
                  if (clause.locked_at === null) return row.locked_at === null;
                  if (clause.locked_at?.lte) {
                    return (
                      row.locked_at != null &&
                      row.locked_at.getTime() <= clause.locked_at.lte.getTime()
                    );
                  }
                }
                return false;
              });
              if (!ok) continue;
            }
            if (data.attempts?.increment) {
              row.attempts = (row.attempts ?? 0) + data.attempts.increment;
            }
            for (const [k, v] of Object.entries(data)) {
              if (k === 'attempts') continue;
              row[k] = v;
            }
            row.updated_at = new Date();
            count++;
          }
          return { count };
        }),
      },
      payment: {
        findUnique: jest.fn(async ({ where }: any) => {
          const found = Array.from(state.payments.values()).find(
            (p) =>
              (where.id && p.id === where.id) ||
              (where.reference && p.reference === where.reference),
          );
          return hydratePayment(found);
        }),
        findMany: jest.fn(async ({ where }: any) => {
          return Array.from(state.payments.values())
            .filter((p) => {
              if (where?.state && typeof where.state === 'string') {
                if (p.state !== where.state) return false;
              }
              if (where?.state?.in && !where.state.in.includes(p.state)) {
                return false;
              }
              if (where?.OR) {
                const hp = hydratePayment(p)!;
                const matched = where.OR.some((clause: any) => {
                  if (clause.orders?.none) {
                    return hp.orders.length === 0;
                  }
                  if (clause.orders?.some?.OR) {
                    return hp.orders.some((ord: any) =>
                      clause.orders.some.OR.some((oc: any) => {
                        if (oc.status?.in) {
                          return oc.status.in.includes(ord.status);
                        }
                        if (oc.stock_holds?.some?.status === 'HELD') {
                          return ord.stock_holds.some(
                            (h: any) => h.status === 'HELD',
                          );
                        }
                        if (oc.transaction?.is === null) {
                          return ord.transaction === null;
                        }
                        if (oc.transaction?.is?.status?.notIn) {
                          return (
                            ord.transaction &&
                            !oc.transaction.is.status.notIn.includes(
                              ord.transaction.status,
                            )
                          );
                        }
                        if (
                          oc.transaction?.is?.ledger_entries?.none
                            ?.source_type === 'ORDER'
                        ) {
                          return (
                            ord.transaction &&
                            !ord.transaction.ledger_entries.some(
                              (l: any) => l.source_type === 'ORDER',
                            )
                          );
                        }
                        return false;
                      }),
                    );
                  }
                  return false;
                });
                if (!matched) return false;
              }
              return true;
            })
            .map((p) => hydratePayment(p)!);
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const p = state.payments.get(where.id);
          if (!p) throw new Error(`Payment ${where.id} not found`);
          Object.assign(p, data, { updated_at: new Date() });
          return cloneValue(p);
        }),
      },
      order: {
        findUnique: jest.fn(async ({ where }: any) =>
          hydrateOrder(state.orders.get(where.id)),
        ),
        update: jest.fn(async ({ where, data }: any) => {
          const o = state.orders.get(where.id);
          if (!o) throw new Error(`Order ${where.id} not found`);
          Object.assign(o, data, { updated_at: new Date() });
          orderUpdatesSeen++;
          if (orderUpdatesSeen === 2) {
            triggerFaultIfArmed('secondSellerOrder');
          }
          triggerFaultIfArmed('order.update');
          return cloneValue(o);
        }),
      },
      orderItem: {
        findFirst: jest.fn(async ({ where }: any) => {
          const ord = state.orders.get(where.order_id);
          return ord?.items?.[0] ?? null;
        }),
        findMany: jest.fn(async () => []),
      },
      product: {
        updateMany: jest.fn(async ({ where, data }: any) => {
          const p = state.products.get(where.id);
          if (!p) return { count: 0 };
          const need = where.quantity_available?.gte ?? 0;
          if (p.quantity_available < need) return { count: 0 };
          if (data.quantity_available?.decrement != null) {
            p.quantity_available -= data.quantity_available.decrement;
          }
          triggerFaultIfArmed('product.updateMany');
          return { count: 1 };
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const p = state.products.get(where.id);
          if (p) Object.assign(p, data);
          return p;
        }),
      },
      productVariant: {
        updateMany: jest.fn(async () => ({ count: 1 })),
        update: jest.fn(async () => ({})),
      },
      stockHold: {
        findMany: jest.fn(async ({ where }: any) => {
          return Array.from(state.stockHolds.values()).filter((h) => {
            if (where?.order_id && h.order_id !== where.order_id) return false;
            if (typeof where?.status === 'string' && h.status !== where.status)
              return false;
            if (where?.status?.in && !where.status.in.includes(h.status))
              return false;
            return true;
          });
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const h of state.stockHolds.values()) {
            if (where.order_id && h.order_id !== where.order_id) continue;
            if (where.status && h.status !== where.status) continue;
            Object.assign(h, data);
            count++;
          }
          triggerFaultIfArmed('stockHold.updateMany');
          return { count };
        }),
      },
      transaction: {
        findUnique: jest.fn(async ({ where }: any) => {
          const found = Array.from(state.transactions.values()).find(
            (t) =>
              (where.id && t.id === where.id) ||
              (where.reference && t.reference === where.reference) ||
              (where.order_id && t.order_id === where.order_id),
          );
          return hydrateTx(found);
        }),
        findMany: jest.fn(async ({ where }: any) => {
          return Array.from(state.transactions.values())
            .filter((t) => {
              if (where?.status && t.status !== where.status) return false;
              if (where?.provider && t.provider !== where.provider)
                return false;
              if (where?.custody && t.custody !== where.custody) return false;
              if (where?.OR) {
                const ht = hydrateTx(t)!;
                const matched = where.OR.some((clause: any) => {
                  if (clause.order?.is?.status?.in) {
                    return (
                      ht.order &&
                      clause.order.is.status.in.includes(ht.order.status)
                    );
                  }
                  if (clause.order?.is?.stock_holds?.some?.status === 'HELD') {
                    return (
                      ht.order &&
                      ht.order.stock_holds.some((h: any) => h.status === 'HELD')
                    );
                  }
                  if (clause.ledger_entries?.none?.source_type === 'ORDER') {
                    return !ht.ledger_entries.some(
                      (l: any) => l.source_type === 'ORDER',
                    );
                  }
                  return false;
                });
                if (!matched) return false;
              }
              return true;
            })
            .map((t) => hydrateTx(t)!);
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const row = state.transactions.get(where.id);
          if (!row) throw new Error(`Transaction ${where.id} not found`);
          Object.assign(row, data, { updated_at: new Date() });
          triggerFaultIfArmed('transaction.update');
          return hydrateTx(row);
        }),
      },
      paymentLedgerEntry: {
        findUnique: jest.fn(
          async ({ where }: any) =>
            state.ledgerEntries.get(where.reference) ?? null,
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
              if (state.ledgerEntries.has(entry.reference)) {
                if (skipDuplicates) continue;
                const dup: any = new Error('Unique violation');
                dup.code = 'P2002';
                throw dup;
              }
              state.ledgerEntries.set(entry.reference, {
                id: nextId('led'),
                created_at: new Date(),
                ...entry,
              });
              count++;
            }
            triggerFaultIfArmed('paymentLedgerEntry.createMany');
            return { count };
          },
        ),
      },
      vendorBalanceSnapshot: {
        upsert: jest.fn(async ({ where, create, update }: any) => {
          let snap = state.walletSnapshots.get(where.seller_id);
          if (!snap) {
            snap = {
              seller_id: where.seller_id,
              available_balance: new Prisma.Decimal(
                create.available_balance ?? 0,
              ),
              pending_balance: new Prisma.Decimal(create.pending_balance ?? 0),
              total_earned: new Prisma.Decimal(create.total_earned ?? 0),
              total_withdrawn: new Prisma.Decimal(create.total_withdrawn ?? 0),
            };
            state.walletSnapshots.set(where.seller_id, snap);
          } else {
            if (update.available_balance?.increment) {
              snap.available_balance = snap.available_balance.add(
                update.available_balance.increment,
              );
            }
            if (update.pending_balance?.increment) {
              snap.pending_balance = snap.pending_balance.add(
                update.pending_balance.increment,
              );
            }
            if (update.total_earned?.increment) {
              snap.total_earned = snap.total_earned.add(
                update.total_earned.increment,
              );
            }
            if (update.total_withdrawn?.increment) {
              snap.total_withdrawn = snap.total_withdrawn.add(
                update.total_withdrawn.increment,
              );
            }
          }
          triggerFaultIfArmed('vendorBalanceSnapshot.upsert');
          return cloneValue(snap);
        }),
      },
      paymentNotificationOutbox: {
        createMany: jest.fn(
          async ({
            data,
            skipDuplicates,
          }: {
            data: Array<Record<string, any>>;
            skipDuplicates?: boolean;
          }) => {
            let count = 0;
            for (const item of data) {
              const dup = Array.from(state.outboxJobs.values()).find(
                (j) => j.dedupe_key === item.dedupe_key,
              );
              if (dup) {
                if (skipDuplicates) continue;
                const err: any = new Error('Unique violation');
                err.code = 'P2002';
                throw err;
              }
              const row = {
                id: nextId('outbox'),
                status: 'PENDING',
                attempts: 0,
                enqueued_at: null,
                completed_at: null,
                last_error: null,
                created_at: new Date(),
                updated_at: new Date(),
                ...item,
              };
              state.outboxJobs.set(row.id, row);
              count++;
            }
            triggerFaultIfArmed('paymentNotificationOutbox.createMany');
            return { count };
          },
        ),
        findMany: jest.fn(async ({ where }: any) => {
          return Array.from(state.outboxJobs.values())
            .filter((j) => {
              if (
                where?.dedupe_key?.in &&
                !where.dedupe_key.in.includes(j.dedupe_key)
              ) {
                return false;
              }
              if (where?.status && j.status !== where.status) return false;
              if (where?.OR) {
                const ok = where.OR.some((c: any) => {
                  if (c.status === 'PENDING') return j.status === 'PENDING';
                  if (c.status === 'FAILED') {
                    return (
                      j.status === 'FAILED' &&
                      (c.attempts?.lt == null || j.attempts < c.attempts.lt)
                    );
                  }
                  return false;
                });
                if (!ok) return false;
              }
              return true;
            })
            .map(cloneValue);
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const row = state.outboxJobs.get(where.id);
          if (!row) throw new Error(`Outbox ${where.id} not found`);
          if (data.attempts?.increment) {
            row.attempts = (row.attempts ?? 0) + data.attempts.increment;
          }
          for (const [k, v] of Object.entries(data)) {
            if (k === 'attempts') continue;
            row[k] = v;
          }
          row.updated_at = new Date();
          return cloneValue(row);
        }),
      },
      productPromotionPayment: {
        findUnique: jest.fn(async () => null),
      },
    };

    // Real transactional snapshot & rollback semantics!
    prismaMock.$transaction = jest.fn(async (fn: (tx: any) => Promise<any>) => {
      const snapshot: StoreState = {
        payments: cloneMap(state.payments),
        orders: cloneMap(state.orders),
        transactions: cloneMap(state.transactions),
        stockHolds: cloneMap(state.stockHolds),
        products: cloneMap(state.products),
        ledgerEntries: cloneMap(state.ledgerEntries),
        walletSnapshots: cloneMap(state.walletSnapshots),
        paymentLogs: cloneMap(state.paymentLogs),
        outboxJobs: cloneMap(state.outboxJobs),
      };
      try {
        return await fn(prismaMock);
      } catch (err) {
        state = snapshot;
        throw err;
      }
    });

    const bullJobs: Array<{
      name: string;
      data: PaymentNotificationJobData;
      opts: Record<string, any>;
    }> = [];
    const bullQueueMock = {
      add: jest.fn(
        async (
          name: string,
          data: PaymentNotificationJobData,
          jobOpts: Record<string, any>,
        ) => {
          if (opts?.failBullMqAddOnce && !bullAddFailedOnce) {
            bullAddFailedOnce = true;
            throw new Error('Redis ECONNREFUSED');
          }
          if (!bullJobs.some((j) => j.opts.jobId === jobOpts.jobId)) {
            bullJobs.push({ name, data, opts: jobOpts });
          }
          return { id: jobOpts.jobId };
        },
      ),
    } as unknown as Queue<PaymentNotificationJobData>;

    const sendSettlementDriftAlertEmailMock = jest
      .fn()
      .mockResolvedValue(undefined);
    const emailService = {
      sendOrderConfirmation: jest.fn().mockResolvedValue(null),
      sendPaymentReceiptEmail: jest.fn().mockResolvedValue(null),
      sendSellerOrderNotification: jest.fn().mockResolvedValue(null),
      sendSettlementDriftAlertEmail: sendSettlementDriftAlertEmailMock,
    } as unknown as EmailService;
    const auditRecordMock = jest.fn().mockResolvedValue(undefined);
    const auditLogs = {
      record: auditRecordMock,
    } as unknown as AuditLogService;
    const orderEvents = { emit: jest.fn() } as unknown as OrderEventsService;
    const notifications = {
      create: jest.fn().mockResolvedValue({}),
    } as unknown as NotificationService;
    const sms = {
      sendSms: jest.fn().mockResolvedValue({ sent: true, id: 'sms-1' }),
    } as unknown as SmsClient;
    const httpPostMock = jest.fn();
    const httpService = {
      get: jest.fn(),
      post: httpPostMock,
    } as unknown as HttpService;

    const repo = new PaymentsRepository(prismaMock as unknown as PrismaService);
    const queueService = new PaymentNotificationsQueueService(
      repo,
      emailService,
      auditLogs,
      bullQueueMock,
    );
    const processor = new PaymentNotificationsProcessor(queueService);
    const stockHoldsService = new StockHoldsService(
      prismaMock as unknown as PrismaService,
    );
    const paymentsService = new PaymentsService(
      httpService,
      repo,
      emailService,
      auditLogs,
      orderEvents,
      notifications,
      { secretKey: webhookSecret, baseUrl: 'https://api.paystack.co' },
      sms,
      new PaymentStateMachineService(),
      stockHoldsService,
      queueService,
    );
    const reconciliationService = new PaymentReconciliationService(
      prismaMock as unknown as PrismaService,
      httpService,
      paymentsService,
      auditLogs,
      emailService,
    );

    const seedSingleOrder = (params: {
      orderId: string;
      txId: string;
      reference: string;
      sellerId: string;
      productId: string;
      stock: number;
      amountGhs: string;
      orderStatus?: string;
      txStatus?: string;
      providerRef?: string | null;
      withHold?: boolean;
    }) => {
      state.products.set(params.productId, {
        id: params.productId,
        title: `Product ${params.productId}`,
        quantity_available: params.stock,
        seller_id: params.sellerId,
      });
      state.orders.set(params.orderId, {
        id: params.orderId,
        buyer_id: 'buyer-1',
        payment_id: null,
        total_amount: new Prisma.Decimal(params.amountGhs),
        status: params.orderStatus ?? 'AWAITING_PAYMENT',
        customer_name: 'Ama Mensah',
        buyer: { full_name: 'Ama Mensah', email: 'ama@verndly.com' },
        items: [
          {
            id: `item-${params.orderId}`,
            order_id: params.orderId,
            product_id: params.productId,
            variant_id: null,
            seller_id: params.sellerId,
            quantity: 1,
            price: new Prisma.Decimal(params.amountGhs),
            product: {
              id: params.productId,
              title: `Product ${params.productId}`,
              seller_id: params.sellerId,
              seller: {
                id: params.sellerId,
                user_id: `user-${params.sellerId}`,
                store_name: `Store ${params.sellerId}`,
                whatsapp_number: '+233240000001',
                user: {
                  email: `${params.sellerId}@verndly.com`,
                  phone_e164: '+233240000001',
                },
              },
            },
          },
        ],
      });
      state.transactions.set(params.txId, {
        id: params.txId,
        order_id: params.orderId,
        reference: params.reference,
        amount: new Prisma.Decimal(params.amountGhs),
        status: params.txStatus ?? 'PENDING',
        provider: 'PAYSTACK',
        provider_ref: params.providerRef ?? null,
        custody: CUSTODY_PLATFORM_ESCROW,
        verified_at: params.txStatus === 'SUCCESS' ? new Date() : null,
        verified_amount:
          params.txStatus === 'SUCCESS'
            ? new Prisma.Decimal(params.amountGhs)
            : null,
        verified_currency: params.txStatus === 'SUCCESS' ? 'GHS' : null,
        payout_status: 'PENDING',
      });
      if (params.withHold) {
        const holdId = nextId('hold');
        state.stockHolds.set(holdId, {
          id: holdId,
          order_id: params.orderId,
          product_id: params.productId,
          variant_id: null,
          quantity: 1,
          status: 'HELD',
          expires_at: new Date(Date.now() + 10 * 60_000),
        });
      }
    };

    const seedMultiSellerGuestPayment = (params: {
      paymentId: string;
      reference: string;
      stateValue?: string;
      providerRef?: string | null;
      seller1AlreadySettled?: boolean;
    }) => {
      state.payments.set(params.paymentId, {
        id: params.paymentId,
        reference: params.reference,
        amount: new Prisma.Decimal('250.00'),
        currency: 'GHS',
        state: params.stateValue ?? 'awaiting_approval',
        contact_phone_e164: '+233241234567',
        wallet_phone_e164: '+233241234567',
        provider_ref: params.providerRef ?? null,
        paid_at: params.stateValue === 'paid' ? new Date() : null,
        expires_at: new Date(Date.now() + 10 * 60_000),
      });

      seedSingleOrder({
        orderId: 'ord-guest-s1',
        txId: 'txn-guest-s1',
        reference: `${params.reference}:s1`,
        sellerId: 'seller-1',
        productId: 'prod-s1',
        stock: 4,
        amountGhs: '100.00',
        orderStatus: params.seller1AlreadySettled ? 'PAID' : 'AWAITING_PAYMENT',
        txStatus: params.seller1AlreadySettled ? 'SUCCESS' : 'PENDING',
        providerRef: params.seller1AlreadySettled
          ? (params.providerRef ?? '555001')
          : null,
        withHold: !params.seller1AlreadySettled,
      });
      state.orders.get('ord-guest-s1')!.payment_id = params.paymentId;

      if (params.seller1AlreadySettled) {
        state.ledgerEntries.set(`LEDGER_ORDER_CREDIT_${params.reference}:s1`, {
          id: nextId('led'),
          seller_id: 'seller-1',
          transaction_id: 'txn-guest-s1',
          reference: `LEDGER_ORDER_CREDIT_${params.reference}:s1`,
          type: 'CREDIT',
          source_type: 'ORDER',
          amount: new Prisma.Decimal('100.00'),
        });
        state.walletSnapshots.set('seller-1', {
          seller_id: 'seller-1',
          available_balance: new Prisma.Decimal('0.00'),
          pending_balance: new Prisma.Decimal('96.00'),
          total_earned: new Prisma.Decimal('100.00'),
          total_withdrawn: new Prisma.Decimal('0.00'),
        });
      }

      seedSingleOrder({
        orderId: 'ord-guest-s2',
        txId: 'txn-guest-s2',
        reference: `${params.reference}:s2`,
        sellerId: 'seller-2',
        productId: 'prod-s2',
        stock: 3,
        amountGhs: '150.00',
        orderStatus: 'AWAITING_PAYMENT',
        txStatus: 'PENDING',
        withHold: true,
      });
      state.orders.get('ord-guest-s2')!.payment_id = params.paymentId;
    };

    return {
      getState: () => state,
      bullJobs,
      bullQueueMock,
      emailService,
      sendSettlementDriftAlertEmailMock,
      auditLogs,
      auditRecordMock,
      sms,
      httpService,
      httpPostMock,
      repo,
      queueService,
      processor,
      paymentsService,
      reconciliationService,
      seedSingleOrder,
      seedMultiSellerGuestPayment,
    };
  }

  it('parses Render redis:// and TLS rediss:// URLs for BullMQ with maxRetriesPerRequest=null', () => {
    expect(parseBullMqRedisConnection('')).toBeNull();
    expect(
      parseBullMqRedisConnection('redis://default:secret@red-abc:6379/2'),
    ).toEqual({
      host: 'red-abc',
      port: 6379,
      username: 'default',
      password: 'secret',
      db: 2,
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
    expect(
      parseBullMqRedisConnection(
        'rediss://:pwd@oregon-keyvalue.render.com:6379',
      ),
    ).toEqual({
      host: 'oregon-keyvalue.render.com',
      port: 6379,
      password: 'pwd',
      tls: { rejectUnauthorized: false },
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
  });

  it.each([
    'transaction.update',
    'product.updateMany',
    'order.update',
    'paymentLedgerEntry.createMany',
    'vendorBalanceSnapshot.upsert',
    'paymentNotificationOutbox.createMany',
  ] as const)(
    'rolls back atomically on failure after %s and retries webhook to exact 1x stock, 1x ledger, 1x balance, and BullMQ enqueue',
    async (failAfterStep) => {
      const h = createTransactionalHarness({ failAfterStep });
      h.seedSingleOrder({
        orderId: 'ord-atomic-1',
        txId: 'txn-atomic-1',
        reference: 'ORD_ATOMIC_1',
        sellerId: 'seller-1',
        productId: 'prod-1',
        stock: 5,
        amountGhs: '100.00',
      });

      const payload = {
        event: 'charge.success',
        data: {
          id: 990011,
          reference: 'ORD_ATOMIC_1',
          amount: 10000,
          currency: 'GHS',
        },
      };
      const { raw, signature } = signWebhook(payload);

      // 1st attempt fails mid-settlement -> must rethrow (5xx for Paystack) and record FAILED log
      await expect(
        h.paymentsService.handleWebhook(payload, signature, raw),
      ).rejects.toThrow(`Injected failure after ${failAfterStep}`);

      const failedLogs = Array.from(h.getState().paymentLogs.values());
      expect(failedLogs).toHaveLength(1);
      expect(failedLogs[0].status).toBe('FAILED');
      expect(failedLogs[0].attempts).toBe(1);
      expect(failedLogs[0].last_error).toContain(failAfterStep);

      // Atomic rollback: zero partial mutation committed
      expect(h.getState().transactions.get('txn-atomic-1')?.status).toBe(
        'PENDING',
      );
      expect(h.getState().orders.get('ord-atomic-1')?.status).toBe(
        'AWAITING_PAYMENT',
      );
      expect(h.getState().products.get('prod-1')?.quantity_available).toBe(5);
      expect(h.getState().ledgerEntries.size).toBe(0);
      expect(h.getState().walletSnapshots.size).toBe(0);
      expect(h.bullJobs).toHaveLength(0);

      // 2nd attempt (Paystack retry): must NOT return duplicate:true; re-claims and succeeds cleanly!
      const retryRes = await h.paymentsService.handleWebhook(
        payload,
        signature,
        raw,
      );
      expect(retryRes).toEqual({ received: true });

      const processedLog = Array.from(h.getState().paymentLogs.values())[0];
      expect(processedLog.status).toBe('PROCESSED');
      expect(processedLog.attempts).toBe(2);

      // Exact 1x stock, 1x ledger, 1x balance, and BullMQ jobs enqueued
      expect(h.getState().transactions.get('txn-atomic-1')?.status).toBe(
        'SUCCESS',
      );
      expect(h.getState().orders.get('ord-atomic-1')?.status).toBe('PAID');
      expect(h.getState().products.get('prod-1')?.quantity_available).toBe(4);
      expect(
        h
          .getState()
          .walletSnapshots.get('seller-1')
          ?.pending_balance.toFixed(2),
      ).toBe('96.00');
      expect(
        h.getState().walletSnapshots.get('seller-1')?.total_earned.toFixed(2),
      ).toBe('100.00');
      expect(h.bullJobs.map((j) => j.name).sort()).toEqual([
        'LOW_STOCK_ALERTS',
        'ORDER_EMAILS',
        'ORDER_REALTIME_AND_ALERTS',
      ]);

      // 3rd attempt AFTER PROCESSED -> skipped as duplicate with zero additional mutations
      const dupRes = await h.paymentsService.handleWebhook(
        payload,
        signature,
        raw,
      );
      expect(dupRes).toEqual({ received: true, duplicate: true });
      expect(h.getState().products.get('prod-1')?.quantity_available).toBe(4);
      expect(
        h
          .getState()
          .walletSnapshots.get('seller-1')
          ?.pending_balance.toFixed(2),
      ).toBe('96.00');
    },
  );

  it('commits multi-seller guest checkout atomically (rolling back seller #1 and parent when seller #2 fails) and repairs legacy partial paid state without false refund', async () => {
    // Part A: Failure on seller #2 rolls back seller #1 AND parent Payment
    const h = createTransactionalHarness({
      failAfterStep: 'secondSellerOrder',
    });
    h.seedMultiSellerGuestPayment({
      paymentId: 'gpay-multi-1',
      reference: 'GPAY_MULTI_1',
    });

    const payload = {
      event: 'charge.success',
      data: {
        id: 881122,
        reference: 'GPAY_MULTI_1',
        amount: 25000,
        currency: 'GHS',
      },
    };
    const { raw, signature } = signWebhook(payload);

    await expect(
      h.paymentsService.handleWebhook(payload, signature, raw),
    ).rejects.toThrow('Injected failure after secondSellerOrder');

    // Parent is NOT stranded in 'paid'; both orders and holds rolled back cleanly
    expect(h.getState().payments.get('gpay-multi-1')?.state).toBe(
      'awaiting_approval',
    );
    expect(h.getState().orders.get('ord-guest-s1')?.status).toBe(
      'AWAITING_PAYMENT',
    );
    expect(h.getState().orders.get('ord-guest-s2')?.status).toBe(
      'AWAITING_PAYMENT',
    );
    expect(h.getState().walletSnapshots.size).toBe(0);

    // Retry settles both sellers + parent atomically with zero false duplicate refund
    const retryRes = await h.paymentsService.handleWebhook(
      payload,
      signature,
      raw,
    );
    expect(retryRes).toEqual({ received: true });
    expect(h.getState().payments.get('gpay-multi-1')?.state).toBe('paid');
    expect(h.getState().orders.get('ord-guest-s1')?.status).toBe('PAID');
    expect(h.getState().orders.get('ord-guest-s2')?.status).toBe('PAID');
    expect(
      h.getState().walletSnapshots.get('seller-1')?.pending_balance.toFixed(2),
    ).toBe('96.00');
    expect(
      h.getState().walletSnapshots.get('seller-2')?.pending_balance.toFixed(2),
    ).toBe('144.00');
    expect(h.httpPostMock).not.toHaveBeenCalled();
    expect(h.bullJobs.some((j) => j.name === 'GUEST_RECEIPT_SMS')).toBe(true);

    // Part B: Legacy partially-settled payment already in state='paid' (seller-1 done, seller-2 unsettled)
    const hLegacy = createTransactionalHarness();
    hLegacy.seedMultiSellerGuestPayment({
      paymentId: 'gpay-legacy-1',
      reference: 'GPAY_LEGACY_1',
      stateValue: 'paid',
      providerRef: '555001',
      seller1AlreadySettled: true,
    });

    const repairRes = await hLegacy.paymentsService.handleGuestChargeSuccess(
      hLegacy.getState().payments.get('gpay-legacy-1')
        ? ({
            ...hLegacy.getState().payments.get('gpay-legacy-1'),
            orders: [
              {
                ...hLegacy.getState().orders.get('ord-guest-s1'),
                transaction: hLegacy
                  .getState()
                  .transactions.get('txn-guest-s1'),
              },
              {
                ...hLegacy.getState().orders.get('ord-guest-s2'),
                transaction: hLegacy
                  .getState()
                  .transactions.get('txn-guest-s2'),
              },
            ],
          } as any)
        : (null as any),
      {
        id: 555001,
        reference: 'GPAY_LEGACY_1',
        amount: 25000,
        currency: 'GHS',
      },
    );

    expect(repairRes.outcome).toBe('settled');
    expect(hLegacy.getState().orders.get('ord-guest-s2')?.status).toBe('PAID');
    // Seller 1 NOT double-credited; Seller 2 credited once!
    expect(
      hLegacy
        .getState()
        .walletSnapshots.get('seller-1')
        ?.pending_balance.toFixed(2),
    ).toBe('96.00');
    expect(
      hLegacy
        .getState()
        .walletSnapshots.get('seller-2')
        ?.pending_balance.toFixed(2),
    ).toBe('144.00');
  });

  it('retains outbox jobs in PostgreSQL when Redis is briefly unreachable and relays them to BullMQ, plus alerts SUPPORT_EMAIL on BullMQ dead-letter', async () => {
    const h = createTransactionalHarness({ failBullMqAddOnce: true });
    h.seedSingleOrder({
      orderId: 'ord-outbox-1',
      txId: 'txn-outbox-1',
      reference: 'ORD_OUTBOX_1',
      sellerId: 'seller-1',
      productId: 'prod-outbox',
      stock: 3,
      amountGhs: '50.00',
    });

    const payload = {
      event: 'charge.success',
      data: {
        id: 660011,
        reference: 'ORD_OUTBOX_1',
        amount: 5000,
        currency: 'GHS',
      },
    };
    const { raw, signature } = signWebhook(payload);

    // Settlement succeeds even though Redis threw on the first BullMQ add
    const res = await h.paymentsService.handleWebhook(payload, signature, raw);
    expect(res).toEqual({ received: true });
    expect(h.getState().orders.get('ord-outbox-1')?.status).toBe('PAID');

    // One job stayed PENDING in PostgreSQL outbox while Redis failed
    const pendingBeforeRelay = Array.from(
      h.getState().outboxJobs.values(),
    ).filter((j) => j.status === 'PENDING');
    expect(pendingBeforeRelay.length).toBe(1);

    // Relay cron pushes remaining PENDING outbox job into BullMQ once Redis is back
    const relayRes = await h.queueService.relayPendingOutboxJobs();
    expect(relayRes.enqueued).toBe(1);
    expect(h.bullJobs).toHaveLength(3);

    // BullMQ worker processes a job -> marks outbox row COMPLETED
    const firstBullJob = h.bullJobs[0];
    await h.processor.process({
      id: firstBullJob.opts.jobId,
      data: firstBullJob.data,
      attemptsMade: 0,
      opts: { attempts: 5 },
    } as unknown as Job<PaymentNotificationJobData>);
    expect(
      h.getState().outboxJobs.get(firstBullJob.data.outboxId!)?.status,
    ).toBe('COMPLETED');

    // Final failed BullMQ attempt dead-letters and alerts SUPPORT_EMAIL + AuditLog
    const secondBullJob = h.bullJobs[1];
    await h.processor.onFailed(
      {
        id: secondBullJob.opts.jobId,
        data: secondBullJob.data,
        attemptsMade: 5,
        opts: { attempts: 5 },
      } as unknown as Job<PaymentNotificationJobData>,
      new Error('Resend 503 Service Unavailable'),
    );
    expect(
      h.getState().outboxJobs.get(secondBullJob.data.outboxId!)?.status,
    ).toBe('DEAD_LETTER');
    expect(h.sendSettlementDriftAlertEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'WARNING',
        repairOutcome: expect.stringContaining('DEAD_LETTER'),
      }),
    );
  });

  it('reconciliation replays failed webhooks, repairs paid charges missing order/holds/ledger, and ALWAYS alerts SUPPORT_EMAIL + AuditLog', async () => {
    const h = createTransactionalHarness();

    // 1. Seed a failed webhook log ready for replay
    h.seedSingleOrder({
      orderId: 'ord-replay-1',
      txId: 'txn-replay-1',
      reference: 'ORD_REPLAY_1',
      sellerId: 'seller-1',
      productId: 'prod-replay',
      stock: 6,
      amountGhs: '120.00',
    });
    h.getState().paymentLogs.set('plog-failed-1', {
      id: 'plog-failed-1',
      event: 'charge.success',
      event_id: 'evt-failed-1',
      payload: {
        event: 'charge.success',
        data: {
          id: 771100,
          reference: 'ORD_REPLAY_1',
          amount: 12000,
          currency: 'GHS',
        },
      },
      status: 'FAILED',
      attempts: 1,
      locked_at: null,
      processed_at: null,
      last_error: 'Transient DB timeout',
      created_at: new Date(Date.now() - 60_000),
      updated_at: new Date(Date.now() - 60_000),
    });

    // 2. Seed a broken paid Transaction (SUCCESS in DB, but Order still AWAITING_PAYMENT, HELD hold, zero ledger)
    h.seedSingleOrder({
      orderId: 'ord-drift-1',
      txId: 'txn-drift-1',
      reference: 'ORD_DRIFT_1',
      sellerId: 'seller-2',
      productId: 'prod-drift',
      stock: 2,
      amountGhs: '180.00',
      orderStatus: 'AWAITING_PAYMENT',
      txStatus: 'SUCCESS',
      providerRef: '772200',
      withHold: true,
    });

    // 3. Seed an unrepairable paid Guest Payment with ZERO linked orders
    h.getState().payments.set('gpay-orphan-1', {
      id: 'gpay-orphan-1',
      reference: 'GPAY_ORPHAN_1',
      amount: new Prisma.Decimal('75.00'),
      currency: 'GHS',
      state: 'paid',
      contact_phone_e164: '+233240009999',
      wallet_phone_e164: '+233240009999',
      provider_ref: '773300',
      paid_at: new Date(),
      expires_at: new Date(Date.now() - 60_000),
    });

    const summary =
      await h.reconciliationService.repairIncompleteSettlementsAndAlert();

    expect(summary.webhooksRetried).toBe(1);
    expect(summary.webhooksRecovered).toBe(1);
    expect(summary.incompleteTransactionsDetected).toBe(1);
    expect(summary.incompleteTransactionsRepaired).toBe(1);
    expect(summary.incompleteGuestPaymentsDetected).toBe(1);
    expect(summary.incompleteGuestPaymentsRepaired).toBe(0);
    expect(summary.alertsSent).toBe(2);

    // Failed webhook log was replayed and settled cleanly
    expect(h.getState().paymentLogs.get('plog-failed-1')?.status).toBe(
      'PROCESSED',
    );
    expect(h.getState().orders.get('ord-replay-1')?.status).toBe('PAID');
    expect(
      h.getState().walletSnapshots.get('seller-1')?.pending_balance.toFixed(2),
    ).toBe('115.20');

    // Broken SUCCESS transaction was repaired: Order=PAID, StockHold=CONVERTED, Ledger+Balance credited
    expect(h.getState().orders.get('ord-drift-1')?.status).toBe('PAID');
    const driftHolds = Array.from(h.getState().stockHolds.values()).filter(
      (x) => x.order_id === 'ord-drift-1',
    );
    expect(driftHolds.every((x) => x.status === 'CONVERTED')).toBe(true);
    expect(
      h.getState().walletSnapshots.get('seller-2')?.pending_balance.toFixed(2),
    ).toBe('172.80');

    // Mandatory SUPPORT_EMAIL alerts + AuditLog emitted for both drift anomalies
    expect(h.sendSettlementDriftAlertEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: 'ORD_DRIFT_1',
        repairOutcome: 'AUTO_REPAIRED',
      }),
    );
    expect(h.sendSettlementDriftAlertEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'CRITICAL',
        reference: 'GPAY_ORPHAN_1',
        repairOutcome: 'NOT_REPAIRABLE',
      }),
    );
    expect(h.auditRecordMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payment.settlement_drift_detected',
      }),
    );
  });
});
