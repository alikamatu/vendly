import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module';
import { SmsClient } from '../auth/arkesel.client';
import { ArkeselSmsAdapter } from './arkesel-sms.adapter';
import { HubtelSmsAdapter } from './hubtel-sms.adapter';
import {
  SMS_FALLBACK_ADAPTER,
  SMS_PRIMARY_ADAPTER,
  SmsGatewayService,
} from './sms-gateway.service';
import { OtpService } from './otp.service';

@Global()
@Module({
  imports: [ConfigModule, PrismaModule],
  providers: [
    SmsClient,
    ArkeselSmsAdapter,
    HubtelSmsAdapter,
    {
      provide: SMS_PRIMARY_ADAPTER,
      useExisting: ArkeselSmsAdapter,
    },
    {
      provide: SMS_FALLBACK_ADAPTER,
      useExisting: HubtelSmsAdapter,
    },
    SmsGatewayService,
    OtpService,
  ],
  exports: [SmsGatewayService, SmsClient, OtpService],
})
export class SmsModule {}
