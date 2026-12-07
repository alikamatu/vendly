import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { FeatureFlagsService } from './feature-flags.service';
import { GuestCheckoutEnabledGuard } from './guest-checkout-enabled.guard';

@Global()
@Module({
  imports: [ConfigModule],
  providers: [FeatureFlagsService, GuestCheckoutEnabledGuard],
  exports: [FeatureFlagsService, GuestCheckoutEnabledGuard],
})
export class FeatureFlagsModule {}
