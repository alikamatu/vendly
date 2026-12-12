import { BadRequestException } from '@nestjs/common';
import {
  SsrfBlockedError,
  assertPublicUrlSyntax,
  isPrivateOrReservedIp,
  resolveAndValidatePublicHost,
  safePublicFetch,
} from './safe-fetch.util';

describe('SSRF safe-fetch utilities', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  describe('isPrivateOrReservedIp', () => {
    it('blocks all private, loopback, link-local, metadata, CGNAT, and reserved IPv4/IPv6 addresses', () => {
      const blocked = [
        '0.0.0.0',
        '0.1.2.3',
        '10.0.0.1',
        '100.64.0.1',
        '100.127.255.254',
        '127.0.0.1',
        '127.255.255.254',
        '169.254.169.254',
        '172.16.0.1',
        '172.31.255.255',
        '192.168.1.1',
        '198.18.0.1',
        '224.0.0.1',
        '255.255.255.255',
        '::',
        '::1',
        'fc00::1',
        'fd12:3456:789a::1',
        'fe80::1',
        'ff02::1',
        '::ffff:127.0.0.1',
        '::ffff:7f00:1',
        '::ffff:169.254.169.254',
        '::ffff:10.0.0.5',
        '64:ff9b::10.0.0.1',
        'not-an-ip',
      ];
      for (const ip of blocked) {
        expect(isPrivateOrReservedIp(ip)).toBe(true);
      }
    });

    it('allows genuine public IPv4 and IPv6 addresses', () => {
      const allowed = [
        '93.184.216.34',
        '1.1.1.1',
        '8.8.8.8',
        '172.15.0.1',
        '172.32.0.1',
        '100.63.255.255',
        '2606:2800:220:1:248:1893:25c8:1946',
        '::ffff:93.184.216.34',
      ];
      for (const ip of allowed) {
        expect(isPrivateOrReservedIp(ip)).toBe(false);
      }
    });
  });

  describe('assertPublicUrlSyntax', () => {
    it('blocks credentials, non-standard ports, decimal/hex loopback, and internal suffixes', () => {
      for (const bad of [
        'https://user:pass@mystore.com',
        'https://mystore.com:6379/keys',
        'http://2130706433/',
        'http://0x7f000001/',
        'http://[::1]/',
        'http://[::ffff:127.0.0.1]/',
        'http://metadata.google.internal/computeMetadata/v1/',
        'http://redis.internal/',
        'http://postgres/',
      ]) {
        expect(() => assertPublicUrlSyntax(bad)).toThrow(BadRequestException);
      }
    });
  });

  describe('resolveAndValidatePublicHost & safePublicFetch', () => {
    it('blocks a domain whose DNS resolves to a private IP before fetch is ever called', async () => {
      const mockFetch = jest.fn();
      global.fetch = mockFetch;

      // Dual-stack response containing one public IP and one private IP -> must still block
      const dnsLookup = jest.fn().mockResolvedValue([
        { address: '93.184.216.34', family: 4 },
        { address: '172.18.0.2', family: 4 },
      ]);

      await expect(
        safePublicFetch('https://sneaky-rebind.example.com/shop', {
          dnsLookup,
        }),
      ).rejects.toBeInstanceOf(SsrfBlockedError);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('re-validates every redirect hop and blocks redirects to metadata or internal DNS targets', async () => {
      const mockFetch = jest
        .fn()
        .mockResolvedValueOnce({
          status: 302,
          headers: new Headers({
            location: 'http://169.254.169.254/latest/meta-data/iam/',
          }),
          body: null,
        })
        .mockResolvedValueOnce({
          status: 301,
          headers: new Headers({
            location: 'https://internal-hop.example.com/secret',
          }),
          body: null,
        });
      global.fetch = mockFetch;

      const dnsLookup = jest.fn(async (host: string) => {
        if (host === 'internal-hop.example.com') {
          return [{ address: '10.0.0.42', family: 4 }];
        }
        return [{ address: '93.184.216.34', family: 4 }];
      });

      // 1. Redirect directly to AWS/Linode metadata IP -> blocked
      await expect(
        safePublicFetch('https://attacker.example.com/start', { dnsLookup }),
      ).rejects.toBeInstanceOf(SsrfBlockedError);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // 2. Redirect to hostname resolving to RFC-1918 10.0.0.42 -> blocked before 2nd hop fetch
      await expect(
        safePublicFetch('https://attacker.example.com/start2', { dnsLookup }),
      ).rejects.toBeInstanceOf(SsrfBlockedError);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('follows valid public redirects manually and strips sensitive headers across origins', async () => {
      const mockFetch = jest
        .fn()
        .mockResolvedValueOnce({
          status: 302,
          headers: new Headers({
            location: 'https://cdn.public-store.example/item.html',
          }),
          body: null,
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'text/html' }),
          text: async () => '<h1>Product</h1>',
        });
      global.fetch = mockFetch;

      const dnsLookup = jest
        .fn()
        .mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);

      const res = await safePublicFetch('https://public-store.example/p/1', {
        dnsLookup,
        headers: {
          Authorization: 'Bearer secret',
          Accept: 'text/html',
        },
      });

      expect(res.status).toBe(200);
      expect(mockFetch).toHaveBeenCalledTimes(2);
      const secondCallInit = mockFetch.mock.calls[1][1] as RequestInit;
      expect(secondCallInit.redirect).toBe('manual');
      expect(
        (secondCallInit.headers as Record<string, string>).Authorization,
      ).toBeUndefined();
    });

    it('fails closed when DNS resolution fails', async () => {
      const dnsLookup = jest.fn().mockRejectedValue(new Error('ENOTFOUND'));
      await expect(
        resolveAndValidatePublicHost(
          new URL('https://nonexistent.invalid'),
          dnsLookup,
        ),
      ).rejects.toBeInstanceOf(SsrfBlockedError);
    });
  });
});
