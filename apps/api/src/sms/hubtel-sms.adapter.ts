import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { maskGhPhone } from '../common/gh-phone';
import {
  SmsAdapterResult,
  SmsDispatchRequest,
  SmsProviderAdapter,
} from './sms-provider.interface';

const HUBTEL_SMS_URL = 'https://smsc.hubtel.com/v1/messages/send';

/**
 * Fallback Ghana SMS adapter using Hubtel SMS REST API.
 * Env:
 *   HUBTEL_CLIENT_ID
 *   HUBTEL_CLIENT_SECRET
 *   HUBTEL_SENDER_ID (default "Verndly")
 */
@Injectable()
export class HubtelSmsAdapter implements SmsProviderAdapter {
  readonly name = 'hubtel';
  private readonly logger = new Logger(HubtelSmsAdapter.name);

  constructor(private readonly config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(
      this.config.get<string>('HUBTEL_CLIENT_ID') &&
      this.config.get<string>('HUBTEL_CLIENT_SECRET'),
    );
  }

  async send(request: SmsDispatchRequest): Promise<SmsAdapterResult> {
    const clientId = this.config.get<string>('HUBTEL_CLIENT_ID');
    const clientSecret = this.config.get<string>('HUBTEL_CLIENT_SECRET');
    if (!clientId || !clientSecret) {
      return {
        sent: false,
        provider: this.name,
        errorCode: 'PROVIDER_NOT_CONFIGURED',
        retryable: false,
      };
    }

    const sender = (
      request.senderOverride ||
      this.config.get<string>('HUBTEL_SENDER_ID') ||
      'Verndly'
    ).slice(0, 11);
    const toDigits = request.toE164.replace(/^\+/, '');
    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

    try {
      const res = await fetch(HUBTEL_SMS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          From: sender,
          To: toDigits,
          Content: request.body,
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        MessageId?: string;
        messageId?: string;
        Status?: number;
      };

      if (!res.ok) {
        const retryable = res.status >= 500 || res.status === 429;
        this.logger.warn(
          `[cid=${request.correlationId || 'none'}] Hubtel SMS failed (${res.status}) to=${maskGhPhone(request.toE164)}`,
        );
        return {
          sent: false,
          provider: this.name,
          errorCode: retryable
            ? 'PROVIDER_TRANSIENT_ERROR'
            : 'PROVIDER_REJECTED',
          retryable,
        };
      }

      return {
        sent: true,
        provider: this.name,
        providerMessageId: json.MessageId || json.messageId,
      };
    } catch (err: unknown) {
      this.logger.warn(
        `[cid=${request.correlationId || 'none'}] Hubtel network error to=${maskGhPhone(request.toE164)}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return {
        sent: false,
        provider: this.name,
        errorCode: 'PROVIDER_NETWORK_ERROR',
        retryable: true,
      };
    }
  }
}
