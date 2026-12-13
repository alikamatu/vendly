import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { hashOpaqueToken } from '../common/opaque-token.util';
import { PaymentsService } from '../payments/payments.service';
import { NotificationService } from '../notification/notification.service';
import { OrderEventsService } from '../events/order-events.service';
import { OtpService } from '../sms/otp.service';
import { GuestOrdersService } from './guest-orders.service';

describe('GuestOrdersService — Tracking & OTP-Gated Escrow Actions (T5.3)', () => {
  const rawToken = 'high_entropy_guest_tracking_token_abc123';
  const tokenHash = hashOpaqueToken(rawToken);
  const orderId = '33333333-3333-4333-8333-333333333333';

  const sampleOrder = {
    id: orderId,
    buyer_id: null,
    status: 'DELIVERED',
    total_amount: new Prisma.Decimal('180.00'),
    delivery_method: 'DELIVERY',
    delivery_location: '123 Private Home Street, East Legon',
    customer_name: 'Private Buyer Name',
    contact_phone_e164: '+233241234567',
    guest_token_hash: tokenHash,
    created_at: new Date('2026-12-07T10:00:00Z'),
    updated_at: new Date('2026-12-07T12:00:00Z'),
    return_request: null,
    payment: null,
    items: [
      {
        product_title: 'Wireless Headphones',
        quantity: 1,
        product: {
          seller: {
            id: 'seller-1',
            user_id: 'seller-user-1',
            store_name: 'Accra Audio',
          },
        },
      },
    ],
  };

  let prismaMock: {
    order: { findUnique: jest.Mock; update: jest.Mock };
    returnRequest: { create: jest.Mock };
  };
  let paymentsMock: { releaseEscrowForOrder: jest.Mock };
  let notificationsMock: { create: jest.Mock };
  let eventsMock: { emit: jest.Mock };
  let otpMock: { requestOtp: jest.Mock; verifyOtp: jest.Mock };
  let service: GuestOrdersService;

  beforeEach(() => {
    prismaMock = {
      order: {
        findUnique: jest.fn().mockResolvedValue(sampleOrder),
        update: jest
          .fn()
          .mockResolvedValue({ ...sampleOrder, status: 'COMPLETED' }),
      },
      returnRequest: {
        create: jest.fn().mockResolvedValue({ id: 'ret-1', status: 'PENDING' }),
      },
    };
    paymentsMock = {
      releaseEscrowForOrder: jest.fn().mockResolvedValue({
        outcome: 'RELEASED',
        orderId,
        payout: { id: 'payout-1', reference: 'PAYOUT_TXN_1' },
      }),
    };
    notificationsMock = { create: jest.fn().mockResolvedValue({}) };
    eventsMock = { emit: jest.fn() };
    otpMock = {
      requestOtp: jest.fn().mockResolvedValue({
        sent: true,
        maskedPhone: '024****567',
        expiresInSeconds: 300,
        resendCooldownSeconds: 45,
      }),
      verifyOtp: jest.fn().mockResolvedValue({
        verified: true,
        phoneE164: '+233241234567',
        challengeId: 'chal-escrow-1',
      }),
    };

    service = new GuestOrdersService(
      prismaMock as unknown as PrismaService,
      paymentsMock as unknown as PaymentsService,
      notificationsMock as unknown as NotificationService,
      eventsMock as unknown as OrderEventsService,
      otpMock as unknown as OtpService,
    );
  });

  it('tracking link shows read-only status without exposing full phone, address, or buyer name', async () => {
    const res = await service.getGuestOrderStatus(orderId, rawToken);
    expect(res.status).toBe('DELIVERED');
    expect(res.escrowState).toBe('HELD_IN_ESCROW');
    expect(res.maskedContactPhone).toBe('024****567');
    const serialized = JSON.stringify(res);
    expect(serialized).not.toContain('123 Private Home Street');
    expect(serialized).not.toContain('Private Buyer Name');
    expect(serialized).not.toContain('+233241234567');
  });

  it('rejects tracking reads without valid token', async () => {
    await expect(
      service.getGuestOrderStatus(orderId, 'wrong-token'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('forwarded tracking link CANNOT confirm delivery or open a dispute without a valid SMS OTP', async () => {
    // Missing OTP
    await expect(
      service.confirmDelivery(orderId, rawToken, { otpCode: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Wrong OTP
    otpMock.verifyOtp.mockRejectedValueOnce(
      new BadRequestException({ code: 'OTP_INVALID_CODE', message: 'Wrong' }),
    );
    await expect(
      service.confirmDelivery(orderId, rawToken, { otpCode: '000000' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(paymentsMock.releaseEscrowForOrder).not.toHaveBeenCalled();

    // Wrong OTP on dispute
    otpMock.verifyOtp.mockRejectedValueOnce(
      new BadRequestException({ code: 'OTP_INVALID_CODE', message: 'Wrong' }),
    );
    await expect(
      service.openDispute(orderId, rawToken, {
        otpCode: '000000',
        reason: 'DAMAGED',
        description: 'Screen cracked',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(prismaMock.returnRequest.create).not.toHaveBeenCalled();
  });

  it('releases escrow via standard releaseEscrowForOrder when token + valid OTP are provided', async () => {
    const res = await service.confirmDelivery(orderId, rawToken, {
      otpCode: '123456',
    });

    expect(otpMock.verifyOtp).toHaveBeenCalledWith({
      phone: '+233241234567',
      purpose: 'escrow_action',
      code: '123456',
      correlationId: orderId,
    });
    expect(paymentsMock.releaseEscrowForOrder).toHaveBeenCalledWith(
      orderId,
      expect.objectContaining({
        releaseReason: 'BUYER_CONFIRMED',
        completeOrder: true,
      }),
    );
    expect(res.status).toBe('COMPLETED');
  });

  it('opens a ReturnRequest pausing escrow when token + valid OTP are provided', async () => {
    const res = await service.openDispute(orderId, rawToken, {
      otpCode: '123456',
      reason: 'DAMAGED',
      description: 'Arrived broken',
    });

    expect(prismaMock.returnRequest.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        order_id: orderId,
        buyer_id: null,
        reason: 'DAMAGED',
        description: 'Arrived broken',
      }),
    });
    expect(res.disputeId).toBe('ret-1');
  });
});
