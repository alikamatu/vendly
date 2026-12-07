import { Injectable } from '@nestjs/common';
import { SmsClient } from '../auth/arkesel.client';
import {
  SmsAdapterResult,
  SmsDispatchRequest,
  SmsProviderAdapter,
} from './sms-provider.interface';

@Injectable()
export class ArkeselSmsAdapter implements SmsProviderAdapter {
  readonly name = 'arkesel';

  constructor(private readonly client: SmsClient) {}

  isConfigured(): boolean {
    return this.client.isConfigured();
  }

  async send(request: SmsDispatchRequest): Promise<SmsAdapterResult> {
    if (!this.isConfigured()) {
      return {
        sent: false,
        provider: this.name,
        errorCode: 'PROVIDER_NOT_CONFIGURED',
        retryable: false,
      };
    }

    const res = await this.client.sendSms(
      request.toE164,
      request.body,
      request.senderOverride,
    );

    if (res.sent) {
      return {
        sent: true,
        provider: this.name,
        providerMessageId: res.id,
      };
    }

    const raw = (res.error || '').toLowerCase();
    const retryable =
      raw.includes('network') ||
      raw.includes('timeout') ||
      raw.includes('500') ||
      raw.includes('502') ||
      raw.includes('503') ||
      raw.includes('504') ||
      raw.includes('429');

    return {
      sent: false,
      provider: this.name,
      errorCode: retryable ? 'PROVIDER_TRANSIENT_ERROR' : 'PROVIDER_REJECTED',
      retryable,
    };
  }
}
