import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsService } from './payments.service';

export const RECONCILE_GRACE_MS = 15_000;
const RECONCILE_BATCH_SIZE = 50;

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

@Injectable()
export class PaymentReconciliationService {
  private readonly logger = new Logger(PaymentReconciliationService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly httpService: HttpService,
    private readonly paymentsService: PaymentsService,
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
