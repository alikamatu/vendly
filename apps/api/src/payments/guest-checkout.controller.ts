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
import { GuestCheckoutDto } from './dto/guest-checkout.dto';
import { GuestCheckoutService } from './guest-checkout.service';

@Controller('checkout')
@UseGuards(GuestCheckoutEnabledGuard)
export class GuestCheckoutController {
  constructor(private readonly guestCheckout: GuestCheckoutService) {}

  @Post('guest')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  async createGuestCheckout(
    @Body() dto: GuestCheckoutDto,
    @Req() req: Request,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Headers('x-device-id') deviceId?: string,
  ) {
    const forwarded = req.headers['x-forwarded-for'];
    const ip =
      (Array.isArray(forwarded) ? forwarded[0] : forwarded)
        ?.split(',')[0]
        ?.trim() ||
      req.ip ||
      'unknown';
    return this.guestCheckout.checkout(dto, idempotencyKey, { ip, deviceId });
  }
}
