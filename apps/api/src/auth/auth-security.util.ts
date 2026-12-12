import type { CookieOptions, Request } from 'express';
import { ConfigService } from '@nestjs/config';

export const AUTH_COOKIE_NAME = 'verndly_session';
export const OAUTH_NONCE_COOKIE_NAME = 'verndly_oauth_nonce';

const AUTH_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const OAUTH_NONCE_MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes
function hasControlOrBackslash(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x5c) {
      return true;
    }
  }
  return false;
}

/**
 * Strictly validates an internal post-login redirect path.
 * Only single-leading-slash relative paths are permitted. Rejects external URLs,
 * protocol-relative URLs (`//evil.com`), backslashes (`/\evil.com`), control
 * characters, and dangerous schemes (`javascript:`, `data:`, `vbscript:`).
 */
export function sanitizeRedirectPath(raw: unknown, fallback = '/'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  if (hasControlOrBackslash(trimmed)) return fallback;

  try {
    const parsed = new URL(trimmed, 'https://verndly.local');
    if (parsed.origin !== 'https://verndly.local') return fallback;
    if (!parsed.pathname.startsWith('/')) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

/**
 * Lightweight RFC-6265 cookie header parser (no external middleware required).
 */
export function parseCookieHeader(
  header: string | undefined,
): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header || typeof header !== 'string') return result;

  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export function extractAuthCookie(req: {
  headers?: { cookie?: string };
}): string | null {
  const cookies = parseCookieHeader(req?.headers?.cookie);
  const val = cookies[AUTH_COOKIE_NAME];
  return typeof val === 'string' && val.length > 0 ? val : null;
}

function isSecureRequest(
  req: Partial<Request> | undefined,
  config: ConfigService,
): boolean {
  if ((config.get<string>('NODE_ENV') || '').toLowerCase() === 'production') {
    return true;
  }
  if (req?.secure) return true;
  const proto = req?.headers?.['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0]?.trim() === 'https') {
    return true;
  }
  return false;
}

function resolveSharedCookieDomain(
  req: Partial<Request> | undefined,
  config: ConfigService,
): string | undefined {
  const explicit = (config.get<string>('AUTH_COOKIE_DOMAIN') || '').trim();
  if (explicit) return explicit;

  const hostHeader = String(
    req?.headers?.['x-forwarded-host'] || req?.headers?.host || '',
  )
    .split(':')[0]
    .trim()
    .toLowerCase();

  if (hostHeader === 'verndly.com' || hostHeader.endsWith('.verndly.com')) {
    return '.verndly.com';
  }

  const frontendUrl = (config.get<string>('FRONTEND_URL') || '').toLowerCase();
  if (
    hostHeader &&
    hostHeader !== 'localhost' &&
    hostHeader !== '127.0.0.1' &&
    frontendUrl.includes('verndly.com')
  ) {
    return '.verndly.com';
  }

  return undefined;
}

export function getAuthCookieOptions(
  req: Partial<Request> | undefined,
  config: ConfigService,
): CookieOptions {
  const secure = isSecureRequest(req, config);
  const domain = resolveSharedCookieDomain(req, config);
  return {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: AUTH_COOKIE_MAX_AGE_MS,
    ...(domain ? { domain } : {}),
  };
}

export function getClearAuthCookieOptions(
  req: Partial<Request> | undefined,
  config: ConfigService,
): CookieOptions {
  const opts = getAuthCookieOptions(req, config);
  return {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    path: opts.path,
    ...(opts.domain ? { domain: opts.domain } : {}),
  };
}

export function getOAuthNonceCookieOptions(
  req: Partial<Request> | undefined,
  config: ConfigService,
): CookieOptions {
  const secure = isSecureRequest(req, config);
  return {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/auth/oauth/google/callback',
    maxAge: OAUTH_NONCE_MAX_AGE_MS,
  };
}

export function getClearOAuthNonceCookieOptions(
  req: Partial<Request> | undefined,
  config: ConfigService,
): CookieOptions {
  const secure = isSecureRequest(req, config);
  return {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/auth/oauth/google/callback',
  };
}
