import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FeatureFlagsService, parseBooleanFlag } from './feature-flags.service';
import { GuestCheckoutEnabledGuard } from './guest-checkout-enabled.guard';

describe('FeatureFlagsService & GuestCheckoutEnabledGuard', () => {
  const originalEnv = process.env.GUEST_CHECKOUT_ENABLED;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.GUEST_CHECKOUT_ENABLED;
    } else {
      process.env.GUEST_CHECKOUT_ENABLED = originalEnv;
    }
  });

  it('parseBooleanFlag returns false by default and true only for true/1', () => {
    expect(parseBooleanFlag(undefined)).toBe(false);
    expect(parseBooleanFlag(null)).toBe(false);
    expect(parseBooleanFlag('')).toBe(false);
    expect(parseBooleanFlag('false')).toBe(false);
    expect(parseBooleanFlag('0')).toBe(false);
    expect(parseBooleanFlag('yes')).toBe(false);
    expect(parseBooleanFlag('true')).toBe(true);
    expect(parseBooleanFlag('TRUE')).toBe(true);
    expect(parseBooleanFlag('1')).toBe(true);
    expect(parseBooleanFlag(true)).toBe(true);
    expect(parseBooleanFlag(1)).toBe(true);
  });

  it('defaults GUEST_CHECKOUT_ENABLED to false', () => {
    delete process.env.GUEST_CHECKOUT_ENABLED;
    const config = new ConfigService({});
    const service = new FeatureFlagsService(config);
    expect(service.isGuestCheckoutEnabled()).toBe(false);
  });

  it('returns true when GUEST_CHECKOUT_ENABLED is true in ConfigService', () => {
    const config = new ConfigService({ GUEST_CHECKOUT_ENABLED: 'true' });
    const service = new FeatureFlagsService(config);
    expect(service.isGuestCheckoutEnabled()).toBe(true);
  });

  it('GuestCheckoutEnabledGuard blocks with NotFoundException + stable code when flag is off', () => {
    delete process.env.GUEST_CHECKOUT_ENABLED;
    const service = new FeatureFlagsService(new ConfigService({}));
    const guard = new GuestCheckoutEnabledGuard(service);
    const ctx = {} as ExecutionContext;

    try {
      guard.canActivate(ctx);
      fail('Expected guard to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as NotFoundException).getResponse()).toEqual({
        code: 'GUEST_CHECKOUT_DISABLED',
        message: 'Guest checkout is not enabled.',
      });
    }
  });

  it('GuestCheckoutEnabledGuard allows when flag is on', () => {
    const service = new FeatureFlagsService(
      new ConfigService({ GUEST_CHECKOUT_ENABLED: 'true' }),
    );
    const guard = new GuestCheckoutEnabledGuard(service);
    expect(guard.canActivate({} as ExecutionContext)).toBe(true);
  });
});
