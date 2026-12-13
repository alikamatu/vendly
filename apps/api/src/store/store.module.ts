import { Module } from '@nestjs/common';
import { StoreController } from './store.controller';
import { StoreService } from './store.service';
import { PlacesService } from './places.service';
import { PrismaModule } from '../prisma/prisma.module';
import { PaymentsModule } from '../payments/payments.module';
import { EmailModule } from '../email/email.module';
import { NotificationModule } from '../notification/notification.module';

@Module({
  imports: [PrismaModule, PaymentsModule, EmailModule, NotificationModule],
  controllers: [StoreController],
  providers: [StoreService, PlacesService],
  exports: [StoreService, PlacesService],
})
export class StoreModule {}
