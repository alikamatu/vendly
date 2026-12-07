import {
  GH_NETWORK_PREFIXES as _GH_NETWORK_PREFIXES,
  normalizeGhPhone as _normalizeGhPhone,
  detectNetworkDefault as _detectNetworkDefault,
  toLocalGhPhone as _toLocalGhPhone,
  maskGhPhone as _maskGhPhone,
} from '../../../../packages/gh-phone/index.mjs';

import type {
  GhMobileNetwork,
  GhPhoneError,
  GhPhoneErrorCode,
  NormalizeGhPhoneResult,
} from '../../../../packages/gh-phone';

export type { GhMobileNetwork, GhPhoneError, GhPhoneErrorCode, NormalizeGhPhoneResult };

export const GH_NETWORK_PREFIXES = _GH_NETWORK_PREFIXES as Readonly<
  Record<GhMobileNetwork, readonly string[]>
>;

export function normalizeGhPhone(raw: string | null | undefined): NormalizeGhPhoneResult {
  return _normalizeGhPhone(raw) as NormalizeGhPhoneResult;
}

export function detectNetworkDefault(
  phoneOrE164: string | null | undefined,
): GhMobileNetwork | null {
  return _detectNetworkDefault(phoneOrE164) as GhMobileNetwork | null;
}

export function toLocalGhPhone(phoneOrE164: string | null | undefined): string | null {
  return _toLocalGhPhone(phoneOrE164) as string | null;
}

export function maskGhPhone(phoneOrE164: string | null | undefined): string {
  return _maskGhPhone(phoneOrE164) as string;
}
