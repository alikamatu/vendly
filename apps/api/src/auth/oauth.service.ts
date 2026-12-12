import {
  BadRequestException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { LoopsService } from '../loops/loops.service';
import { sanitizeRedirectPath } from './auth-security.util';

interface GoogleProfile {
  sub: string;
  aud?: string;
  iss?: string;
  exp?: number;
  email: string;
  email_verified: boolean;
  name?: string;
  given_name?: string;
  family_name?: string;
  picture?: string;
}

export type OAuthPortal = 'web' | 'admin';

interface CachedOAuthExchange {
  access_token: string;
  next: string;
  user: {
    id: string;
    full_name: string;
    email: string | null;
    role: string;
    is_verified: boolean;
    avatar_url: string | null;
  };
}

const OAUTH_EXCHANGE_TTL_MS = 60_000; // 60 seconds, single-use
const VALID_GOOGLE_ISSUERS = new Set([
  'https://accounts.google.com',
  'accounts.google.com',
]);

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function safeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

/**
 * Google OAuth 2.0 (Authorization Code flow).
 *
 * Security guarantees:
 *  1. `next` is strictly validated as a single-leading-slash relative path
 *     both when starting OAuth and when handling the callback.
 *  2. `state` JWT embeds `sha256(nonce)` which must match the `HttpOnly`
 *     browser cookie (`verndly_oauth_nonce`) set on `/auth/oauth/google/start`,
 *     blocking OAuth Login CSRF / session fixation.
 *  3. Google's `id_token` claims (`aud`, `iss`, `exp`, `email_verified`) are
 *     validated before linking or creating an account.
 *  4. Callback redirects with a 60-second single-use exchange code (NOT a raw
 *     JWT); `/auth/oauth/exchange` swaps the code and sets an `HttpOnly`
 *     session cookie.
 */
@Injectable()
export class OAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
    private readonly email: EmailService,
    private readonly loopsService: LoopsService,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  private get clientId() {
    return this.config.get<string>('GOOGLE_CLIENT_ID') || '';
  }
  private get clientSecret() {
    return this.config.get<string>('GOOGLE_CLIENT_SECRET') || '';
  }
  private get redirectUri() {
    return (
      this.config.get<string>('GOOGLE_REDIRECT_URI') ||
      `${this.config.get('BACKEND_URL') || 'http://localhost:1000'}/auth/oauth/google/callback`
    );
  }
  private resolveFrontendCallbackUrl(portal: OAuthPortal): string {
    if (portal === 'admin') {
      const adminBase = (
        this.config.get<string>('ADMIN_URL') || 'http://localhost:3002'
      ).replace(/\/+$/, '');
      return `${adminBase}/auth/callback`;
    }
    return (
      this.config.get<string>('OAUTH_FRONTEND_SUCCESS_URL') ||
      `${(this.config.get<string>('FRONTEND_URL') || 'http://localhost:3000').replace(/\/+$/, '')}/auth/callback`
    );
  }

  isConfigured() {
    return Boolean(this.clientId && this.clientSecret);
  }

  /**
   * Builds the Google consent URL and returns the random `nonce` that the
   * controller MUST bind to the caller's browser in an `HttpOnly` cookie.
   */
  getAuthorizationUrl(args: { next?: string; portal?: OAuthPortal } = {}) {
    if (!this.isConfigured()) {
      throw new BadRequestException(
        'Google sign-in isn’t configured on the server yet. Try again later or use your email and password.',
      );
    }
    const safeNext = sanitizeRedirectPath(args.next, '/');
    const portal: OAuthPortal = args.portal === 'admin' ? 'admin' : 'web';
    const nonce = randomBytes(32).toString('hex');
    const nonceHash = sha256Hex(nonce);

    const stateToken = this.jwt.sign(
      {
        kind: 'oauth_state',
        nonceHash,
        next: safeNext,
        portal,
      },
      { expiresIn: '10m' },
    );
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'online',
      include_granted_scopes: 'true',
      prompt: 'select_account',
      state: stateToken,
    });
    return {
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      nonce,
    };
  }

  async handleCallback(
    code: string,
    state: string,
    cookieNonce?: string | null,
  ) {
    if (!code) throw new BadRequestException('Missing code from Google.');
    if (!state) throw new BadRequestException('Missing state from Google.');

    // Validate state JWT and bind it to the browser's HttpOnly nonce cookie
    let nextPath = '/';
    let portal: OAuthPortal = 'web';
    try {
      const payload: any = this.jwt.verify(state);
      if (payload?.kind !== 'oauth_state' || !payload?.nonceHash) {
        throw new Error('bad state payload');
      }
      if (
        !cookieNonce ||
        !safeHexEqual(sha256Hex(cookieNonce), String(payload.nonceHash))
      ) {
        throw new Error('nonce mismatch');
      }
      nextPath = sanitizeRedirectPath(payload.next, '/');
      portal = payload.portal === 'admin' ? 'admin' : 'web';
    } catch {
      throw new UnauthorizedException(
        'Sign-in session expired or did not match this browser. Please try signing in with Google again.',
      );
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: this.clientId,
        client_secret: this.clientSecret,
        redirect_uri: this.redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });
    const tokenJson: any = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenJson?.id_token) {
      throw new UnauthorizedException(
        tokenJson?.error_description ||
          'Couldn’t finish Google sign-in. Please try again.',
      );
    }

    const profile = decodeJwtPayload<GoogleProfile>(tokenJson.id_token);
    if (!profile?.sub || !profile?.email) {
      throw new UnauthorizedException(
        'Google didn’t return an email for that account. Make sure the email is set on your Google profile and try again.',
      );
    }
    if (profile.aud !== this.clientId) {
      throw new UnauthorizedException('Invalid Google token audience.');
    }
    if (!profile.iss || !VALID_GOOGLE_ISSUERS.has(profile.iss)) {
      throw new UnauthorizedException('Invalid Google token issuer.');
    }
    if (typeof profile.exp === 'number' && profile.exp * 1000 <= Date.now()) {
      throw new UnauthorizedException(
        'Google sign-in token expired. Please try again.',
      );
    }
    if (!profile.email_verified) {
      throw new UnauthorizedException(
        'Your Google email isn’t verified yet. Verify it on Google first, then try again.',
      );
    }

    const email = profile.email.trim().toLowerCase();
    // 1. Existing link by provider+id (fast path)
    let user = await this.prisma.user.findFirst({
      where: { oauth_provider: 'google', oauth_provider_id: profile.sub },
    });

    // 2. Find-or-link by verified email
    if (!user) {
      const byEmail = await this.prisma.user.findUnique({ where: { email } });
      if (byEmail) {
        user = await this.prisma.user.update({
          where: { id: byEmail.id },
          data: {
            oauth_provider: 'google',
            oauth_provider_id: profile.sub,
            is_verified: true,
            avatar_url: byEmail.avatar_url || profile.picture || null,
          },
        });
      }
    }

    // 3. Brand-new account.
    if (!user) {
      user = await this.prisma.user.create({
        data: {
          email,
          full_name:
            profile.name ||
            `${profile.given_name || ''} ${profile.family_name || ''}`.trim() ||
            'New user',
          school: '', // gets filled later in onboarding
          oauth_provider: 'google',
          oauth_provider_id: profile.sub,
          avatar_url: profile.picture || null,
          is_verified: true, // Google verified the email
          terms_accepted_at: new Date(),
        } as any,
      });
      // Fire welcome (non-blocking)
      if (user.email) {
        this.email
          .sendWelcomeEmail(user.email, user.full_name)
          .catch((err) =>
            console.error('Failed to send welcome email (google)', err),
          );
      }

      const newUser = user;
      if (newUser.email) {
        const googleEmail = newUser.email;
        this.loopsService
          .createOrUpdateContact({
            email: googleEmail,
            firstName: profile.given_name || profile.name?.split(' ')[0],
            lastName:
              profile.family_name ||
              profile.name?.split(' ').slice(1).join(' '),
            userId: newUser.id,
            userGroup: 'Buyer',
            source: 'Google OAuth',
            subscribed: false,
          })
          .then(() => {
            return this.loopsService.sendEvent(
              googleEmail,
              'signup_completed',
              {
                accountType: 'BUYER',
                authMethod: 'google',
              },
            );
          })
          .catch((err) => {
            console.error('[Loops] Failed to sync Google OAuth contact:', err);
          });
      }
    }

    if (user.is_suspended) {
      throw new UnauthorizedException(
        'This account has been suspended. Contact support if you think this is a mistake.',
      );
    }

    const accessToken = this.jwt.sign({
      sub: user.id.toString(),
      email: user.email,
      role: user.role,
    });

    const userPayload = {
      id: user.id.toString(),
      full_name: user.full_name,
      email: user.email,
      role: user.role,
      is_verified: user.is_verified,
      avatar_url: user.avatar_url,
    };

    // Issue a short-lived single-use exchange code instead of putting the JWT in the URL hash
    const exchangeCode = randomBytes(32).toString('hex');
    const cached: CachedOAuthExchange = {
      access_token: accessToken,
      next: nextPath,
      user: userPayload,
    };
    await this.cache.set(
      `oauth:exchange:${exchangeCode}`,
      cached,
      OAUTH_EXCHANGE_TTL_MS,
    );

    return {
      exchange_code: exchangeCode,
      next: nextPath,
      user: userPayload,
      frontend_success_url: this.resolveFrontendCallbackUrl(portal),
    };
  }

  /**
   * Consumes a 60-second single-use OAuth exchange code and returns the
   * minted session JWT + user profile so the controller can bind it to an
   * HttpOnly cookie.
   */
  async exchangeOAuthCode(rawCode: string): Promise<CachedOAuthExchange> {
    const code = (rawCode || '').trim();
    if (!code || code.length < 32) {
      throw new BadRequestException(
        'Missing or invalid sign-in exchange code.',
      );
    }
    const cacheKey = `oauth:exchange:${code}`;
    const entry = await this.cache.get<CachedOAuthExchange>(cacheKey);
    if (!entry || !entry.access_token) {
      throw new UnauthorizedException(
        'Sign-in session expired. Please sign in with Google again.',
      );
    }
    await this.cache.del(cacheKey);
    return {
      ...entry,
      next: sanitizeRedirectPath(entry.next, '/'),
    };
  }
}

function decodeJwtPayload<T = any>(jwt: string): T | null {
  try {
    const parts = jwt.split('.');
    if (parts.length < 2) return null;
    const json = Buffer.from(
      parts[1].replace(/-/g, '+').replace(/_/g, '/'),
      'base64',
    ).toString('utf8');
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}
