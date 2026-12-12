import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { CacheModule } from '@nestjs/cache-manager';
import { redisStore } from 'cache-manager-redis-yet';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { StoreModule } from './store/store.module';
import { ProductModule } from './product/product.module';
import { CloudinaryModule } from './common/cloudinary.module';

import { OrderModule } from './order/order.module';
import { FavoriteModule } from './favorite/favorite.module';
import { PaymentsModule } from './payments/payments.module';
import { OnboardingModule } from './onboarding/onboarding.module';
import { CategoryModule } from './category/category.module';
import { BrandModule } from './brand/brand.module';
import { SettingsModule } from './settings/settings.module';
import { SubscriptionModule } from './subscription/subscription.module';
import { ReviewModule } from './review/review.module';
import { AddressModule } from './address/address.module';
import { ContactModule } from './contact/contact.module';
import { NotificationModule } from './notification/notification.module';
import { AuditModule } from './audit/audit.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { LoopsModule } from './loops/loops.module';
import { EmailModule } from './email/email.module';
import { EventsModule } from './events/events.module';
import { AiModule } from './ai/ai.module';
import { ReportModule } from './report/report.module';
import { PrismaModule } from './prisma/prisma.module';
import { FeatureFlagsModule } from './common/feature-flags/feature-flags.module';
import { SmsModule } from './sms/sms.module';
import { SentryModule } from '@sentry/nestjs/setup';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ApiResponseInterceptor } from './common/interceptors/api-response.interceptor';
import { ProxyAwareThrottlerGuard } from './common/guards/proxy-throttler.guard';

@Module({
  imports: [
    // Sentry must be the first registered module so its interceptors wrap
    // every controller. The actual SDK was already init'd in main.ts.
    SentryModule.forRoot(),
    LoopsModule,
    EmailModule,
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    CacheModule.registerAsync({
      isGlobal: true,
      useFactory: async () => {
        const url = process.env.REDIS_URL;
        // No Redis configured → use the built-in in-memory store. Fine for
        // single-instance deploys; lossy across restarts.
        if (!url) {
          console.warn(
            '[cache] REDIS_URL not set — falling back to in-memory cache',
          );
          return { ttl: 600000 };
        }
        try {
          const store = await redisStore({ url, ttl: 600000 });
          return { store, ttl: 600000 };
        } catch (err) {
          // Don't take the whole API down if Redis is unreachable at boot.

          console.error(
            '[cache] Redis unreachable, falling back to in-memory:',
            (err as Error)?.message,
          );
          return { ttl: 600000 };
        }
      },
    }),
    ThrottlerModule.forRoot({
      // Generous global browsing ceiling (120 req/min/IP); sensitive routes
      // (login, register, OTP, guest checkout, AI) override with tighter @Throttle limits.
      throttlers: [{ name: 'default', ttl: 60_000, limit: 120 }],
    }),
    ScheduleModule.forRoot(),
    AuthModule,
    StoreModule,
    ProductModule,
    CloudinaryModule,
    OrderModule,
    FavoriteModule,
    PaymentsModule,
    OnboardingModule,
    CategoryModule,
    BrandModule,
    SettingsModule,
    SubscriptionModule,
    ReviewModule,
    AddressModule,
    ContactModule,
    NotificationModule,
    PrismaModule,
    FeatureFlagsModule,
    SmsModule,
    AuditModule,
    AnalyticsModule,
    EventsModule,
    AiModule,
    ReportModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ProxyAwareThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ApiResponseInterceptor,
    },
  ],
})
export class AppModule {}
