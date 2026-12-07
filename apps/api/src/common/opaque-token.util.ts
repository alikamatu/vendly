import * as crypto from 'crypto';

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function verifyOpaqueToken(
  rawToken: string | null | undefined,
  expectedHash: string | null | undefined,
): boolean {
  if (!rawToken || !expectedHash) return false;
  const candidate = hashOpaqueToken(rawToken.trim());
  const a = Buffer.from(candidate, 'hex');
  let b: Buffer;
  try {
    b = Buffer.from(expectedHash, 'hex');
  } catch {
    return false;
  }
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
