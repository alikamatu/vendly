import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Cache } from 'cache-manager';
import { OAuthService } from './oauth.service';
import {
  AUTH_COOKIE_NAME,
  extractAuthCookie,
  getAuthCookieOptions,
  parseCookieHeader,
  sanitizeRedirectPath,
} from './auth-security.util';

function makeFakeGoogleIdToken(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256' })).toString(
    'base64url',
  );
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('OAuth security & auth cookie utilities', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  describe('sanitizeRedirectPath', () => {
    it('allows clean internal relative paths with query and hash', () => {
      expect(sanitizeRedirectPath('/dashboard')).toBe('/dashboard');
      expect(sanitizeRedirectPath('/orders/123?tab=items#top')).toBe(
        '/orders/123?tab=items#top',
      );
      expect(sanitizeRedirectPath('/')).toBe('/');
    });

    it('rejects external URLs, protocol-relative URLs, backslashes, and javascript: schemes', () => {
      expect(sanitizeRedirectPath('https://evil.com/steal')).toBe('/');
      expect(sanitizeRedirectPath('http://evil.com')).toBe('/');
      expect(sanitizeRedirectPath('//evil.com/path')).toBe('/');
      expect(sanitizeRedirectPath('/\\evil.com')).toBe('/');
      expect(sanitizeRedirectPath('javascript:alert(localStorage)')).toBe('/');
      expect(
        sanitizeRedirectPath('data:text/html,<script>alert(1)</script>'),
      ).toBe('/');
      expect(sanitizeRedirectPath('/foo\r\nSet-Cookie: a=1')).toBe('/');
      expect(sanitizeRedirectPath('')).toBe('/');
      expect(sanitizeRedirectPath(null)).toBe('/');
    });
  });

  describe('cookie parsing & domain resolution', () => {
    it('parses RFC-6265 Cookie headers and extracts verndly_session', () => {
      const parsed = parseCookieHeader(
        `foo=bar; ${AUTH_COOKIE_NAME}=jwt.token.val; other=1`,
      );
      expect(parsed.foo).toBe('bar');
      expect(
        extractAuthCookie({
          headers: { cookie: `a=1; ${AUTH_COOKIE_NAME}=abc.def.ghi` },
        }),
      ).toBe('abc.def.ghi');
    });

    it('sets Domain=.verndly.com and Secure on api.verndly.com, and host-only on localhost', () => {
      const prodCfg = new ConfigService({
        NODE_ENV: 'production',
        FRONTEND_URL: 'https://verndly.com',
      });
      const prodOpts = getAuthCookieOptions(
        { headers: { host: 'api.verndly.com' }, secure: true } as any,
        prodCfg,
      );
      expect(prodOpts).toMatchObject({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        domain: '.verndly.com',
      });

      const localCfg = new ConfigService({
        NODE_ENV: 'development',
        FRONTEND_URL: 'http://localhost:3000',
      });
      const localOpts = getAuthCookieOptions(
        { headers: { host: 'localhost:1000' }, secure: false } as any,
        localCfg,
      );
      expect(localOpts.httpOnly).toBe(true);
      expect(localOpts.secure).toBe(false);
      expect(localOpts.domain).toBeUndefined();
    });
  });

  describe('OAuthService', () => {
    function createHarness() {
      const cacheStore = new Map<string, unknown>();
      const cache = {
        get: jest.fn(async (k: string) => cacheStore.get(k)),
        set: jest.fn(async (k: string, v: unknown) => {
          cacheStore.set(k, v);
        }),
        del: jest.fn(async (k: string) => {
          cacheStore.delete(k);
        }),
      } as unknown as Cache;

      const config = new ConfigService({
        GOOGLE_CLIENT_ID: 'google-client-123',
        GOOGLE_CLIENT_SECRET: 'google-secret-456',
        FRONTEND_URL: 'https://verndly.com',
        ADMIN_URL: 'https://admin.verndly.com',
      });

      const jwt = new JwtService({ secret: 'test-jwt-secret' });

      const prisma = {
        user: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'user-1',
            full_name: 'Kofi Buyer',
            email: 'kofi@example.com',
            role: 'USER',
            is_verified: true,
            is_suspended: false,
            avatar_url: null,
          }),
        },
      };

      const service = new OAuthService(
        prisma as never,
        config,
        jwt,
        { sendWelcomeEmail: jest.fn() } as never,
        {
          createOrUpdateContact: jest.fn(),
          sendEvent: jest.fn(),
        } as never,
        cache,
      );

      return { service, jwt, cacheStore };
    }

    it('sanitizes malicious next params when signing state and rejects missing/mismatched nonce cookies', async () => {
      const { service, jwt } = createHarness();
      const { url, nonce } = service.getAuthorizationUrl({
        next: 'javascript:alert(1)',
      });

      const parsedUrl = new URL(url);
      const state = parsedUrl.searchParams.get('state')!;
      const decoded = jwt.verify<{ next: string; nonceHash: string }>(state);
      expect(decoded.next).toBe('/');
      expect(decoded.nonceHash).toBeTruthy();

      // Missing cookie nonce -> rejected (blocks OAuth Login CSRF)
      await expect(
        service.handleCallback('auth-code', state, null),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      // Wrong cookie nonce -> rejected
      await expect(
        service.handleCallback('auth-code', state, `${nonce}-tampered`),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('validates Google id_token audience and issues a single-use exchange code', async () => {
      const { service } = createHarness();
      const { url, nonce } = service.getAuthorizationUrl({
        next: '/orders?filter=open',
      });
      const state = new URL(url).searchParams.get('state')!;

      // 1. Wrong audience is rejected
      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id_token: makeFakeGoogleIdToken({
            sub: 'google-sub-1',
            aud: 'other-app-client-id',
            iss: 'https://accounts.google.com',
            exp: Math.floor(Date.now() / 1000) + 3600,
            email: 'kofi@example.com',
            email_verified: true,
          }),
        }),
      });

      await expect(
        service.handleCallback('auth-code', state, nonce),
      ).rejects.toThrow('Invalid Google token audience.');

      // 2. Valid token returns a single-use exchange code (not raw JWT)
      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id_token: makeFakeGoogleIdToken({
            sub: 'google-sub-1',
            aud: 'google-client-123',
            iss: 'https://accounts.google.com',
            exp: Math.floor(Date.now() / 1000) + 3600,
            email: 'kofi@example.com',
            email_verified: true,
          }),
        }),
      });

      const res = await service.handleCallback('auth-code', state, nonce);
      expect(res.next).toBe('/orders?filter=open');
      expect(res.exchange_code).toHaveLength(64);
      expect(res.frontend_success_url).toBe(
        'https://verndly.com/auth/callback',
      );

      // First exchange succeeds
      const exchanged = await service.exchangeOAuthCode(res.exchange_code);
      expect(exchanged.access_token).toBeTruthy();
      expect(exchanged.user.email).toBe('kofi@example.com');
      expect(exchanged.next).toBe('/orders?filter=open');

      // Replay of same exchange code is rejected
      await expect(
        service.exchangeOAuthCode(res.exchange_code),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });
});
