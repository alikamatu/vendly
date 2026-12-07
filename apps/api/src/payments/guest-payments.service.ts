import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { GhMobileNetwork, maskGhPhone } from '../common/gh-phone';
import { verifyOpaqueToken } from '../common/opaque-token.util';
import {
  PaymentState,
  PaymentStateMachineService,
} from './payment-state-machine.service';
import { PaystackChargeService } from './paystack-charge.service';
import { PaymentErrorCode, getSafePaymentError } from './paystack-error-mapper';

export const MAX_PAYMENT_OTP_ATTEMPTS = 5;

@Injectable()
export class GuestPaymentsService {
  private readonly logger = new Logger(GuestPaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stateMachine: PaymentStateMachineService,
    private readonly paystackCharge: PaystackChargeService,
  ) {}

  assertPaymentAuthorized(
    payment: {
      payment_token_hash: string;
      orders?: Array<{ guest_token_hash: string | null }>;
    },
    rawToken: string | undefined,
  ): void {
    if (!rawToken) {
      throw new ForbiddenException({
        code: 'INVALID_PAYMENT_TOKEN',
        message: 'You are not authorized to access this payment.',
      });
    }
    if (verifyOpaqueToken(rawToken, payment.payment_token_hash)) {
      return;
    }
    const orderMatch = (payment.orders ?? []).some((o) =>
      verifyOpaqueToken(rawToken, o.guest_token_hash),
    );
    if (!orderMatch) {
      throw new ForbiddenException({
        code: 'INVALID_PAYMENT_TOKEN',
        message: 'You are not authorized to access this payment.',
      });
    }
  }

  async submitPaymentOtp(
    paymentId: string,
    otp: string,
    accessToken: string | undefined,
  ) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        orders: {
          select: { id: true, guest_token_hash: true },
        },
      },
    });

    if (!payment) {
      throw new NotFoundException({
        code: 'PAYMENT_NOT_FOUND',
        message: 'Payment not found.',
      });
    }

    this.assertPaymentAuthorized(payment, accessToken);

    if (payment.state !== 'awaiting_otp') {
      throw new ConflictException({
        code: 'PAYMENT_NOT_AWAITING_OTP',
        message:
          payment.state === 'paid'
            ? 'This payment has already been completed.'
            : 'This payment is not waiting for a verification code.',
      });
    }

    const now = Date.now();
    if (payment.expires_at.getTime() <= now) {
      throw new ConflictException({
        code: 'APPROVAL_TIMEOUT',
        message: getSafePaymentError('APPROVAL_TIMEOUT').message,
      });
    }

    if (payment.otp_attempts >= MAX_PAYMENT_OTP_ATTEMPTS) {
      const err = getSafePaymentError('OTP_RATE_LIMITED');
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          code: err.code,
          message: err.message,
          retryable: false,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const updatedAttempts = await this.prisma.payment.update({
      where: { id: payment.id },
      data: { otp_attempts: { increment: 1 } },
      select: { otp_attempts: true },
    });

    const outcome = await this.paystackCharge.submitOtp({
      correlationId: payment.id,
      reference: payment.reference,
      otp,
      network: payment.network as GhMobileNetwork,
    });

    if (!outcome.ok) {
      const remaining = Math.max(
        0,
        MAX_PAYMENT_OTP_ATTEMPTS - updatedAttempts.otp_attempts,
      );
      this.logger.warn(
        `[cid=${payment.id}] OTP submit failed code=${outcome.error.code} attempts=${updatedAttempts.otp_attempts}/${MAX_PAYMENT_OTP_ATTEMPTS}`,
      );
      throw new BadRequestException({
        code: outcome.error.code,
        message: outcome.error.message,
        retryable: remaining > 0 && outcome.retryable,
        attemptsRemaining: remaining,
      });
    }

    const nextState = this.stateMachine.transition(
      payment.state,
      outcome.nextState,
      payment.id,
    );

    const updated = await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        state: nextState,
        display_text: outcome.displayText,
      },
    });

    const secondsRemaining = Math.max(
      0,
      Math.floor((updated.expires_at.getTime() - Date.now()) / 1000),
    );

    this.logger.log(
      `[cid=${payment.id}] OTP accepted; transitioned awaiting_otp -> ${nextState}`,
    );

    return {
      paymentId: updated.id,
      state: updated.state as PaymentState,
      displayText: updated.display_text,
      secondsRemaining,
    };
  }

  async getPaymentStatus(paymentId: string, accessToken: string | undefined) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        orders: {
          select: {
            id: true,
            status: true,
            total_amount: true,
            delivery_fee: true,
            delivery_method: true,
            delivery_location: true,
            buyer_id: true,
            guest_token_hash: true,
            items: {
              select: {
                product_title: true,
                quantity: true,
                price: true,
                seller: {
                  select: { store_name: true, store_link: true },
                },
              },
            },
          },
        },
      },
    });

    if (!payment) {
      throw new NotFoundException({
        code: 'PAYMENT_NOT_FOUND',
        message: 'Payment not found.',
      });
    }

    this.assertPaymentAuthorized(payment, accessToken);

    const state = payment.state as PaymentState;
    const isTerminal = this.stateMachine.isTerminal(state);
    const secondsRemaining = isTerminal
      ? 0
      : Math.max(
          0,
          Math.floor((payment.expires_at.getTime() - Date.now()) / 1000),
        );

    const safeFailure = payment.failure_code
      ? getSafePaymentError(payment.failure_code as PaymentErrorCode)
      : state === 'expired'
        ? getSafePaymentError('APPROVAL_TIMEOUT')
        : state === 'cancelled'
          ? getSafePaymentError('PAYMENT_CANCELLED')
          : null;

    const alreadyClaimed = payment.orders.every((o) => Boolean(o.buyer_id));
    const canOneTapClaim =
      state === 'paid' &&
      !alreadyClaimed &&
      payment.wallet_phone_e164 === payment.contact_phone_e164;

    return {
      paymentId: payment.id,
      reference: payment.reference,
      state,
      displayText:
        payment.display_text ||
        (safeFailure
          ? safeFailure.message
          : 'Waiting for Mobile Money approval...'),
      secondsRemaining,
      failureCode: safeFailure?.code ?? null,
      failureMessage: safeFailure?.message ?? null,
      amount: Number(payment.amount),
      currency: payment.currency,
      network: payment.network as GhMobileNetwork,
      maskedWalletPhone: maskGhPhone(payment.wallet_phone_e164),
      maskedContactPhone: maskGhPhone(payment.contact_phone_e164),
      paidAt: payment.paid_at ? payment.paid_at.toISOString() : null,
      alreadyClaimed,
      canOneTapClaim,
      orders: payment.orders.map((o) => ({
        orderId: o.id,
        orderNumber: `ORD-${o.id.slice(-6).toUpperCase()}`,
        status: o.status,
        total: Number(o.total_amount),
        deliveryFee: Number(o.delivery_fee),
        deliveryMethod: o.delivery_method,
        deliveryLocation: o.delivery_location,
        storeName: o.items[0]?.seller?.store_name || 'Verndly seller',
        items: o.items.map((it) => ({
          title: it.product_title || 'Item',
          quantity: it.quantity,
          price: Number(it.price),
        })),
      })),
    };
  }
}
