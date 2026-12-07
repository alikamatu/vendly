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
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import { GuestCheckoutEnabledGuard } from '../common/feature-flags/guest-checkout-enabled.guard';
import { GuestOrdersService } from './guest-orders.service';
import {
  GuestConfirmDeliveryDto,
  GuestOpenDisputeDto,
} from './dto/guest-order.dto';

@Controller('guest/orders')
@UseGuards(GuestCheckoutEnabledGuard)
export class GuestOrdersController {
  constructor(private readonly guestOrders: GuestOrdersService) {}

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

  @Get(':id')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async getStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('x-guest-token') guestToken?: string,
    @Query('token') queryToken?: string,
  ) {
    return this.guestOrders.getGuestOrderStatus(id, guestToken || queryToken);
  }

  @Post(':id/otp')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  async requestEscrowOtp(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
    @Headers('x-guest-token') guestToken?: string,
    @Headers('x-device-id') deviceId?: string,
    @Query('token') queryToken?: string,
  ) {
    return this.guestOrders.requestEscrowActionOtp(
      id,
      guestToken || queryToken,
      { ip: this.extractIp(req), deviceId },
    );
  }

  @Post(':id/confirm-delivery')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async confirmDelivery(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: GuestConfirmDeliveryDto,
    @Headers('x-guest-token') guestToken?: string,
    @Query('token') queryToken?: string,
  ) {
    return this.guestOrders.confirmDelivery(id, guestToken || queryToken, dto);
  }

  @Post(':id/dispute')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async openDispute(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: GuestOpenDisputeDto,
    @Headers('x-guest-token') guestToken?: string,
    @Query('token') queryToken?: string,
  ) {
    return this.guestOrders.openDispute(id, guestToken || queryToken, dto);
  }
}
