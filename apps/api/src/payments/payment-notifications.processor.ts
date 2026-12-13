import { Logger } from '@nestjs/common';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import {
  PAYMENT_NOTIFICATIONS_QUEUE,
  type PaymentNotificationJobData,
} from './bullmq-redis.config';
import { PaymentNotificationsQueueService } from './payment-notifications-queue.service';

@Processor(PAYMENT_NOTIFICATIONS_QUEUE, {
  concurrency: 5,
})
export class PaymentNotificationsProcessor extends WorkerHost {
  private readonly logger = new Logger(PaymentNotificationsProcessor.name);

  constructor(
    private readonly notificationsQueueService: PaymentNotificationsQueueService,
  ) {
    super();
  }

  async process(job: Job<PaymentNotificationJobData>): Promise<void> {
    this.logger.debug(
      `Processing BullMQ job ${job.id} (${job.data.jobType}) attempt=${job.attemptsMade + 1}`,
    );
    await this.notificationsQueueService.executeJob(job.data);
  }

  @OnWorkerEvent('failed')
  async onFailed(
    job: Job<PaymentNotificationJobData> | undefined,
    error: Error,
  ): Promise<void> {
    if (!job) return;
    const maxAttempts = job.opts.attempts ?? 1;
    if (job.attemptsMade >= maxAttempts) {
      await this.notificationsQueueService.handleDeadLetter(
        job.data,
        error?.message || 'Unknown worker failure',
        job.attemptsMade,
      );
    } else {
      this.logger.warn(
        `BullMQ job ${job.id} (${job.data.jobType}) failed attempt ${job.attemptsMade}/${maxAttempts}: ${error?.message}`,
      );
    }
  }
}
