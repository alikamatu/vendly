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
import * as bcrypt from 'bcrypt';
import { randomInt } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { maskGhPhone, normalizeGhPhone } from '../common/gh-phone';
import { SmsGatewayService } from './sms-gateway.service';

export const OTP_PURPOSES = [
  'claim',
  'login',
  'lookup',
  'escrow_action',
] as const;

export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export const OTP_TTL_MS = 5 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const DEFAULT_OTP_COOLDOWN_SECONDS = 45;

const RATE_WINDOW_MS = 15 * 60 * 1000;
const DAY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MAX_PER_PHONE_WINDOW = 5;
export const MAX_PER_PHONE_DAY = 10;
const MAX_PER_IP_WINDOW = 15;
const MAX_PER_DEVICE_WINDOW = 8;

export function formatWebOtpMessage(
  code: string,
  domain = 'verndly.com',
): string {
  return `Your Verndly code is ${code}. @${domain} #${code}`;
}

export interface RequestOtpInput {
  phone: string;
  purpose: OtpPurpose;
  ip?: string;
  deviceId?: string;
  correlationId?: string;
}

export interface VerifyOtpInput {
  phone: string;
  purpose: OtpPurpose;
  code: string;
  correlationId?: string;
}

@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly smsGateway: SmsGatewayService,
    private readonly config: ConfigService,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  private get cooldownSeconds(): number {
    const raw = Number(
      this.config.get<string>('OTP_RESEND_COOLDOWN_SECONDS') ??
        DEFAULT_OTP_COOLDOWN_SECONDS,
    );
    if (Number.isFinite(raw) && raw >= 30 && raw <= 60) {
      return Math.floor(raw);
    }
    return DEFAULT_OTP_COOLDOWN_SECONDS;
  }

  private get webOtpDomain(): string {
    return (this.config.get<string>('WEB_OTP_DOMAIN') || 'verndly.com').replace(
      /^https?:\/\//,
      '',
    );
  }

  async requestOtp(input: RequestOtpInput): Promise<{
    sent: boolean;
    maskedPhone: string;
    expiresInSeconds: number;
    resendCooldownSeconds: number;
  }> {
    const parsed = normalizeGhPhone(input.phone);
    if (!parsed.ok) {
      throw new BadRequestException({
        code: parsed.error.code,
        message: parsed.error.message,
      });
    }

    const phoneE164 = parsed.e164;
    const masked = maskGhPhone(phoneE164);
    const cid = input.correlationId || `${input.purpose}:${masked}`;

    // 1. Check resend cooldown (30–60s) both per-purpose and across all OTP
    //    purposes for this phone so callers cannot bypass cooldown by cycling
    //    between login / claim / lookup / escrow_action.
    const cooldownKey = `otp:cooldown:${input.purpose}:${phoneE164}`;
    const phoneCooldownKey = `otp:cooldown:phone:${phoneE164}`;
    const [purposeCooldownUntil, phoneCooldownUntil] = await Promise.all([
      this.cache.get<number>(cooldownKey),
      this.cache.get<number>(phoneCooldownKey),
    ]);
    const activeCooldownUntil = Math.max(
      typeof purposeCooldownUntil === 'number' ? purposeCooldownUntil : 0,
      typeof phoneCooldownUntil === 'number' ? phoneCooldownUntil : 0,
    );
    if (activeCooldownUntil > Date.now()) {
      const waitSeconds = Math.ceil((activeCooldownUntil - Date.now()) / 1000);
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          code: 'OTP_COOLDOWN_ACTIVE',
          message: `Please wait ${waitSeconds} seconds before requesting another code.`,
          retryAfterSeconds: waitSeconds,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // 2. Enforce velocity rate limits per phone (15m + 24h daily cap), IP, and device
    await this.assertWithinRateLimit(
      `otp:rl:phone:${phoneE164}`,
      MAX_PER_PHONE_WINDOW,
      RATE_WINDOW_MS,
      'Too many verification codes requested for this number. Please try again shortly.',
    );
    await this.assertWithinRateLimit(
      `otp:rl:phone:day:${phoneE164}`,
      MAX_PER_PHONE_DAY,
      DAY_WINDOW_MS,
      'Daily verification code limit reached for this number. Please try again tomorrow.',
    );
    if (input.ip && input.ip !== 'unknown') {
      await this.assertWithinRateLimit(
        `otp:rl:ip:${input.ip}`,
        MAX_PER_IP_WINDOW,
        RATE_WINDOW_MS,
        'Too many verification requests from this connection. Please wait a few minutes.',
      );
    }
    if (input.deviceId) {
      await this.assertWithinRateLimit(
        `otp:rl:device:${input.deviceId}`,
        MAX_PER_DEVICE_WINDOW,
        RATE_WINDOW_MS,
        'Too many verification requests from this device. Please wait a few minutes.',
      );
    }

    // 3. Generate 6-digit code and hash at rest (never log the code)
    const code = String(randomInt(100_000, 1_000_000));
    const codeHash = await bcrypt.hash(code, 10);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);

    await this.prisma.otpChallenge.create({
      data: {
        phone_e164: phoneE164,
        code_hash: codeHash,
        purpose: input.purpose,
        attempts: 0,
        expires_at: expiresAt,
        ip: input.ip?.slice(0, 64) ?? null,
        device_id: input.deviceId?.slice(0, 128) ?? null,
      },
    });

    const smsResult = await this.smsGateway.send({
      toE164: phoneE164,
      body: formatWebOtpMessage(code, this.webOtpDomain),
      correlationId: cid,
    });

    const cooldownSec = this.cooldownSeconds;
    const cooldownUntilTs = Date.now() + cooldownSec * 1000;
    await Promise.all([
      this.cache.set(cooldownKey, cooldownUntilTs, cooldownSec * 1000),
      this.cache.set(phoneCooldownKey, cooldownUntilTs, cooldownSec * 1000),
    ]);

    this.logger.log(
      `[cid=${cid}] OTP issued purpose=${input.purpose} phone=${masked} sent=${smsResult.sent}`,
    );

    return {
      sent: smsResult.sent,
      maskedPhone: masked,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      resendCooldownSeconds: cooldownSec,
    };
  }

  async verifyOtp(input: VerifyOtpInput): Promise<{
    verified: true;
    phoneE164: string;
    challengeId: string;
  }> {
    const parsed = normalizeGhPhone(input.phone);
    if (!parsed.ok) {
      throw new BadRequestException({
        code: parsed.error.code,
        message: parsed.error.message,
      });
    }

    const phoneE164 = parsed.e164;
    const cleanedCode = (input.code || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanedCode)) {
      throw new BadRequestException({
        code: 'OTP_INVALID_FORMAT',
        message: 'Enter the 6-digit code sent by SMS.',
      });
    }

    const challenge = await this.prisma.otpChallenge.findFirst({
      where: {
        phone_e164: phoneE164,
        purpose: input.purpose,
      },
      orderBy: { created_at: 'desc' },
    });

    if (!challenge) {
      throw new BadRequestException({
        code: 'OTP_NOT_FOUND',
        message: 'No active verification code was found. Request a new code.',
      });
    }

    if (challenge.consumed_at) {
      throw new BadRequestException({
        code: 'OTP_ALREADY_USED',
        message:
          'This verification code has already been used. Request a new code.',
      });
    }

    if (challenge.expires_at.getTime() <= Date.now()) {
      throw new BadRequestException({
        code: 'OTP_EXPIRED',
        message: 'This verification code has expired. Request a new code.',
      });
    }

    if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          code: 'OTP_LOCKED_OUT',
          message:
            'Too many incorrect attempts for this code. Please request a new verification code.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const matches = await bcrypt.compare(cleanedCode, challenge.code_hash);
    if (!matches) {
      const updated = await this.prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { attempts: { increment: 1 } },
        select: { attempts: true },
      });
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - updated.attempts);
      throw new BadRequestException({
        code: remaining === 0 ? 'OTP_LOCKED_OUT' : 'OTP_INVALID_CODE',
        message:
          remaining === 0
            ? 'Too many incorrect attempts. Please request a new verification code.'
            : `Incorrect code. You have ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} left.`,
        attemptsRemaining: remaining,
      });
    }

    // Atomic single-use consumption prevents concurrent replay of the same OTP
    const consumed = await this.prisma.otpChallenge.updateMany({
      where: { id: challenge.id, consumed_at: null },
      data: { consumed_at: new Date() },
    });

    if (consumed.count === 0) {
      throw new BadRequestException({
        code: 'OTP_ALREADY_USED',
        message:
          'This verification code has already been used. Request a new code.',
      });
    }

    this.logger.log(
      `[cid=${input.correlationId || challenge.id}] OTP verified purpose=${input.purpose} phone=${maskGhPhone(phoneE164)}`,
    );

    return {
      verified: true,
      phoneE164,
      challengeId: challenge.id,
    };
  }

  private async assertWithinRateLimit(
    key: string,
    max: number,
    ttlMs: number,
    message: string,
  ): Promise<void> {
    const current = (await this.cache.get<number>(key)) ?? 0;
    if (current >= max) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          code: 'OTP_RATE_LIMITED',
          message,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    await this.cache.set(key, current + 1, ttlMs);
  }
}
