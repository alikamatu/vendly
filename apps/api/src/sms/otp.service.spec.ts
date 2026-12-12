import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Cache } from 'cache-manager';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { SmsGatewayService } from './sms-gateway.service';
import {
  MAX_PER_PHONE_DAY,
  MAX_PER_PHONE_WINDOW,
  OTP_MAX_ATTEMPTS,
  OtpService,
  formatWebOtpMessage,
} from './otp.service';

describe('OtpService (T4.2)', () => {
  let cacheStore: Map<string, unknown>;
  let cacheMock: { get: jest.Mock; set: jest.Mock };
  let smsSendMock: jest.Mock;
  let storedChallenge: {
    id: string;
    phone_e164: string;
    code_hash: string;
    purpose: string;
    attempts: number;
    expires_at: Date;
    consumed_at: Date | null;
  } | null;
  let prismaMock: {
    otpChallenge: {
      create: jest.Mock;
      findFirst: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
  };
  let service: OtpService;

  beforeEach(() => {
    cacheStore = new Map();
    storedChallenge = null;
    cacheMock = {
      get: jest.fn(async (k: string) => cacheStore.get(k)),
      set: jest.fn(async (k: string, v: unknown) => {
        cacheStore.set(k, v);
      }),
    };
    smsSendMock = jest.fn().mockResolvedValue({
      sent: true,
      provider: 'arkesel',
      providerMessageId: 'sms-otp-1',
      attempts: 1,
      usedFallback: false,
    });
    prismaMock = {
      otpChallenge: {
        create: jest.fn(
          async ({
            data,
          }: {
            data: {
              phone_e164: string;
              code_hash: string;
              purpose: string;
              attempts: number;
              expires_at: Date;
            };
          }) => {
            storedChallenge = {
              id: 'chal-1',
              consumed_at: null,
              ...data,
            };
            return storedChallenge;
          },
        ),
        findFirst: jest.fn(async () => storedChallenge),
        update: jest.fn(async () => {
          if (storedChallenge) {
            storedChallenge.attempts += 1;
            return { attempts: storedChallenge.attempts };
          }
          return { attempts: 1 };
        }),
        updateMany: jest.fn(async () => {
          if (storedChallenge && storedChallenge.consumed_at === null) {
            storedChallenge.consumed_at = new Date();
            return { count: 1 };
          }
          return { count: 0 };
        }),
      },
    };

    service = new OtpService(
      prismaMock as unknown as PrismaService,
      { send: smsSendMock } as unknown as SmsGatewayService,
      new ConfigService({}),
      cacheMock as unknown as Cache,
    );
  });

  it('sends WebOTP-formatted 6-digit SMS, hashes code at rest, and verifies once', async () => {
    const reqRes = await service.requestOtp({
      phone: '0241234567',
      purpose: 'claim',
      ip: '127.0.0.1',
      deviceId: 'dev-1',
    });

    expect(reqRes.sent).toBe(true);
    expect(reqRes.maskedPhone).toBe('024****567');
    expect(reqRes.expiresInSeconds).toBe(300);
    expect(reqRes.resendCooldownSeconds).toBe(45);

    const smsBody = (smsSendMock.mock.calls[0][0] as { body: string }).body;
    const match = smsBody.match(
      /^Your Verndly code is (\d{6})\. @verndly\.com #(\d{6})$/,
    );
    expect(match).not.toBeNull();
    expect(match![1]).toBe(match![2]);
    const rawCode = match![1];

    // Stored hash must not equal raw code
    expect(storedChallenge!.code_hash).not.toBe(rawCode);
    expect(await bcrypt.compare(rawCode, storedChallenge!.code_hash)).toBe(
      true,
    );

    // Verify succeeds first time
    const verifyRes = await service.verifyOtp({
      phone: '+233241234567',
      purpose: 'claim',
      code: rawCode,
    });
    expect(verifyRes.verified).toBe(true);
    expect(verifyRes.phoneE164).toBe('+233241234567');

    // Replaying the consumed code must fail
    await expect(
      service.verifyOtp({
        phone: '+233241234567',
        purpose: 'claim',
        code: rawCode,
      }),
    ).rejects.toMatchObject({
      response: { code: 'OTP_ALREADY_USED' },
    });
  });

  it('enforces resend cooldown', async () => {
    await service.requestOtp({ phone: '0241234567', purpose: 'login' });

    try {
      await service.requestOtp({ phone: '0241234567', purpose: 'login' });
      fail('Expected 429 cooldown');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
      expect(
        ((err as HttpException).getResponse() as { code: string }).code,
      ).toBe('OTP_COOLDOWN_ACTIVE');
    }
  });

  it('rejects expired OTP challenges', async () => {
    storedChallenge = {
      id: 'chal-expired',
      phone_e164: '+233241234567',
      code_hash: await bcrypt.hash('123456', 10),
      purpose: 'lookup',
      attempts: 0,
      expires_at: new Date(Date.now() - 1000),
      consumed_at: null,
    };

    await expect(
      service.verifyOtp({
        phone: '0241234567',
        purpose: 'lookup',
        code: '123456',
      }),
    ).rejects.toMatchObject({
      response: { code: 'OTP_EXPIRED' },
    });
  });

  it('locks out after 5 wrong attempts', async () => {
    storedChallenge = {
      id: 'chal-lock',
      phone_e164: '+233241234567',
      code_hash: await bcrypt.hash('654321', 10),
      purpose: 'escrow_action',
      attempts: 0,
      expires_at: new Date(Date.now() + 60_000),
      consumed_at: null,
    };

    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) {
      await expect(
        service.verifyOtp({
          phone: '0241234567',
          purpose: 'escrow_action',
          code: '000000',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }

    // 6th try even with the right code is locked out
    try {
      await service.verifyOtp({
        phone: '0241234567',
        purpose: 'escrow_action',
        code: '654321',
      });
      fail('Expected lockout');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
      expect(
        ((err as HttpException).getResponse() as { code: string }).code,
      ).toBe('OTP_LOCKED_OUT');
    }
  });

  it('rejects non-Ghana phone numbers by default', async () => {
    await expect(
      service.requestOtp({ phone: '+447700900123', purpose: 'login' }),
    ).rejects.toMatchObject({
      response: { code: 'PHONE_NON_GHANA' },
    });
    expect(smsSendMock).not.toHaveBeenCalled();
  });

  it('formatWebOtpMessage produces exact WebOTP syntax', () => {
    expect(formatWebOtpMessage('123456')).toBe(
      'Your Verndly code is 123456. @verndly.com #123456',
    );
  });

  it('enforces cross-purpose per-phone cooldown to prevent cycling OTP purposes', async () => {
    await service.requestOtp({ phone: '0241234567', purpose: 'login' });

    await expect(
      service.requestOtp({ phone: '0241234567', purpose: 'claim' }),
    ).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
      response: { code: 'OTP_COOLDOWN_ACTIVE' },
    });
    expect(smsSendMock).toHaveBeenCalledTimes(1);
  });

  it('enforces per-phone 15-minute and 24-hour daily caps even across different IPs', async () => {
    for (let i = 0; i < MAX_PER_PHONE_WINDOW; i++) {
      cacheStore.delete('otp:cooldown:login:+233241234567');
      cacheStore.delete('otp:cooldown:phone:+233241234567');
      await service.requestOtp({
        phone: '0241234567',
        purpose: 'login',
        ip: `10.0.0.${i + 1}`,
      });
    }

    // 6th send within 15-min window is blocked
    cacheStore.delete('otp:cooldown:login:+233241234567');
    cacheStore.delete('otp:cooldown:phone:+233241234567');
    await expect(
      service.requestOtp({
        phone: '0241234567',
        purpose: 'login',
        ip: '10.0.0.99',
      }),
    ).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
      response: { code: 'OTP_RATE_LIMITED' },
    });

    // Simulate 15-minute window rolling over, leaving daily counter at MAX_PER_PHONE_DAY
    cacheStore.delete('otp:rl:phone:+233241234567');
    cacheStore.set('otp:rl:phone:day:+233241234567', MAX_PER_PHONE_DAY);
    await expect(
      service.requestOtp({
        phone: '0241234567',
        purpose: 'login',
        ip: '10.0.0.100',
      }),
    ).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
      response: { code: 'OTP_RATE_LIMITED' },
    });
    expect(smsSendMock).toHaveBeenCalledTimes(MAX_PER_PHONE_WINDOW);
  });
});
