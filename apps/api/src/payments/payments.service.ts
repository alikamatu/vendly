import {
  Injectable,
  Inject,
  Optional,
  Logger,
  BadGatewayException,
  BadRequestException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigType } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import * as crypto from 'crypto';
import * as Sentry from '@sentry/nestjs';
import { Prisma } from '@prisma/client';
import paystackConfig from './config/paystack.config';
import {
  PaymentsRepository,
  type EscrowReleaseOptions,
  type EscrowReleaseOutcome,
  type EscrowReleaseResult,
} from './payments.repository';
import { InitializePaymentDto } from './dto/initialize-payment.dto';

export type { EscrowReleaseOptions, EscrowReleaseOutcome, EscrowReleaseResult };
import { EmailService } from '../email/email.service';
import { buildOrderEmailPayloads } from '../email/order-email-payload';
import { Actor, AuditLogService } from '../audit/audit-log.service';
import { OrderEventsService } from '../events/order-events.service';
import { NotificationService } from '../notification/notification.service';
import { SmsClient } from '../auth/arkesel.client';
import { maskGhPhone } from '../common/gh-phone';
import {
  PaymentState,
  PaymentStateMachineService,
} from './payment-state-machine.service';
import { StockHoldsService } from './stock-holds.service';
import { isGuestPlaceholderEmail } from './paystack-charge.service';
import { mapPaystackErrorMessage } from './paystack-error-mapper';
import {
  CUSTODY_PLATFORM_ESCROW,
  assertConfirmedOnlineCollection,
  assertVerifiedPaystackGatewayPayload,
  isCashProvider,
  isCashTransactionLike,
  isSyntheticProviderRef,
  toPesewas,
  validateConfirmedOnlineCollection,
} from './payment-custody.util';
import { computeSellerGrossFromTx } from './escrow-fee.util';
import type {
  PaymentNotificationJobType,
  PaymentNotificationOutboxDescriptor,
} from './bullmq-redis.config';
import { PaymentNotificationsQueueService } from './payment-notifications-queue.service';

interface PaymentProvider {
  initializeTransaction(dto: InitializePaymentDto): Promise<any>;
  verifyTransaction(reference: string): Promise<any>;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly platformFeePercent = Number(
    process.env.PLATFORM_FEE_PERCENT || 4,
  );

  constructor(
    private readonly httpService: HttpService,
    private readonly paymentsRepository: PaymentsRepository,
    private readonly emailService: EmailService,
    private readonly auditLogs: AuditLogService,
    private readonly orderEvents: OrderEventsService,
    private readonly notifications: NotificationService,
    @Inject(paystackConfig.KEY)
    private readonly paystackCfg: ConfigType<typeof paystackConfig>,
    @Optional() private readonly sms?: SmsClient,
    @Optional() private readonly stateMachine?: PaymentStateMachineService,
    @Optional() private readonly stockHolds?: StockHoldsService,
    @Optional()
    private readonly notificationsQueue?: PaymentNotificationsQueueService,
  ) {
    this.notificationsQueue?.registerExecutor((jobType, payload) =>
      this.executeNotificationJob(jobType, payload),
    );
  }

  private getProvider(provider = 'PAYSTACK'): PaymentProvider {
    if (provider !== 'PAYSTACK') {
      throw new BadRequestException(`Unsupported provider: ${provider}`);
    }
    return {
      initializeTransaction: this.initializePaystackTransaction.bind(this),
      verifyTransaction: this.verifyPaystackTransaction.bind(this),
    };
  }

  private async initializePaystackTransaction(dto: InitializePaymentDto) {
    const payload = {
      email: dto.email,
      amount: Math.round(dto.amount * 100),
      ...(dto.reference && { reference: dto.reference }),
      ...(dto.callbackUrl && { callback_url: dto.callbackUrl }),
      ...(dto.subaccount && { subaccount: dto.subaccount }),
      ...(dto.bearer && { bearer: dto.bearer }),
    };

    const { data } = await firstValueFrom(
      this.httpService.post('/transaction/initialize', payload),
    );

    this.logger.log(`Payment initialized for ${dto.email}`);
    return data;
  }

  async initializeTransaction(
    dto: InitializePaymentDto,
    provider = 'PAYSTACK',
  ) {
    return this.getProvider(provider).initializeTransaction(dto);
  }

  private async verifyPaystackTransaction(reference: string) {
    const { data } = await firstValueFrom(
      this.httpService.get(`/transaction/verify/${reference}`),
    );
    this.logger.log(`Payment verified: ${reference}`);
    return data;
  }

  async verifyTransaction(reference: string, provider = 'PAYSTACK') {
    if (isCashProvider(provider)) {
      throw new BadRequestException(
        'Cash payments cannot be verified against an online payment gateway.',
      );
    }

    const data = await this.getProvider(provider).verifyTransaction(reference);
    const verifyData = data?.data;
    const isSuccess = data?.status === true && verifyData?.status === 'success';

    if (isSuccess) {
      if (reference?.startsWith('hotsales_')) {
        await this.paymentsRepository.markPromotionPaymentSuccessful(
          reference,
          verifyData?.id?.toString(),
        );
        return data;
      }

      const transaction = reference
        ? await this.paymentsRepository.findTransactionByReference(reference)
        : null;
      if (transaction) {
        if (isCashTransactionLike(transaction)) {
          throw new BadRequestException(
            'Cash transactions cannot enter online payment verification or escrow settlement.',
          );
        }

        const verified = assertVerifiedPaystackGatewayPayload({
          gatewayResponse: data,
          expectedReference: transaction.reference,
          expectedAmountGhs:
            (transaction as any).order?.total_amount ?? transaction.amount,
          expectedCurrency: 'GHS',
          expectedOrderId: transaction.order_id,
        });

        const alreadyComplete =
          transaction.status === 'SUCCESS' &&
          (typeof this.paymentsRepository.isOrderSettlementComplete !==
            'function' ||
            (await this.paymentsRepository.isOrderSettlementComplete(
              transaction.order_id,
              transaction.reference,
            )));

        if (!alreadyComplete) {
          await this.settlePaidOrder(
            transaction.order_id,
            transaction.id,
            verified.providerRef,
            transaction.reference,
            {
              verifiedAmount: verified.verifiedAmountGhs,
              verifiedCurrency: verified.verifiedCurrency,
              verifiedAt: verified.verifiedAt,
            },
          );
        }
      }
    }

    return data;
  }

  async handleWebhook(payload: any, signature: string, rawBody?: Buffer) {
    // Paystack signs the exact bytes it sent. Re-serialising the parsed JSON
    // is brittle (key order, escaping) and silently flips signatures from
    // valid to invalid, so refuse to verify without the raw body.
    if (!rawBody || !Buffer.isBuffer(rawBody)) {
      this.logger.error('Paystack webhook missing raw body — refusing');
      throw new BadRequestException('Raw body required');
    }
    if (!this.verifySignature(signature, rawBody)) {
      this.logger.error('Invalid Paystack signature');
      throw new BadRequestException('Invalid signature');
    }

    const { event, data } = payload;
    // The dedupe key has to be deterministic across replays — falling back
    // to `Date.now()`/`Math.random()` defeated the whole protection. If
    // Paystack can't give us a stable id we bail out loudly instead of
    // silently re-processing.
    const eventId: string | null =
      (data?.id != null ? String(data.id) : null) ??
      (data?.reference ? String(data.reference) : null);
    if (!eventId) {
      this.logger.error(
        `Paystack webhook missing stable event id (event=${event}); cannot dedupe`,
      );
      throw new BadRequestException('Missing event id');
    }

    this.logger.log(`Received Paystack webhook: ${event} id=${eventId}`);

    // Separate receipt from processing completion:
    // - Only already PROCESSED events return { received: true, duplicate: true }.
    // - FAILED or stale PROCESSING events are atomically re-claimed and retried.
    let logId: string | null = null;
    if (typeof this.paymentsRepository.beginWebhookProcessing === 'function') {
      const claim = await this.paymentsRepository.beginWebhookProcessing(
        event,
        payload,
        eventId,
      );
      if (claim.action === 'duplicate') {
        this.logger.log(
          `Duplicate Paystack webhook already processed; ignoring: ${eventId}`,
        );
        return { received: true, duplicate: true };
      }
      if (claim.action === 'in_progress') {
        this.logger.log(
          `Paystack webhook currently processing in another worker: ${eventId}`,
        );
        return { received: true, inProgress: true };
      }
      logId = claim.log?.id ?? null;
    } else {
      try {
        const created = await this.paymentsRepository.createPaymentLog(
          event,
          payload,
          eventId,
        );
        logId = created?.id ?? null;
      } catch (err: any) {
        if (err?.code === 'P2002') {
          this.logger.log(`Duplicate Paystack webhook ignored: ${eventId}`);
          return { received: true, duplicate: true };
        }
        throw err;
      }
    }

    try {
      await this.dispatchWebhookEvent(event, data);
      if (
        logId &&
        typeof this.paymentsRepository.markWebhookProcessed === 'function'
      ) {
        await this.paymentsRepository.markWebhookProcessed(logId);
      }
      return { received: true };
    } catch (err: any) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (
        logId &&
        typeof this.paymentsRepository.markWebhookFailed === 'function'
      ) {
        await this.paymentsRepository
          .markWebhookFailed(logId, errMsg)
          .catch(() => {});
      }
      this.logger.error(
        `Paystack webhook processing failed event=${event} id=${eventId}: ${errMsg}`,
      );
      throw err;
    }
  }

  private async dispatchWebhookEvent(event: string, data: any) {
    if (event === 'charge.success') {
      await this.processChargeSuccess(data);
    } else if (event === 'charge.failed') {
      await this.processChargeFailed(data);
    } else if (event === 'transfer.success') {
      await this.processTransferSuccess(data);
    } else if (event === 'transfer.failed') {
      await this.processTransferFailed(data);
    } else if (event === 'refund.processed') {
      await this.processRefundProcessed(data);
    } else if (event === 'refund.failed') {
      await this.processRefundFailed(data);
    } else if (event === 'refund.pending') {
      await this.processRefundPendingOrAttention('pending', data);
    } else if (event === 'refund.needs-attention') {
      await this.processRefundPendingOrAttention('needs-attention', data);
    }
  }

  /**
   * Replays a FAILED or stale-PROCESSING webhook log row from reconciliation.
   */
  async replayFailedWebhookLog(log: {
    id: string;
    event: string;
    event_id: string | null;
    payload: any;
  }): Promise<'processed' | 'skipped' | 'failed'> {
    const eventId = log.event_id || log.id;
    const claim = await this.paymentsRepository.beginWebhookProcessing(
      log.event,
      log.payload,
      eventId,
    );
    if (claim.action !== 'process') {
      return 'skipped';
    }
    const targetLogId = claim.log?.id ?? log.id;
    try {
      const payloadData = log.payload?.data ?? log.payload;
      await this.dispatchWebhookEvent(log.event, payloadData);
      await this.paymentsRepository.markWebhookProcessed(targetLogId);
      return 'processed';
    } catch (err: any) {
      const errMsg = err instanceof Error ? err.message : String(err);
      await this.paymentsRepository
        .markWebhookFailed(targetLogId, errMsg)
        .catch(() => {});
      this.logger.error(
        `Replaying failed webhook log id=${log.id} event=${log.event} failed: ${errMsg}`,
      );
      return 'failed';
    }
  }

  private verifySignature(signature: string, rawBody: Buffer): boolean {
    if (!signature || typeof signature !== 'string') return false;
    const expected = crypto
      .createHmac('sha512', this.paystackCfg.secretKey)
      .update(rawBody)
      .digest('hex');

    // Constant-time compare guards against signature-oracle timing attacks.
    // Buffers must be equal length or timingSafeEqual throws.
    const a = Buffer.from(expected, 'hex');
    let b: Buffer;
    try {
      b = Buffer.from(signature, 'hex');
    } catch {
      return false;
    }
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  private async processChargeSuccess(data: any) {
    const reference = data.reference;

    if (reference?.startsWith('pro_')) {
      const email: string | undefined =
        data?.customer?.email || data?.customer_email || data?.email;
      if (!email) {
        this.logger.warn(
          `Pro webhook missing email for reference: ${reference}`,
        );
        return;
      }
      const user = await this.paymentsRepository.findUserByEmail(email);
      if (!user) {
        this.logger.warn(
          `Pro webhook: user not found for email=${email} ref=${reference}`,
        );
        return;
      }
      // PRO_DURATION_DAYS lives in subscription module; avoid import cycle by hardcoding 30 here.
      const PRO_DURATION_DAYS = 30;
      const wasPro =
        !!user.is_pro &&
        !!user.pro_expires_at &&
        user.pro_expires_at.getTime() > Date.now();
      const updated = await this.paymentsRepository.upgradeUserToPro(
        user.id,
        PRO_DURATION_DAYS,
      );
      this.logger.log(
        `Pro subscription activated via webhook for user=${user.id} ref=${reference}`,
      );
      // Fire-and-forget activation email
      if (user.email) {
        this.emailService
          .sendProActivatedEmail(user.email, {
            name: user.full_name || 'there',
            proExpiresAt: updated.pro_expires_at ?? new Date(),
            amountPaid: Number(data?.amount ?? 0) / 100 || 57,
            reference,
            isExtension: wasPro,
          })
          .catch((err) =>
            this.logger.error(`Failed to send Pro activation email: ${err}`),
          );
      }
      return;
    }

    // Check if this charge belongs to a direct guest Mobile Money Payment first
    const guestPayment =
      typeof this.paymentsRepository.findGuestPaymentByReference === 'function'
        ? await this.paymentsRepository.findGuestPaymentByReference(reference)
        : null;
    if (guestPayment) {
      await this.handleGuestChargeSuccess(guestPayment, data);
      return;
    }

    const transaction =
      await this.paymentsRepository.findTransactionByReference(reference);

    if (!transaction) {
      const promotionPayment =
        await this.paymentsRepository.findPromotionPaymentByReference(
          reference,
        );

      if (!promotionPayment) {
        this.logger.warn(`Transaction not found for reference: ${reference}`);
        return;
      }

      const paidAmount = Number(data.amount || 0) / 100;
      const requiredAmount = Number(promotionPayment.amount);

      if (Math.abs(paidAmount - requiredAmount) > 0.001) {
        this.logger.warn(
          `Promotion payment amount mismatch for ${reference}: expected ${requiredAmount}, got ${paidAmount}`,
        );
        return;
      }

      await this.paymentsRepository.markPromotionPaymentSuccessful(
        reference,
        data.id?.toString(),
      );
      await this.paymentsRepository.createLedgerEntry({
        seller_id: promotionPayment.seller_id,
        reference: `LEDGER_PROMO_${reference}`,
        type: 'DEBIT',
        source_type: 'PROMOTION',
        amount: new Prisma.Decimal(promotionPayment.amount),
        description: 'Promotion payment settled',
      });
      this.logger.log(
        `Promotion payment completed for reference: ${reference}`,
      );
      return;
    }

    if (isCashTransactionLike(transaction)) {
      this.logger.error(
        `[cid=${transaction.order_id}] Refusing online webhook settlement for cash/seller-direct transaction ${reference}`,
      );
      return;
    }

    if (transaction.status === 'SUCCESS') {
      const complete =
        typeof this.paymentsRepository.isOrderSettlementComplete !==
          'function' ||
        (await this.paymentsRepository.isOrderSettlementComplete(
          transaction.order_id,
          transaction.reference,
        ));
      if (complete) {
        this.logger.log(`Transaction already settled cleanly: ${reference}`);
        return;
      }
      this.logger.warn(
        `[cid=${transaction.order_id}] Transaction ${reference} marked SUCCESS but settlement is incomplete; repairing idempotently`,
      );
    }

    const providerRef = data?.id != null ? String(data.id).trim() : '';
    if (isSyntheticProviderRef(providerRef)) {
      this.logger.error(
        `[cid=${transaction.order_id}] Missing gateway provider ID for ${reference}`,
      );
      return;
    }

    const expectedPesewas = toPesewas(
      (transaction as any).order?.total_amount ?? transaction.amount,
    );
    const txPesewas = toPesewas(transaction.amount);
    const paidPesewas = Math.round(Number(data?.amount));
    if (
      data?.amount == null ||
      !Number.isFinite(paidPesewas) ||
      Math.abs(paidPesewas - expectedPesewas) > 1 ||
      Math.abs(paidPesewas - txPesewas) > 1
    ) {
      this.logger.error(
        `[cid=${transaction.order_id}] Amount mismatch for ${reference}: expected=${expectedPesewas}p got=${data?.amount}p`,
      );
      return;
    }

    const paidCurrency = String(data?.currency ?? '')
      .trim()
      .toUpperCase();
    if (paidCurrency !== 'GHS') {
      this.logger.error(
        `[cid=${transaction.order_id}] Currency mismatch for ${reference}: expected=GHS got=${data?.currency}`,
      );
      return;
    }

    const metadataOrderId =
      data?.metadata && typeof data.metadata === 'object'
        ? data.metadata.order_id
        : undefined;
    if (
      metadataOrderId != null &&
      String(metadataOrderId).trim() !== '' &&
      String(metadataOrderId).trim() !== transaction.order_id
    ) {
      this.logger.error(
        `[cid=${transaction.order_id}] Order binding mismatch for ${reference}: metadata.order_id=${metadataOrderId}`,
      );
      return;
    }

    await this.settlePaidOrder(
      transaction.order_id,
      transaction.id,
      providerRef,
      reference,
      {
        verifiedAmount: new Prisma.Decimal((paidPesewas / 100).toFixed(2)),
        verifiedCurrency: paidCurrency,
        verifiedAt: new Date(),
      },
    );

    this.logger.log(
      `Transaction and Order updated successfully for reference: ${reference}`,
    );
  }

  /**
   * Handles verified Paystack charge.success (from webhook or verify endpoint)
   * for a guest Mobile Money Payment record. Verifies amount + currency,
   * transitions payment state, converts stock holds, settles escrow identically
   * to signed-in orders, and sends receipt SMS + seller notifications.
   */
  async handleGuestChargeSuccess(
    payment: {
      id: string;
      reference: string;
      amount: Prisma.Decimal | number | string;
      currency: string;
      state: string;
      contact_phone_e164: string;
      wallet_phone_e164: string;
      provider_ref?: string | null;
      orders: Array<{
        id: string;
        status: string;
        total_amount: Prisma.Decimal | number | string;
        transaction: { id: string; reference: string; status: string } | null;
      }>;
    },
    data: {
      id?: string | number;
      reference?: string;
      amount?: number;
      currency?: string;
    },
  ): Promise<{
    outcome:
      | 'settled'
      | 'already_paid'
      | 'amount_mismatch'
      | 'currency_mismatch'
      | 'late_refunded'
      | 'duplicate_refunded';
    refundRef?: string;
  }> {
    const providerRef =
      data?.id != null
        ? String(data.id).trim()
        : payment.provider_ref || undefined;
    if (isSyntheticProviderRef(providerRef)) {
      this.logger.error(
        `[cid=${payment.id}] Guest payment missing valid gateway provider ID ref=${payment.reference}`,
      );
      return { outcome: 'amount_mismatch' };
    }
    const expectedPesewas = Math.round(Number(payment.amount) * 100);
    const paidPesewas = Math.round(Number(data?.amount ?? 0));

    if (Math.abs(paidPesewas - expectedPesewas) > 1) {
      this.logger.error(
        `[cid=${payment.id}] Guest payment amount mismatch ref=${payment.reference}: expected=${expectedPesewas}p got=${paidPesewas}p`,
      );
      return { outcome: 'amount_mismatch' };
    }

    const ordersTotalPesewas = payment.orders.reduce(
      (sum, ord) => sum + Math.round(Number(ord.total_amount) * 100),
      0,
    );
    if (
      payment.orders.length > 0 &&
      Math.abs(ordersTotalPesewas - expectedPesewas) >
        Math.max(1, payment.orders.length)
    ) {
      this.logger.error(
        `[cid=${payment.id}] Guest payment orders sum mismatch ref=${payment.reference}: payment=${expectedPesewas}p orders=${ordersTotalPesewas}p`,
      );
      return { outcome: 'amount_mismatch' };
    }

    const paidCurrency = String(data?.currency || '')
      .trim()
      .toUpperCase();
    if (
      paidCurrency !== 'GHS' ||
      paidCurrency !== payment.currency.toUpperCase()
    ) {
      this.logger.error(
        `[cid=${payment.id}] Guest payment currency mismatch ref=${payment.reference}: expected=${payment.currency} got=${paidCurrency}`,
      );
      return { outcome: 'currency_mismatch' };
    }

    if (payment.state === 'paid') {
      // If a DIFFERENT provider_ref hit an already-paid payment, refund the extra charge (T3.4).
      if (
        providerRef &&
        payment.provider_ref &&
        providerRef !== payment.provider_ref
      ) {
        const refundRef = await this.issueAutomaticPaystackRefund({
          correlationId: payment.id,
          paystackTransactionRef: providerRef,
          amountGhs: Number(payment.amount),
          reason: 'Duplicate payment received for already paid order',
          contactPhoneE164: payment.contact_phone_e164,
          orderId: payment.orders[0]?.id,
          transactionId: payment.orders[0]?.transaction?.id,
        });
        return { outcome: 'duplicate_refunded', refundRef };
      }

      // Verify all child orders actually finished settling before treating replay as complete.
      let allOrdersComplete = true;
      for (const ord of payment.orders) {
        if (!ord.transaction || ord.transaction.status !== 'SUCCESS') {
          allOrdersComplete = false;
          break;
        }
        if (
          typeof this.paymentsRepository.isOrderSettlementComplete ===
          'function'
        ) {
          const complete =
            await this.paymentsRepository.isOrderSettlementComplete(
              ord.id,
              ord.transaction.reference,
            );
          if (!complete) {
            allOrdersComplete = false;
            break;
          }
        }
      }

      if (allOrdersComplete) {
        this.logger.log(
          `[cid=${payment.id}] Guest payment already paid & settled ref=${payment.reference}; ignoring replay`,
        );
        return { outcome: 'already_paid' };
      }

      this.logger.warn(
        `[cid=${payment.id}] Guest payment marked paid ref=${payment.reference} but has incomplete child orders; repairing idempotently`,
      );
    }

    // If any linked order was already paid by a DIFFERENT payment attempt, refund this extra payment (T3.4).
    // Never mistake partial progress of the CURRENT payment/providerRef for a duplicate charge.
    const alreadyPaidOrder =
      payment.state === 'paid'
        ? undefined
        : payment.orders.find((o) => {
            const ordPaid =
              o.status === 'PAID' ||
              o.status === 'COMPLETED' ||
              o.transaction?.status === 'SUCCESS';
            if (!ordPaid) return false;
            const txProviderRef = (o.transaction as any)?.provider_ref;
            if (txProviderRef && providerRef && txProviderRef !== providerRef) {
              return true;
            }
            const txRef = o.transaction?.reference;
            const belongsToThisPayment =
              typeof txRef === 'string' &&
              (txRef === payment.reference ||
                txRef.startsWith(`${payment.reference}:`));
            return !belongsToThisPayment;
          });
    if (alreadyPaidOrder) {
      const refundRef = await this.issueAutomaticPaystackRefund({
        correlationId: payment.id,
        paystackTransactionRef: providerRef || payment.reference,
        amountGhs: Number(payment.amount),
        reason: 'Duplicate payment received for an order that was already paid',
        contactPhoneE164: payment.contact_phone_e164,
        orderId: alreadyPaidOrder.id,
        transactionId: alreadyPaidOrder.transaction?.id,
      });
      await this.paymentsRepository.updateGuestPayment(payment.id, {
        refund_ref: refundRef,
      });
      return { outcome: 'duplicate_refunded', refundRef };
    }

    // Late approval after expiry/cancellation (T3.4): check if stock can still be acquired
    if (
      payment.state === 'expired' ||
      payment.state === 'failed' ||
      payment.state === 'cancelled'
    ) {
      let allStockReacquired = true;
      if (this.stockHolds) {
        for (const ord of payment.orders) {
          const ok = await this.stockHolds.tryReacquireForLatePayment(ord.id);
          if (!ok) {
            allStockReacquired = false;
            break;
          }
        }
      } else {
        allStockReacquired = false;
      }

      if (!allStockReacquired) {
        const refundRef = await this.issueAutomaticPaystackRefund({
          correlationId: payment.id,
          paystackTransactionRef: providerRef || payment.reference,
          amountGhs: Number(payment.amount),
          reason:
            'Late Mobile Money approval after order expired and stock sold out',
          contactPhoneE164: payment.contact_phone_e164,
          orderId: payment.orders[0]?.id,
          transactionId: payment.orders[0]?.transaction?.id,
        });
        await this.paymentsRepository.updateGuestPayment(payment.id, {
          refund_ref: refundRef,
        });
        return { outcome: 'late_refunded', refundRef };
      }
      // Stock was successfully re-acquired: fall through and settle cleanly!
    } else if (payment.state !== 'paid' && this.stateMachine) {
      this.stateMachine.transition(
        payment.state as PaymentState,
        'paid',
        payment.id,
      );
    }

    const verifiedAt = new Date();
    const guestReceiptOutbox: PaymentNotificationOutboxDescriptor[] =
      payment.contact_phone_e164
        ? [
            {
              job_type: 'GUEST_RECEIPT_SMS',
              dedupe_key: `guest_receipt_sms:${payment.id}`,
              payload: {
                paymentId: payment.id,
                reference: payment.reference,
                contactPhoneE164: payment.contact_phone_e164,
                amountGhs: Number(payment.amount).toFixed(2),
                orderIds: payment.orders.map((o) => o.id),
              },
            },
          ]
        : [];

    if (
      typeof this.paymentsRepository.settleGuestPaymentAtomically === 'function'
    ) {
      const atomicOrders = payment.orders
        .filter((ord) => Boolean(ord.transaction))
        .map((ord) => ({
          orderId: ord.id,
          transactionId: ord.transaction!.id,
          reference: ord.transaction!.reference,
          amount: new Prisma.Decimal(Number(ord.total_amount).toFixed(2)),
          outboxJobs: this.buildOrderNotificationOutboxJobs(
            ord.id,
            ord.transaction!.reference,
          ),
        }));

      // Commit ALL child orders, stock-hold conversions, seller ledgers, balance
      // snapshots, parent Payment='paid', and notification outbox rows atomically.
      const settled =
        await this.paymentsRepository.settleGuestPaymentAtomically({
          paymentId: payment.id,
          providerRef: providerRef!,
          verifiedCurrency: paidCurrency,
          verifiedAt,
          platformFeePercent: this.platformFeePercent,
          orders: atomicOrders,
          paymentOutboxJobs: guestReceiptOutbox,
        });

      await this.dispatchSettlementNotifications(settled.outboxJobs);

      // For any child order where the buyer opted out of Escrow Protection on a
      // verified seller, release the seller's net payout immediately.
      for (const directOrderId of settled.directReleaseOrderIds ?? []) {
        await this.releaseEscrowForOrder(directOrderId, {
          releaseReason: 'DIRECT_NO_ESCROW',
          completeOrder: false,
        }).catch((err: unknown) => {
          this.logger.warn(
            `Immediate direct payout release failed for guest order ${directOrderId} (will retry on sweep): ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        });
      }
    } else {
      // Lightweight unit-test repoMock fallback (when settleGuestPaymentAtomically is not mocked)
      await this.paymentsRepository.updateGuestPayment(payment.id, {
        state: 'paid',
        paid_at: verifiedAt,
        ...(providerRef ? { provider_ref: providerRef } : {}),
        display_text: 'Payment confirmed.',
      });

      for (const ord of payment.orders) {
        if (this.stockHolds) {
          await this.stockHolds.convertForOrder(ord.id);
        }
        if (ord.transaction && ord.transaction.status !== 'SUCCESS') {
          await this.settlePaidOrder(
            ord.id,
            ord.transaction.id,
            providerRef,
            ord.transaction.reference,
            {
              verifiedAmount: new Prisma.Decimal(
                Number(ord.total_amount).toFixed(2),
              ),
              verifiedCurrency: paidCurrency,
              verifiedAt,
            },
          );
        }
      }

      if (guestReceiptOutbox.length > 0) {
        await this.dispatchSettlementNotifications(guestReceiptOutbox);
      }
    }

    this.logger.log(
      `[cid=${payment.id}] Guest payment settled orders=${payment.orders.length} phone=${maskGhPhone(payment.contact_phone_e164)}`,
    );

    return { outcome: 'settled' };
  }

  async issueAutomaticPaystackRefund(params: {
    correlationId: string;
    paystackTransactionRef: string;
    amountGhs: number;
    reason: string;
    contactPhoneE164?: string | null;
    orderId?: string;
    transactionId?: string;
  }): Promise<string> {
    if (
      !Number.isFinite(params.amountGhs) ||
      params.amountGhs <= 0 ||
      Math.abs(params.amountGhs * 100 - Math.round(params.amountGhs * 100)) >
        1e-6
    ) {
      throw new BadRequestException(
        'Automatic refund amount must be a positive amount with at most 2 decimal places.',
      );
    }

    const amountPesewas = Math.round(params.amountGhs * 100);
    const amountGhs = Number((amountPesewas / 100).toFixed(2));
    const idempotencyKey = `auto:${params.correlationId}:${params.paystackTransactionRef}:${amountPesewas}`;
    const refundRef = `AUTOREF_${Date.now()}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

    let refundRecord: any = null;

    // Persist an idempotent PENDING refund row before contacting Paystack.
    if (params.orderId && params.transactionId) {
      const existing =
        await this.paymentsRepository.findRefundByIdempotencyKey(
          idempotencyKey,
        );
      if (existing) {
        this.logger.log(
          `[cid=${params.correlationId}] Reusing existing automatic refund ref=${existing.reference} status=${existing.status}`,
        );
        return existing.reference;
      }

      try {
        refundRecord = await this.paymentsRepository.createRefund({
          order_id: params.orderId,
          transaction_id: params.transactionId,
          reference: refundRef,
          idempotency_key: idempotencyKey,
          amount: amountGhs,
          status: 'PENDING',
          reason: params.reason,
          provider: 'PAYSTACK',
          customer_note: params.reason,
          merchant_note: params.reason,
        });
      } catch (err: any) {
        if (err?.code === 'P2002') {
          const raced =
            await this.paymentsRepository.findRefundByIdempotencyKey(
              idempotencyKey,
            );
          if (raced) return raced.reference;
        }
        this.logger.error(
          `[cid=${params.correlationId}] Failed to pre-record automatic refund ${refundRef}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const outcome = await this.submitPaystackRefundRequest({
      transactionRef: params.paystackTransactionRef,
      amountPesewas,
      customerNote: params.reason,
      merchantNote: params.reason,
    });

    if (outcome.kind === 'confirmed') {
      if (refundRecord) {
        await this.paymentsRepository
          .claimRefundFinalization(refundRecord.id, {
            provider_ref: outcome.providerRef,
            provider_status: outcome.providerStatus,
          })
          .catch((err) =>
            this.logger.error(
              `[cid=${params.correlationId}] Failed to finalize automatic refund ${refundRef}: ${err}`,
            ),
          );
      }
      this.logger.log(
        `[cid=${params.correlationId}] Automatic Paystack refund confirmed ref=${refundRef} providerRef=${outcome.providerRef || 'n/a'}`,
      );
      if (this.sms && params.contactPhoneE164) {
        const amountStr = amountGhs.toFixed(2);
        this.sms
          .sendSms(
            params.contactPhoneE164,
            `Verndly: Your payment of GH₵${amountStr} could not be applied (${params.reason}). A refund (ref ${refundRef}) has been issued to your Mobile Money wallet.`,
          )
          .catch((err) =>
            this.logger.error(
              `[cid=${params.correlationId}] Failed to send refund SMS to ${maskGhPhone(params.contactPhoneE164)}: ${err}`,
            ),
          );
      }
      return refundRecord?.reference || refundRef;
    }

    if (outcome.kind === 'accepted_pending') {
      if (refundRecord) {
        await this.paymentsRepository
          .updateRefundProviderState(refundRecord.id, {
            status: 'PROCESSING',
            provider_ref: outcome.providerRef,
            provider_status: outcome.providerStatus,
          })
          .catch((err) =>
            this.logger.error(
              `[cid=${params.correlationId}] Failed to update automatic refund ${refundRef} to PROCESSING: ${err}`,
            ),
          );
      }
      this.logger.log(
        `[cid=${params.correlationId}] Automatic Paystack refund accepted (pending settlement) ref=${refundRef} providerRef=${outcome.providerRef || 'n/a'} providerStatus=${outcome.providerStatus}`,
      );
      if (this.sms && params.contactPhoneE164) {
        const amountStr = amountGhs.toFixed(2);
        this.sms
          .sendSms(
            params.contactPhoneE164,
            `Verndly: Your payment of GH₵${amountStr} could not be applied (${params.reason}). An automatic refund (ref ${refundRef}) has been initiated to your Mobile Money wallet.`,
          )
          .catch((err) =>
            this.logger.error(
              `[cid=${params.correlationId}] Failed to send refund SMS to ${maskGhPhone(params.contactPhoneE164)}: ${err}`,
            ),
          );
      }
      return refundRecord?.reference || refundRef;
    }

    if (outcome.kind === 'rejected') {
      if (refundRecord) {
        await this.paymentsRepository
          .markRefundFailed(refundRecord.id, {
            failure_reason: outcome.errorMessage,
            provider_ref: outcome.providerRef,
            provider_status: outcome.providerStatus || 'rejected',
          })
          .catch((err) =>
            this.logger.error(
              `[cid=${params.correlationId}] Failed to mark automatic refund ${refundRef} FAILED: ${err}`,
            ),
          );
      }
      this.logger.error(
        `[cid=${params.correlationId}] Automatic Paystack refund rejected ref=${refundRef}: ${outcome.errorMessage}`,
      );
      Sentry.captureMessage(
        `Automatic Paystack refund rejected: ${refundRef}`,
        {
          level: 'error',
          extra: {
            correlationId: params.correlationId,
            refundRef,
            paystackTransactionRef: params.paystackTransactionRef,
            amountGhs,
            errorMessage: outcome.errorMessage,
          },
        },
      );
      // Do NOT send "refund initiated" SMS when the provider rejected the refund.
      return refundRecord?.reference || refundRef;
    }

    // outcome.kind === 'uncertain' (timeout / 5xx / network error):
    // Keep Refund row PENDING for reconciliation and do NOT announce initiation.
    if (refundRecord) {
      await this.paymentsRepository
        .updateRefundProviderState(refundRecord.id, {
          status: 'PENDING',
          provider_status: 'uncertain',
          failure_reason: outcome.errorMessage,
        })
        .catch((err) =>
          this.logger.error(
            `[cid=${params.correlationId}] Failed to annotate uncertain automatic refund ${refundRef}: ${err}`,
          ),
        );
    }
    this.logger.error(
      `[cid=${params.correlationId}] Automatic Paystack refund uncertain (pending reconciliation) ref=${refundRef}: ${outcome.errorMessage}`,
    );
    Sentry.captureMessage(
      `Automatic Paystack refund uncertain (pending reconciliation): ${refundRef}`,
      {
        level: 'error',
        extra: {
          correlationId: params.correlationId,
          refundRef,
          paystackTransactionRef: params.paystackTransactionRef,
          amountGhs,
          errorMessage: outcome.errorMessage,
        },
      },
    );
    return refundRecord?.reference || refundRef;
  }

  async handleGuestChargeFailure(
    payment: {
      id: string;
      reference: string;
      state: string;
      orders: Array<{
        id: string;
        transaction: { id: string } | null;
      }>;
    },
    rawReason?: string | null,
    targetState: 'failed' | 'expired' | 'cancelled' = 'failed',
  ): Promise<void> {
    if (
      this.stateMachine &&
      this.stateMachine.isTerminal(payment.state as PaymentState)
    ) {
      return;
    }

    const mapped = mapPaystackErrorMessage(rawReason);
    const failureCode =
      targetState === 'expired'
        ? 'APPROVAL_TIMEOUT'
        : targetState === 'cancelled'
          ? 'PAYMENT_CANCELLED'
          : mapped.code;

    const nextState = this.stateMachine
      ? this.stateMachine.transition(
          payment.state as PaymentState,
          targetState,
          payment.id,
        )
      : targetState;

    await this.paymentsRepository.updateGuestPayment(payment.id, {
      state: nextState,
      failure_code: failureCode,
      display_text: mapped.message,
    });

    const orderIds = payment.orders.map((o) => o.id);
    for (const ord of payment.orders) {
      if (ord.transaction) {
        await this.paymentsRepository.updateTransactionStatus(
          ord.transaction.id,
          'FAILED',
        );
      }
      await this.paymentsRepository.updateOrderStatus(ord.id, 'CANCELLED');
    }

    if (this.stockHolds) {
      await this.stockHolds.releaseForOrders(
        orderIds,
        `payment_${nextState}:${failureCode}`,
      );
    }

    this.logger.log(
      `[cid=${payment.id}] Guest payment transitioned to ${nextState} code=${failureCode}`,
    );
  }

  private buildOrderNotificationOutboxJobs(
    orderId: string,
    reference: string,
  ): PaymentNotificationOutboxDescriptor[] {
    return [
      {
        job_type: 'ORDER_EMAILS',
        dedupe_key: `order_emails:${orderId}`,
        payload: { orderId, reference },
      },
      {
        job_type: 'ORDER_REALTIME_AND_ALERTS',
        dedupe_key: `order_alerts:${orderId}`,
        payload: { orderId, reference },
      },
      {
        job_type: 'LOW_STOCK_ALERTS',
        dedupe_key: `low_stock:${orderId}`,
        payload: { orderId, reference },
      },
    ];
  }

  private async dispatchSettlementNotifications(
    jobs: PaymentNotificationOutboxDescriptor[],
  ) {
    if (!jobs.length) return;
    if (this.notificationsQueue) {
      await this.notificationsQueue.dispatchOutboxJobs(jobs);
      return;
    }

    // Direct fallback only when PaymentNotificationsQueueService isn't injected (unit tests)
    for (const job of jobs) {
      this.executeNotificationJob(job.job_type, job.payload).catch((err) => {
        this.logger.error(
          `Failed to execute notification job ${job.job_type} (${job.dedupe_key})`,
          err,
        );
      });
    }
  }

  async executeNotificationJob(
    jobType: PaymentNotificationJobType,
    payload: Record<string, any>,
  ): Promise<void> {
    if (jobType === 'ORDER_EMAILS') {
      await this.triggerOrderEmails(payload.orderId);
      return;
    }
    if (jobType === 'ORDER_REALTIME_AND_ALERTS') {
      await this.triggerOrderRealtimeAndNotifications(
        payload.orderId,
        payload.reference,
      );
      return;
    }
    if (jobType === 'LOW_STOCK_ALERTS') {
      await this.triggerLowStockAlerts(payload.orderId);
      return;
    }
    if (jobType === 'GUEST_RECEIPT_SMS') {
      if (!this.sms || !payload.contactPhoneE164) return;
      const orderIds: string[] = Array.isArray(payload.orderIds)
        ? payload.orderIds
        : [];
      const orderNums = orderIds
        .map((id) => `ORD-${String(id).slice(-6).toUpperCase()}`)
        .join(', ');
      const amountFormatted = Number(payload.amountGhs || 0).toFixed(2);
      const webBase = (
        process.env.FRONTEND_URL || 'https://verndly.com'
      ).replace(/\/+$/, '');
      const trackUrl = `${webBase}/pay/${payload.paymentId}`;
      const smsBody =
        `Verndly: Payment of GH₵${amountFormatted} received for ${orderNums}. ` +
        `Funds are protected in escrow. Track your order: ${trackUrl}`;
      await this.sms.sendSms(payload.contactPhoneE164, smsBody);
    }
  }

  /**
   * Idempotently repairs a paid online order whose local settlement (order
   * status, stock-hold conversion, or seller escrow ledger) was left incomplete.
   */
  async repairIncompletePaidOrder(orderId: string): Promise<{
    repaired: boolean;
    reason?: string;
  }> {
    const order = await this.paymentsRepository.findOrderWithDetails(orderId);
    if (!order || !order.transaction) {
      return { repaired: false, reason: 'Order or transaction not found' };
    }
    const tx = order.transaction;
    if (isCashTransactionLike(tx)) {
      return { repaired: false, reason: 'Cash order does not enter escrow' };
    }
    if (tx.status !== 'SUCCESS' || isSyntheticProviderRef(tx.provider_ref)) {
      return {
        repaired: false,
        reason: 'Transaction lacks confirmed Paystack provider reference',
      };
    }

    await this.settlePaidOrder(
      order.id,
      tx.id,
      tx.provider_ref ?? undefined,
      tx.reference,
      {
        verifiedAmount: new Prisma.Decimal(
          Number((tx as any).verified_amount ?? tx.amount).toFixed(2),
        ),
        verifiedCurrency: String((tx as any).verified_currency || 'GHS'),
        verifiedAt: (tx as any).verified_at
          ? new Date((tx as any).verified_at)
          : new Date(),
      },
    );

    return { repaired: true };
  }

  private async settlePaidOrder(
    orderId: string,
    transactionId: string,
    paystackTransactionId: string | undefined,
    reference: string,
    verification: {
      verifiedAmount: Prisma.Decimal | number;
      verifiedCurrency: string;
      verifiedAt?: Date;
      reconciledAt?: Date;
    },
  ) {
    if (isSyntheticProviderRef(paystackTransactionId)) {
      throw new BadRequestException(
        'Cannot settle online order without a confirmed gateway provider reference.',
      );
    }

    const outboxJobs = this.buildOrderNotificationOutboxJobs(
      orderId,
      reference,
    );

    if (
      typeof this.paymentsRepository.settlePaidOrderAtomically === 'function'
    ) {
      const settled = await this.paymentsRepository.settlePaidOrderAtomically({
        orderId,
        transactionId,
        reference,
        providerRef: paystackTransactionId!,
        verifiedAmount: verification.verifiedAmount,
        verifiedCurrency: verification.verifiedCurrency.toUpperCase(),
        verifiedAt: verification.verifiedAt ?? new Date(),
        reconciledAt: verification.reconciledAt,
        platformFeePercent: this.platformFeePercent,
        outboxJobs,
      });

      await this.dispatchSettlementNotifications(settled.outboxJobs);

      // When the buyer unticked Escrow Protection on a verified seller, release
      // the seller's net payout immediately after confirmed online settlement.
      if (settled.escrowEnabled === false) {
        await this.releaseEscrowForOrder(orderId, {
          releaseReason: 'DIRECT_NO_ESCROW',
          completeOrder: false,
        }).catch((err: unknown) => {
          this.logger.warn(
            `Immediate direct payout release failed for order ${orderId} (will retry on sweep): ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        });
      }
      return;
    }

    // Fallback for lightweight unit-test repoMocks that mock individual steps
    await this.paymentsRepository.updateTransactionStatus(
      transactionId,
      'SUCCESS',
      paystackTransactionId,
      {
        provider: 'PAYSTACK',
        custody: CUSTODY_PLATFORM_ESCROW,
        verified_at: verification.verifiedAt ?? new Date(),
        verified_amount: verification.verifiedAmount,
        verified_currency: verification.verifiedCurrency.toUpperCase(),
        ...(verification.reconciledAt
          ? { reconciled_at: verification.reconciledAt }
          : {}),
      },
    );

    await this.paymentsRepository.finalizeOrderInventory(orderId);
    await this.createOrderSettlementRecords(transactionId, reference);
    await this.dispatchSettlementNotifications(outboxJobs);
  }

  private async triggerOrderRealtimeAndNotifications(
    orderId: string,
    reference: string,
  ) {
    const order = await this.paymentsRepository.findOrderWithDetails(orderId);
    if (!order) return;

    const orderNumber = `ORD-${order.id.slice(-6).toUpperCase()}`;
    const sellersByUserId = new Map<string, { phone: string | null }>();
    for (const item of order.items as any[]) {
      const seller = item.product?.seller;
      const uid = seller?.user_id;
      if (uid && !sellersByUserId.has(uid)) {
        const phone =
          seller?.user?.phone_e164?.trim() ||
          seller?.whatsapp_number?.trim() ||
          null;
        sellersByUserId.set(uid, { phone });
      }
    }
    const sellerUserIds = Array.from(sellersByUserId.keys());

    const buyerFirstName =
      (order.customer_name || order.buyer?.full_name || 'A customer')
        .trim()
        .split(/\s+/)[0] || 'A customer';
    const numericTotal = Number(order.total_amount);
    const amountSuffix =
      Number.isFinite(numericTotal) && numericTotal > 0
        ? ` (GHS ${numericTotal.toLocaleString('en-GH', { maximumFractionDigits: 2 })})`
        : '';

    // In-app + SMS notifications for ALL sellers (Free & Pro)
    for (const [sellerUserId, { phone }] of sellersByUserId.entries()) {
      await this.notifications.create({
        userId: sellerUserId,
        type: 'ORDER_STATUS_CHANGED',
        title: `Order ${orderNumber} paid`,
        body: `Order ${orderNumber} has been paid and is ready for fulfillment.`,
        link: '/dashboard/orders',
        data: { orderId, reference },
      });

      if (phone && this.sms) {
        const smsMessage =
          `Verndly: New paid order ${orderNumber}${amountSuffix} from ${buyerFirstName}. ` +
          `Open your dashboard to fulfil it.`;
        this.sms
          .sendSms(phone, smsMessage)
          .catch((err) =>
            this.logger.error(
              `Failed to send paid order SMS to seller ${sellerUserId}: ${err}`,
            ),
          );
      }
    }

    // In-app notification for buyer
    if (order.buyer_id) {
      await this.notifications.create({
        userId: order.buyer_id,
        type: 'ORDER_STATUS_CHANGED',
        title: `Payment received for ${orderNumber}`,
        body: `Your payment for order ${orderNumber} was successfully processed.`,
        link: `/orders/${orderId}`,
        data: { orderId, reference },
      });
    }

    // Real-time synchronization event across system (Admin, Seller, Buyer)
    this.orderEvents.emit({
      type: 'order.paid',
      orderId: order.id,
      orderNumber,
      status: 'PAID',
      buyerId: order.buyer_id,
      sellerUserIds,
      total: order.total_amount ? order.total_amount.toString() : '0',
      customerName: order.customer_name || order.buyer?.full_name || 'Customer',
      reference,
      timestamp: new Date().toISOString(),
    });
  }

  private async triggerLowStockAlerts(orderId: string) {
    const low =
      await this.paymentsRepository.findLowStockProductsForOrder(orderId);
    for (const product of low) {
      const email = product.seller?.user?.email;
      if (!email) continue;
      this.emailService
        .sendLowStockEmail(email, product.seller?.store_name || 'Your store', {
          id: product.id,
          title: product.title,
          quantity: product.quantity_available,
          image_url: product.image_urls?.[0] || null,
        })
        .catch((err) =>
          this.logger.error(`Failed to send low-stock email: ${err}`),
        );
    }
  }

  private async triggerOrderEmails(orderId: string) {
    const order = await this.paymentsRepository.findOrderWithDetails(orderId);
    if (!order) return;

    const { buyerOrder, sellerOrders } = buildOrderEmailPayloads(order, {
      itemTitleFallback: 'Unknown Product',
      buyerStoreFallback: 'Verndly seller',
      sellerStoreFallback: 'Your store',
      paymentMethod: order.transaction?.provider || 'Paystack',
      isPaid: true,
      currency: null,
    });

    // 1. Buyer order confirmation & payment receipt (never mail placeholder guest emails)
    if (order.buyer?.email && !isGuestPlaceholderEmail(order.buyer.email)) {
      this.emailService
        .sendOrderConfirmation(order.buyer.email, buyerOrder)
        .catch((err) =>
          this.logger.error(
            `Failed to send order confirmation to ${order.buyer?.email}`,
            err,
          ),
        );

      this.emailService
        .sendPaymentReceiptEmail(order.buyer.email, {
          ...buyerOrder,
          orderId: order.id,
          transactionId: order.transaction?.id,
        })
        .catch((err) =>
          this.logger.error(
            `Failed to send payment receipt to ${order.buyer?.email}`,
            err,
          ),
        );
    }

    // 2. Per-seller alerts — each seller sees only their items + a per-store
    //    total, so the email reads as a real order to that store.
    for (const sellerOrder of sellerOrders) {
      this.emailService
        .sendSellerOrderNotification(sellerOrder.email, sellerOrder.order)
        .catch((err) =>
          this.logger.error(
            `Failed to send seller notification to ${sellerOrder.email}`,
            err,
          ),
        );
    }
  }

  private async processChargeFailed(data: any) {
    const reference = data.reference;
    const guestPayment =
      typeof this.paymentsRepository.findGuestPaymentByReference === 'function'
        ? await this.paymentsRepository.findGuestPaymentByReference(reference)
        : null;
    if (guestPayment) {
      await this.handleGuestChargeFailure(
        guestPayment,
        data?.gateway_response || data?.message,
        'failed',
      );
      return;
    }

    const transaction =
      await this.paymentsRepository.findTransactionByReference(reference);
    if (transaction && transaction.status !== 'FAILED') {
      await this.paymentsRepository.updateTransactionStatus(
        transaction.id,
        'FAILED',
        data.id?.toString(),
      );
      await this.paymentsRepository.updateOrderStatus(
        transaction.order_id,
        'PENDING',
      );
    } else {
      await this.paymentsRepository.markPromotionPaymentFailed(
        reference,
        data.id?.toString(),
      );
    }
  }

  private async processTransferSuccess(data: any) {
    const reference = data.reference as string;
    if (!reference?.startsWith('PAYOUT_')) return;

    let payout = await this.paymentsRepository.getPayoutByReference(reference);
    if (!payout && reference.includes('_')) {
      const parts = reference.split('_');
      for (const part of parts) {
        if (part !== 'PAYOUT' && part !== 'TXN' && part.length > 10) {
          payout = await this.paymentsRepository
            .getPayoutById(part)
            .catch(() => null);
          if (payout) break;
        }
      }
    }

    if (!payout) {
      this.logger.warn(
        `processTransferSuccess: Payout not found for reference ${reference}`,
      );
      return;
    }

    await this.finalizePayoutSuccess(payout.id, {
      provider_ref: data.transfer_code?.toString() || data.id?.toString(),
      processed_at: new Date(),
    });
  }

  private async processTransferFailed(data: any) {
    const reference = data.reference as string;
    if (!reference?.startsWith('PAYOUT_')) return;

    let payout = await this.paymentsRepository.getPayoutByReference(reference);
    if (!payout && reference.includes('_')) {
      const parts = reference.split('_');
      for (const part of parts) {
        if (part !== 'PAYOUT' && part !== 'TXN' && part.length > 10) {
          payout = await this.paymentsRepository
            .getPayoutById(part)
            .catch(() => null);
          if (payout) break;
        }
      }
    }

    if (!payout) return;

    await this.paymentsRepository.updatePayoutStatus(payout.id, 'FAILED', {
      failure_reason: data.reason || 'Transfer failed',
      processed_at: new Date(),
    });
  }

  async createOrderSettlementRecords(transactionId: string, reference: string) {
    const transaction =
      await this.paymentsRepository.findTransactionByReference(reference);
    if (!transaction) {
      throw new NotFoundException(
        `Transaction not found for reference ${reference}`,
      );
    }
    if (transaction.id !== transactionId) {
      throw new BadRequestException(
        'Transaction reference does not match transaction ID.',
      );
    }

    assertConfirmedOnlineCollection(
      transaction,
      (transaction as any).order ?? null,
      'Cannot fund seller escrow wallet',
    );

    const sellerId = await this.paymentsRepository.findSellerByOrder(
      transaction.order_id,
    );
    if (!sellerId) return;

    const gross = computeSellerGrossFromTx(
      transaction.amount,
      (transaction as any)?.order?.escrow_fee,
    );
    const fee = gross.mul(this.platformFeePercent).div(100);
    const net = gross.sub(fee);

    await this.paymentsRepository.postLedgerEntriesAndApplyBalance({
      entries: [
        {
          seller_id: sellerId,
          transaction_id: transactionId,
          reference: `LEDGER_ORDER_CREDIT_${reference}`,
          type: 'CREDIT',
          source_type: 'ORDER',
          amount: gross,
          description: 'Order payment received',
        },
        {
          seller_id: sellerId,
          transaction_id: transactionId,
          reference: `LEDGER_FEE_${reference}`,
          type: 'DEBIT',
          source_type: 'FEE',
          amount: fee,
          description: 'Platform fee',
        },
      ],
      balanceDelta: {
        sellerId,
        pendingDelta: net,
        earnedDelta: gross,
      },
    });
  }

  async getOrCreateTransferRecipient(sellerId: string) {
    const seller = await this.paymentsRepository.getSellerProfile(sellerId);
    if (!seller || !seller.bank_code || !seller.account_number) {
      throw new BadRequestException('Seller bank details incomplete');
    }

    // In a real app we'd store recipient_code on the seller profile to avoid recreating it
    // But Paystack's /transferrecipient is idempotent for the same account details
    try {
      const payload = {
        type: 'nuban',
        name: seller.store_name,
        account_number: seller.account_number,
        bank_code: seller.bank_code,
        currency: 'GHS',
      };
      const { data } = await firstValueFrom(
        this.httpService.post('/transferrecipient', payload),
      );
      return data.data.recipient_code;
    } catch (error: any) {
      this.logger.error(
        `Failed to create transfer recipient for ${sellerId}: ${error.response?.data?.message || error.message}`,
      );
      throw new BadRequestException('Failed to create transfer recipient');
    }
  }

  async processTransferToSeller(
    sellerId: string,
    amount: Prisma.Decimal,
    reference: string,
    reason: string,
  ) {
    const recipientCode = await this.getOrCreateTransferRecipient(sellerId);
    try {
      const payload = {
        source: 'balance',
        amount: Math.round(Number(amount) * 100),
        reference,
        recipient: recipientCode,
        reason,
      };
      const { data } = await firstValueFrom(
        this.httpService.post('/transfer', payload),
      );
      return data.data;
    } catch (error: any) {
      this.logger.error(
        `Failed to initiate transfer ${reference}: ${error.response?.data?.message || error.message}`,
      );
      throw new BadRequestException(
        `Transfer failed: ${error.response?.data?.message || error.message}`,
      );
    }
  }

  async releaseEscrowForOrder(
    orderId: string,
    options?: EscrowReleaseOptions,
  ): Promise<EscrowReleaseResult> {
    if (
      typeof this.paymentsRepository.claimAndReleaseEscrowAtomically ===
      'function'
    ) {
      let result: EscrowReleaseResult;
      try {
        result = await this.paymentsRepository.claimAndReleaseEscrowAtomically({
          orderId,
          platformFeePercent: this.platformFeePercent,
          releaseReason: options?.releaseReason,
          buyerConfirmedAt: options?.buyerConfirmedAt,
          completeOrder: options?.completeOrder ?? false,
          mode: options?.mode ?? 'AUTO',
        });
      } catch (err: any) {
        // Belt-and-suspenders: if a concurrent transaction hit the unique
        // constraint on payouts.transaction_id or payouts.reference, treat
        // as ALREADY_RELEASED (zero duplicate balance movement since the
        // failed transaction rolled back atomically).
        if (err?.code === 'P2002') {
          const order =
            await this.paymentsRepository.findOrderWithDetails(orderId);
          const existing = order?.transaction?.id
            ? await this.paymentsRepository.findPayoutByTransactionId(
                order.transaction.id,
              )
            : null;
          this.logger.log(
            `Escrow already claimed concurrently for order ${orderId}`,
          );
          return {
            outcome: 'ALREADY_RELEASED',
            orderId,
            transactionId: order?.transaction?.id,
            sellerId: existing?.seller_id,
            payout: existing,
            shouldDispatchTransfer: false,
            reason: 'Escrow was concurrently released by another request.',
          };
        }
        throw err;
      }

      if (result.outcome !== 'RELEASED') {
        this.logger.log(
          `Escrow release for order ${orderId}: outcome=${result.outcome}${result.reason ? ` (${result.reason})` : ''}`,
        );
        return result;
      }

      // Dispatch the Paystack transfer strictly AFTER the DB transaction has
      // committed the Payout intent, balance transfer, and order update,
      // using the stable deterministic reference (`PAYOUT_TXN_<txId>`).
      if (result.shouldDispatchTransfer && result.payout && result.sellerId) {
        try {
          await this.processTransferToSeller(
            result.sellerId,
            new Prisma.Decimal(result.payout.amount),
            result.payout.reference,
            'Order Payout',
          );
          // Let the transfer.success webhook finalize payout status
        } catch (error: any) {
          await this.paymentsRepository.updatePayoutStatus(
            result.payout.id,
            'FAILED',
            {
              failure_reason: error?.message || 'Transfer failed',
              processed_at: new Date(),
            },
          );
          result.payout = {
            ...result.payout,
            status: 'FAILED',
            failure_reason: error?.message || 'Transfer failed',
          };
        }
      }

      return result;
    }

    // Fallback for lightweight unit-test repoMocks that don't define claimAndReleaseEscrowAtomically
    const order = await this.paymentsRepository.findOrderWithDetails(orderId);
    if (!order || !order.transaction) {
      return {
        outcome: 'SKIPPED_NOT_FOUND',
        orderId,
        reason: 'Order or payment transaction not found.',
      };
    }
    if (isCashTransactionLike(order.transaction)) {
      return {
        outcome: 'SKIPPED_CASH',
        orderId,
        transactionId: order.transaction.id,
        reason: 'Cash/seller-direct order is not held by platform escrow.',
      };
    }
    const collectionCheck = validateConfirmedOnlineCollection(
      order.transaction,
      order,
    );
    if (!collectionCheck.ok) {
      return {
        outcome: 'SKIPPED_UNELIGIBLE',
        orderId,
        transactionId: order.transaction.id,
        reason: collectionCheck.reason,
      };
    }
    const existingPayout =
      await this.paymentsRepository.findPayoutByTransactionId(
        order.transaction.id,
      );
    if (existingPayout) {
      return {
        outcome: 'ALREADY_RELEASED',
        orderId,
        transactionId: order.transaction.id,
        payout: existingPayout,
      };
    }
    const sellerId = await this.paymentsRepository.findSellerByOrder(orderId);
    if (!sellerId) {
      return {
        outcome: 'SKIPPED_UNELIGIBLE',
        orderId,
        transactionId: order.transaction.id,
        reason: 'Seller not found for order.',
      };
    }
    const gross = new Prisma.Decimal(order.transaction.amount);
    const fee = gross.mul(this.platformFeePercent).div(100);
    const net = gross.sub(fee);
    const payout = await this.createPayoutFromTransaction(
      order.transaction.id,
      sellerId,
      net,
      options?.mode ?? 'AUTO',
    );
    await this.paymentsRepository.postLedgerEntriesAndApplyBalance({
      entries: [
        {
          seller_id: sellerId,
          transaction_id: order.transaction.id,
          payout_id: payout.id,
          reference: `LEDGER_ESCROW_RELEASE_${order.transaction.id}`,
          type: 'CREDIT',
          source_type: 'ADJUSTMENT',
          amount: net,
          description: 'Escrow released from pending to available balance',
          metadata: { action: 'escrow_release', bucket_transfer: true },
        },
      ],
      balanceDelta: {
        sellerId,
        pendingDelta: net.negated(),
        availableDelta: net,
      },
    });
    return {
      outcome: 'RELEASED',
      orderId,
      transactionId: order.transaction.id,
      sellerId,
      payout,
    };
  }

  private async assertPayoutBackedByOnlineCollection(payout: {
    id?: string;
    transaction_id?: string | null;
    amount?: Prisma.Decimal | number | string | null;
  }) {
    if (!payout?.transaction_id) return;
    const tx = await this.paymentsRepository.getTransactionById(
      payout.transaction_id,
    );
    if (!tx) {
      throw new BadRequestException(
        'Payout references a non-existent payment transaction.',
      );
    }
    assertConfirmedOnlineCollection(
      tx,
      (tx as any).order ?? null,
      'Cannot execute payout for unverified or cash transaction',
    );
    if (
      typeof this.paymentsRepository.findLedgerEntryByReference === 'function'
    ) {
      const fundingEntry =
        await this.paymentsRepository.findLedgerEntryByReference(
          `LEDGER_ORDER_CREDIT_${tx.reference}`,
        );
      if (!fundingEntry) {
        throw new BadRequestException(
          'Cannot execute payout: transaction has no confirmed online escrow funding record.',
        );
      }
    }
    if (
      payout.amount != null &&
      toPesewas(payout.amount) > toPesewas(tx.amount)
    ) {
      throw new BadRequestException(
        'Cannot execute payout: payout amount exceeds verified transaction collection.',
      );
    }
  }

  private async createPayoutFromTransaction(
    transactionId: string,
    sellerId: string,
    amount: Prisma.Decimal,
    mode: 'AUTO' | 'MANUAL',
  ) {
    if (typeof this.paymentsRepository.getTransactionById === 'function') {
      const tx =
        await this.paymentsRepository.getTransactionById(transactionId);
      assertConfirmedOnlineCollection(
        tx,
        (tx as any)?.order ?? null,
        'Cannot create payout',
      );
      if (toPesewas(amount) > toPesewas((tx as any).amount)) {
        throw new BadRequestException(
          'Cannot create payout: payout amount exceeds verified transaction collection.',
        );
      }
      if (
        typeof this.paymentsRepository.findLedgerEntryByReference === 'function'
      ) {
        const fundingEntry =
          await this.paymentsRepository.findLedgerEntryByReference(
            `LEDGER_ORDER_CREDIT_${(tx as any).reference}`,
          );
        if (!fundingEntry) {
          throw new BadRequestException(
            'Cannot create payout: transaction has no confirmed online escrow funding record.',
          );
        }
      }
    }

    const seller = await this.paymentsRepository.getSellerProfile(sellerId);
    const isEligibleForAuto =
      mode === 'AUTO' &&
      Boolean(
        seller?.paystack_subaccount_code &&
        seller?.bank_code &&
        seller?.account_number,
      );

    const payout = await this.paymentsRepository.createPayout({
      seller_id: sellerId,
      transaction_id: transactionId,
      reference: `PAYOUT_TXN_${transactionId.toString()}`,
      amount,
      mode: isEligibleForAuto ? 'AUTO' : 'MANUAL',
      status: isEligibleForAuto ? 'PROCESSING' : 'PENDING',
      ...(isEligibleForAuto
        ? {}
        : {
            failure_reason:
              'Seller payout setup incomplete; queued for manual processing',
          }),
    });

    await this.paymentsRepository.updateTransactionPayoutStatus(
      transactionId,
      'PROCESSING',
    );

    if (isEligibleForAuto) {
      try {
        await this.processTransferToSeller(
          sellerId,
          amount,
          payout.reference,
          'Order Payout',
        );
        // Let the webhook handle marking it as SUCCESS
      } catch (error: any) {
        await this.paymentsRepository.updatePayoutStatus(payout.id, 'FAILED', {
          failure_reason: error.message,
          processed_at: new Date(),
        });
      }
    }

    return payout;
  }

  async resolveBankAccount(bankCode: string, accountNumber: string) {
    const cleanBank = (bankCode || '').trim().toUpperCase();
    const cleanAcct = (accountNumber || '').replace(/[\s-]/g, '').trim();

    if (!cleanBank) {
      throw new BadRequestException(
        'Bank or Mobile Money provider code is required.',
      );
    }
    if (!/^\d{9,16}$/.test(cleanAcct)) {
      throw new BadRequestException(
        'Account or Mobile Money number must contain 9 to 16 digits.',
      );
    }

    try {
      const { data } = await firstValueFrom(
        this.httpService.get('/bank/resolve', {
          params: {
            account_number: cleanAcct,
            bank_code: cleanBank,
          },
        }),
      );
      if (data?.status === true && data?.data?.account_name) {
        return {
          verified: true,
          account_name: String(data.data.account_name),
          account_number: String(data.data.account_number || cleanAcct),
          bank_code: cleanBank,
        };
      }
      throw new BadRequestException(
        data?.message || 'Could not resolve this account with Paystack.',
      );
    } catch (error: any) {
      if (error instanceof BadRequestException) throw error;
      const status = error?.response?.status;
      const msg =
        error?.response?.data?.message ||
        error?.message ||
        'Unable to verify account with Paystack.';
      if (status && status >= 400 && status < 500) {
        throw new BadRequestException(msg);
      }
      this.logger.warn(
        `Paystack account resolution unavailable (${cleanBank}): ${msg}`,
      );
      return {
        verified: false,
        account_name: null,
        account_number: cleanAcct,
        bank_code: cleanBank,
        warning: msg,
      };
    }
  }

  async createSubaccount(
    sellerId: string,
    opts?: { forceUpdate?: boolean; throwOnError?: boolean; actor?: Actor },
  ): Promise<{
    ok: boolean;
    subaccount_code: string | null;
    action: 'created' | 'updated' | 'existing' | 'failed';
    error?: string;
  }> {
    const seller = await this.paymentsRepository.getSellerProfile(sellerId);

    if (!seller) {
      const msg = `Seller profile not found: ${sellerId}`;
      this.logger.error(msg);
      if (opts?.throwOnError) throw new NotFoundException(msg);
      return { ok: false, subaccount_code: null, action: 'failed', error: msg };
    }

    if (seller.paystack_subaccount_code && !opts?.forceUpdate) {
      this.logger.log(
        `Seller ${sellerId} already has a subaccount: ${seller.paystack_subaccount_code}`,
      );
      return {
        ok: true,
        subaccount_code: seller.paystack_subaccount_code,
        action: 'existing',
      };
    }

    const cleanBank = (seller.bank_code || '').trim();
    const cleanAcct = (seller.account_number || '')
      .replace(/[\s-]/g, '')
      .trim();

    if (!cleanBank || !cleanAcct) {
      const errorMsg = 'Missing payout details (bank_code or account_number)';
      this.logger.warn(
        `Cannot sync subaccount for seller ${sellerId}: ${errorMsg}`,
      );
      await this.handleSubaccountFailure(sellerId, errorMsg);
      if (opts?.throwOnError) throw new BadRequestException(errorMsg);
      return {
        ok: false,
        subaccount_code: null,
        action: 'failed',
        error: errorMsg,
      };
    }

    if (!/^\d{9,16}$/.test(cleanAcct)) {
      const errorMsg =
        'Account / Mobile Money number must contain 9 to 16 digits with no letters.';
      await this.handleSubaccountFailure(sellerId, errorMsg);
      if (opts?.throwOnError) throw new BadRequestException(errorMsg);
      return {
        ok: false,
        subaccount_code: null,
        action: 'failed',
        error: errorMsg,
      };
    }

    const payload = {
      business_name: seller.store_name,
      settlement_bank: cleanBank,
      account_number: cleanAcct,
      percentage_charge: this.platformFeePercent,
      description: `Subaccount for ${seller.store_name}`,
    };

    // If a subaccount already exists and forceUpdate is requested, update it in place on Paystack
    if (seller.paystack_subaccount_code && opts?.forceUpdate) {
      try {
        await firstValueFrom(
          this.httpService.put(
            `/subaccount/${seller.paystack_subaccount_code}`,
            payload,
          ),
        );
        const retry =
          await this.paymentsRepository.findPendingSubaccountRetry(sellerId);
        if (retry) {
          await this.paymentsRepository.updateSubaccountRetry(retry.id, {
            status: 'COMPLETED',
          });
        }
        this.auditLogs.record({
          actorId: opts?.actor?.id,
          actorRole: opts?.actor?.role,
          action: 'subaccount.updated',
          entityType: 'seller_profile',
          entityId: sellerId,
          after: {
            paystack_subaccount_code: seller.paystack_subaccount_code,
            bank_code: cleanBank,
            account_last4: cleanAcct.slice(-4),
          },
          ip: opts?.actor?.ip,
          userAgent: opts?.actor?.userAgent,
        });
        this.logger.log(
          `Paystack subaccount updated for seller ${sellerId}: ${seller.paystack_subaccount_code}`,
        );
        return {
          ok: true,
          subaccount_code: seller.paystack_subaccount_code,
          action: 'updated',
        };
      } catch (updateErr: any) {
        const status = updateErr?.response?.status;
        const msg =
          updateErr?.response?.data?.message ||
          updateErr?.message ||
          'Update failed';
        // If Paystack reports invalid bank/account (400/422), surface it instead of masking
        if (status && status >= 400 && status < 500 && status !== 404) {
          await this.handleSubaccountFailure(sellerId, msg);
          if (opts?.throwOnError) {
            throw new BadRequestException(
              `Paystack rejected these payout details: ${msg}`,
            );
          }
          return {
            ok: false,
            subaccount_code: null,
            action: 'failed',
            error: msg,
          };
        }
        this.logger.warn(
          `In-place Paystack subaccount update failed for ${sellerId} (${msg}); attempting fresh creation`,
        );
      }
    }

    try {
      const { data } = await firstValueFrom(
        this.httpService.post('/subaccount', payload),
      );

      const subaccountCode = data?.data?.subaccount_code;
      if (!subaccountCode) {
        throw new Error('Paystack did not return a subaccount_code');
      }

      await this.paymentsRepository.updateSellerSubaccount(
        sellerId,
        subaccountCode,
      );

      // If there was a pending retry, mark it as completed
      const retry =
        await this.paymentsRepository.findPendingSubaccountRetry(sellerId);
      if (retry) {
        await this.paymentsRepository.updateSubaccountRetry(retry.id, {
          status: 'COMPLETED',
        });
      }

      this.auditLogs.record({
        actorId: opts?.actor?.id,
        actorRole: opts?.actor?.role,
        action: 'subaccount.created',
        entityType: 'seller_profile',
        entityId: sellerId,
        after: {
          paystack_subaccount_code: subaccountCode,
          bank_code: cleanBank,
          account_last4: cleanAcct.slice(-4),
        },
        ip: opts?.actor?.ip,
        userAgent: opts?.actor?.userAgent,
      });

      this.logger.log(
        `Paystack subaccount created for seller ${sellerId}: ${subaccountCode}`,
      );
      return {
        ok: true,
        subaccount_code: subaccountCode,
        action: 'created',
      };
    } catch (error: any) {
      const status = error?.response?.status;
      const errorMsg =
        error?.response?.data?.message ||
        error?.message ||
        'Paystack subaccount error';
      this.logger.error(
        `Failed to create Paystack subaccount for seller ${sellerId}: ${errorMsg}`,
      );
      await this.handleSubaccountFailure(sellerId, errorMsg);

      // Surface Paystack 4xx validation errors when requested so onboarding/settings can fix typos immediately
      if (opts?.throwOnError && status && status >= 400 && status < 500) {
        throw new BadRequestException(
          `Paystack could not verify your payout account: ${errorMsg}`,
        );
      }

      return {
        ok: false,
        subaccount_code: null,
        action: 'failed',
        error: errorMsg,
      };
    }
  }

  /**
   * Handle subaccount creation failure by logging and updating retry record.
   */
  private async handleSubaccountFailure(sellerId: string, errorMsg: string) {
    const existingRetry =
      await this.paymentsRepository.findPendingSubaccountRetry(sellerId);

    if (existingRetry) {
      await this.paymentsRepository.updateSubaccountRetry(existingRetry.id, {
        attempts: existingRetry.attempts + 1,
        last_error: errorMsg,
        status: existingRetry.attempts + 1 >= 5 ? 'FAILED' : 'PENDING',
      });
    } else {
      await this.paymentsRepository.createSubaccountRetry(sellerId, errorMsg);
    }
  }

  async listTransactions(params: {
    userRole: string;
    userId: string;
    status?: string;
    page?: number;
    limit?: number;
  }) {
    const page = params.page || 1;
    const limit = params.limit || 20;
    let sellerId: string | undefined = undefined;

    if (params.userRole === 'SELLER') {
      const seller = await this.paymentsRepository.getSellerProfileByUserId(
        params.userId,
      );
      if (!seller) throw new NotFoundException('Seller profile not found');
      sellerId = seller.id;
    }

    return this.paymentsRepository.listTransactions({
      sellerId,
      status: params.status,
      page,
      limit,
    });
  }

  async getTransactionDetails(id: string) {
    const transaction = await this.paymentsRepository.getTransactionById(id);
    if (!transaction) throw new NotFoundException('Transaction not found');
    return transaction;
  }

  async reconcileTransaction(id: string, status: string, actor?: Actor) {
    const tx = await this.paymentsRepository.getTransactionById(id);
    if (!tx) throw new NotFoundException('Transaction not found');

    if (isCashTransactionLike(tx)) {
      throw new BadRequestException(
        'Cash transactions are collected directly by the seller and cannot enter online reconciliation or escrow settlement.',
      );
    }

    const normalized = String(status ?? '')
      .trim()
      .toUpperCase();
    if (normalized !== 'SUCCESS' && normalized !== 'FAILED') {
      throw new BadRequestException(
        'Reconciliation status must be either SUCCESS or FAILED.',
      );
    }

    if (normalized === 'FAILED') {
      if (tx.status === 'SUCCESS') {
        throw new BadRequestException(
          'Confirmed paid transactions cannot be force-marked FAILED. Issue a refund instead.',
        );
      }
      const updated = await this.paymentsRepository.reconcileTransaction(
        id,
        'FAILED',
      );
      this.auditLogs
        .record({
          actorId: actor?.id,
          actorRole: actor?.role,
          action: 'transaction.admin_reconcile',
          entityType: 'transaction',
          entityId: id,
          before: { status: tx.status },
          after: { status: 'FAILED' },
          ip: actor?.ip,
          userAgent: actor?.userAgent,
        })
        .catch(() => {});
      return updated;
    }

    // normalized === 'SUCCESS': verify live against Paystack before funding escrow
    const gatewayResponse = await this.getProvider(
      tx.provider || 'PAYSTACK',
    ).verifyTransaction(tx.reference);
    const verified = assertVerifiedPaystackGatewayPayload({
      gatewayResponse,
      expectedReference: tx.reference,
      expectedAmountGhs: (tx as any).order?.total_amount ?? tx.amount,
      expectedCurrency: 'GHS',
      expectedOrderId: tx.order_id,
    });

    const reconciledAt = new Date();
    if (tx.status !== 'SUCCESS') {
      await this.settlePaidOrder(
        tx.order_id,
        tx.id,
        verified.providerRef,
        tx.reference,
        {
          verifiedAmount: verified.verifiedAmountGhs,
          verifiedCurrency: verified.verifiedCurrency,
          verifiedAt: verified.verifiedAt,
          reconciledAt,
        },
      );
    } else {
      await this.paymentsRepository.updateTransactionStatus(
        tx.id,
        'SUCCESS',
        verified.providerRef,
        {
          provider: 'PAYSTACK',
          custody: CUSTODY_PLATFORM_ESCROW,
          verified_at: verified.verifiedAt,
          verified_amount: verified.verifiedAmountGhs,
          verified_currency: verified.verifiedCurrency,
          reconciled_at: reconciledAt,
        },
      );
    }

    this.auditLogs
      .record({
        actorId: actor?.id,
        actorRole: actor?.role,
        action: 'transaction.admin_reconcile',
        entityType: 'transaction',
        entityId: id,
        before: { status: tx.status },
        after: {
          status: 'SUCCESS',
          provider_ref: verified.providerRef,
        },
        ip: actor?.ip,
        userAgent: actor?.userAgent,
      })
      .catch(() => {});

    return (await this.paymentsRepository.getTransactionById(id)) ?? tx;
  }

  async listPayouts(params: {
    userRole: string;
    userId: string;
    status?: string;
    page?: number;
    limit?: number;
  }) {
    const page = params.page || 1;
    const limit = params.limit || 20;
    let sellerId: string | undefined = undefined;
    if (params.userRole === 'SELLER') {
      const seller = await this.paymentsRepository.getSellerProfileByUserId(
        params.userId,
      );
      if (!seller) throw new NotFoundException('Seller profile not found');
      sellerId = seller.id;
    }
    return this.paymentsRepository.listPayouts({
      sellerId,
      status: params.status,
      page,
      limit,
    });
  }

  async retryPayout(id: string, actor?: Actor) {
    const payout = await this.paymentsRepository.getPayoutById(id);
    if (!payout) throw new NotFoundException('Payout not found');
    await this.assertPayoutBackedByOnlineCollection(payout);
    const updated = await this.paymentsRepository.updatePayoutStatus(
      id,
      'PROCESSING',
    );
    this.auditLogs.record({
      actorId: actor?.id,
      actorRole: actor?.role,
      action: 'payout.retry',
      entityType: 'payout',
      entityId: id,
      before: { status: (payout as any).status },
      after: { status: 'PROCESSING' },
      metadata: {
        amount: (payout as any).amount?.toString?.(),
        seller_id: (payout as any).seller_id,
      },
      ip: actor?.ip,
      userAgent: actor?.userAgent,
    });
    return updated;
  }

  async processManualPayout(id: string, actor?: Actor) {
    const payout = await this.paymentsRepository.getPayoutById(id);
    if (!payout) throw new NotFoundException('Payout not found');
    await this.assertPayoutBackedByOnlineCollection(payout);
    const meta = ((payout as any).metadata || {}) as Record<string, any>;
    if (meta.on_hold) {
      throw new BadRequestException(
        'This payout is currently on hold. Release the hold before processing.',
      );
    }
    if (meta.cancelled) {
      throw new BadRequestException(
        'This payout was cancelled and cannot be processed.',
      );
    }
    if (
      (payout as any).status === 'SUCCESS' ||
      (payout as any).status === 'PROCESSING'
    ) {
      throw new BadRequestException(
        'Payout is already processed or processing',
      );
    }

    // Attempt transfer
    await this.paymentsRepository.updatePayoutStatus(id, 'PROCESSING');

    try {
      await this.processTransferToSeller(
        (payout as any).seller_id,
        (payout as any).amount,
        payout.reference,
        'Manual Payout',
      );

      this.auditLogs.record({
        actorId: actor?.id,
        actorRole: actor?.role,
        action: 'payout.process_manual',
        entityType: 'payout',
        entityId: id,
        before: { status: (payout as any).status },
        after: { status: 'PROCESSING' },
        metadata: { amount: (payout as any).amount?.toString() },
        ip: actor?.ip,
        userAgent: actor?.userAgent,
      });

      return { status: 'PROCESSING', message: 'Transfer initiated' };
    } catch (error: any) {
      await this.paymentsRepository.updatePayoutStatus(id, 'FAILED', {
        failure_reason: error?.message || 'Transfer failed',
      });
      if (error instanceof HttpException) {
        throw error;
      }
      this.logger.error(
        `Manual payout ${id} failed: ${error?.message || String(error)}`,
        error?.stack,
      );
      throw new BadRequestException('Failed to initiate payout transfer.');
    }
  }

  async runManualPayoutQueue(actor?: Actor) {
    const queue = await this.paymentsRepository.listPayouts({
      status: 'PENDING',
      page: 1,
      limit: 100,
    });

    let processed = 0;
    let skippedOnHold = 0;
    for (const item of queue.items) {
      const meta = ((item as any).metadata || {}) as Record<string, any>;
      if (meta.on_hold || meta.cancelled) {
        skippedOnHold++;
        continue;
      }
      try {
        await this.processManualPayout(item.id, actor);
        processed++;
      } catch (err) {
        this.logger.error(
          `Failed to process manual payout ${item.id} from queue`,
          err,
        );
      }
    }

    this.auditLogs.record({
      actorId: actor?.id,
      actorRole: actor?.role,
      action: 'payout.run_queue',
      entityType: 'payout',
      entityId: null,
      metadata: {
        processed,
        skippedOnHold,
        ids: queue.items.map((i: any) => i.id),
      },
      ip: actor?.ip,
      userAgent: actor?.userAgent,
    });
    return { processed, skippedOnHold };
  }

  async holdPayout(id: string, reason: string, actor?: Actor) {
    const payout = await this.paymentsRepository.getPayoutById(id);
    if (!payout) throw new NotFoundException('Payout not found');
    if (payout.status === 'SUCCESS') {
      throw new BadRequestException(
        'Completed payouts cannot be placed on hold.',
      );
    }
    const cleanReason =
      (reason || '').trim() || 'Placed on administrative hold';
    const nextMeta = {
      ...(((payout as any).metadata || {}) as Record<string, any>),
      on_hold: true,
      hold_reason: cleanReason,
      held_at: new Date().toISOString(),
      held_by: actor?.id || 'ADMIN',
    };
    const updated = await this.paymentsRepository.updatePayoutStatus(
      id,
      payout.status === 'FAILED' ? 'FAILED' : 'PENDING',
      {
        failure_reason: `ON HOLD: ${cleanReason}`,
        metadata: nextMeta,
      },
    );
    this.auditLogs.record({
      actorId: actor?.id,
      actorRole: actor?.role,
      action: 'payout.hold',
      entityType: 'payout',
      entityId: id,
      reason: cleanReason,
      before: { status: payout.status, on_hold: false },
      after: { status: updated.status, on_hold: true },
      ip: actor?.ip,
      userAgent: actor?.userAgent,
    });
    return updated;
  }

  async releasePayoutHold(id: string, actor?: Actor) {
    const payout = await this.paymentsRepository.getPayoutById(id);
    if (!payout) throw new NotFoundException('Payout not found');
    const prevMeta = ((payout as any).metadata || {}) as Record<string, any>;
    const nextMeta = {
      ...prevMeta,
      on_hold: false,
      released_at: new Date().toISOString(),
      released_by: actor?.id || 'ADMIN',
    };
    const updated = await this.paymentsRepository.updatePayoutStatus(
      id,
      payout.status === 'SUCCESS' ? 'SUCCESS' : 'PENDING',
      {
        failure_reason: null,
        metadata: nextMeta,
      },
    );
    this.auditLogs.record({
      actorId: actor?.id,
      actorRole: actor?.role,
      action: 'payout.release_hold',
      entityType: 'payout',
      entityId: id,
      before: { status: payout.status, on_hold: Boolean(prevMeta.on_hold) },
      after: { status: updated.status, on_hold: false },
      ip: actor?.ip,
      userAgent: actor?.userAgent,
    });
    return updated;
  }

  async cancelPayout(id: string, reason: string, actor?: Actor) {
    const payout = await this.paymentsRepository.getPayoutById(id);
    if (!payout) throw new NotFoundException('Payout not found');
    if (payout.status === 'SUCCESS') {
      throw new BadRequestException('Completed payouts cannot be cancelled.');
    }
    const cleanReason = (reason || '').trim();
    if (!cleanReason) {
      throw new BadRequestException('A cancellation reason is required.');
    }
    const nextMeta = {
      ...(((payout as any).metadata || {}) as Record<string, any>),
      on_hold: false,
      cancelled: true,
      cancel_reason: cleanReason,
      cancelled_at: new Date().toISOString(),
      cancelled_by: actor?.id || 'ADMIN',
    };
    const updated = await this.paymentsRepository.updatePayoutStatus(
      id,
      'FAILED',
      {
        failure_reason: `CANCELLED: ${cleanReason}`,
        metadata: nextMeta,
      },
    );
    this.auditLogs.record({
      actorId: actor?.id,
      actorRole: actor?.role,
      action: 'payout.cancel',
      entityType: 'payout',
      entityId: id,
      reason: cleanReason,
      before: { status: payout.status },
      after: { status: 'FAILED', cancelled: true },
      ip: actor?.ip,
      userAgent: actor?.userAgent,
    });
    return updated;
  }

  async markPayoutSettledOffline(
    id: string,
    payload: { external_ref?: string; note?: string },
    actor?: Actor,
  ) {
    const payout = await this.paymentsRepository.getPayoutById(id);
    if (!payout) throw new NotFoundException('Payout not found');
    await this.assertPayoutBackedByOnlineCollection(payout);
    if (payout.status === 'SUCCESS') {
      throw new BadRequestException(
        'This payout is already marked as settled.',
      );
    }
    const ref = (payload?.external_ref || '').trim() || `OFFLINE_${Date.now()}`;
    const nextMeta = {
      ...(((payout as any).metadata || {}) as Record<string, any>),
      on_hold: false,
      settled_offline: true,
      settled_offline_ref: ref,
      settled_offline_note: (payload?.note || '').trim() || undefined,
      settled_by: actor?.id || 'ADMIN',
    };
    await this.paymentsRepository.updatePayoutStatus(id, 'PROCESSING', {
      provider_ref: ref,
      failure_reason: null,
      metadata: nextMeta,
    });
    const finalized = await this.finalizePayoutSuccess(id, {
      provider_ref: ref,
      processed_at: new Date(),
    });
    this.auditLogs.record({
      actorId: actor?.id,
      actorRole: actor?.role,
      action: 'payout.mark_settled_offline',
      entityType: 'payout',
      entityId: id,
      reason: payload?.note,
      before: { status: payout.status },
      after: { status: 'SUCCESS', provider_ref: ref },
      ip: actor?.ip,
      userAgent: actor?.userAgent,
    });
    return finalized;
  }

  async createManualAdminPayout(
    input: {
      seller_id: string;
      amount: number;
      reason: string;
      execute_now?: boolean;
    },
    actor?: Actor,
  ) {
    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Payout amount must be a positive number.');
    }
    const reason = (input.reason || '').trim();
    if (!reason) {
      throw new BadRequestException(
        'Please provide a reason/note for this manual payout.',
      );
    }
    const seller = await this.paymentsRepository.getSellerProfile(
      input.seller_id,
    );
    if (!seller) {
      throw new NotFoundException('Seller store not found.');
    }
    if (!seller.bank_code || !seller.account_number) {
      throw new BadRequestException(
        `${seller.store_name} does not have bank/MoMo payout details configured yet.`,
      );
    }

    const reference = `MAN_PAY_${Date.now()}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const payout = await this.paymentsRepository.createPayout({
      seller_id: seller.id,
      reference,
      amount: new Prisma.Decimal(amount.toFixed(2)),
      mode: 'MANUAL',
      status: 'PENDING',
      metadata: {
        created_by_admin: actor?.id || 'ADMIN',
        admin_reason: reason,
        ad_hoc: true,
      },
    });

    this.auditLogs.record({
      actorId: actor?.id,
      actorRole: actor?.role,
      action: 'payout.create_manual',
      entityType: 'payout',
      entityId: payout.id,
      reason,
      after: {
        seller_id: seller.id,
        store_name: seller.store_name,
        amount: amount.toFixed(2),
        reference,
        execute_now: Boolean(input.execute_now),
      },
      ip: actor?.ip,
      userAgent: actor?.userAgent,
    });

    if (input.execute_now) {
      const execResult = await this.processManualPayout(payout.id, actor);
      return { payout, execution: execResult };
    }
    return { payout };
  }

  async resendPayoutReceipt(id: string, actor?: Actor) {
    const payout = await this.paymentsRepository.getPayoutById(id);
    if (!payout) throw new NotFoundException('Payout not found');
    if (payout.status !== 'SUCCESS') {
      throw new BadRequestException(
        'Receipts can only be resent for completed payouts.',
      );
    }
    await this.sendPayoutReceipt(id, payout);
    this.auditLogs.record({
      actorId: actor?.id,
      actorRole: actor?.role,
      action: 'payout.resend_receipt',
      entityType: 'payout',
      entityId: id,
      ip: actor?.ip,
      userAgent: actor?.userAgent,
    });
    return {
      success: true,
      message: 'Payout receipt email re-sent to the seller.',
    };
  }

  async listSubaccounts(params: {
    search?: string;
    status?: string;
    page?: number;
    limit?: number;
  }) {
    return this.paymentsRepository.listSellerSubaccounts({
      search: params.search,
      status: params.status,
      page: params.page || 1,
      limit: params.limit || 50,
    });
  }

  async retryAllFailedSubaccounts(actor?: Actor) {
    const candidates = await this.paymentsRepository.findRetryableSubaccounts();
    let synced = 0;
    let failed = 0;
    const errors: Array<{
      seller_id: string;
      store_name: string;
      error: string;
    }> = [];

    for (const s of candidates) {
      const res = await this.createSubaccount(s.id, {
        forceUpdate: true,
        throwOnError: false,
        actor,
      });
      if (res.ok) {
        synced++;
      } else {
        failed++;
        errors.push({
          seller_id: s.id,
          store_name: s.store_name,
          error: res.error || 'Unknown error',
        });
      }
    }

    return {
      total: candidates.length,
      synced,
      failed,
      errors,
    };
  }

  async refundByTransactionId(
    transactionId: string,
    body: { amount?: number; reason?: string; idempotencyKey?: string },
    actor?: Actor,
  ) {
    const txn = await this.paymentsRepository.getTransactionById(transactionId);
    if (!txn) {
      throw new NotFoundException('Transaction not found.');
    }
    return this.refundTransaction({
      orderId: txn.order_id,
      amount: body?.amount,
      reason: body?.reason || 'Refund initiated by Super Admin',
      idempotencyKey: body?.idempotencyKey,
      actor,
    });
  }

  async finalizePayoutSuccess(
    payoutId: string,
    details?: { provider_ref?: string; processed_at?: Date },
  ) {
    const payout = await this.paymentsRepository.getPayoutById(payoutId);
    if (!payout) {
      this.logger.warn(`finalizePayoutSuccess: Payout not found ${payoutId}`);
      return null;
    }

    const processedAt = details?.processed_at || new Date();
    const providerRef = details?.provider_ref || payout.provider_ref;

    const updatedPayout = await this.paymentsRepository.updatePayoutStatus(
      payoutId,
      'SUCCESS',
      {
        provider_ref: providerRef || undefined,
        processed_at: processedAt,
      },
    );

    if (payout.transaction_id) {
      await this.paymentsRepository.updateTransactionPayoutStatus(
        payout.transaction_id,
        'SUCCESS',
      );
    }

    // Atomically commit payout ledger debit + balance snapshot update (idempotent by reference)
    const ledgerRef = `LEDGER_PAYOUT_${payout.reference}`;
    const decimalAmount = new Prisma.Decimal(payout.amount);
    await this.paymentsRepository.postLedgerEntriesAndApplyBalance({
      entries: [
        {
          seller_id: payout.seller_id,
          payout_id: payout.id,
          transaction_id: payout.transaction_id || undefined,
          reference: ledgerRef,
          type: 'DEBIT',
          source_type: 'PAYOUT',
          amount: decimalAmount,
          description: 'Payout disbursement processed',
        },
      ],
      balanceDelta: {
        sellerId: payout.seller_id,
        availableDelta: decimalAmount.negated(),
        withdrawnDelta: decimalAmount,
      },
    });

    // Send receipt email & in-app notification to the seller
    await this.sendPayoutReceipt(payoutId, {
      ...payout,
      provider_ref: providerRef,
      processed_at: processedAt,
    });

    return updatedPayout;
  }

  async sendPayoutReceipt(payoutId: string, preloadedPayout?: any) {
    try {
      const payout = preloadedPayout?.seller?.user
        ? preloadedPayout
        : await this.paymentsRepository.getPayoutById(payoutId);

      if (!payout) {
        this.logger.warn(
          `Cannot send payout receipt: payout ${payoutId} not found`,
        );
        return;
      }

      const seller = payout.seller;
      if (!seller) {
        this.logger.warn(
          `Cannot send payout receipt: seller not found for payout ${payoutId}`,
        );
        return;
      }

      const sellerUser =
        seller.user ||
        (await this.paymentsRepository.findUserById(seller.user_id));

      const recipientEmail = sellerUser?.email;
      if (!recipientEmail) {
        this.logger.warn(
          `Cannot send payout receipt: no email found for seller user ${seller.user_id}`,
        );
        return;
      }

      const netAmount = Number(payout.amount || 0);
      const grossAmount = payout.transaction?.amount
        ? Number(payout.transaction.amount)
        : Number((netAmount / 0.96).toFixed(2));
      const platformFee = Number((grossAmount * 0.04).toFixed(2));

      const orderNumber = payout.transaction?.order?.id
        ? `ORD-${payout.transaction.order.id.slice(-6).toUpperCase()}`
        : undefined;

      await this.emailService.sendPayoutSentEmail(recipientEmail, {
        storeName: seller.store_name,
        sellerName: sellerUser?.full_name || seller.store_name,
        amount: netAmount.toFixed(2),
        currency: payout.currency || 'GHS',
        reference: payout.reference,
        providerRef: payout.provider_ref || undefined,
        bankName: seller.bank_name || undefined,
        accountNumber: seller.account_number || undefined,
        accountLastFour: seller.account_number?.slice(-4) || undefined,
        mode: payout.mode,
        grossAmount: grossAmount.toFixed(2),
        platformFee: platformFee.toFixed(2),
        orderNumber,
        orderId: payout.transaction?.order?.id,
        storeLink: seller.store_link,
        processedAt: payout.processed_at ?? new Date(),
      });

      this.logger.log(
        `Payout receipt email successfully sent to ${recipientEmail} for reference ${payout.reference}`,
      );

      // In-app dashboard notification for the seller
      if (seller.user_id) {
        const symbol =
          payout.currency === 'GHS' ? 'GH¢' : payout.currency || 'GH¢';
        const formattedAmount = `${symbol} ${netAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        await this.notifications.create({
          userId: seller.user_id,
          type: 'PAYMENT_RECEIVED',
          title: `Payout of ${formattedAmount} sent`,
          body: `Your payout of ${formattedAmount} for ${seller.store_name} has been disbursed to your account.`,
          link: '/dashboard/transactions',
        });
      }
    } catch (err) {
      this.logger.error(
        `Failed to send payout receipt email for ${payoutId}: ${err}`,
      );
    }
  }

  async getUnifiedHistory(params: {
    userRole: string;
    userId: string;
    page?: number;
    limit?: number;
  }) {
    const page = params.page || 1;
    const limit = params.limit || 20;
    let sellerId: string | undefined = undefined;

    if (params.userRole === 'SELLER') {
      const seller = await this.paymentsRepository.getSellerProfileByUserId(
        params.userId,
      );
      if (!seller) throw new NotFoundException('Seller profile not found');
      sellerId = seller.id;
    }
    return this.paymentsRepository.listHistory({
      sellerId,
      page,
      limit,
    });
  }

  async listPromotionPayments(params: {
    userRole: string;
    userId: string;
    status?: string;
    page?: number;
    limit?: number;
  }) {
    const page = params.page || 1;
    const limit = params.limit || 20;
    let sellerId: string | undefined = undefined;

    if (params.userRole === 'SELLER') {
      const seller = await this.paymentsRepository.getSellerProfileByUserId(
        params.userId,
      );
      if (!seller) throw new NotFoundException('Seller profile not found');
      sellerId = seller.id;
    }

    return this.paymentsRepository.listPromotionPayments({
      sellerId,
      status: params.status,
      page,
      limit,
    });
  }

  getStatus() {
    return {
      status: 'active',
      provider: 'paystack',
      baseUrl: this.paystackCfg.baseUrl,
    };
  }

  private async submitPaystackRefundRequest(params: {
    transactionRef: string;
    amountPesewas: number;
    customerNote: string;
    merchantNote: string;
  }): Promise<
    | { kind: 'confirmed'; providerRef?: string; providerStatus: string }
    | { kind: 'accepted_pending'; providerRef?: string; providerStatus: string }
    | {
        kind: 'rejected';
        providerRef?: string;
        providerStatus?: string;
        errorMessage: string;
      }
    | { kind: 'uncertain'; errorMessage: string }
  > {
    try {
      const response = await firstValueFrom(
        this.httpService.post('/refund', {
          transaction: params.transactionRef,
          amount: params.amountPesewas,
          customer_note: params.customerNote,
          merchant_note: params.merchantNote,
        }),
      );
      const body = response?.data;
      if (body?.status === false) {
        return {
          kind: 'rejected',
          providerStatus: 'rejected',
          errorMessage:
            body?.message || 'Paystack rejected the refund request.',
        };
      }

      const data = body?.data;
      const providerRef =
        data?.id != null
          ? String(data.id)
          : data?.reference
            ? String(data.reference)
            : undefined;
      const providerStatus = String(data?.status || 'pending')
        .trim()
        .toLowerCase();

      if (providerStatus === 'processed') {
        return { kind: 'confirmed', providerRef, providerStatus };
      }
      if (providerStatus === 'failed') {
        return {
          kind: 'rejected',
          providerRef,
          providerStatus,
          errorMessage:
            data?.message || body?.message || 'Paystack refund failed.',
        };
      }
      return {
        kind: 'accepted_pending',
        providerRef,
        providerStatus: providerStatus || 'pending',
      };
    } catch (err: any) {
      const httpStatus: number | undefined = err?.response?.status;
      const errorMessage =
        err?.response?.data?.message ||
        err?.message ||
        'Paystack refund request failed';

      // Definitive client/business rejection (4xx excluding 408 timeout and 429 rate-limit).
      if (
        typeof httpStatus === 'number' &&
        httpStatus >= 400 &&
        httpStatus < 500 &&
        httpStatus !== 408 &&
        httpStatus !== 429
      ) {
        return {
          kind: 'rejected',
          providerStatus: `http_${httpStatus}`,
          errorMessage,
        };
      }

      // Network error, timeout, 408, 429, or 5xx: Paystack may have created the refund.
      return {
        kind: 'uncertain',
        errorMessage,
      };
    }
  }

  private async resolveRefundForCallback(
    eventName: string,
    data: any,
  ): Promise<any | null> {
    const providerId =
      data?.id != null && String(data.id).trim() !== ''
        ? String(data.id).trim()
        : '';
    const callbackRef =
      typeof data?.reference === 'string' ? data.reference.trim() : '';
    const transactionRef =
      typeof data?.transaction_reference === 'string'
        ? data.transaction_reference.trim()
        : typeof data?.transaction?.reference === 'string'
          ? data.transaction.reference.trim()
          : '';
    const rawAmount =
      typeof data?.amount === 'number' ? data.amount : Number(data?.amount);
    const amountGhs =
      Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount / 100 : null;

    // 1. Explicit provider refund ID match (primary key from Paystack POST /refund).
    if (providerId) {
      const byProvider =
        await this.paymentsRepository.findRefundsByProviderRef(providerId);
      if (byProvider.length === 1) {
        return byProvider[0];
      }
      if (byProvider.length > 1) {
        await this.alertUnmatchedRefundCallback(
          eventName,
          'ambiguous_provider_ref',
          { providerId, callbackRef, transactionRef, amountGhs },
        );
        return null;
      }
    }

    // 2. Explicit internal reference match (only if Paystack echoed our internal reference).
    if (callbackRef) {
      const byRef =
        await this.paymentsRepository.findRefundByReference(callbackRef);
      if (byRef) {
        return byRef;
      }
    }

    // 3. Timeout-stranded fallback: match uniquely by transaction_reference + exact amount
    //    only among PENDING/PROCESSING refunds that never received a provider_ref.
    if (transactionRef && amountGhs !== null) {
      const candidates =
        await this.paymentsRepository.findPendingRefundsByTransactionRefAndAmount(
          transactionRef,
          amountGhs,
        );
      if (candidates.length === 1) {
        return candidates[0];
      }
      if (candidates.length > 1) {
        await this.alertUnmatchedRefundCallback(
          eventName,
          'ambiguous_pending_candidates',
          {
            providerId,
            callbackRef,
            transactionRef,
            amountGhs,
            candidateCount: candidates.length,
          },
        );
        return null;
      }
    }

    await this.alertUnmatchedRefundCallback(eventName, 'unmatched', {
      providerId,
      callbackRef,
      transactionRef,
      amountGhs,
    });
    return null;
  }

  private async alertUnmatchedRefundCallback(
    eventName: string,
    reason: string,
    details: Record<string, unknown>,
  ) {
    this.logger.error(
      `Unmatched Paystack refund callback (${eventName}, ${reason}): ${JSON.stringify(details)}`,
    );
    Sentry.captureMessage(
      `Unmatched Paystack refund callback: ${eventName} (${reason})`,
      {
        level: 'error',
        extra: details,
      },
    );
    const entityId =
      [details.providerId, details.callbackRef, details.transactionRef].find(
        (v): v is string => typeof v === 'string' && v.length > 0,
      ) || 'unknown';
    await this.auditLogs
      .record({
        entityType: 'refund',
        entityId,
        action: 'refund.unmatched_webhook',
        reason: `Unmatched ${eventName} callback (${reason})`,
        metadata: { eventName, reason, ...details },
      })
      .catch((err) =>
        this.logger.error('Failed to record unmatched refund audit log', err),
      );
  }

  private async processRefundProcessed(data: any) {
    const refund = await this.resolveRefundForCallback(
      'refund.processed',
      data,
    );
    if (!refund) return;

    const providerRef =
      data?.id != null ? String(data.id) : refund.provider_ref || undefined;
    await this.finalizeConfirmedRefund(refund.id, {
      providerRef,
      providerStatus: 'processed',
    });
  }

  private async processRefundFailed(data: any) {
    const refund = await this.resolveRefundForCallback('refund.failed', data);
    if (!refund) return;

    const providerRef =
      data?.id != null ? String(data.id) : refund.provider_ref || undefined;
    const failureReason =
      data?.message || data?.status || 'Paystack reported refund failure';
    await this.failRefund(refund.id, {
      failureReason: String(failureReason),
      providerRef,
      providerStatus: 'failed',
    });
  }

  private async processRefundPendingOrAttention(
    providerStatus: 'pending' | 'needs-attention',
    data: any,
  ) {
    const refund = await this.resolveRefundForCallback(
      `refund.${providerStatus}`,
      data,
    );
    if (!refund) return;

    if (refund.status === 'SUCCESS' || refund.status === 'FAILED') {
      this.logger.log(
        `Ignoring ${providerStatus} webhook for terminal refund ${refund.reference} (status=${refund.status})`,
      );
      return;
    }

    const providerRef =
      data?.id != null ? String(data.id) : refund.provider_ref || undefined;
    await this.paymentsRepository.updateRefundProviderState(refund.id, {
      status: 'PROCESSING',
      provider_ref: providerRef,
      provider_status: providerStatus,
    });

    if (providerStatus === 'needs-attention') {
      this.logger.warn(
        `Paystack refund needs attention: ref=${refund.reference} providerRef=${providerRef || 'n/a'}`,
      );
      Sentry.captureMessage(
        `Paystack refund needs attention: ${refund.reference}`,
        {
          level: 'warning',
          extra: {
            refundId: refund.id,
            refundRef: refund.reference,
            providerRef,
          },
        },
      );
      await this.auditLogs
        .record({
          entityType: 'refund',
          entityId: refund.id,
          action: 'refund.needs_attention',
          reason: 'Paystack flagged refund as needs-attention',
          metadata: {
            orderId: refund.order_id,
            refundRef: refund.reference,
            providerRef,
          },
        })
        .catch(() => {});
    }
  }

  async finalizeConfirmedRefund(
    refundId: string,
    opts?: {
      providerRef?: string;
      providerStatus?: string;
      actor?: Actor;
    },
  ) {
    const refund = await this.paymentsRepository.findRefundById(refundId);
    if (!refund) {
      this.logger.warn(`finalizeConfirmedRefund: refund not found ${refundId}`);
      return { finalized: false, alreadyFinalized: false, refund: null };
    }

    // Atomic transition: only one caller can transition PENDING/PROCESSING -> SUCCESS.
    const claimed = await this.paymentsRepository.claimRefundFinalization(
      refund.id,
      {
        provider_ref: opts?.providerRef,
        provider_status: opts?.providerStatus || 'processed',
      },
    );

    if (!claimed) {
      const latest = await this.paymentsRepository.findRefundById(refund.id);
      this.logger.log(
        `finalizeConfirmedRefund: skipping already-finalized/terminal refund ref=${refund.reference} status=${latest?.status || refund.status}`,
      );
      return {
        finalized: false,
        alreadyFinalized: (latest?.status || refund.status) === 'SUCCESS',
        refund: latest || refund,
      };
    }

    const finalizedRefund = (await this.paymentsRepository.findRefundById(
      refund.id,
    )) || {
      ...refund,
      status: 'SUCCESS',
      provider_ref: opts?.providerRef || refund.provider_ref,
      provider_status: opts?.providerStatus || 'processed',
    };

    // Automatic duplicate/late guest refunds do NOT cancel/debit a settled order.
    if (refund.reference.startsWith('AUTOREF_')) {
      await this.auditLogs
        .record({
          actorId: opts?.actor?.id,
          actorRole: opts?.actor?.role,
          entityType: 'refund',
          entityId: refund.id,
          action: 'refund.auto_processed',
          reason: refund.reason || 'Automatic Paystack refund confirmed',
          metadata: {
            orderId: refund.order_id,
            refundRef: refund.reference,
            amount: Number(refund.amount),
            providerRef: finalizedRefund.provider_ref,
          },
        })
        .catch(() => {});
      return {
        finalized: true,
        alreadyFinalized: false,
        refund: finalizedRefund,
      };
    }

    const order = await this.paymentsRepository.findOrderWithDetails(
      refund.order_id,
    );
    if (!order || !order.transaction) {
      this.logger.error(
        `finalizeConfirmedRefund: order/transaction missing for refund ${refund.reference}`,
      );
      return {
        finalized: true,
        alreadyFinalized: false,
        refund: finalizedRefund,
      };
    }

    const transaction = order.transaction;
    const refundAmount = Number(refund.amount);
    const txnAmountCents = Math.round(Number(transaction.amount) * 100);
    const allRefunds = await this.paymentsRepository.findRefundsByTransactionId(
      transaction.id,
    );
    const confirmedTotalCents = allRefunds
      .filter((r) => r.status === 'SUCCESS')
      .reduce((sum, r) => sum + Math.round(Number(r.amount) * 100), 0);
    const confirmedTotalGhs = Number((confirmedTotalCents / 100).toFixed(2));
    const isFullRefund = confirmedTotalCents >= txnAmountCents;
    const newOrderStatus = isFullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
    const hadReleasedEscrow =
      Boolean((transaction as any).payout) &&
      (transaction as any).payout?.status === 'SUCCESS';

    // 1. Cancel pending payouts for this transaction
    await this.paymentsRepository.cancelPendingPayoutsForTransaction(
      transaction.id,
      refund.reason || 'Order refunded',
    );

    // 2. Update Order and Transaction statuses
    await this.paymentsRepository.updateOrderStatus(order.id, newOrderStatus);
    await this.paymentsRepository.updateTransactionRefund(
      transaction.id,
      newOrderStatus,
    );

    // 3. Update ReturnRequest if linked
    await this.paymentsRepository.updateReturnRequestOnRefund(
      order.id,
      confirmedTotalGhs,
      refund.reference,
    );

    // 4. Restore inventory only when full refund is confirmed
    if (isFullRefund) {
      await this.paymentsRepository
        .restoreOrderInventory(order.id)
        .catch((err) => {
          this.logger.error(
            `Failed to restore inventory for refunded order ${order.id}`,
            err,
          );
        });
    }

    // 5. Atomically reverse Seller ledger & balance in a single transaction
    const sellerId = await this.paymentsRepository.findSellerByOrder(order.id);
    if (sellerId) {
      const gross = new Prisma.Decimal(refundAmount.toFixed(2));
      const fee = gross.mul(this.platformFeePercent).div(100);
      const net = gross.sub(fee);

      await this.paymentsRepository.postLedgerEntriesAndApplyBalance({
        entries: [
          {
            seller_id: sellerId,
            transaction_id: transaction.id,
            reference: `LEDGER_REFUND_DEBIT_${refund.reference}`,
            type: 'DEBIT',
            source_type: 'REFUND',
            amount: gross,
            description: `Order refund debit: ORD-${order.id.slice(-6).toUpperCase()}`,
          },
          {
            seller_id: sellerId,
            transaction_id: transaction.id,
            reference: `LEDGER_REFUND_FEE_REVERSAL_${refund.reference}`,
            type: 'CREDIT',
            source_type: 'FEE',
            amount: fee,
            description: `Platform fee reversal: ORD-${order.id.slice(-6).toUpperCase()}`,
          },
        ],
        balanceDelta: {
          sellerId,
          ...(hadReleasedEscrow
            ? { availableDelta: net.negated() }
            : { pendingDelta: net.negated() }),
          earnedDelta: gross.negated(),
        },
      });
    }

    // 6. Audit log
    await this.auditLogs
      .record({
        actorId: opts?.actor?.id,
        actorRole: opts?.actor?.role,
        ip: opts?.actor?.ip,
        userAgent: opts?.actor?.userAgent,
        entityType: 'order',
        entityId: order.id,
        action: 'order.refund',
        reason: refund.reason || 'Refund confirmed and issued to buyer',
        before: { status: order.status },
        after: {
          status: newOrderStatus,
          refund_amount: refundAmount,
          refund_ref: refund.reference,
        },
        metadata: {
          refundId: refund.id,
          refundAmount,
          confirmedTotalGhs,
          refundRef: refund.reference,
          isFullRefund,
          providerRef: finalizedRefund.provider_ref,
        },
      })
      .catch((err) =>
        this.logger.error('Failed to write audit log for refund', err),
      );

    // 7. Notifications & Realtime
    const orderNumber = `ORD-${order.id.slice(-6).toUpperCase()}`;
    const sellerUserIds = Array.from(
      new Set(
        (order.items || [])
          .map((i: any) => i.product?.seller?.user_id)
          .filter((x): x is string => Boolean(x)),
      ),
    );

    if (order.buyer_id) {
      await this.notifications
        .create({
          userId: order.buyer_id,
          type: 'REFUND_PROCESSED' as any,
          title: `Refund processed for ${orderNumber}`,
          body: `A refund of GH₵ ${refundAmount.toFixed(2)} has been issued for order ${orderNumber}.`,
          link: `/orders/${order.id}`,
          data: {
            orderId: order.id,
            refundAmount,
            refundRef: refund.reference,
          },
        })
        .catch(() => {});
    }

    for (const sellerUserId of sellerUserIds) {
      await this.notifications
        .create({
          userId: sellerUserId,
          type: 'ORDER_STATUS_CHANGED' as any,
          title: `Refund issued for ${orderNumber}`,
          body: `A refund of GH₵ ${refundAmount.toFixed(2)} was issued for ${orderNumber}. Balance adjusted accordingly.`,
          link: `/dashboard/orders/${order.id}`,
          data: {
            orderId: order.id,
            refundAmount,
            refundRef: refund.reference,
          },
        })
        .catch(() => {});
    }

    this.orderEvents.emit({
      type: 'order.refunded',
      orderId: order.id,
      orderNumber,
      status: newOrderStatus,
      buyerId: order.buyer_id,
      sellerUserIds,
      total: order.total_amount ? order.total_amount.toString() : '0',
      customerName: order.customer_name || order.buyer?.full_name || 'Customer',
      reference: refund.reference,
      timestamp: new Date().toISOString(),
    });

    // 8. Refund receipt emails
    this.triggerRefundEmails(
      order,
      refundAmount,
      refund.reason || undefined,
    ).catch((err) => {
      this.logger.error(
        `Failed to send refund emails for order ${order.id}: ${err?.message}`,
      );
    });

    return {
      finalized: true,
      alreadyFinalized: false,
      orderStatus: newOrderStatus,
      refund: finalizedRefund,
    };
  }

  async failRefund(
    refundId: string,
    opts: {
      failureReason: string;
      providerRef?: string;
      providerStatus?: string;
      actor?: Actor;
    },
  ) {
    const refund = await this.paymentsRepository.findRefundById(refundId);
    if (!refund) {
      this.logger.warn(`failRefund: refund not found ${refundId}`);
      return { failed: false, refund: null };
    }

    const transitioned = await this.paymentsRepository.markRefundFailed(
      refund.id,
      {
        failure_reason: opts.failureReason,
        provider_ref: opts.providerRef,
        provider_status: opts.providerStatus || 'failed',
      },
    );
    if (!transitioned) {
      this.logger.log(
        `failRefund: ignoring failure transition for refund ref=${refund.reference} currentStatus=${refund.status}`,
      );
      return { failed: false, refund };
    }

    await this.paymentsRepository
      .releaseRefundPayoutHold(refund.transaction_id, refund.reference)
      .catch((err) =>
        this.logger.error(
          `Failed to release payout hold after failed refund ${refund.reference}`,
          err,
        ),
      );

    this.logger.error(
      `Refund failed ref=${refund.reference} orderId=${refund.order_id}: ${opts.failureReason}`,
    );
    Sentry.captureMessage(`Refund failed: ${refund.reference}`, {
      level: 'error',
      extra: {
        refundId: refund.id,
        refundRef: refund.reference,
        orderId: refund.order_id,
        providerRef: opts.providerRef || refund.provider_ref,
        failureReason: opts.failureReason,
      },
    });

    await this.auditLogs
      .record({
        actorId: opts.actor?.id,
        actorRole: opts.actor?.role,
        ip: opts.actor?.ip,
        userAgent: opts.actor?.userAgent,
        entityType: 'order',
        entityId: refund.order_id,
        action: 'order.refund_failed',
        reason: opts.failureReason,
        metadata: {
          refundId: refund.id,
          refundRef: refund.reference,
          amount: Number(refund.amount),
          providerRef: opts.providerRef || refund.provider_ref,
          providerStatus: opts.providerStatus || 'failed',
        },
      })
      .catch(() => {});

    const updated = (await this.paymentsRepository.findRefundById(
      refund.id,
    )) || {
      ...refund,
      status: 'FAILED',
      failure_reason: opts.failureReason,
    };
    return { failed: true, refund: updated };
  }

  async reconcilePendingRefund(refundId: string, actor?: Actor) {
    const refund = await this.paymentsRepository.findRefundById(refundId);
    if (!refund) {
      throw new NotFoundException(`Refund ${refundId} not found`);
    }
    if (refund.status === 'SUCCESS') {
      return {
        reconciled: false,
        status: 'SUCCESS',
        refund,
      };
    }
    if (refund.status === 'FAILED') {
      return {
        reconciled: false,
        status: 'FAILED',
        refund,
      };
    }

    let paystackRefund: any = null;
    if (refund.provider_ref) {
      const res = await firstValueFrom(
        this.httpService.get(
          `/refund/${encodeURIComponent(refund.provider_ref)}`,
        ),
      );
      paystackRefund = res?.data?.data || null;
    } else if (
      refund.transaction?.provider_ref ||
      refund.transaction?.reference
    ) {
      const txnRef =
        refund.transaction.provider_ref || refund.transaction.reference;
      const res = await firstValueFrom(
        this.httpService.get('/refund', {
          params: { reference: txnRef },
        }),
      );
      const list = Array.isArray(res?.data?.data) ? res.data.data : [];
      const targetPesewas = Math.round(Number(refund.amount) * 100);
      const exactMatches = list.filter(
        (item: any) => Number(item?.amount) === targetPesewas,
      );
      if (exactMatches.length === 1) {
        paystackRefund = exactMatches[0];
      }
    }

    if (!paystackRefund) {
      return {
        reconciled: false,
        status: refund.status,
        message: 'No matching Paystack refund record found yet.',
        refund,
      };
    }

    const providerRef =
      paystackRefund.id != null
        ? String(paystackRefund.id)
        : refund.provider_ref || undefined;
    const providerStatus = String(paystackRefund.status || '')
      .trim()
      .toLowerCase();

    if (providerStatus === 'processed') {
      const res = await this.finalizeConfirmedRefund(refund.id, {
        providerRef,
        providerStatus,
        actor,
      });
      return {
        reconciled: true,
        status: 'SUCCESS',
        refund: res.refund,
      };
    }

    if (providerStatus === 'failed') {
      const res = await this.failRefund(refund.id, {
        failureReason:
          paystackRefund.message || 'Paystack refund reported failed',
        providerRef,
        providerStatus,
        actor,
      });
      return {
        reconciled: true,
        status: 'FAILED',
        refund: res.refund,
      };
    }

    const updated = await this.paymentsRepository.updateRefundProviderState(
      refund.id,
      {
        status: 'PROCESSING',
        provider_ref: providerRef,
        provider_status: providerStatus || 'pending',
      },
    );
    return {
      reconciled: false,
      status: updated.status,
      providerStatus: providerStatus || 'pending',
      refund: updated,
    };
  }

  async refundTransaction(params: {
    orderId: string;
    amount?: number;
    reason?: string;
    customerNote?: string;
    merchantNote?: string;
    idempotencyKey?: string;
    actor?: Actor;
  }) {
    const {
      orderId,
      reason,
      customerNote,
      merchantNote,
      idempotencyKey,
      actor,
    } = params;

    // 1. Idempotent replay check before touching the provider
    if (idempotencyKey) {
      const existing =
        await this.paymentsRepository.findRefundByIdempotencyKey(
          idempotencyKey,
        );
      if (existing) {
        if (existing.order_id !== orderId) {
          throw new BadRequestException(
            'Idempotency key was already used for a different order.',
          );
        }
        if (existing.status === 'SUCCESS') {
          return {
            success: true,
            status: 'SUCCESS' as const,
            pendingReconciliation: false,
            message: `Refund of GH₵ ${Number(existing.amount).toFixed(2)} was already processed`,
            refund: existing,
            orderStatus: existing.order?.status,
          };
        }
        if (existing.status === 'PENDING' || existing.status === 'PROCESSING') {
          return {
            success: false,
            status: existing.status,
            pendingReconciliation: true,
            message:
              'Refund request is already pending provider confirmation and reconciliation.',
            refund: existing,
            orderStatus: existing.order?.status,
          };
        }
        throw new BadGatewayException(
          existing.failure_reason ||
            'Previous refund attempt for this idempotency key was rejected.',
        );
      }
    }

    const order = await this.paymentsRepository.findOrderWithDetails(orderId);
    if (!order) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }

    if (order.status === 'REFUNDED') {
      throw new BadRequestException(
        'This order has already been fully refunded',
      );
    }

    const transaction = order.transaction;
    if (!transaction) {
      throw new BadRequestException(
        'No transaction record found for this order',
      );
    }

    if (
      transaction.status !== 'SUCCESS' &&
      transaction.status !== 'PARTIALLY_REFUNDED'
    ) {
      throw new BadRequestException(
        `Cannot refund a transaction in ${transaction.status} status`,
      );
    }

    // 2. Strict refund amount validation against remaining refundable balance
    const txnAmountCents = Math.round(Number(transaction.amount) * 100);
    if (!Number.isFinite(txnAmountCents) || txnAmountCents <= 0) {
      throw new BadRequestException('Transaction amount is not refundable');
    }

    const existingRefunds =
      await this.paymentsRepository.findRefundsByTransactionId(transaction.id);
    const reservedCents = existingRefunds
      .filter((r) => r.status !== 'FAILED')
      .reduce((sum, r) => sum + Math.round(Number(r.amount) * 100), 0);
    const remainingCents = txnAmountCents - reservedCents;

    if (remainingCents <= 0) {
      throw new BadRequestException(
        'This order has no remaining refundable balance (a refund is already completed or in progress).',
      );
    }

    let requestedCents: number;
    if (params.amount !== undefined && params.amount !== null) {
      const numericAmount = Number(params.amount);
      if (
        !Number.isFinite(numericAmount) ||
        numericAmount <= 0 ||
        Math.abs(numericAmount * 100 - Math.round(numericAmount * 100)) > 1e-6
      ) {
        throw new BadRequestException(
          'Refund amount must be a positive number with at most 2 decimal places.',
        );
      }
      requestedCents = Math.round(numericAmount * 100);
      if (requestedCents > txnAmountCents) {
        throw new BadRequestException(
          `Refund amount GH₵ ${(requestedCents / 100).toFixed(2)} exceeds the transaction amount of GH₵ ${(txnAmountCents / 100).toFixed(2)}.`,
        );
      }
      if (requestedCents > remainingCents) {
        throw new BadRequestException(
          `Refund amount GH₵ ${(requestedCents / 100).toFixed(2)} exceeds the remaining refundable balance of GH₵ ${(remainingCents / 100).toFixed(2)}.`,
        );
      }
    } else {
      requestedCents = remainingCents;
    }

    const refundAmount = Number((requestedCents / 100).toFixed(2));
    const refundRef = `REF_${Date.now()}_${Math.random().toString(36).substring(2, 7).toUpperCase()}`;

    // 3. Persist idempotent PENDING refund record BEFORE contacting provider
    let refundRecord: any;
    try {
      refundRecord = await this.paymentsRepository.createRefund({
        order_id: orderId,
        transaction_id: transaction.id,
        reference: refundRef,
        idempotency_key: idempotencyKey,
        amount: refundAmount,
        status: 'PENDING',
        reason: reason || 'Order refunded',
        provider: transaction.provider || 'PAYSTACK',
        customer_note: customerNote,
        merchant_note: merchantNote,
      });
    } catch (err: any) {
      if (err?.code === 'P2002' && idempotencyKey) {
        const raced =
          await this.paymentsRepository.findRefundByIdempotencyKey(
            idempotencyKey,
          );
        if (raced) {
          return {
            success: raced.status === 'SUCCESS',
            status: raced.status,
            pendingReconciliation:
              raced.status === 'PENDING' || raced.status === 'PROCESSING',
            message:
              raced.status === 'SUCCESS'
                ? `Refund of GH₵ ${Number(raced.amount).toFixed(2)} was already processed`
                : 'Refund request is already pending provider confirmation.',
            refund: raced,
            orderStatus: order.status,
          };
        }
      }
      throw err;
    }

    // 4. Hold pending seller payouts while refund is in flight (never cancel prematurely)
    await this.paymentsRepository.holdPendingPayoutsForRefund(
      transaction.id,
      refundRef,
      reason || 'Refund pending reconciliation',
    );

    // 5. Non-Paystack / offline transactions confirm immediately via the single finalizer
    if (transaction.provider !== 'PAYSTACK') {
      const finalized = await this.finalizeConfirmedRefund(refundRecord.id, {
        providerStatus: 'manual_confirmed',
        actor,
      });
      return {
        success: true,
        status: 'SUCCESS' as const,
        pendingReconciliation: false,
        message: `Refund of GH₵ ${refundAmount.toFixed(2)} processed successfully`,
        refund: finalized.refund,
        orderStatus: finalized.orderStatus,
      };
    }

    // 6. Contact Paystack Refund API
    const outcome = await this.submitPaystackRefundRequest({
      transactionRef: transaction.provider_ref || transaction.reference,
      amountPesewas: requestedCents,
      customerNote: customerNote || reason || 'Refund issued for your order',
      merchantNote:
        merchantNote || reason || `Refund issued by ${actor?.role || 'SYSTEM'}`,
    });

    if (outcome.kind === 'confirmed') {
      const finalized = await this.finalizeConfirmedRefund(refundRecord.id, {
        providerRef: outcome.providerRef,
        providerStatus: outcome.providerStatus,
        actor,
      });
      return {
        success: true,
        status: 'SUCCESS' as const,
        pendingReconciliation: false,
        message: `Refund of GH₵ ${refundAmount.toFixed(2)} processed successfully`,
        refund: finalized.refund,
        orderStatus: finalized.orderStatus,
      };
    }

    if (outcome.kind === 'accepted_pending') {
      const processingRefund =
        await this.paymentsRepository.updateRefundProviderState(
          refundRecord.id,
          {
            status: 'PROCESSING',
            provider_ref: outcome.providerRef,
            provider_status: outcome.providerStatus,
          },
        );
      await this.paymentsRepository
        .updateReturnRequestRefundPending(orderId, refundAmount, refundRef)
        .catch(() => {});
      await this.auditLogs
        .record({
          actorId: actor?.id,
          actorRole: actor?.role,
          ip: actor?.ip,
          userAgent: actor?.userAgent,
          entityType: 'order',
          entityId: orderId,
          action: 'order.refund_initiated',
          reason: reason || 'Refund submitted to Paystack (pending settlement)',
          metadata: {
            refundId: refundRecord.id,
            refundRef,
            refundAmount,
            providerRef: outcome.providerRef,
            providerStatus: outcome.providerStatus,
          },
        })
        .catch(() => {});
      return {
        success: false,
        status: 'PROCESSING' as const,
        pendingReconciliation: true,
        message: `Refund of GH₵ ${refundAmount.toFixed(2)} was accepted by Paystack and is awaiting settlement confirmation.`,
        refund: processingRefund,
        orderStatus: order.status,
      };
    }

    if (outcome.kind === 'rejected') {
      await this.failRefund(refundRecord.id, {
        failureReason: outcome.errorMessage,
        providerRef: outcome.providerRef,
        providerStatus: outcome.providerStatus,
        actor,
      });
      throw new BadGatewayException(
        'The payment provider rejected the refund request. No funds were reversed.',
      );
    }

    // outcome.kind === 'uncertain' (timeout / 5xx / network error):
    // Keep PENDING + payout held for reconciliation, without finalizing order/ledger/stock/receipts.
    const pendingRefund =
      await this.paymentsRepository.updateRefundProviderState(refundRecord.id, {
        status: 'PENDING',
        provider_status: 'uncertain',
        failure_reason: outcome.errorMessage,
      });
    await this.paymentsRepository
      .updateReturnRequestRefundPending(orderId, refundAmount, refundRef)
      .catch(() => {});
    this.logger.error(
      `Paystack refund outcome uncertain (pending reconciliation) for order ${orderId} ref=${refundRef}: ${outcome.errorMessage}`,
    );
    Sentry.captureMessage(
      `Paystack refund uncertain (pending reconciliation): ${refundRef}`,
      {
        level: 'error',
        extra: {
          orderId,
          refundId: refundRecord.id,
          refundRef,
          refundAmount,
          errorMessage: outcome.errorMessage,
        },
      },
    );
    await this.auditLogs
      .record({
        actorId: actor?.id,
        actorRole: actor?.role,
        ip: actor?.ip,
        userAgent: actor?.userAgent,
        entityType: 'order',
        entityId: orderId,
        action: 'order.refund_pending_reconciliation',
        reason: outcome.errorMessage,
        metadata: {
          refundId: refundRecord.id,
          refundRef,
          refundAmount,
        },
      })
      .catch(() => {});

    return {
      success: false,
      status: 'PENDING' as const,
      pendingReconciliation: true,
      message: `Refund of GH₵ ${refundAmount.toFixed(2)} could not be confirmed due to a provider error and is pending reconciliation.`,
      refund: pendingRefund,
      orderStatus: order.status,
    };
  }

  private async triggerRefundEmails(
    order: any,
    refundAmount: number,
    reason?: string,
  ) {
    const orderNumber = `ORD-${order.id.slice(-6).toUpperCase()}`;
    const items = order.items.map((item: any) => ({
      title: item.product?.title || 'Product',
      quantity: item.quantity,
      price: item.price.toString(),
      image_url:
        item.variant?.image_url || item.product?.image_urls?.[0] || null,
    }));

    const statusData = {
      orderNumber,
      date: order.created_at,
      customerName: order.customer_name || order.buyer?.full_name || 'Customer',
      customerPhone: order.customer_phone || undefined,
      storeName: order.items[0]?.product?.seller?.store_name || 'Verndly Store',
      status: 'REFUNDED',
      items,
      subtotal: order.total_amount.toString(),
      total: order.total_amount.toString(),
      currency: 'GHS',
      deliveryMethod: order.delivery_method || undefined,
      deliveryLocation: order.delivery_location || undefined,
      reason:
        reason ||
        `Refund of GH₵ ${refundAmount.toFixed(2)} processed to original payment method`,
      cancelledBy: 'admin' as const,
    };

    if (order.buyer?.email) {
      await this.emailService
        .sendOrderStatusUpdate(order.buyer.email, statusData)
        .catch(() => {});
    }

    const sellerEmails: string[] = Array.from(
      new Set(
        order.items
          .map((i: any) => i.product?.seller?.user?.email as string | undefined)
          .filter((e: any): e is string => Boolean(e)),
      ),
    );
    for (const email of sellerEmails) {
      await this.emailService
        .sendSellerOrderStatusNotification(email, statusData)
        .catch(() => {});
    }
  }

  /* ─── Super Admin Full Payment Control Suite ─────────────────────────── */

  async getPaystackBalance() {
    try {
      const { data } = await firstValueFrom(this.httpService.get('/balance'));
      const rawBalances: Array<{ currency: string; balance: number }> =
        Array.isArray(data?.data) ? data.data : [];
      const balances = rawBalances.map((b) => ({
        currency: b.currency || 'GHS',
        amount: Number((Number(b.balance || 0) / 100).toFixed(2)),
      }));
      const ghs = balances.find((b) => b.currency === 'GHS') || balances[0];
      return {
        live: true,
        currency: ghs?.currency || 'GHS',
        available: ghs?.amount ?? 0,
        balances,
        checked_at: new Date().toISOString(),
      };
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Could not reach Paystack balance API';
      this.logger.warn(`Paystack balance fetch unavailable: ${msg}`);
      return {
        live: false,
        currency: 'GHS',
        available: null,
        balances: [],
        error: msg,
        checked_at: new Date().toISOString(),
      };
    }
  }

  async adminVerifyTransactionWithPaystack(
    transactionId: string,
    actor?: Actor,
  ) {
    const tx = await this.paymentsRepository.getTransactionById(transactionId);
    if (!tx) throw new NotFoundException('Transaction not found');
    if (isCashTransactionLike(tx)) {
      throw new BadRequestException(
        'Cash transactions are collected directly by the seller and cannot be verified on Paystack.',
      );
    }

    const verification = await this.verifyTransaction(
      tx.reference,
      tx.provider,
    );

    this.auditLogs
      .record({
        actorId: actor?.id,
        actorRole: actor?.role,
        action: 'transaction.admin_verify_paystack',
        entityType: 'transaction',
        entityId: tx.id,
        metadata: {
          reference: tx.reference,
          gateway_status: verification?.status,
        },
        ip: actor?.ip,
        userAgent: actor?.userAgent,
      })
      .catch(() => {});

    return {
      success: true,
      reference: tx.reference,
      verification,
    };
  }

  async adminReleaseEscrowForOrder(orderId: string, actor?: Actor) {
    const order = await this.paymentsRepository.findOrderWithDetails(orderId);
    if (!order) throw new NotFoundException('Order not found');
    if (!order.transaction) {
      throw new BadRequestException('Order has no payment transaction');
    }
    if (isCashTransactionLike(order.transaction)) {
      throw new BadRequestException(
        'Cash orders are collected directly by the seller and have no platform escrow to release.',
      );
    }

    const releaseResult = await this.releaseEscrowForOrder(orderId, {
      releaseReason: 'ADMIN_RELEASED',
      completeOrder: true,
    });

    if (releaseResult.outcome === 'ALREADY_RELEASED') {
      return {
        success: true,
        already_released: true,
        outcome: releaseResult.outcome,
        message: 'Escrow was already released for this order.',
        order_id: orderId,
        payout_id: releaseResult.payout?.id,
      };
    }

    if (releaseResult.outcome !== 'RELEASED') {
      throw new BadRequestException(
        releaseResult.reason ||
          `Cannot release escrow (${releaseResult.outcome}).`,
      );
    }

    this.auditLogs
      .record({
        actorId: actor?.id,
        actorRole: actor?.role,
        action: 'escrow.admin_release',
        entityType: 'order',
        entityId: orderId,
        before: { order_status: order.status },
        after: { order_status: 'COMPLETED', escrow_released: true },
        metadata: {
          transaction_id: order.transaction.id,
          payout_id: releaseResult.payout?.id,
          payout_reference: releaseResult.payout?.reference,
        },
        ip: actor?.ip,
        userAgent: actor?.userAgent,
      })
      .catch(() => {});

    return {
      success: true,
      already_released: false,
      outcome: releaseResult.outcome,
      message: 'Escrow released to seller balance and payout queued.',
      order_id: orderId,
      payout_id: releaseResult.payout?.id,
    };
  }

  async listRefunds(params: {
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    return this.paymentsRepository.listRefunds({
      status: params.status,
      search: params.search,
      page: Math.max(1, params.page || 1),
      limit: Math.min(200, Math.max(1, params.limit || 50)),
    });
  }

  async listVendorWallets(params: {
    search?: string;
    page?: number;
    limit?: number;
  }) {
    return this.paymentsRepository.listVendorWallets({
      search: params.search,
      page: Math.max(1, params.page || 1),
      limit: Math.min(200, Math.max(1, params.limit || 50)),
    });
  }

  async listLedgerEntries(params: {
    sellerId?: string;
    type?: string;
    sourceType?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    return this.paymentsRepository.listLedgerEntries({
      sellerId: params.sellerId,
      type: params.type,
      sourceType: params.sourceType,
      search: params.search,
      page: Math.max(1, params.page || 1),
      limit: Math.min(200, Math.max(1, params.limit || 50)),
    });
  }

  async adjustVendorWallet(
    sellerId: string,
    payload: {
      type: 'CREDIT' | 'DEBIT';
      bucket: 'available' | 'pending';
      amount: number;
      reason: string;
    },
    actor?: Actor,
  ) {
    const seller =
      await this.paymentsRepository.findSellerByProfileId(sellerId);
    if (!seller) throw new NotFoundException('Seller store not found');

    const amt = Number(payload.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new BadRequestException('Adjustment amount must be greater than 0');
    }
    const cleanReason = (payload.reason || '').trim();
    if (!cleanReason) {
      throw new BadRequestException(
        'An audit reason is required for wallet adjustments',
      );
    }

    const type = payload.type === 'DEBIT' ? 'DEBIT' : 'CREDIT';
    const bucket = payload.bucket === 'pending' ? 'pending' : 'available';
    const decAmt = new Prisma.Decimal(amt.toFixed(2));
    const signedDelta = type === 'CREDIT' ? decAmt : decAmt.negated();
    const ref = `ADJ_${Date.now()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const { snapshot } =
      await this.paymentsRepository.postLedgerEntriesAndApplyBalance({
        entries: [
          {
            seller_id: sellerId,
            reference: ref,
            type,
            source_type: 'ADJUSTMENT',
            amount: decAmt,
            description: `Admin ${type.toLowerCase()} (${bucket}): ${cleanReason}`,
            metadata: {
              bucket,
              reason: cleanReason,
              actor_id: actor?.id,
            },
          },
        ],
        balanceDelta: {
          sellerId,
          ...(bucket === 'available'
            ? { availableDelta: signedDelta }
            : { pendingDelta: signedDelta }),
          ...(type === 'CREDIT' ? { earnedDelta: decAmt } : {}),
        },
      });

    const availableAfter = Number(snapshot?.available_balance ?? 0);
    const pendingAfter = Number(snapshot?.pending_balance ?? 0);
    const earnedAfter = Number(snapshot?.total_earned ?? 0);
    const withdrawnAfter = Number(snapshot?.total_withdrawn ?? 0);

    this.auditLogs
      .record({
        actorId: actor?.id,
        actorRole: actor?.role,
        action: 'wallet.admin_adjust',
        entityType: 'seller_wallet',
        entityId: sellerId,
        reason: cleanReason,
        after: {
          type,
          bucket,
          amount: amt,
          reference: ref,
          available_balance: availableAfter,
          pending_balance: pendingAfter,
        },
        ip: actor?.ip,
        userAgent: actor?.userAgent,
      })
      .catch(() => {});

    if (seller.user_id) {
      this.notifications
        .create({
          userId: seller.user_id,
          type: 'SYSTEM' as any,
          title: `Wallet ${type === 'CREDIT' ? 'credited' : 'adjusted'} by Admin`,
          body: `Your ${bucket} balance was ${type === 'CREDIT' ? 'credited' : 'debited'} by GH₵ ${amt.toFixed(2)}. Reason: ${cleanReason}`,
          link: '/dashboard/transactions',
        })
        .catch(() => {});
    }

    return {
      success: true,
      reference: ref,
      snapshot: {
        available_balance: availableAfter,
        pending_balance: pendingAfter,
        total_earned: earnedAfter,
        total_withdrawn: withdrawnAfter,
      },
    };
  }

  async releaseVendorPendingBalance(
    sellerId: string,
    payload: { amount?: number; reason?: string },
    actor?: Actor,
  ) {
    const seller =
      await this.paymentsRepository.findSellerByProfileId(sellerId);
    if (!seller) throw new NotFoundException('Seller store not found');

    const cleanReason =
      (payload.reason || '').trim() || 'Super Admin early escrow release';
    const ref = `REL_${Date.now()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const { releasedAmount, snapshot } =
      await this.paymentsRepository.releasePendingBalanceAtomically({
        sellerId,
        requestedAmount:
          payload.amount && payload.amount > 0
            ? Number(payload.amount)
            : undefined,
        reference: ref,
        reason: cleanReason,
      });

    const releaseAmt = Number(releasedAmount);
    if (releaseAmt <= 0 || !snapshot) {
      throw new BadRequestException(
        'Seller has no pending escrow balance to release.',
      );
    }

    this.auditLogs
      .record({
        actorId: actor?.id,
        actorRole: actor?.role,
        action: 'wallet.admin_release_pending',
        entityType: 'seller_wallet',
        entityId: sellerId,
        reason: cleanReason,
        after: {
          released_amount: releaseAmt,
          available_balance: Number(snapshot.available_balance),
          pending_balance: Number(snapshot.pending_balance),
        },
        ip: actor?.ip,
        userAgent: actor?.userAgent,
      })
      .catch(() => {});

    return {
      success: true,
      released_amount: releaseAmt,
      snapshot: {
        available_balance: Number(snapshot.available_balance),
        pending_balance: Number(snapshot.pending_balance),
      },
    };
  }

  async adminOverrideSellerBankAndSync(
    sellerId: string,
    payload: {
      bank_name?: string;
      bank_code: string;
      account_number: string;
      reason?: string;
    },
    actor?: Actor,
  ) {
    const seller =
      await this.paymentsRepository.findSellerByProfileId(sellerId);
    if (!seller) throw new NotFoundException('Seller store not found');

    const cleanBankCode = (payload.bank_code || '').trim();
    const cleanAccount = (payload.account_number || '')
      .replace(/[\s-]/g, '')
      .trim();
    const cleanBankName = (payload.bank_name || '').trim() || cleanBankCode;

    if (!cleanBankCode || !/^\d{9,16}$/.test(cleanAccount)) {
      throw new BadRequestException(
        'Valid bank/provider code and 9–16 digit account/MoMo number are required.',
      );
    }

    const prevBank = {
      bank_name: seller.bank_name,
      bank_code: seller.bank_code,
      account_number: seller.account_number,
    };

    await this.paymentsRepository.updateSellerBankDetails(sellerId, {
      bank_name: cleanBankName,
      bank_code: cleanBankCode,
      account_number: cleanAccount,
    });

    let subResult: {
      ok: boolean;
      subaccount_code: string | null;
      action: string;
      error?: string;
    };
    try {
      subResult = await this.createSubaccount(sellerId, {
        forceUpdate: true,
        throwOnError: true,
        actor,
      });
    } catch (err) {
      await this.paymentsRepository.updateSellerBankDetails(sellerId, prevBank);
      throw err;
    }

    const reason =
      (payload.reason || '').trim() || 'Super Admin payout account update';
    this.auditLogs
      .record({
        actorId: actor?.id,
        actorRole: actor?.role,
        action: 'subaccount.admin_bank_override',
        entityType: 'seller_profile',
        entityId: sellerId,
        reason,
        before: {
          bank_code: prevBank.bank_code,
          account_tail: prevBank.account_number?.slice(-4) || null,
        },
        after: {
          bank_code: cleanBankCode,
          account_tail: cleanAccount.slice(-4),
          subaccount_code: subResult.subaccount_code,
        },
        ip: actor?.ip,
        userAgent: actor?.userAgent,
      })
      .catch(() => {});

    if (seller.user?.email) {
      const mask = (a: string | null | undefined) =>
        !a ? 'Not set' : `****${a.slice(-4)}`;
      this.emailService
        .sendPayoutDetailsChangedAlertEmail({
          to: seller.user.email,
          fullName: seller.user.full_name || 'Seller',
          storeName: seller.store_name,
          bankName: cleanBankName,
          maskedAccount: mask(cleanAccount),
          subaccountSynced: subResult.ok,
        })
        .catch(() => {});
    }

    return {
      success: true,
      bank_name: cleanBankName,
      bank_code: cleanBankCode,
      account_number: cleanAccount,
      subaccount_code: subResult.subaccount_code,
      subaccount_status: subResult.ok ? 'ACTIVE' : 'PENDING_RETRY',
    };
  }

  async reconcilePromotionPayment(
    id: string,
    status: 'SUCCESS' | 'FAILED',
    reason: string | undefined,
    actor?: Actor,
  ) {
    const promo = await this.paymentsRepository.getPromotionPaymentById(id);
    if (!promo) throw new NotFoundException('Promotion payment not found');

    if (status !== 'SUCCESS' && status !== 'FAILED') {
      throw new BadRequestException('Status must be SUCCESS or FAILED');
    }

    const updated = await this.paymentsRepository.updatePromotionPaymentById(
      id,
      status,
      `ADMIN_RECON_${Date.now()}`,
    );

    if (status === 'SUCCESS') {
      if (promo.category === 'BOOST' && promo.product_id) {
        await this.paymentsRepository
          .featureProductById(promo.product_id)
          .catch(() => {});
      } else if (promo.category === 'PLAN' && promo.seller?.user_id) {
        await this.paymentsRepository
          .upgradeUserToPro(promo.seller.user_id, 30)
          .catch(() => {});
      }
    }

    this.auditLogs
      .record({
        actorId: actor?.id,
        actorRole: actor?.role,
        action: 'promotion.admin_reconcile',
        entityType: 'promotion_payment',
        entityId: id,
        reason: reason || `Admin reconciled promotion payment to ${status}`,
        before: { status: promo.status },
        after: { status },
        metadata: { category: promo.category, product_id: promo.product_id },
        ip: actor?.ip,
        userAgent: actor?.userAgent,
      })
      .catch(() => {});

    return {
      success: true,
      promotion: updated,
      message:
        status === 'SUCCESS'
          ? 'Promotion payment confirmed and benefits activated.'
          : 'Promotion payment marked as FAILED.',
    };
  }

  async listPaymentLogs(params: {
    event?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    return this.paymentsRepository.listPaymentLogs({
      event: params.event,
      search: params.search,
      page: Math.max(1, params.page || 1),
      limit: Math.min(200, Math.max(1, params.limit || 50)),
    });
  }
}
