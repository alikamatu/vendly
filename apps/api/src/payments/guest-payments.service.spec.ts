import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { hashOpaqueToken } from '../common/opaque-token.util';
import { PaymentStateMachineService } from './payment-state-machine.service';
import { PaystackChargeService } from './paystack-charge.service';
import {
  GuestPaymentsService,
  MAX_PAYMENT_OTP_ATTEMPTS,
} from './guest-payments.service';
import { getSafePaymentError } from './paystack-error-mapper';

describe('GuestPaymentsService.submitPaymentOtp (T2.2)', () => {
  const rawToken = 'pay_secret_token_abc123';
  const tokenHash = hashOpaqueToken(rawToken);
  let prismaMock: {
    payment: { findUnique: jest.Mock; update: jest.Mock };
  };
  let chargeMock: { submitOtp: jest.Mock };
  let service: GuestPaymentsService;

  const basePayment = {
    id: '11111111-1111-4111-8111-111111111111',
    reference: 'GPAY_REF_1',
    network: 'vod',
    state: 'awaiting_otp',
    otp_attempts: 0,
    expires_at: new Date(Date.now() + 120_000),
    payment_token_hash: tokenHash,
    orders: [],
  };

  beforeEach(() => {
    prismaMock = {
      payment: {
        findUnique: jest.fn().mockResolvedValue(basePayment),
        update: jest.fn(),
      },
    };
    chargeMock = {
      submitOtp: jest.fn(),
    };
    service = new GuestPaymentsService(
      prismaMock as unknown as PrismaService,
      new PaymentStateMachineService(),
      chargeMock as unknown as PaystackChargeService,
    );
  });

  it('transitions state awaiting_otp -> awaiting_approval when Paystack accepts OTP', async () => {
    prismaMock.payment.update
      .mockResolvedValueOnce({ otp_attempts: 1 })
      .mockResolvedValueOnce({
        ...basePayment,
        state: 'awaiting_approval',
        display_text: 'Approve on your phone',
      });
    chargeMock.submitOtp.mockResolvedValue({
      ok: true,
      nextState: 'awaiting_approval',
      providerStatus: 'pay_offline',
      displayText: 'Approve on your phone',
    });

    const res = await service.submitPaymentOtp(
      basePayment.id,
      '123456',
      rawToken,
    );

    expect(chargeMock.submitOtp).toHaveBeenCalledWith({
      correlationId: basePayment.id,
      reference: basePayment.reference,
      otp: '123456',
      network: 'vod',
    });
    expect(res.state).toBe('awaiting_approval');
    expect(res.displayText).toBe('Approve on your phone');
    expect(res.secondsRemaining).toBeGreaterThan(0);
  });

  it('returns clear retryable INVALID_OTP error when Paystack rejects code', async () => {
    prismaMock.payment.update.mockResolvedValueOnce({ otp_attempts: 1 });
    chargeMock.submitOtp.mockResolvedValue({
      ok: false,
      retryable: true,
      error: getSafePaymentError('INVALID_OTP'),
    });

    try {
      await service.submitPaymentOtp(basePayment.id, '000000', rawToken);
      fail('Expected BadRequestException');
    } catch (err) {
      expect(err).toBeInstanceOf(BadRequestException);
      const body = (err as BadRequestException).getResponse() as Record<
        string,
        unknown
      >;
      expect(body.code).toBe('INVALID_OTP');
      expect(body.retryable).toBe(true);
      expect(body.attemptsRemaining).toBe(MAX_PAYMENT_OTP_ATTEMPTS - 1);
    }
  });

  it('rate-limits after MAX_PAYMENT_OTP_ATTEMPTS', async () => {
    prismaMock.payment.findUnique.mockResolvedValue({
      ...basePayment,
      otp_attempts: MAX_PAYMENT_OTP_ATTEMPTS,
    });

    try {
      await service.submitPaymentOtp(basePayment.id, '123456', rawToken);
      fail('Expected 429 HttpException');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
      expect(chargeMock.submitOtp).not.toHaveBeenCalled();
    }
  });

  it('rejects requests without a valid payment or guest token', async () => {
    await expect(
      service.submitPaymentOtp(basePayment.id, '123456', 'wrong_token'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(chargeMock.submitOtp).not.toHaveBeenCalled();
  });

  describe('getPaymentStatus (T2.3b)', () => {
    const guestToken = 'guest_tracking_secret_xyz';
    const richPayment = {
      ...basePayment,
      amount: 120,
      currency: 'GHS',
      wallet_phone_e164: '+233241234567',
      contact_phone_e164: '+233241234567',
      display_text: 'Check your phone to approve',
      failure_code: null,
      paid_at: null,
      orders: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          status: 'AWAITING_PAYMENT',
          total_amount: 120,
          delivery_fee: 0,
          delivery_method: 'PICKUP',
          delivery_location: 'Store Pickup',
          buyer_id: null,
          guest_token_hash: hashOpaqueToken(guestToken),
          items: [
            {
              product_title: 'Sneakers',
              quantity: 1,
              price: 120,
              seller: { store_name: 'Accra Kicks', store_link: 'accra-kicks' },
            },
          ],
        },
      ],
    };

    it('rejects unauthenticated or wrong-token reads by id alone', async () => {
      prismaMock.payment.findUnique.mockResolvedValue(richPayment);

      await expect(
        service.getPaymentStatus(basePayment.id, undefined),
      ).rejects.toBeInstanceOf(ForbiddenException);

      await expect(
        service.getPaymentStatus(basePayment.id, 'guessed-token'),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('returns state, displayText, secondsRemaining, and masked phones with valid paymentToken or guestToken', async () => {
      prismaMock.payment.findUnique.mockResolvedValue({
        ...richPayment,
        state: 'paid',
        paid_at: new Date(),
      });

      const resByPaymentToken = await service.getPaymentStatus(
        basePayment.id,
        rawToken,
      );
      expect(resByPaymentToken.state).toBe('paid');
      expect(resByPaymentToken.secondsRemaining).toBe(0);
      expect(resByPaymentToken.maskedWalletPhone).toBe('024****567');
      expect(resByPaymentToken.canOneTapClaim).toBe(true);

      const resByGuestToken = await service.getPaymentStatus(
        basePayment.id,
        guestToken,
      );
      expect(resByGuestToken.paymentId).toBe(basePayment.id);
    });

    it('returns safe failure message for failed payments', async () => {
      prismaMock.payment.findUnique.mockResolvedValue({
        ...richPayment,
        state: 'failed',
        failure_code: 'INSUFFICIENT_BALANCE',
      });

      const res = await service.getPaymentStatus(basePayment.id, rawToken);
      expect(res.failureCode).toBe('INSUFFICIENT_BALANCE');
      expect(res.failureMessage).toContain('Mobile Money balance');
    });
  });
});
