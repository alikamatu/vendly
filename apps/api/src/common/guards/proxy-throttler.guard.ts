import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Global rate-limit guard that extracts the real client IP behind reverse
 * proxies (Caddy, Linode, Cloudflare) so all shoppers don't collapse into a
 * single 127.0.0.1 throttle bucket.
 */
@Injectable()
export class ProxyAwareThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    if (Array.isArray(req?.ips) && req.ips.length > 0 && req.ips[0]) {
      return String(req.ips[0]);
    }
    const forwarded = req?.headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      const first = forwarded.split(',')[0]?.trim();
      if (first) return first;
    } else if (Array.isArray(forwarded) && forwarded[0]) {
      const first = String(forwarded[0]).split(',')[0]?.trim();
      if (first) return first;
    }
    if (typeof req?.ip === 'string' && req.ip) {
      return req.ip;
    }
    return 'unknown';
  }
}
