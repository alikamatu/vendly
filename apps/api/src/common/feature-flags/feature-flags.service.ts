import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export function parseBooleanFlag(
  raw: string | boolean | number | undefined | null,
): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw === 1;
  if (typeof raw !== 'string') return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === 'true' || normalized === '1';
}

@Injectable()
export class FeatureFlagsService implements OnModuleInit {
  private readonly logger = new Logger(FeatureFlagsService.name);

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    this.logger.log(
      `Feature flag GUEST_CHECKOUT_ENABLED=${this.isGuestCheckoutEnabled()}`,
    );
  }

  isGuestCheckoutEnabled(): boolean {
    const raw =
      this.config.get<string>('GUEST_CHECKOUT_ENABLED') ??
      process.env.GUEST_CHECKOUT_ENABLED;
    return parseBooleanFlag(raw);
  }
}
