import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Cache } from 'cache-manager';
import { PrismaService } from '../prisma/prisma.service';
import { GuestAbuseControlService } from './guest-abuse-control.service';

describe('GuestAbuseControlService (T4.3)', () => {
  let cacheStore: Map<string, unknown>;
  let cacheMock: { get: jest.Mock; set: jest.Mock };
  let prismaMock: {
    payment: { count: jest.Mock };
    order: { count: jest.Mock };
  };

  beforeEach(() => {
    cacheStore = new Map();
    cacheMock = {
      get: jest.fn(async (k: string) => cacheStore.get(k)),
      set: jest.fn(async (k: string, v: unknown) => {
        cacheStore.set(k, v);
      }),
    };
    prismaMock = {
      payment: { count: jest.fn().mockResolvedValue(0) },
      order: { count: jest.fn().mockResolvedValue(0) },
    };
  });

  function makeService(env: Record<string, string>) {
    return new GuestAbuseControlService(
      prismaMock as unknown as PrismaService,
      new ConfigService(env),
      cacheMock as unknown as Cache,
    );
  }

  const baseInput = {
    contactPhoneE164: '+233241234567',
    walletPhoneE164: '+233241234567',
    amountGhs: 100,
    ip: '10.0.0.1',
    deviceId: 'dev-xyz',
  };

  it('activates invisible CAPTCHA only after velocity threshold is crossed', async () => {
    const svc = makeService({ GUEST_CAPTCHA_VELOCITY_THRESHOLD: '2' });

    await expect(svc.assertAllowed(baseInput)).resolves.toBeUndefined();
    await expect(svc.assertAllowed(baseInput)).resolves.toBeUndefined();

    // 3rd attempt requires CAPTCHA with calm message
    try {
      await svc.assertAllowed(baseInput);
      fail('Expected CAPTCHA_REQUIRED');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
      const body = (err as HttpException).getResponse() as {
        code: string;
        message: string;
      };
      expect(body.code).toBe('CAPTCHA_REQUIRED');
      expect(body.message).toContain('security check');
    }

    // Supplying a verified CAPTCHA token passes
    await expect(
      svc.assertAllowed(
        { ...baseInput, captchaToken: 'valid-captcha-token' },
        { verify: async () => true },
      ),
    ).resolves.toBeUndefined();
  });

  it('blocks repeated failed charges on the same wallet with calm non-accusatory message', async () => {
    prismaMock.payment.count.mockResolvedValueOnce(3);
    const svc = makeService({ GUEST_WALLET_FAIL_THRESHOLD: '3' });

    try {
      await svc.assertAllowed(baseInput);
      fail('Expected WALLET_COOLDOWN');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
      const body = (err as HttpException).getResponse() as {
        code: string;
        message: string;
      };
      expect(body.code).toBe('WALLET_COOLDOWN');
      expect(body.message).not.toMatch(/fraud|ban|blocked|suspicious/i);
    }
  });

  it('enforces configurable first guest order cap only when buyer has no prior paid orders', async () => {
    const svc = makeService({ GUEST_FIRST_ORDER_CAP_GHS: '500' });

    prismaMock.order.count.mockResolvedValueOnce(0);
    await expect(
      svc.assertAllowed({ ...baseInput, amountGhs: 600 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Returning buyer with prior paid order bypasses first-order cap
    prismaMock.order.count.mockResolvedValueOnce(1);
    await expect(
      svc.assertAllowed({ ...baseInput, amountGhs: 600 }),
    ).resolves.toBeUndefined();
  });
});
