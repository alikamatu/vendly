import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { ConfigModule, ConfigType } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module';
import { PaymentsController } from './payments.controller';
import { GuestPaymentsController } from './guest-payments.controller';
import { GuestCheckoutController } from './guest-checkout.controller';
import { PaystackWebhookController } from './paystack-webhook.controller';
import { PaymentsService } from './payments.service';
import { PaymentsRepository } from './payments.repository';
import { PaymentStateMachineService } from './payment-state-machine.service';
import { PaystackChargeService } from './paystack-charge.service';
import { GuestPaymentsService } from './guest-payments.service';
import { StockHoldsService } from './stock-holds.service';
import { GuestCheckoutService } from './guest-checkout.service';
import { PaymentReconciliationService } from './payment-reconciliation.service';
import { GuestAbuseControlService } from './guest-abuse-control.service';
import paystackConfig from './config/paystack.config';

import { EmailModule } from '../email/email.module';
import { NotificationModule } from '../notification/notification.module';
import { SmsClient } from '../auth/arkesel.client';

@Module({
  imports: [
    ConfigModule.forFeature(paystackConfig),
    PrismaModule,
    EmailModule,
    NotificationModule,
    HttpModule.registerAsync({
      imports: [ConfigModule.forFeature(paystackConfig)],
      inject: [paystackConfig.KEY],
      useFactory: (cfg: ConfigType<typeof paystackConfig>) => ({
        baseURL: cfg.baseUrl,
        headers: {
          Authorization: `Bearer ${cfg.secretKey}`,
          'Content-Type': 'application/json',
        },
      }),
    }),
  ],
  controllers: [
    PaymentsController,
    GuestPaymentsController,
    GuestCheckoutController,
    PaystackWebhookController,
  ],
  providers: [
    PaymentsService,
    PaymentsRepository,
    PaymentStateMachineService,
    PaystackChargeService,
    GuestPaymentsService,
    StockHoldsService,
    GuestCheckoutService,
    PaymentReconciliationService,
    GuestAbuseControlService,
    SmsClient,
  ],
  exports: [
    PaymentsService,
    PaymentStateMachineService,
    PaystackChargeService,
    GuestPaymentsService,
    StockHoldsService,
    GuestCheckoutService,
    PaymentReconciliationService,
    GuestAbuseControlService,
  ],
})
export class PaymentsModule {}
