import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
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
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.guestCheckout.checkout(dto, idempotencyKey);
  }
}
