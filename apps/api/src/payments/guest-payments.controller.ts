import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { GuestCheckoutEnabledGuard } from '../common/feature-flags/guest-checkout-enabled.guard';
import { GuestPaymentsService } from './guest-payments.service';
import { SubmitPaymentOtpDto } from './dto/submit-payment-otp.dto';

@Controller('payments')
@UseGuards(GuestCheckoutEnabledGuard)
export class GuestPaymentsController {
  constructor(private readonly guestPayments: GuestPaymentsService) {}

  @Get(':id')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async getStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('x-payment-token') paymentToken?: string,
    @Headers('x-guest-token') guestToken?: string,
    @Query('token') queryToken?: string,
  ) {
    return this.guestPayments.getPaymentStatus(
      id,
      paymentToken || guestToken || queryToken,
    );
  }

  @Post(':id/otp')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async submitOtp(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SubmitPaymentOtpDto,
    @Headers('x-payment-token') paymentToken?: string,
    @Headers('x-guest-token') guestToken?: string,
    @Query('token') queryToken?: string,
  ) {
    return this.guestPayments.submitPaymentOtp(
      id,
      dto.otp,
      paymentToken || guestToken || queryToken,
    );
  }
}
