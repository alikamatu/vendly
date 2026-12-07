export type GhMobileNetwork = 'mtn' | 'vod' | 'atl';

export type GhPhoneErrorCode =
  | 'PHONE_REQUIRED'
  | 'PHONE_NON_GHANA'
  | 'PHONE_INVALID_LENGTH'
  | 'PHONE_INVALID_PREFIX'
  | 'PHONE_INVALID_FORMAT';

export interface GhPhoneError {
  code: GhPhoneErrorCode;
  message: string;
}

export type NormalizeGhPhoneResult =
  | {
      ok: true;
      e164: string;
      local: string;
      national: string;
      prefix: string;
      defaultNetwork: GhMobileNetwork | null;
    }
  | {
      ok: false;
      error: GhPhoneError;
    };

export declare const GH_NETWORK_PREFIXES: Readonly<Record<GhMobileNetwork, readonly string[]>>;

export declare function normalizeGhPhone(raw: string | null | undefined): NormalizeGhPhoneResult;
export declare function detectNetworkDefault(
  phoneOrE164: string | null | undefined,
): GhMobileNetwork | null;
export declare function toLocalGhPhone(phoneOrE164: string | null | undefined): string | null;
export declare function maskGhPhone(phoneOrE164: string | null | undefined): string;
