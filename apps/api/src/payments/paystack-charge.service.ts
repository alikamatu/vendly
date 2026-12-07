import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import {
  GhMobileNetwork,
  maskGhPhone,
  normalizeGhPhone,
} from '../common/gh-phone';
import { PaymentState } from './payment-state-machine.service';
import {
  MappedPaymentError,
  getSafePaymentError,
  mapPaystackErrorMessage,
} from './paystack-error-mapper';

export const GUEST_EMAIL_DOMAIN = 'guest.verndly.com';

export function buildGuestPlaceholderEmail(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, '') || '000000000';
  return `${digits}@${GUEST_EMAIL_DOMAIN}`;
}

export function isGuestPlaceholderEmail(
  email: string | null | undefined,
): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith(`@${GUEST_EMAIL_DOMAIN}`);
}

export interface ChargeMobileMoneyInput {
  correlationId: string;
  amountGhs: number;
  reference: string;
  walletPhone: string;
  network: GhMobileNetwork;
  email?: string | null;
  metadata?: Record<string, unknown>;
}

export type ChargeMobileMoneyOutcome =
  | {
      ok: true;
      nextState: Extract<PaymentState, 'awaiting_approval' | 'awaiting_otp'>;
      providerStatus: string;
      providerRef: string | null;
      displayText: string;
      /**
       * True if Paystack returned an immediate "success" status on /charge.
       * Per Principle 2, we NEVER mark paid from /charge directly; caller may
       * trigger a server-side GET /transaction/verify/:reference check.
       */
      shouldVerifyImmediately?: boolean;
    }
  | {
      ok: false;
      nextState: 'failed' | null;
      retryable: boolean;
      error: MappedPaymentError;
      providerRef: string | null;
    };

export type SubmitOtpOutcome =
  | {
      ok: true;
      nextState: Extract<PaymentState, 'awaiting_approval'>;
      providerStatus: string;
      displayText: string;
      shouldVerifyImmediately?: boolean;
    }
  | {
      ok: false;
      retryable: boolean;
      error: MappedPaymentError;
    };

interface PaystackApiResponse {
  status?: boolean;
  message?: string;
  data?: {
    id?: string | number;
    reference?: string;
    status?: string;
    display_text?: string;
    gateway_response?: string;
    message?: string;
  };
}

interface AxiosLikeError {
  code?: string;
  message?: string;
  response?: {
    status?: number;
    data?: PaystackApiResponse;
  };
}

const DEFAULT_APPROVAL_DISPLAY_TEXT: Record<GhMobileNetwork, string> = {
  mtn: 'Check your phone to approve the MTN MoMo prompt. If you do not see it, dial *170#, select My Wallet (6), then My Approvals (3).',
  vod: 'Check your phone to approve the Telecel Cash prompt, or dial *110# to generate a payment voucher.',
  atl: 'Check your phone to approve the AirtelTigo Money prompt, or check My Approvals on *110#.',
};

const DEFAULT_OTP_DISPLAY_TEXT: Record<GhMobileNetwork, string> = {
  mtn: 'Enter the verification code sent to your phone to continue.',
  vod: 'Dial *110# (option 4 → Generate Voucher) on your Telecel line and enter the voucher code below.',
  atl: 'Enter the AirtelTigo confirmation code sent to your phone.',
};

const CHARGE_TIMEOUT_MS = 20_000;

@Injectable()
export class PaystackChargeService {
  private readonly logger = new Logger(PaystackChargeService.name);

  constructor(private readonly httpService: HttpService) {}

  resolveChargeEmail(
    email: string | null | undefined,
    phoneE164: string,
  ): string {
    const trimmed = (email || '').trim().toLowerCase();
    if (trimmed && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      return trimmed;
    }
    return buildGuestPlaceholderEmail(phoneE164);
  }

  async chargeMobileMoney(
    input: ChargeMobileMoneyInput,
  ): Promise<ChargeMobileMoneyOutcome> {
    const parsed = normalizeGhPhone(input.walletPhone);
    if (!parsed.ok) {
      return {
        ok: false,
        nextState: 'failed',
        retryable: true,
        providerRef: null,
        error: {
          code: 'WALLET_NOT_REGISTERED',
          message: parsed.error.message,
          retryable: true,
        },
      };
    }

    const amountPesewas = Math.round(input.amountGhs * 100);
    const email = this.resolveChargeEmail(input.email, parsed.e164);
    const maskedPhone = maskGhPhone(parsed.e164);

    const payload = {
      amount: amountPesewas,
      currency: 'GHS',
      reference: input.reference,
      email,
      mobile_money: {
        phone: parsed.local,
        provider: input.network,
      },
      ...(input.metadata ? { metadata: input.metadata } : {}),
    };

    this.logger.log(
      `[cid=${input.correlationId}] Initiating Paystack MoMo charge ref=${input.reference} network=${input.network} phone=${maskedPhone} amountPesewas=${amountPesewas}`,
    );

    try {
      const response = await firstValueFrom(
        this.httpService.post<PaystackApiResponse>('/charge', payload, {
          timeout: CHARGE_TIMEOUT_MS,
        }),
      );
      return this.interpretChargeResponse(
        response?.data,
        input.network,
        input.correlationId,
        input.reference,
      );
    } catch (err: unknown) {
      return this.interpretChargeError(
        err,
        input.correlationId,
        input.reference,
      );
    }
  }

  async submitOtp(params: {
    correlationId: string;
    reference: string;
    otp: string;
    network: GhMobileNetwork;
  }): Promise<SubmitOtpOutcome> {
    this.logger.log(
      `[cid=${params.correlationId}] Submitting Paystack charge OTP ref=${params.reference}`,
    );

    try {
      const response = await firstValueFrom(
        this.httpService.post<PaystackApiResponse>(
          '/charge/submit_otp',
          {
            otp: params.otp.trim(),
            reference: params.reference,
          },
          { timeout: CHARGE_TIMEOUT_MS },
        ),
      );
      const body = response?.data;
      const status = (body?.data?.status || '').toLowerCase();

      if (!body?.status) {
        const mapped = mapPaystackErrorMessage(
          body?.data?.gateway_response || body?.data?.message || body?.message,
        );
        const error =
          mapped.code === 'UNKNOWN_PAYMENT_ERROR'
            ? getSafePaymentError('INVALID_OTP')
            : mapped;
        return { ok: false, retryable: true, error };
      }

      if (
        status === 'pay_offline' ||
        status === 'pending' ||
        status === 'ongoing' ||
        status === 'success'
      ) {
        return {
          ok: true,
          nextState: 'awaiting_approval',
          providerStatus: status,
          displayText:
            body.data?.display_text ||
            DEFAULT_APPROVAL_DISPLAY_TEXT[params.network],
          ...(status === 'success' ? { shouldVerifyImmediately: true } : {}),
        };
      }

      if (status === 'failed') {
        const mapped = mapPaystackErrorMessage(
          body.data?.gateway_response || body.data?.message || body.message,
        );
        return {
          ok: false,
          retryable: true,
          error:
            mapped.code === 'UNKNOWN_PAYMENT_ERROR'
              ? getSafePaymentError('INVALID_OTP')
              : mapped,
        };
      }

      return {
        ok: true,
        nextState: 'awaiting_approval',
        providerStatus: status || 'pending',
        displayText:
          body.data?.display_text ||
          DEFAULT_APPROVAL_DISPLAY_TEXT[params.network],
      };
    } catch (err: unknown) {
      const e = err as AxiosLikeError;
      if (this.isTimeoutOrTransient(e)) {
        this.logger.warn(
          `[cid=${params.correlationId}] Paystack submit_otp timeout ref=${params.reference}`,
        );
        return {
          ok: false,
          retryable: true,
          error: getSafePaymentError('PROVIDER_TIMEOUT'),
        };
      }
      const rawMsg =
        e?.response?.data?.data?.gateway_response ||
        e?.response?.data?.message ||
        e?.message;
      const mapped = mapPaystackErrorMessage(rawMsg);
      return {
        ok: false,
        retryable: true,
        error:
          mapped.code === 'UNKNOWN_PAYMENT_ERROR'
            ? getSafePaymentError('INVALID_OTP')
            : mapped,
      };
    }
  }

  private interpretChargeResponse(
    body: PaystackApiResponse | undefined,
    network: GhMobileNetwork,
    correlationId: string,
    reference: string,
  ): ChargeMobileMoneyOutcome {
    const data = body?.data;
    const providerRef =
      data?.id != null ? String(data.id) : data?.reference || null;
    const status = (data?.status || '').toLowerCase();

    if (!body?.status) {
      const mapped = mapPaystackErrorMessage(
        data?.gateway_response || data?.message || body?.message,
      );
      this.logger.warn(
        `[cid=${correlationId}] Paystack charge rejected ref=${reference} code=${mapped.code}`,
      );
      return {
        ok: false,
        nextState: 'failed',
        retryable: mapped.retryable,
        providerRef,
        error: mapped,
      };
    }

    if (status === 'send_otp') {
      return {
        ok: true,
        nextState: 'awaiting_otp',
        providerStatus: 'send_otp',
        providerRef,
        displayText: data?.display_text || DEFAULT_OTP_DISPLAY_TEXT[network],
      };
    }

    if (
      status === 'pay_offline' ||
      status === 'pending' ||
      status === 'ongoing'
    ) {
      return {
        ok: true,
        nextState: 'awaiting_approval',
        providerStatus: status,
        providerRef,
        displayText:
          data?.display_text || DEFAULT_APPROVAL_DISPLAY_TEXT[network],
      };
    }

    if (status === 'success') {
      // Never mark paid from /charge directly; transition to awaiting_approval
      // and signal caller to verify via GET /transaction/verify/:reference.
      return {
        ok: true,
        nextState: 'awaiting_approval',
        providerStatus: 'success',
        providerRef,
        displayText:
          data?.display_text || 'Confirming your Mobile Money payment now...',
        shouldVerifyImmediately: true,
      };
    }

    const mapped = mapPaystackErrorMessage(
      data?.gateway_response || data?.message || body?.message,
    );
    this.logger.warn(
      `[cid=${correlationId}] Paystack charge unexpected status=${status} ref=${reference} code=${mapped.code}`,
    );
    return {
      ok: false,
      nextState: 'failed',
      retryable: mapped.retryable,
      providerRef,
      error: mapped,
    };
  }

  private interpretChargeError(
    err: unknown,
    correlationId: string,
    reference: string,
  ): ChargeMobileMoneyOutcome {
    const e = err as AxiosLikeError;
    if (this.isTimeoutOrTransient(e)) {
      this.logger.warn(
        `[cid=${correlationId}] Paystack charge timeout/transient error ref=${reference} code=${e?.code || e?.response?.status || 'UNKNOWN'}`,
      );
      // Do NOT mark failed or create a second charge — leave state retryable/verifiable.
      return {
        ok: false,
        nextState: null,
        retryable: true,
        providerRef: null,
        error: getSafePaymentError('PROVIDER_TIMEOUT'),
      };
    }

    const rawMsg =
      e?.response?.data?.data?.gateway_response ||
      e?.response?.data?.data?.message ||
      e?.response?.data?.message ||
      e?.message;
    const mapped = mapPaystackErrorMessage(rawMsg);
    this.logger.warn(
      `[cid=${correlationId}] Paystack charge failed ref=${reference} mappedCode=${mapped.code}`,
    );
    return {
      ok: false,
      nextState: 'failed',
      retryable: mapped.retryable,
      providerRef: null,
      error: mapped,
    };
  }

  private isTimeoutOrTransient(err: AxiosLikeError): boolean {
    const code = (err?.code || '').toUpperCase();
    if (
      code === 'ECONNABORTED' ||
      code === 'ETIMEDOUT' ||
      code === 'ECONNRESET' ||
      code === 'ENOTFOUND' ||
      code === 'EAI_AGAIN'
    ) {
      return true;
    }
    const status = err?.response?.status;
    if (status === 408 || status === 429 || (status != null && status >= 500)) {
      return true;
    }
    const msg = (err?.message || '').toLowerCase();
    return msg.includes('timeout') || msg.includes('network error');
  }
}
