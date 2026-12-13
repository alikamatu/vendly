import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { HttpService } from '@nestjs/axios';
import * as Sentry from '@sentry/nestjs';
import { firstValueFrom } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsService } from './payments.service';
import { AuditLogService } from '../audit/audit-log.service';
import { EmailService } from '../email/email.service';
import { CUSTODY_PLATFORM_ESCROW } from './payment-custody.util';

export const RECONCILE_GRACE_MS = 15_000;
const RECONCILE_BATCH_SIZE = 50;
const WEBHOOK_STALE_LEASE_MS = 2 * 60 * 1000;
const WEBHOOK_MAX_ATTEMPTS = 5;
const ALERT_COOLDOWN_MS = 30 * 60 * 1000;

interface PaystackVerifyResponse {
  status?: boolean;
  message?: string;
  data?: {
    id?: string | number;
    reference?: string;
    status?: string;
    amount?: number;
    currency?: string;
    gateway_response?: string;
  };
}

export interface ReconciliationSummary {
  checked: number;
  recoveredPaid: number;
  markedFailed: number;
  markedExpired: number;
  errors: number;
}

export interface SettlementIntegritySummary {
  webhooksRetried: number;
  webhooksRecovered: number;
  webhooksExhausted: number;
  incompleteGuestPaymentsDetected: number;
  incompleteGuestPaymentsRepaired: number;
  incompleteTransactionsDetected: number;
  incompleteTransactionsRepaired: number;
  alertsSent: number;
  errors: number;
}

@Injectable()
export class PaymentReconciliationService {
  private readonly logger = new Logger(PaymentReconciliationService.name);
  private running = false;
  private integrityRunning = false;
  private readonly recentAlerts = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly httpService: HttpService,
    private readonly paymentsService: PaymentsService,
    @Optional() private readonly auditLogs?: AuditLogService,
    @Optional() private readonly emailService?: EmailService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async reconcileExpiredPendingPayments(): Promise<ReconciliationSummary> {
    if (this.running) {
      return {
        checked: 0,
        recoveredPaid: 0,
        markedFailed: 0,
        markedExpired: 0,
        errors: 0,
      };
    }

    this.running = true;
    const summary: ReconciliationSummary = {
      checked: 0,
      recoveredPaid: 0,
      markedFailed: 0,
      markedExpired: 0,
      errors: 0,
    };

    try {
      const cutoff = new Date(Date.now() - RECONCILE_GRACE_MS);
      const candidates = await this.prisma.payment.findMany({
        where: {
          state: { in: ['awaiting_approval', 'awaiting_otp'] },
          expires_at: { lte: cutoff },
        },
        include: {
          orders: {
            include: { transaction: true },
          },
        },
        orderBy: { expires_at: 'asc' },
        take: RECONCILE_BATCH_SIZE,
      });

      for (const payment of candidates) {
        summary.checked++;
        try {
          const outcome = await this.reconcileSinglePayment(payment);
          if (outcome === 'paid') summary.recoveredPaid++;
          else if (outcome === 'failed') summary.markedFailed++;
          else if (outcome === 'expired') summary.markedExpired++;
        } catch (err: unknown) {
          summary.errors++;
          this.logger.error(
            `[cid=${payment.id}] Reconciliation error ref=${payment.reference}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      if (summary.checked > 0) {
        this.logger.log(
          `Reconciled ${summary.checked} payment(s): paid=${summary.recoveredPaid} failed=${summary.markedFailed} expired=${summary.markedExpired} errors=${summary.errors}`,
        );
      }

      return summary;
    } finally {
      this.running = false;
    }
  }

  /**
   * Repairs failed/stalled webhook logs and detects + repairs any paid charge
   * (guest Payment or online Transaction) missing matching orders, inventory
   * movements/hold conversions, or seller escrow ledger entries.
   * Always alerts Sentry + AuditLog + SUPPORT_EMAIL on drift.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async repairIncompleteSettlementsAndAlert(): Promise<SettlementIntegritySummary> {
    if (this.integrityRunning) {
      return {
        webhooksRetried: 0,
        webhooksRecovered: 0,
        webhooksExhausted: 0,
        incompleteGuestPaymentsDetected: 0,
        incompleteGuestPaymentsRepaired: 0,
        incompleteTransactionsDetected: 0,
        incompleteTransactionsRepaired: 0,
        alertsSent: 0,
        errors: 0,
      };
    }

    this.integrityRunning = true;
    const summary: SettlementIntegritySummary = {
      webhooksRetried: 0,
      webhooksRecovered: 0,
      webhooksExhausted: 0,
      incompleteGuestPaymentsDetected: 0,
      incompleteGuestPaymentsRepaired: 0,
      incompleteTransactionsDetected: 0,
      incompleteTransactionsRepaired: 0,
      alertsSent: 0,
      errors: 0,
    };

    try {
      const staleBefore = new Date(Date.now() - WEBHOOK_STALE_LEASE_MS);

      // 1. Replay FAILED or stale PROCESSING webhook logs
      if (this.prisma.paymentLog?.findMany) {
        const retryableLogs = await this.prisma.paymentLog.findMany({
          where: {
            attempts: { lt: WEBHOOK_MAX_ATTEMPTS },
            OR: [
              { status: { in: ['FAILED', 'RECEIVED'] } },
              { status: 'PROCESSING', locked_at: { lte: staleBefore } },
              { status: 'PROCESSING', locked_at: null },
            ],
          },
          orderBy: { created_at: 'asc' },
          take: RECONCILE_BATCH_SIZE,
        });

        for (const log of retryableLogs) {
          summary.webhooksRetried++;
          try {
            const outcome =
              await this.paymentsService.replayFailedWebhookLog(log);
            if (outcome === 'processed') {
              summary.webhooksRecovered++;
            } else if (outcome === 'failed') {
              summary.errors++;
            }
          } catch (err) {
            summary.errors++;
            this.logger.error(
              `Webhook replay threw for log id=${log.id}: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }

        // Alert on webhook logs that exhausted max retries
        const exhaustedLogs = await this.prisma.paymentLog.findMany({
          where: {
            status: 'FAILED',
            attempts: { gte: WEBHOOK_MAX_ATTEMPTS },
          },
          orderBy: { updated_at: 'desc' },
          take: 20,
        });
        for (const log of exhaustedLogs) {
          summary.webhooksExhausted++;
          const alerted = await this.emitSettlementDriftAlert({
            alertKey: `webhook_exhausted:${log.id}`,
            severity: 'CRITICAL',
            title: `Webhook ${log.event} exhausted ${log.attempts} retries`,
            summary: `Paystack webhook ${log.event} (${log.event_id ?? log.id}) failed ${log.attempts} times and requires manual investigation.`,
            reference: (log.payload as any)?.data?.reference ?? log.event_id,
            missingArtifacts: [
              `Webhook event ${log.event} (${log.event_id ?? log.id}) stuck in FAILED after ${log.attempts} attempts`,
            ],
            repairOutcome: 'EXHAUSTED_RETRIES',
            errorDetail: log.last_error,
          });
          if (alerted) summary.alertsSent++;
        }
      }

      // 2. Detect & repair paid Guest Payments missing orders, converted holds, or ledger credits
      if (this.prisma.payment?.findMany) {
        const incompleteGuestPayments = await this.prisma.payment.findMany({
          where: {
            state: 'paid',
            OR: [
              { orders: { none: {} } },
              {
                orders: {
                  some: {
                    OR: [
                      {
                        status: {
                          in: ['AWAITING_PAYMENT', 'PENDING', 'CANCELLED'],
                        },
                      },
                      { stock_holds: { some: { status: 'HELD' } } },
                      { transaction: { is: null } },
                      {
                        transaction: {
                          is: {
                            status: {
                              notIn: [
                                'SUCCESS',
                                'PARTIALLY_REFUNDED',
                                'REFUNDED',
                              ],
                            },
                          },
                        },
                      },
                      {
                        transaction: {
                          is: {
                            ledger_entries: {
                              none: { source_type: 'ORDER' },
                            },
                          },
                        },
                      },
                    ],
                  },
                },
              },
            ],
          },
          include: {
            orders: {
              include: {
                transaction: {
                  include: {
                    ledger_entries: {
                      where: { source_type: 'ORDER' },
                      select: { id: true, reference: true },
                    },
                  },
                },
                stock_holds: {
                  where: { status: 'HELD' },
                  select: { id: true },
                },
              },
            },
          },
          take: RECONCILE_BATCH_SIZE,
        });

        for (const payment of incompleteGuestPayments) {
          summary.incompleteGuestPaymentsDetected++;
          const missingArtifacts = this.describeGuestPaymentDrift(payment);
          let repairOutcome = 'NOT_REPAIRABLE';
          let errorDetail: string | null = null;

          if (payment.orders.length > 0 && payment.provider_ref) {
            try {
              const res = await this.paymentsService.handleGuestChargeSuccess(
                payment,
                {
                  id: payment.provider_ref,
                  reference: payment.reference,
                  amount: Math.round(Number(payment.amount) * 100),
                  currency: payment.currency || 'GHS',
                },
              );
              if (res.outcome === 'settled' || res.outcome === 'already_paid') {
                summary.incompleteGuestPaymentsRepaired++;
                repairOutcome = `AUTO_REPAIRED (${res.outcome})`;
              } else {
                repairOutcome = `REPAIR_SKIPPED (${res.outcome})`;
              }
            } catch (err) {
              summary.errors++;
              errorDetail = err instanceof Error ? err.message : String(err);
              repairOutcome = 'AUTO_REPAIR_FAILED';
            }
          }

          const alerted = await this.emitSettlementDriftAlert({
            alertKey: `guest_payment_drift:${payment.id}:${missingArtifacts.join('|')}`,
            severity: repairOutcome.startsWith('AUTO_REPAIRED')
              ? 'WARNING'
              : 'CRITICAL',
            title: `Paid guest charge ${payment.reference} had incomplete settlement`,
            summary: `Guest payment ${payment.id} (${payment.reference}) was marked paid without matching complete order, inventory, or ledger records.`,
            reference: payment.reference,
            paymentId: payment.id,
            orderId: payment.orders[0]?.id ?? null,
            amountGhs: Number(payment.amount).toFixed(2),
            missingArtifacts,
            repairOutcome,
            errorDetail,
          });
          if (alerted) summary.alertsSent++;
        }
      }

      // 3. Detect & repair paid online Transactions missing PAID order, converted holds, or ledger credits
      if (this.prisma.transaction?.findMany) {
        const incompleteTransactions = await this.prisma.transaction.findMany({
          where: {
            status: 'SUCCESS',
            provider: 'PAYSTACK',
            custody: CUSTODY_PLATFORM_ESCROW,
            OR: [
              {
                order: {
                  is: {
                    status: {
                      in: ['AWAITING_PAYMENT', 'PENDING', 'CANCELLED'],
                    },
                  },
                },
              },
              {
                order: {
                  is: {
                    stock_holds: { some: { status: 'HELD' } },
                  },
                },
              },
              {
                ledger_entries: {
                  none: { source_type: 'ORDER' },
                },
              },
            ],
          },
          include: {
            order: {
              include: {
                stock_holds: {
                  where: { status: 'HELD' },
                  select: { id: true },
                },
              },
            },
            ledger_entries: {
              where: { source_type: 'ORDER' },
              select: { id: true, reference: true },
            },
          },
          take: RECONCILE_BATCH_SIZE,
        });

        for (const tx of incompleteTransactions) {
          summary.incompleteTransactionsDetected++;
          const missingArtifacts: string[] = [];
          if (!tx.order) {
            missingArtifacts.push(
              `Transaction ${tx.reference} has no matching Order record`,
            );
          } else {
            if (
              ['AWAITING_PAYMENT', 'PENDING', 'CANCELLED'].includes(
                String(tx.order.status).toUpperCase(),
              )
            ) {
              missingArtifacts.push(
                `Order ${tx.order.id} still in status ${tx.order.status} despite SUCCESS transaction`,
              );
            }
            if ((tx.order.stock_holds?.length ?? 0) > 0) {
              missingArtifacts.push(
                `Order ${tx.order.id} has ${tx.order.stock_holds.length} unconverted HELD stock hold(s)`,
              );
            }
          }
          if ((tx.ledger_entries?.length ?? 0) === 0) {
            missingArtifacts.push(
              `Transaction ${tx.reference} is missing LEDGER_ORDER_CREDIT_${tx.reference}`,
            );
          }

          let repairOutcome = 'NOT_REPAIRABLE';
          let errorDetail: string | null = null;
          if (tx.order) {
            try {
              const repaired =
                await this.paymentsService.repairIncompletePaidOrder(
                  tx.order_id,
                );
              if (repaired.repaired) {
                summary.incompleteTransactionsRepaired++;
                repairOutcome = 'AUTO_REPAIRED';
              } else {
                repairOutcome = `REPAIR_SKIPPED (${repaired.reason || 'ineligible'})`;
              }
            } catch (err) {
              summary.errors++;
              errorDetail = err instanceof Error ? err.message : String(err);
              repairOutcome = 'AUTO_REPAIR_FAILED';
            }
          }

          const alerted = await this.emitSettlementDriftAlert({
            alertKey: `tx_drift:${tx.id}:${missingArtifacts.join('|')}`,
            severity:
              repairOutcome === 'AUTO_REPAIRED' ? 'WARNING' : 'CRITICAL',
            title: `Paid charge ${tx.reference} missing ledger, order, or inventory update`,
            summary: `Online escrow transaction ${tx.id} (${tx.reference}) was marked SUCCESS without complete local order/inventory/ledger accounting.`,
            reference: tx.reference,
            transactionId: tx.id,
            orderId: tx.order_id,
            amountGhs: Number(tx.amount).toFixed(2),
            missingArtifacts,
            repairOutcome,
            errorDetail,
          });
          if (alerted) summary.alertsSent++;
        }
      }

      if (
        summary.webhooksRetried > 0 ||
        summary.incompleteGuestPaymentsDetected > 0 ||
        summary.incompleteTransactionsDetected > 0 ||
        summary.webhooksExhausted > 0
      ) {
        this.logger.warn(
          `Settlement integrity sweep: ${JSON.stringify(summary)}`,
        );
      }

      return summary;
    } finally {
      this.integrityRunning = false;
    }
  }

  private describeGuestPaymentDrift(payment: {
    id: string;
    reference: string;
    orders: Array<{
      id: string;
      status: string;
      stock_holds?: Array<{ id: string }>;
      transaction: {
        id: string;
        reference: string;
        status: string;
        ledger_entries?: Array<{ id: string }>;
      } | null;
    }>;
  }): string[] {
    const missing: string[] = [];
    if (!payment.orders || payment.orders.length === 0) {
      missing.push(`Paid guest payment ${payment.id} has zero linked orders`);
      return missing;
    }
    for (const ord of payment.orders) {
      if (
        ['AWAITING_PAYMENT', 'PENDING', 'CANCELLED'].includes(
          String(ord.status).toUpperCase(),
        )
      ) {
        missing.push(`Order ${ord.id} still in status ${ord.status}`);
      }
      if ((ord.stock_holds?.length ?? 0) > 0) {
        missing.push(
          `Order ${ord.id} has ${ord.stock_holds!.length} unconverted HELD stock hold(s)`,
        );
      }
      if (!ord.transaction) {
        missing.push(`Order ${ord.id} has no Transaction row`);
      } else {
        if (
          !['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(
            String(ord.transaction.status).toUpperCase(),
          )
        ) {
          missing.push(
            `Transaction ${ord.transaction.reference} still in status ${ord.transaction.status}`,
          );
        }
        if ((ord.transaction.ledger_entries?.length ?? 0) === 0) {
          missing.push(
            `Transaction ${ord.transaction.reference} missing LEDGER_ORDER_CREDIT entry`,
          );
        }
      }
    }
    return missing;
  }

  private async emitSettlementDriftAlert(params: {
    alertKey: string;
    severity: 'CRITICAL' | 'WARNING';
    title: string;
    summary: string;
    reference?: string | null;
    paymentId?: string | null;
    transactionId?: string | null;
    orderId?: string | null;
    amountGhs?: number | string | null;
    missingArtifacts: string[];
    repairOutcome: string;
    errorDetail?: string | null;
  }): Promise<boolean> {
    const now = Date.now();
    const lastSent = this.recentAlerts.get(params.alertKey);
    if (lastSent != null && now - lastSent < ALERT_COOLDOWN_MS) {
      return false;
    }
    this.recentAlerts.set(params.alertKey, now);

    this.logger.error(
      `[SETTLEMENT_DRIFT:${params.severity}] ${params.title} | ref=${params.reference ?? 'n/a'} | outcome=${params.repairOutcome} | missing=${params.missingArtifacts.join('; ')}`,
    );

    Sentry.captureMessage(`Settlement drift: ${params.title}`, {
      level: params.severity === 'CRITICAL' ? 'error' : 'warning',
      tags: {
        component: 'payment-reconciliation',
        severity: params.severity,
        repairOutcome: params.repairOutcome,
      },
      extra: {
        reference: params.reference,
        paymentId: params.paymentId,
        transactionId: params.transactionId,
        orderId: params.orderId,
        amountGhs: params.amountGhs,
        missingArtifacts: params.missingArtifacts,
        errorDetail: params.errorDetail,
      },
    });

    await this.auditLogs
      ?.record({
        actorRole: 'ADMIN',
        action: 'payment.settlement_drift_detected',
        entityType: params.paymentId
          ? 'payment'
          : params.transactionId
            ? 'transaction'
            : 'payment_log',
        entityId:
          params.paymentId ?? params.transactionId ?? params.orderId ?? null,
        metadata: {
          severity: params.severity,
          title: params.title,
          reference: params.reference,
          amountGhs: params.amountGhs,
          missingArtifacts: params.missingArtifacts,
          repairOutcome: params.repairOutcome,
          errorDetail: params.errorDetail,
        },
      })
      .catch(() => {});

    // Always notify SUPPORT_EMAIL (mandatory admin alert)
    await this.emailService
      ?.sendSettlementDriftAlertEmail({
        severity: params.severity,
        title: params.title,
        summary: params.summary,
        reference: params.reference,
        paymentId: params.paymentId,
        transactionId: params.transactionId,
        orderId: params.orderId,
        amountGhs: params.amountGhs,
        missingArtifacts: params.missingArtifacts,
        repairOutcome: params.repairOutcome,
        errorDetail: params.errorDetail,
      })
      .catch((err) => {
        this.logger.error(
          `Failed to send settlement drift alert email to SUPPORT_EMAIL: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      });

    return true;
  }

  private async reconcileSinglePayment(payment: {
    id: string;
    reference: string;
    amount: unknown;
    currency: string;
    state: string;
    contact_phone_e164: string;
    wallet_phone_e164: string;
    provider_ref: string | null;
    orders: Array<{
      id: string;
      status: string;
      total_amount: unknown;
      transaction: { id: string; reference: string; status: string } | null;
    }>;
  }): Promise<'paid' | 'failed' | 'expired' | 'unchanged'> {
    let verifyBody: PaystackVerifyResponse | null = null;
    let notFoundAtProvider = false;

    try {
      const res = await firstValueFrom(
        this.httpService.get<PaystackVerifyResponse>(
          `/transaction/verify/${encodeURIComponent(payment.reference)}`,
          { timeout: 15_000 },
        ),
      );
      verifyBody = res?.data ?? null;
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response
        ?.status;
      if (status === 404 || status === 400) {
        notFoundAtProvider = true;
      } else {
        throw err;
      }
    }

    const providerStatus = (verifyBody?.data?.status || '').toLowerCase();

    if (verifyBody?.status === true && providerStatus === 'success') {
      const result = await this.paymentsService.handleGuestChargeSuccess(
        payment as Parameters<PaymentsService['handleGuestChargeSuccess']>[0],
        {
          id: verifyBody.data?.id,
          reference: verifyBody.data?.reference || payment.reference,
          amount: verifyBody.data?.amount,
          currency: verifyBody.data?.currency,
        },
      );
      if (result.outcome === 'settled' || result.outcome === 'already_paid') {
        this.logger.log(
          `[cid=${payment.id}] Recovered lost webhook via Paystack verify ref=${payment.reference}`,
        );
        return 'paid';
      }
      return 'unchanged';
    }

    if (providerStatus === 'failed' || providerStatus === 'reversed') {
      await this.paymentsService.handleGuestChargeFailure(
        payment,
        verifyBody?.data?.gateway_response || verifyBody?.message || 'failed',
        'failed',
      );
      return 'failed';
    }

    if (
      notFoundAtProvider ||
      providerStatus === 'abandoned' ||
      providerStatus === 'pending' ||
      providerStatus === 'ongoing' ||
      providerStatus === 'pay_offline' ||
      providerStatus === 'send_otp' ||
      !providerStatus
    ) {
      await this.paymentsService.handleGuestChargeFailure(
        payment,
        'Mobile Money approval timed out',
        'expired',
      );
      return 'expired';
    }

    return 'unchanged';
  }
}
