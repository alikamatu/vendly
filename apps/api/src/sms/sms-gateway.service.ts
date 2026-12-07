import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { maskGhPhone } from '../common/gh-phone';
import {
  SmsAdapterResult,
  SmsDispatchRequest,
  SmsProviderAdapter,
} from './sms-provider.interface';

export const SMS_PRIMARY_ADAPTER = 'SMS_PRIMARY_ADAPTER';
export const SMS_FALLBACK_ADAPTER = 'SMS_FALLBACK_ADAPTER';
export const SMS_RETRY_OPTIONS = 'SMS_RETRY_OPTIONS';

export interface SmsRetryOptions {
  maxAttempts: number;
  baseDelayMs: number;
}

export interface SmsGatewayResult {
  sent: boolean;
  provider: string;
  providerMessageId?: string;
  attempts: number;
  usedFallback: boolean;
  errorCode?: string;
}

const DEFAULT_RETRY_OPTIONS: SmsRetryOptions = {
  maxAttempts: 3,
  baseDelayMs: 250,
};

@Injectable()
export class SmsGatewayService {
  private readonly logger = new Logger(SmsGatewayService.name);
  private readonly retryOpts: SmsRetryOptions;

  constructor(
    @Inject(SMS_PRIMARY_ADAPTER)
    private readonly primary: SmsProviderAdapter,
    @Optional()
    @Inject(SMS_FALLBACK_ADAPTER)
    private readonly fallback: SmsProviderAdapter | null,
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(SMS_RETRY_OPTIONS)
    retryOptions?: SmsRetryOptions,
  ) {
    this.retryOpts = retryOptions ?? DEFAULT_RETRY_OPTIONS;
  }

  async send(request: SmsDispatchRequest): Promise<SmsGatewayResult> {
    const masked = maskGhPhone(request.toE164);
    const cid = request.correlationId || 'none';

    const primaryOutcome = await this.sendWithRetry(this.primary, request);
    if (primaryOutcome.result.sent) {
      await this.recordDeliveryLog({
        provider: this.primary.name,
        recipientMasked: masked,
        correlationId: request.correlationId,
        status: 'SENT',
        providerMessageId: primaryOutcome.result.providerMessageId,
        attempts: primaryOutcome.attempts,
      });
      this.logger.log(
        `[cid=${cid}] SMS delivered via ${this.primary.name} to=${masked} attempts=${primaryOutcome.attempts}`,
      );
      return {
        sent: true,
        provider: this.primary.name,
        providerMessageId: primaryOutcome.result.providerMessageId,
        attempts: primaryOutcome.attempts,
        usedFallback: false,
      };
    }

    await this.recordDeliveryLog({
      provider: this.primary.name,
      recipientMasked: masked,
      correlationId: request.correlationId,
      status: 'FAILED',
      errorCode: primaryOutcome.result.errorCode || 'DELIVERY_FAILED',
      attempts: primaryOutcome.attempts,
    });

    if (this.fallback && this.fallback.isConfigured()) {
      this.logger.warn(
        `[cid=${cid}] Primary SMS (${this.primary.name}) failed (${primaryOutcome.result.errorCode}); failing over to ${this.fallback.name} for ${masked}`,
      );
      const fallbackOutcome = await this.sendWithRetry(this.fallback, request);
      await this.recordDeliveryLog({
        provider: this.fallback.name,
        recipientMasked: masked,
        correlationId: request.correlationId,
        status: fallbackOutcome.result.sent ? 'SENT' : 'FAILED',
        providerMessageId: fallbackOutcome.result.providerMessageId,
        errorCode: fallbackOutcome.result.sent
          ? undefined
          : fallbackOutcome.result.errorCode || 'DELIVERY_FAILED',
        attempts: fallbackOutcome.attempts,
      });

      if (fallbackOutcome.result.sent) {
        return {
          sent: true,
          provider: this.fallback.name,
          providerMessageId: fallbackOutcome.result.providerMessageId,
          attempts: primaryOutcome.attempts + fallbackOutcome.attempts,
          usedFallback: true,
        };
      }

      return {
        sent: false,
        provider: this.fallback.name,
        attempts: primaryOutcome.attempts + fallbackOutcome.attempts,
        usedFallback: true,
        errorCode: fallbackOutcome.result.errorCode || 'SMS_DELIVERY_FAILED',
      };
    }

    return {
      sent: false,
      provider: this.primary.name,
      attempts: primaryOutcome.attempts,
      usedFallback: false,
      errorCode: primaryOutcome.result.errorCode || 'SMS_DELIVERY_FAILED',
    };
  }

  private async sendWithRetry(
    adapter: SmsProviderAdapter,
    request: SmsDispatchRequest,
  ): Promise<{ result: SmsAdapterResult; attempts: number }> {
    const maxAttempts = Math.max(1, this.retryOpts.maxAttempts);
    let lastResult: SmsAdapterResult = {
      sent: false,
      provider: adapter.name,
      errorCode: 'PROVIDER_NOT_CONFIGURED',
      retryable: false,
    };

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      lastResult = await adapter.send(request);
      if (lastResult.sent || !lastResult.retryable || attempt === maxAttempts) {
        return { result: lastResult, attempts: attempt };
      }
      const delayMs = this.retryOpts.baseDelayMs * Math.pow(2, attempt - 1);
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    return { result: lastResult, attempts: maxAttempts };
  }

  private async recordDeliveryLog(entry: {
    provider: string;
    recipientMasked: string;
    correlationId?: string;
    status: 'SENT' | 'FAILED';
    providerMessageId?: string;
    errorCode?: string;
    attempts: number;
  }): Promise<void> {
    if (!this.prisma?.smsDeliveryLog) return;
    await this.prisma.smsDeliveryLog
      .create({
        data: {
          provider: entry.provider,
          recipient_masked: entry.recipientMasked,
          correlation_id: entry.correlationId ?? null,
          status: entry.status,
          provider_message_id: entry.providerMessageId ?? null,
          error_code: entry.errorCode ?? null,
          attempts: entry.attempts,
        },
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `Failed to persist SMS delivery log: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }
}
