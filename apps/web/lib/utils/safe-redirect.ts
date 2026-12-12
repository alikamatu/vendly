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
 * Accepts only single-leading-slash relative paths (`/orders`, `/dashboard?tab=1`)
 * and rejects external URLs, protocol-relative URLs (`//evil.com`), backslashes,
 * control characters, and `javascript:` / `data:` schemes.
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
