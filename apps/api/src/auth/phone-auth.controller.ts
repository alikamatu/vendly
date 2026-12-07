import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import { GuestCheckoutEnabledGuard } from '../common/feature-flags/guest-checkout-enabled.guard';
import { PhoneAuthService } from './phone-auth.service';
import {
  CheckPhoneDto,
  ClaimGuestAccountDto,
  RequestClaimOtpDto,
  RequestPhoneLoginOtpDto,
  VerifyPhoneLoginOtpDto,
} from './dto/phone-auth.dto';

@Controller('auth')
@UseGuards(GuestCheckoutEnabledGuard)
export class PhoneAuthController {
  constructor(private readonly phoneAuth: PhoneAuthService) {}

  private extractIp(req: Request): string {
    const forwarded = req.headers['x-forwarded-for'];
    return (
      (Array.isArray(forwarded) ? forwarded[0] : forwarded)
        ?.split(',')[0]
        ?.trim() ||
      req.ip ||
      'unknown'
    );
  }

  @Post('claim-guest/otp')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  async requestClaimOtp(
    @Body() dto: RequestClaimOtpDto,
    @Req() req: Request,
    @Headers('x-device-id') deviceId?: string,
  ) {
    return this.phoneAuth.requestClaimOtp(dto, {
      ip: this.extractIp(req),
      deviceId,
    });
  }

  @Post('claim-guest')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async claimGuestAccount(@Body() dto: ClaimGuestAccountDto) {
    return this.phoneAuth.claimGuestAccount(dto);
  }

  @Post('phone/check')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async checkReturningPhone(@Body() dto: CheckPhoneDto) {
    return this.phoneAuth.checkReturningPhone(dto);
  }

  @Post('phone/otp')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  async requestPhoneLoginOtp(
    @Body() dto: RequestPhoneLoginOtpDto,
    @Req() req: Request,
    @Headers('x-device-id') deviceId?: string,
  ) {
    return this.phoneAuth.requestPhoneLoginOtp(dto, {
      ip: this.extractIp(req),
      deviceId,
    });
  }

  @Post('phone/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async verifyPhoneLoginOtp(@Body() dto: VerifyPhoneLoginOtpDto) {
    return this.phoneAuth.verifyPhoneLoginOtp(dto);
  }
}
