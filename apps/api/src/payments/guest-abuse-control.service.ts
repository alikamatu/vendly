import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { maskGhPhone } from '../common/gh-phone';

export interface CaptchaVerifier {
  verify(token: string, ip?: string): Promise<boolean>;
}

export interface GuestAbuseCheckInput {
  contactPhoneE164: string;
  walletPhoneE164: string;
  amountGhs: number;
  ip?: string;
  deviceId?: string;
  captchaToken?: string;
}

@Injectable()
export class GuestAbuseControlService {
  private readonly logger = new Logger(GuestAbuseControlService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  private numEnv(key: string, fallback: number): number {
    const raw = this.config.get<string>(key) ?? process.env[key];
    if (raw === undefined || raw === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  }

  async assertAllowed(
    input: GuestAbuseCheckInput,
    captchaVerifier?: CaptchaVerifier,
  ): Promise<void> {
    // 1. Velocity-gated invisible CAPTCHA (only activates past threshold)
    const velocityThreshold = this.numEnv(
      'GUEST_CAPTCHA_VELOCITY_THRESHOLD',
      4,
    );
    const velocityWindowMs =
      this.numEnv('GUEST_CAPTCHA_VELOCITY_WINDOW_MINUTES', 10) * 60 * 1000;

    if (velocityThreshold > 0) {
      const actorKey = input.deviceId
        ? `abuse:vel:dev:${input.deviceId}`
        : `abuse:vel:ip:${input.ip || 'unknown'}`;
      const count = ((await this.cache.get<number>(actorKey)) ?? 0) + 1;
      await this.cache.set(actorKey, count, velocityWindowMs);

      if (count > velocityThreshold) {
        const token = (input.captchaToken || '').trim();
        if (!token) {
          throw new HttpException(
            {
              statusCode: HttpStatus.TOO_MANY_REQUESTS,
              code: 'CAPTCHA_REQUIRED',
              message:
                'Please complete a quick security check so we can keep checkout safe.',
              captchaRequired: true,
            },
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }
        const ok = captchaVerifier
          ? await captchaVerifier.verify(token, input.ip)
          : await this.verifyCaptchaWithProvider(token, input.ip);
        if (!ok) {
          throw new BadRequestException({
            code: 'CAPTCHA_INVALID',
            message:
              'We could not verify the security check. Please refresh and try again.',
            captchaRequired: true,
          });
        }
      }
    }

    // 2. Repeated failed charges cooldown on the same wallet
    const maxWalletFailures = this.numEnv('GUEST_WALLET_FAIL_THRESHOLD', 4);
    const failWindowMinutes = this.numEnv(
      'GUEST_WALLET_FAIL_WINDOW_MINUTES',
      30,
    );
    if (maxWalletFailures > 0 && failWindowMinutes > 0 && this.prisma.payment) {
      const since = new Date(Date.now() - failWindowMinutes * 60 * 1000);
      const recentFailures = await this.prisma.payment.count({
        where: {
          wallet_phone_e164: input.walletPhoneE164,
          state: { in: ['failed', 'expired'] },
          created_at: { gte: since },
        },
      });
      if (recentFailures >= maxWalletFailures) {
        this.logger.warn(
          `Wallet cooldown triggered for ${maskGhPhone(input.walletPhoneE164)} recentFailures=${recentFailures}`,
        );
        throw new HttpException(
          {
            statusCode: HttpStatus.TOO_MANY_REQUESTS,
            code: 'WALLET_COOLDOWN',
            message:
              'There have been several unsuccessful payment attempts on this Mobile Money number recently. Please wait a few minutes or try a different number.',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    // 3. Optional configurable cap on first guest order value
    const firstOrderCapGhs = this.numEnv('GUEST_FIRST_ORDER_CAP_GHS', 0);
    if (
      firstOrderCapGhs > 0 &&
      input.amountGhs > firstOrderCapGhs &&
      this.prisma.order
    ) {
      const priorPaidCount = await this.prisma.order.count({
        where: {
          contact_phone_e164: input.contactPhoneE164,
          status: { in: ['PAID', 'DELIVERED', 'COMPLETED'] },
        },
      });
      if (priorPaidCount === 0) {
        throw new BadRequestException({
          code: 'GUEST_FIRST_ORDER_CAP_EXCEEDED',
          message: `For your protection, first-time guest orders are capped at GH₵${firstOrderCapGhs.toFixed(2)}. Sign in or place a smaller first order to continue.`,
          capGhs: firstOrderCapGhs,
        });
      }
    }
  }

  private async verifyCaptchaWithProvider(
    token: string,
    ip?: string,
  ): Promise<boolean> {
    const secret = this.config.get<string>('CAPTCHA_VERIFY_SECRET');
    const verifyUrl =
      this.config.get<string>('CAPTCHA_VERIFY_URL') ||
      'https://challenges.cloudflare.com/turnstile/v0/siteverify';

    // When no provider secret is configured (dev/staging), accept any non-empty token.
    if (!secret) {
      return token.length >= 6;
    }

    try {
      const res = await fetch(verifyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          secret,
          response: token,
          ...(ip ? { remoteip: ip } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
      };
      return json.success === true;
    } catch (err: unknown) {
      this.logger.warn(
        `CAPTCHA verification request error: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }
}
