import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { OrderService } from './order.service';
import { OrderController, OrderCronController } from './order.controller';
import { GuestOrdersService } from './guest-orders.service';
import { GuestOrdersController } from './guest-orders.controller';
import { AdminOrderController } from './admin-order.controller';
import { AdminOrderService } from './admin-order.service';
import { AdminReturnController } from './admin-return.controller';
import { AdminReturnService } from './admin-return.service';
import { PrismaModule } from '../prisma/prisma.module';
import { PaymentsModule } from '../payments/payments.module';
import { EmailModule } from '../email/email.module';
import { NotificationModule } from '../notification/notification.module';
// SmsClient (Arkesel) is declared in AuthModule; we re-provide it here
// instead of pulling AuthModule in to avoid a circular import.
import { SmsClient } from '../auth/arkesel.client';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    PaymentsModule,
    EmailModule,
    NotificationModule,
  ],
  controllers: [
    OrderController,
    GuestOrdersController,
    OrderCronController,
    AdminOrderController,
    AdminReturnController,
  ],
  providers: [
    OrderService,
    GuestOrdersService,
    AdminOrderService,
    AdminReturnService,
    SmsClient,
  ],
  exports: [OrderService, GuestOrdersService],
})
export class OrderModule {}
