import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { maskGhPhone, normalizeGhPhone } from '../common/gh-phone';
import { verifyOpaqueToken } from '../common/opaque-token.util';
import { OtpService } from '../sms/otp.service';
import {
  CheckPhoneDto,
  ClaimGuestAccountDto,
  RequestClaimOtpDto,
  RequestPhoneLoginOtpDto,
  VerifyPhoneLoginOtpDto,
} from './dto/phone-auth.dto';

export interface AuthSessionResponse {
  access_token: string;
  user: {
    id: string;
    full_name: string;
    email: string | null;
    phone_e164: string | null;
    role: string;
    is_verified: boolean;
    has_verification_doc: boolean;
    approval_status: string | null;
    has_password: boolean;
  };
  attachedOrdersCount?: number;
  verifiedBy?: 'payment' | 'otp';
}

@Injectable()
export class PhoneAuthService {
  private readonly logger = new Logger(PhoneAuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly otpService: OtpService,
  ) {}

  async requestClaimOtp(
    dto: RequestClaimOtpDto,
    ctx?: { ip?: string; deviceId?: string },
  ) {
    const payment = await this.loadPaidAuthorizedPayment(
      dto.paymentId,
      dto.paymentToken,
    );

    return this.otpService.requestOtp({
      phone: payment.contact_phone_e164,
      purpose: 'claim',
      ip: ctx?.ip,
      deviceId: ctx?.deviceId,
      correlationId: payment.id,
    });
  }

  /**
   * Claims a passwordless account after successful payment.
   * - If wallet_phone_e164 === contact_phone_e164 and payment is `paid`:
   *   phone is proven by Mobile Money payment (one-tap claim, no SMS OTP needed).
   * - Otherwise: requires a verified `claim` SMS OTP to `contact_phone_e164`.
   * - Orders matching `contact_phone_e164` with `buyer_id IS NULL` are attached
   *   ONLY AFTER phone verification passes.
   */
  async claimGuestAccount(
    dto: ClaimGuestAccountDto,
  ): Promise<AuthSessionResponse> {
    const payment = await this.loadPaidAuthorizedPayment(
      dto.paymentId,
      dto.paymentToken,
    );

    const verifiedByPayment =
      payment.wallet_phone_e164 === payment.contact_phone_e164;

    if (!verifiedByPayment) {
      if (!dto.otpCode) {
        throw new BadRequestException({
          code: 'OTP_REQUIRED_FOR_CLAIM',
          message:
            'Because a different Mobile Money wallet paid for this order, enter the SMS code sent to your contact number to claim your account.',
          otpRequired: true,
        });
      }

      await this.otpService.verifyOtp({
        phone: payment.contact_phone_e164,
        purpose: 'claim',
        code: dto.otpCode,
        correlationId: payment.id,
      });
    }

    const verifiedPhone = payment.contact_phone_e164;
    const desiredEmail = dto.email?.trim().toLowerCase() || null;
    const defaultName =
      dto.fullName?.trim() ||
      payment.orders[0]?.customer_name?.trim() ||
      'Verndly Buyer';

    // Only match an account whose phone is already verified (never take over
    // a legacy email/password account on an unverified phone_e164 match).
    const existingUser = await this.prisma.user.findFirst({
      where: {
        phone_e164: verifiedPhone,
        phone_verified_at: { not: null },
      },
      orderBy: { created_at: 'asc' },
    });

    if (existingUser?.is_suspended) {
      throw new UnauthorizedException({
        code: 'ACCOUNT_SUSPENDED',
        message:
          'This account has been suspended. Contact support if you think this is a mistake.',
      });
    }

    let user = existingUser;

    if (!user) {
      if (desiredEmail) {
        const emailConflict = await this.prisma.user.findUnique({
          where: { email: desiredEmail },
          select: { id: true },
        });
        if (emailConflict) {
          throw new ConflictException({
            code: 'EMAIL_IN_USE',
            message:
              'That email is already linked to another account. Leave email blank or sign in with that account.',
          });
        }
      }

      user = await this.prisma.user.create({
        data: {
          full_name: defaultName,
          email: desiredEmail,
          password_hash: null,
          school: '',
          phone_e164: verifiedPhone,
          phone_verified_at: new Date(),
          is_verified: true,
          terms_accepted_at: new Date(),
        },
      });
    } else {
      const updateData: {
        phone_verified_at?: Date;
        full_name?: string;
        email?: string;
      } = {};
      if (!user.phone_verified_at) {
        updateData.phone_verified_at = new Date();
      }
      if (dto.fullName?.trim() && user.full_name === 'Verndly Buyer') {
        updateData.full_name = dto.fullName.trim();
      }
      if (desiredEmail && !user.email) {
        const emailConflict = await this.prisma.user.findUnique({
          where: { email: desiredEmail },
          select: { id: true },
        });
        if (emailConflict && emailConflict.id !== user.id) {
          throw new ConflictException({
            code: 'EMAIL_IN_USE',
            message:
              'That email is already linked to another account. Leave email blank or use another email.',
          });
        }
        updateData.email = desiredEmail;
      }
      if (Object.keys(updateData).length > 0) {
        user = await this.prisma.user.update({
          where: { id: user.id },
          data: updateData,
        });
      }
    }

    // Attach unclaimed guest orders matching this verified phone ONLY AFTER verification.
    const attached = await this.prisma.order.updateMany({
      where: {
        buyer_id: null,
        contact_phone_e164: verifiedPhone,
      },
      data: {
        buyer_id: user.id,
      },
    });

    this.logger.log(
      `[cid=${payment.id}] Guest account claimed user=${user.id} phone=${maskGhPhone(verifiedPhone)} verifiedBy=${verifiedByPayment ? 'payment' : 'otp'} attachedOrders=${attached.count}`,
    );

    return {
      ...this.buildSessionResponse(user),
      attachedOrdersCount: attached.count,
      verifiedBy: verifiedByPayment ? 'payment' : 'otp',
    };
  }

  /**
   * Returning-phone check for checkout UX.
   * Recycled-number safe: NEVER returns name, email, saved addresses, or orders.
   * Returns only a boolean + neutral prompt inviting optional OTP sign-in.
   */
  async checkReturningPhone(dto: CheckPhoneDto): Promise<{
    returning: boolean;
    maskedPhone: string;
    prompt: string | null;
  }> {
    const parsed = normalizeGhPhone(dto.phone);
    if (!parsed.ok) {
      throw new BadRequestException({
        code: parsed.error.code,
        message: parsed.error.message,
      });
    }

    const existing = await this.prisma.user.findFirst({
      where: {
        phone_e164: parsed.e164,
        phone_verified_at: { not: null },
        is_suspended: false,
      },
      select: { id: true, phone_verified_at: true, is_suspended: true },
    });

    const returning = Boolean(
      existing && existing.phone_verified_at && !existing.is_suspended,
    );

    return {
      returning,
      maskedPhone: maskGhPhone(parsed.e164),
      prompt: returning
        ? 'Welcome back. Get a code to see your saved details'
        : null,
    };
  }

  async requestPhoneLoginOtp(
    dto: RequestPhoneLoginOtpDto,
    ctx?: { ip?: string; deviceId?: string },
  ) {
    return this.otpService.requestOtp({
      phone: dto.phone,
      purpose: 'login',
      ip: ctx?.ip,
      deviceId: ctx?.deviceId,
    });
  }

  async verifyPhoneLoginOtp(
    dto: VerifyPhoneLoginOtpDto,
  ): Promise<AuthSessionResponse> {
    const verified = await this.otpService.verifyOtp({
      phone: dto.phone,
      purpose: 'login',
      code: dto.code,
    });

    const verifiedPhone = verified.phoneE164;
    let user = await this.prisma.user.findFirst({
      where: {
        phone_e164: verifiedPhone,
        phone_verified_at: { not: null },
      },
      orderBy: { created_at: 'asc' },
    });

    if (user?.is_suspended) {
      throw new UnauthorizedException({
        code: 'ACCOUNT_SUSPENDED',
        message:
          'This account has been suspended. Contact support if you think this is a mistake.',
      });
    }

    if (!user) {
      user = await this.prisma.user.create({
        data: {
          full_name: 'Verndly Buyer',
          email: null,
          password_hash: null,
          school: '',
          phone_e164: verifiedPhone,
          phone_verified_at: new Date(),
          is_verified: true,
          terms_accepted_at: new Date(),
        },
      });
    } else if (!user.phone_verified_at) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: { phone_verified_at: new Date(), is_verified: true },
      });
    }

    const attached = await this.prisma.order.updateMany({
      where: {
        buyer_id: null,
        contact_phone_e164: verifiedPhone,
      },
      data: { buyer_id: user.id },
    });

    this.logger.log(
      `[cid=${verified.challengeId}] Phone OTP login succeeded user=${user.id} phone=${maskGhPhone(verifiedPhone)} attachedOrders=${attached.count}`,
    );

    return {
      ...this.buildSessionResponse(user),
      attachedOrdersCount: attached.count,
      verifiedBy: 'otp',
    };
  }

  buildSessionResponse(user: {
    id: string;
    full_name: string;
    email: string | null;
    phone_e164: string | null;
    role: string;
    is_verified: boolean;
    verification_doc?: string | null;
    password_hash?: string | null;
  }): AuthSessionResponse {
    const payload = {
      sub: user.id.toString(),
      email: user.email,
      role: user.role,
    };
    return {
      access_token: this.jwtService.sign(payload),
      user: {
        id: user.id.toString(),
        full_name: user.full_name,
        email: user.email,
        phone_e164: user.phone_e164,
        role: user.role,
        is_verified: user.is_verified,
        has_verification_doc: Boolean(user.verification_doc),
        approval_status: null,
        has_password: Boolean(user.password_hash),
      },
    };
  }

  private async loadPaidAuthorizedPayment(
    paymentId: string,
    paymentToken: string,
  ) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        orders: {
          select: {
            id: true,
            customer_name: true,
            guest_token_hash: true,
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

    const tokenMatchesPayment = verifyOpaqueToken(
      paymentToken,
      payment.payment_token_hash,
    );
    const tokenMatchesOrder = payment.orders.some((o) =>
      verifyOpaqueToken(paymentToken, o.guest_token_hash),
    );
    if (!tokenMatchesPayment && !tokenMatchesOrder) {
      throw new ForbiddenException({
        code: 'INVALID_PAYMENT_TOKEN',
        message: 'You are not authorized to claim this payment.',
      });
    }

    if (payment.state !== 'paid') {
      throw new BadRequestException({
        code: 'PAYMENT_NOT_PAID',
        message: 'Complete your payment before saving your account details.',
      });
    }

    return payment;
  }
}
