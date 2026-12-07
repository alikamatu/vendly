import type {
  GhMobileNetwork,
  GhPhoneError,
  GhPhoneErrorCode,
  NormalizeGhPhoneResult,
} from '../../../../packages/gh-phone';

// Load shared Ghana phone runtime from packages/gh-phone without violating TS rootDir.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const shared = require('../../../../packages/gh-phone/index.cjs') as {
  GH_NETWORK_PREFIXES: Readonly<Record<GhMobileNetwork, readonly string[]>>;
  normalizeGhPhone: (raw: string | null | undefined) => NormalizeGhPhoneResult;
  detectNetworkDefault: (
    phoneOrE164: string | null | undefined,
  ) => GhMobileNetwork | null;
  toLocalGhPhone: (phoneOrE164: string | null | undefined) => string | null;
  maskGhPhone: (phoneOrE164: string | null | undefined) => string;
};

export type {
  GhMobileNetwork,
  GhPhoneError,
  GhPhoneErrorCode,
  NormalizeGhPhoneResult,
};

export const GH_NETWORK_PREFIXES = shared.GH_NETWORK_PREFIXES;
export const normalizeGhPhone = shared.normalizeGhPhone;
export const detectNetworkDefault = shared.detectNetworkDefault;
export const toLocalGhPhone = shared.toLocalGhPhone;
export const maskGhPhone = shared.maskGhPhone;
