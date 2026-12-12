import { BadRequestException } from '@nestjs/common';
import * as dns from 'dns';
import * as net from 'net';

export class SsrfBlockedError extends BadRequestException {
  constructor(
    message = 'Private, local, or internal network URLs are not allowed.',
  ) {
    super(message);
    this.name = 'SsrfBlockedError';
  }
}

export interface DnsLookupAddress {
  address: string;
  family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<DnsLookupAddress[]>;

export interface SafePublicFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxRedirects?: number;
  dnsLookup?: DnsLookupFn;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_REDIRECTS = 5;
const ALLOWED_PORTS = new Set(['', '80', '443']);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const defaultDnsLookup: DnsLookupFn = (hostname: string) =>
  dns.promises.lookup(hostname, { all: true, verbatim: true });

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return [nums[0], nums[1], nums[2], nums[3]];
}

function isPrivateIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return true;
  const [a, b, c] = octets;

  // 0.0.0.0/8 (this network / reaches localhost on Linux/macOS)
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC 1918 private)
  if (a === 10) return true;
  // 100.64.0.0/10 (RFC 6598 Carrier-Grade NAT / cloud internal / Tailscale)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (link-local & cloud metadata 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC 1918 private / Docker bridge networks)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments)
  if (a === 192 && b === 0 && c === 0) return true;
  // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && c === 2) return true;
  // 192.168.0.0/16 (RFC 1918 private)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && c === 100) return true;
  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && c === 113) return true;
  // 224.0.0.0/4 (multicast) and 240.0.0.0/4 (reserved + 255.255.255.255 broadcast)
  if (a >= 224) return true;

  return false;
}

/**
 * Expands a valid IPv6 address (with optional :: compression and trailing dotted IPv4)
 * into eight 16-bit numeric groups so all prefix checks (including hex-encoded
 * IPv4-mapped addresses like `::ffff:7f00:1`) are exact.
 */
function expandIpv6Groups(rawIp: string): number[] | null {
  let ip = rawIp.toLowerCase();
  // Convert trailing dotted IPv4 (e.g. ::ffff:127.0.0.1) to two hex groups
  const lastColon = ip.lastIndexOf(':');
  if (lastColon !== -1 && ip.slice(lastColon + 1).includes('.')) {
    const octets = parseIpv4Octets(ip.slice(lastColon + 1));
    if (!octets) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    ip = `${ip.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = ip.split('::');
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0]
    ? doubleColonParts[0].split(':').filter(Boolean)
    : [];
  const right =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(':').filter(Boolean)
      : [];

  if (doubleColonParts.length === 1 && left.length !== 8) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 0) return null;

  const full = [...left, ...Array<string>(missing).fill('0'), ...right];
  if (full.length !== 8) return null;

  const groups: number[] = [];
  for (const part of full) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    groups.push(Number.parseInt(part, 16));
  }
  return groups;
}

function isPrivateIpv6(ip: string): boolean {
  const groups = expandIpv6Groups(ip);
  if (!groups) return true;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;

  // :: (unspecified) and ::1 (loopback)
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0 &&
    g6 === 0 &&
    (g7 === 0 || g7 === 1)
  ) {
    return true;
  }

  // ::ffff:0:0/96 (IPv4-mapped IPv6) and ::ffff:0:0:0/96 (IPv4-translated)
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    ((g4 === 0 && g5 === 0xffff) || (g4 === 0xffff && g5 === 0))
  ) {
    const ipv4 = `${g6 >> 8}.${g6 & 0xff}.${g7 >> 8}.${g7 & 0xff}`;
    return isPrivateIpv4(ipv4);
  }

  // 64:ff9b::/96 and 64:ff9b:1::/48 (NAT64 well-known / local-use)
  if (g0 === 0x0064 && g1 === 0xff9b) {
    const ipv4 = `${g6 >> 8}.${g6 & 0xff}.${g7 >> 8}.${g7 & 0xff}`;
    return g2 === 0x0001 || isPrivateIpv4(ipv4);
  }

  // 100::/64 (discard-only)
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return true;

  // 2001:db8::/32 (documentation)
  if (g0 === 0x2001 && g1 === 0x0db8) return true;

  // fc00::/7 (Unique Local Address — private IPv6)
  if ((g0 & 0xfe00) === 0xfc00) return true;

  // fe80::/10 (link-local) and fec0::/10 (deprecated site-local)
  if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0) return true;

  // ff00::/8 (multicast)
  if ((g0 & 0xff00) === 0xff00) return true;

  return false;
}

/**
 * Returns true if an IPv4 or IPv6 address belongs to any loopback, private,
 * link-local, cloud metadata, CGNAT, multicast, or reserved range.
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const cleaned = (rawIp || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .split('%')[0];
  const version = net.isIP(cleaned);
  if (version === 4) return isPrivateIpv4(cleaned);
  if (version === 6) return isPrivateIpv6(cleaned);
  return true;
}

/**
 * Synchronous URL syntax & literal-host check. Rejects non-HTTP(S) schemes,
 * embedded credentials, non-standard ports, private/local domain suffixes,
 * and literal private IPs.
 */
export function assertPublicUrlSyntax(rawInput: string | URL): URL {
  let parsed: URL;
  if (rawInput instanceof URL) {
    parsed = new URL(rawInput.toString());
  } else {
    const trimmed = (rawInput || '').trim();
    if (!trimmed) {
      throw new BadRequestException(
        'Enter a valid public website URL (e.g. https://mystore.com).',
      );
    }
    const withProto = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    try {
      parsed = new URL(withProto);
    } catch {
      throw new BadRequestException(
        'Please enter a valid website URL (e.g. https://mystore.com/products/bag).',
      );
    }
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new BadRequestException(
      'Only http:// and https:// URLs are supported.',
    );
  }

  if (parsed.username || parsed.password) {
    throw new SsrfBlockedError(
      'URLs with embedded credentials are not allowed.',
    );
  }

  if (!ALLOWED_PORTS.has(parsed.port)) {
    throw new SsrfBlockedError('Non-standard network ports are not allowed.');
  }

  const host = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');

  if (!host) {
    throw new SsrfBlockedError();
  }

  // If hostname is already an IP literal (including normalized decimal/hex IPv4 from `new URL`),
  // check all private/reserved IPv4 & IPv6 ranges directly.
  if (net.isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) {
      throw new SsrfBlockedError();
    }
    return parsed;
  }

  if (
    !host.includes('.') ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa') ||
    host.endsWith('.lan') ||
    host.endsWith('.home') ||
    host === 'metadata.google.internal'
  ) {
    throw new SsrfBlockedError();
  }

  return parsed;
}

/**
 * Resolves the hostname via DNS (both A and AAAA records) and fails closed if
 * ANY resolved IP address is private, loopback, link-local, metadata, CGNAT,
 * or otherwise non-public.
 */
export async function resolveAndValidatePublicHost(
  url: URL,
  dnsLookup: DnsLookupFn = defaultDnsLookup,
): Promise<string[]> {
  const host = url.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');

  if (net.isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) {
      throw new SsrfBlockedError();
    }
    return [host];
  }

  let addresses: DnsLookupAddress[];
  try {
    addresses = await dnsLookup(host);
  } catch {
    throw new SsrfBlockedError(
      `Could not verify public DNS address for host "${host}".`,
    );
  }

  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new SsrfBlockedError(
      `No public IP address found for host "${host}".`,
    );
  }

  const resolved: string[] = [];
  for (const entry of addresses) {
    if (!entry?.address || isPrivateOrReservedIp(entry.address)) {
      throw new SsrfBlockedError();
    }
    resolved.push(entry.address);
  }

  return resolved;
}

/**
 * SSRF-hardened fetch wrapper for untrusted / seller-supplied URLs.
 * - Validates URL syntax & rejects non-public ports/schemes/credentials.
 * - Resolves DNS and blocks any private/reserved IPv4 or IPv6 address.
 * - Disables automatic redirects (`redirect: 'manual'`) and re-validates
 *   syntax + DNS on EVERY redirect hop (up to `maxRedirects`).
 */
export async function safePublicFetch(
  rawUrl: string | URL,
  options: SafePublicFetchOptions = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const dnsLookup = options.dnsLookup ?? defaultDnsLookup;

  let currentUrl = assertPublicUrlSyntax(rawUrl);
  const currentHeaders: Record<string, string> = { ...(options.headers || {}) };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      await resolveAndValidatePublicHost(currentUrl, dnsLookup);

      const response = await fetch(currentUrl.toString(), {
        method: options.method || 'GET',
        headers: currentHeaders,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (!REDIRECT_STATUSES.has(response.status)) {
        return response;
      }

      const location = response.headers?.get?.('location');
      if (!location) {
        return response;
      }

      // Release redirect response body so underlying sockets don't hang
      try {
        await response.body?.cancel?.();
      } catch {
        // ignore stream cancel errors
      }

      if (hop === maxRedirects) {
        throw new BadRequestException('Too many redirects while fetching URL.');
      }

      let nextUrl: URL;
      try {
        nextUrl = assertPublicUrlSyntax(new URL(location, currentUrl));
      } catch (err) {
        if (err instanceof BadRequestException) throw err;
        throw new SsrfBlockedError('Redirect target URL is not allowed.');
      }

      // Strip sensitive headers when redirecting across origins
      if (nextUrl.origin !== currentUrl.origin) {
        delete currentHeaders.Authorization;
        delete currentHeaders.authorization;
        delete currentHeaders.Cookie;
        delete currentHeaders.cookie;
      }

      currentUrl = nextUrl;
    }

    throw new BadRequestException('Too many redirects while fetching URL.');
  } finally {
    clearTimeout(timer);
  }
}
