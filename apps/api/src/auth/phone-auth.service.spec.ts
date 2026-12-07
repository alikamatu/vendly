import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { hashOpaqueToken } from '../common/opaque-token.util';
import { OtpService } from '../sms/otp.service';
import { PhoneAuthService } from './phone-auth.service';

describe('PhoneAuthService — Post-Payment Claim (T5.1)', () => {
  const paymentToken = 'pay_secret_token_999';
  const paymentTokenHash = hashOpaqueToken(paymentToken);

  let prismaMock: {
    payment: { findUnique: jest.Mock };
    user: {
      findFirst: jest.Mock;
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    order: { updateMany: jest.Mock };
  };
  let jwtMock: { sign: jest.Mock };
  let otpMock: { requestOtp: jest.Mock; verifyOtp: jest.Mock };
  let service: PhoneAuthService;

  beforeEach(() => {
    prismaMock = {
      payment: { findUnique: jest.fn() },
      user: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'user-new-1',
          full_name: 'Kofi Boateng',
          email: null,
          phone_e164: '+233241234567',
          role: 'USER',
          is_verified: true,
          verification_doc: null,
          password_hash: null,
        }),
        update: jest.fn(),
      },
      order: {
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
    };
    jwtMock = { sign: jest.fn().mockReturnValue('jwt_token_123') };
    otpMock = {
      requestOtp: jest.fn().mockResolvedValue({
        sent: true,
        maskedPhone: '050****999',
        expiresInSeconds: 300,
        resendCooldownSeconds: 45,
      }),
      verifyOtp: jest.fn().mockResolvedValue({
        verified: true,
        phoneE164: '+233509999999',
        challengeId: 'chal-1',
      }),
    };
    service = new PhoneAuthService(
      prismaMock as unknown as PrismaService,
      jwtMock as unknown as JwtService,
      otpMock as unknown as OtpService,
    );
  });

  it('allows one-tap account claim without OTP when wallet phone equals contact phone and payment is paid', async () => {
    prismaMock.payment.findUnique.mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      state: 'paid',
      wallet_phone_e164: '+233241234567',
      contact_phone_e164: '+233241234567',
      payment_token_hash: paymentTokenHash,
      orders: [
        { id: 'ord-1', customer_name: 'Kofi Boateng', guest_token_hash: null },
      ],
    });

    const res = await service.claimGuestAccount({
      paymentId: '11111111-1111-4111-8111-111111111111',
      paymentToken,
    });

    expect(otpMock.verifyOtp).not.toHaveBeenCalled();
    expect(res.access_token).toBe('jwt_token_123');
    expect(res.verifiedBy).toBe('payment');
    expect(res.attachedOrdersCount).toBe(2);
    expect(prismaMock.order.updateMany).toHaveBeenCalledWith({
      where: { buyer_id: null, contact_phone_e164: '+233241234567' },
      data: { buyer_id: 'user-new-1' },
    });
  });

  it('BLOCKS claiming orders for a typed-in stranger number (wallet !== contact) without SMS OTP', async () => {
    prismaMock.payment.findUnique.mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      state: 'paid',
      wallet_phone_e164: '+233241234567', // attacker's wallet
      contact_phone_e164: '+233509999999', // victim's phone typed at checkout
      payment_token_hash: paymentTokenHash,
      orders: [
        { id: 'ord-1', customer_name: 'Attacker', guest_token_hash: null },
      ],
    });

    await expect(
      service.claimGuestAccount({
        paymentId: '11111111-1111-4111-8111-111111111111',
        paymentToken,
      }),
    ).rejects.toMatchObject({
      response: { code: 'OTP_REQUIRED_FOR_CLAIM', otpRequired: true },
    });

    // Strictly zero user creation or order attachment occurred
    expect(prismaMock.user.create).not.toHaveBeenCalled();
    expect(prismaMock.order.updateMany).not.toHaveBeenCalled();
  });

  it('allows claiming when wallet !== contact ONLY AFTER valid SMS OTP is verified', async () => {
    prismaMock.payment.findUnique.mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      state: 'paid',
      wallet_phone_e164: '+233241234567',
      contact_phone_e164: '+233509999999',
      payment_token_hash: paymentTokenHash,
      orders: [{ id: 'ord-1', customer_name: 'Ama', guest_token_hash: null }],
    });
    prismaMock.user.create.mockResolvedValueOnce({
      id: 'user-ama',
      full_name: 'Ama',
      email: null,
      phone_e164: '+233509999999',
      role: 'USER',
      is_verified: true,
      verification_doc: null,
      password_hash: null,
    });

    const res = await service.claimGuestAccount({
      paymentId: '11111111-1111-4111-8111-111111111111',
      paymentToken,
      otpCode: '123456',
    });

    expect(otpMock.verifyOtp).toHaveBeenCalledWith({
      phone: '+233509999999',
      purpose: 'claim',
      code: '123456',
      correlationId: '11111111-1111-4111-8111-111111111111',
    });
    expect(res.verifiedBy).toBe('otp');
    expect(res.user.phone_e164).toBe('+233509999999');
  });

  it('rejects claim if payment is not paid or token is invalid', async () => {
    prismaMock.payment.findUnique.mockResolvedValueOnce({
      id: '11111111-1111-4111-8111-111111111111',
      state: 'awaiting_approval',
      wallet_phone_e164: '+233241234567',
      contact_phone_e164: '+233241234567',
      payment_token_hash: paymentTokenHash,
      orders: [],
    });

    await expect(
      service.claimGuestAccount({
        paymentId: '11111111-1111-4111-8111-111111111111',
        paymentToken,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    prismaMock.payment.findUnique.mockResolvedValueOnce({
      id: '11111111-1111-4111-8111-111111111111',
      state: 'paid',
      wallet_phone_e164: '+233241234567',
      contact_phone_e164: '+233241234567',
      payment_token_hash: paymentTokenHash,
      orders: [],
    });

    await expect(
      service.claimGuestAccount({
        paymentId: '11111111-1111-4111-8111-111111111111',
        paymentToken: 'wrong-token',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  describe('Phone + OTP Login & Returning-Phone Detection (T5.2)', () => {
    it('returning-phone detection exposes zero PII before OTP', async () => {
      prismaMock.user.findFirst.mockResolvedValueOnce({
        id: 'user-existing-1',
        phone_verified_at: new Date(),
        is_suspended: false,
      });

      const res = await service.checkReturningPhone({ phone: '0241234567' });
      expect(res).toEqual({
        returning: true,
        maskedPhone: '024****567',
        prompt: 'Welcome back. Get a code to see your saved details',
      });
      // Confirm no PII keys exist in response
      expect(Object.keys(res).sort()).toEqual([
        'maskedPhone',
        'prompt',
        'returning',
      ]);
    });

    it('verifyPhoneLoginOtp verifies OTP, issues standard JWT session, and attaches verified-phone orders', async () => {
      otpMock.verifyOtp.mockResolvedValueOnce({
        verified: true,
        phoneE164: '+233241234567',
        challengeId: 'chal-login-1',
      });
      prismaMock.user.findFirst.mockResolvedValueOnce({
        id: 'user-existing-1',
        full_name: 'Kofi Mensah',
        email: null,
        phone_e164: '+233241234567',
        phone_verified_at: new Date(),
        role: 'USER',
        is_verified: true,
        is_suspended: false,
        verification_doc: null,
        password_hash: null,
      });

      const res = await service.verifyPhoneLoginOtp({
        phone: '0241234567',
        code: '654321',
      });

      expect(otpMock.verifyOtp).toHaveBeenCalledWith({
        phone: '0241234567',
        purpose: 'login',
        code: '654321',
      });
      expect(res.access_token).toBe('jwt_token_123');
      expect(res.user.id).toBe('user-existing-1');
      expect(res.verifiedBy).toBe('otp');
      expect(prismaMock.order.updateMany).toHaveBeenCalledWith({
        where: { buyer_id: null, contact_phone_e164: '+233241234567' },
        data: { buyer_id: 'user-existing-1' },
      });
    });
  });
});
