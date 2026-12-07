import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FeatureFlagsService } from './feature-flags.service';

@Injectable()
export class GuestCheckoutEnabledGuard implements CanActivate {
  constructor(private readonly flags: FeatureFlagsService) {}

  canActivate(_context: ExecutionContext): boolean {
    if (!this.flags.isGuestCheckoutEnabled()) {
      throw new NotFoundException({
        code: 'GUEST_CHECKOUT_DISABLED',
        message: 'Guest checkout is not enabled.',
      });
    }
    return true;
  }
}
