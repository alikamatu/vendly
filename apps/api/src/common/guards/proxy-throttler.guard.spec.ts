import { APP_GUARD } from '@nestjs/core';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { AppModule } from '../../app.module';
import { ProxyAwareThrottlerGuard } from './proxy-throttler.guard';

class TestableProxyThrottlerGuard extends ProxyAwareThrottlerGuard {
  public resolveTracker(req: Record<string, any>) {
    return this.getTracker(req);
  }
}

describe('ProxyAwareThrottlerGuard & global APP_GUARD wiring', () => {
  it('registers ProxyAwareThrottlerGuard as a global APP_GUARD in AppModule', () => {
    const providers =
      (Reflect.getMetadata(MODULE_METADATA.PROVIDERS, AppModule) as Array<{
        provide?: unknown;
        useClass?: unknown;
      }>) || [];

    const guardProvider = providers.find(
      (p) =>
        p &&
        typeof p === 'object' &&
        p.provide === APP_GUARD &&
        p.useClass === ProxyAwareThrottlerGuard,
    );

    expect(guardProvider).toBeDefined();
  });

  it('extracts client IP behind reverse proxies in priority order', async () => {
    const guard = new TestableProxyThrottlerGuard(
      {} as never,
      {} as never,
      {} as never,
    );

    await expect(
      guard.resolveTracker({
        ips: ['197.251.1.10', '10.0.0.1'],
        headers: { 'x-forwarded-for': '8.8.8.8' },
        ip: '127.0.0.1',
      }),
    ).resolves.toBe('197.251.1.10');

    await expect(
      guard.resolveTracker({
        headers: { 'x-forwarded-for': '154.160.20.5, 10.0.0.1' },
        ip: '127.0.0.1',
      }),
    ).resolves.toBe('154.160.20.5');

    await expect(
      guard.resolveTracker({ headers: {}, ip: '192.168.1.44' }),
    ).resolves.toBe('192.168.1.44');

    await expect(guard.resolveTracker({})).resolves.toBe('unknown');
  });
});
