export function parseBooleanFlag(raw: string | boolean | number | undefined | null): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw === 1;
  if (typeof raw !== 'string') return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === 'true' || normalized === '1';
}

/**
 * Reads `GUEST_CHECKOUT_ENABLED` (server) / `NEXT_PUBLIC_GUEST_CHECKOUT_ENABLED`
 * (client + server). Strictly defaults to `false` when unset or anything other
 * than `"true"` / `"1"`.
 */
export function isGuestCheckoutEnabled(): boolean {
  const clientFlag = process.env.NEXT_PUBLIC_GUEST_CHECKOUT_ENABLED;
  if (clientFlag !== undefined && clientFlag !== '') {
    return parseBooleanFlag(clientFlag);
  }
  const serverFlag = process.env.GUEST_CHECKOUT_ENABLED;
  return parseBooleanFlag(serverFlag);
}
