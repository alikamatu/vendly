import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Cron, CronExpression } from '@nestjs/schedule';
import * as Sentry from '@sentry/nestjs';
import type { Queue } from 'bullmq';
import { PaymentsRepository } from './payments.repository';
import { EmailService } from '../email/email.service';
import { AuditLogService } from '../audit/audit-log.service';
import {
  PAYMENT_NOTIFICATIONS_QUEUE,
  type PaymentNotificationJobData,
  type PaymentNotificationJobType,
  type PaymentNotificationOutboxDescriptor,
} from './bullmq-redis.config';

export type NotificationJobExecutor = (
  jobType: PaymentNotificationJobType,
  payload: Record<string, any>,
) => Promise<void>;

export const MAX_NOTIFICATION_ATTEMPTS = 5;

@Injectable()
export class PaymentNotificationsQueueService {
  private readonly logger = new Logger(PaymentNotificationsQueueService.name);
  private executor: NotificationJobExecutor | null = null;
  private relaying = false;

  constructor(
    private readonly paymentsRepository: PaymentsRepository,
    @Optional() private readonly emailService?: EmailService,
    @Optional() private readonly auditLogs?: AuditLogService,
    @Optional()
    @InjectQueue(PAYMENT_NOTIFICATIONS_QUEUE)
    private readonly bullQueue?: Queue<PaymentNotificationJobData>,
  ) {
    if (this.bullQueue) {
      this.logger.log(
        `BullMQ durable queue "${PAYMENT_NOTIFICATIONS_QUEUE}" connected via Redis`,
      );
    } else {
      this.logger.warn(
        `REDIS_URL not configured — "${PAYMENT_NOTIFICATIONS_QUEUE}" falling back to in-process outbox delivery`,
      );
    }
  }

  registerExecutor(executor: NotificationJobExecutor): void {
    this.executor = executor;
  }

  isBullMqEnabled(): boolean {
    return Boolean(this.bullQueue);
  }

  /**
   * Dispatches committed outbox rows into BullMQ (Redis).
   * If Redis is temporarily unavailable, rows remain PENDING in PostgreSQL and
   * are picked up by `relayPendingOutboxJobs()` on the next minute sweep.
   */
  async dispatchOutboxJobs(
    jobs: PaymentNotificationOutboxDescriptor[],
  ): Promise<{ enqueued: number; executedInline: number; deferred: number }> {
    let enqueued = 0;
    let executedInline = 0;
    let deferred = 0;

    for (const job of jobs) {
      const data: PaymentNotificationJobData = {
        outboxId: job.id,
        jobType: job.job_type,
        dedupeKey: job.dedupe_key,
        payload: job.payload ?? {},
      };

      if (this.bullQueue) {
        try {
          await this.bullQueue.add(job.job_type, data, {
            jobId: job.dedupe_key,
            attempts: MAX_NOTIFICATION_ATTEMPTS,
            backoff: {
              type: 'exponential',
              delay: 5_000,
            },
            removeOnComplete: 500,
            removeOnFail: 1_000,
          });
          if (job.id) {
            await this.paymentsRepository
              .markOutboxJobEnqueued(job.id)
              .catch(() => {});
          }
          enqueued++;
        } catch (err) {
          deferred++;
          this.logger.warn(
            `Failed to enqueue BullMQ job ${job.dedupe_key}; keeping PENDING in outbox for relay: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        }
        continue;
      }

      // No Redis configured (e.g. unit tests or local dev without Redis)
      try {
        await this.executeJob(data);
        executedInline++;
      } catch (err) {
        deferred++;
        this.logger.error(
          `Inline notification job ${job.dedupe_key} failed: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    return { enqueued, executedInline, deferred };
  }

  /**
   * Periodic outbox-to-BullMQ relay so jobs committed in PostgreSQL right
   * before a process crash or transient Redis disconnect are still pushed into
   * BullMQ and delivered.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async relayPendingOutboxJobs(): Promise<{
    scanned: number;
    enqueued: number;
    executedInline: number;
    deferred: number;
  }> {
    if (this.relaying) {
      return { scanned: 0, enqueued: 0, executedInline: 0, deferred: 0 };
    }
    this.relaying = true;
    try {
      const pending = await this.paymentsRepository.findPendingOutboxJobs(50);
      if (pending.length === 0) {
        return { scanned: 0, enqueued: 0, executedInline: 0, deferred: 0 };
      }

      const descriptors: PaymentNotificationOutboxDescriptor[] = pending.map(
        (row: any) => ({
          id: row.id,
          job_type: row.job_type as PaymentNotificationJobType,
          dedupe_key: row.dedupe_key,
          payload: (row.payload ?? {}) as Record<string, any>,
        }),
      );
      const res = await this.dispatchOutboxJobs(descriptors);
      return { scanned: pending.length, ...res };
    } finally {
      this.relaying = false;
    }
  }

  /**
   * Executed by `PaymentNotificationsProcessor` (BullMQ worker) or inline
   * fallback when Redis is absent. Rethrows errors so BullMQ retries with backoff.
   */
  async executeJob(data: PaymentNotificationJobData): Promise<void> {
    if (!this.executor) {
      throw new Error('Notification executor not registered yet');
    }

    try {
      await this.executor(data.jobType, data.payload ?? {});
      if (data.outboxId) {
        await this.paymentsRepository
          .markOutboxJobCompleted(data.outboxId)
          .catch(() => {});
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (data.outboxId) {
        await this.paymentsRepository
          .markOutboxJobAttemptFailed(data.outboxId, msg, false)
          .catch(() => {});
      }
      throw err;
    }
  }

  async handleDeadLetter(
    data: PaymentNotificationJobData,
    errorMessage: string,
    attemptsMade: number,
  ): Promise<void> {
    if (data.outboxId) {
      await this.paymentsRepository
        .markOutboxJobAttemptFailed(data.outboxId, errorMessage, true)
        .catch(() => {});
    }

    this.logger.error(
      `Notification job dead-lettered after ${attemptsMade} attempts: type=${data.jobType} key=${data.dedupeKey} error=${errorMessage}`,
    );

    Sentry.captureMessage(
      `Payment notification job dead-lettered (${data.jobType})`,
      {
        level: 'error',
        tags: {
          component: 'payment-notifications-queue',
          jobType: data.jobType,
        },
        extra: {
          dedupeKey: data.dedupeKey,
          outboxId: data.outboxId,
          attemptsMade,
          errorMessage,
          payload: data.payload,
        },
      },
    );

    this.auditLogs
      ?.record({
        actorRole: 'ADMIN',
        action: 'payment.notification_dead_letter',
        entityType: 'payment_notification_outbox',
        entityId: data.outboxId ?? data.dedupeKey,
        metadata: {
          jobType: data.jobType,
          dedupeKey: data.dedupeKey,
          attemptsMade,
          errorMessage,
          payload: data.payload,
        },
      })
      .catch(() => {});

    this.emailService
      ?.sendSettlementDriftAlertEmail({
        severity: 'WARNING',
        title: `Notification delivery dead-lettered (${data.jobType})`,
        summary: `A post-settlement notification job failed ${attemptsMade} time(s) in BullMQ and was moved to DEAD_LETTER.`,
        reference: data.payload?.reference ?? data.dedupeKey,
        paymentId: data.payload?.paymentId ?? null,
        orderId: data.payload?.orderId ?? null,
        missingArtifacts: [
          `Notification job ${data.jobType} (${data.dedupeKey}) exhausted ${attemptsMade} attempts`,
        ],
        repairOutcome: 'DEAD_LETTER (manual follow-up required)',
        errorDetail: errorMessage,
      })
      .catch(() => {});
  }
}
