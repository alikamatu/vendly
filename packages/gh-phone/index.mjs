export const GH_NETWORK_PREFIXES = Object.freeze({
  mtn: Object.freeze(['24', '25', '53', '54', '55', '59']),
  vod: Object.freeze(['20', '50']),
  atl: Object.freeze(['26', '27', '56', '57']),
});

const VALID_GH_MOBILE_PREFIXES = new Set([
  ...GH_NETWORK_PREFIXES.mtn,
  ...GH_NETWORK_PREFIXES.vod,
  ...GH_NETWORK_PREFIXES.atl,
  '23',
  '28',
]);

const PREFIX_TO_NETWORK = new Map();
for (const [network, prefixes] of Object.entries(GH_NETWORK_PREFIXES)) {
  for (const p of prefixes) {
    PREFIX_TO_NETWORK.set(p, network);
  }
}

function fail(code, message) {
  return { ok: false, error: { code, message } };
}

export function normalizeGhPhone(raw) {
  if (raw === null || raw === undefined || typeof raw !== 'string') {
    return fail('PHONE_REQUIRED', 'Enter a Ghana mobile number.');
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return fail('PHONE_REQUIRED', 'Enter a Ghana mobile number.');
  }

  if (/[^0-9+\s\-().]/.test(trimmed)) {
    return fail(
      'PHONE_INVALID_FORMAT',
      'Phone number can only contain digits, spaces, dashes, or +233.',
    );
  }

  const compact = trimmed.replace(/[\s\-().]/g, '');
  if (compact.indexOf('+', 1) !== -1) {
    return fail('PHONE_INVALID_FORMAT', 'Invalid phone number format.');
  }

  let national = '';

  if (compact.startsWith('+')) {
    if (!compact.startsWith('+233')) {
      return fail('PHONE_NON_GHANA', 'Only Ghana (+233) mobile numbers are supported.');
    }
    national = compact.slice(4);
    if (national.startsWith('0')) {
      return fail(
        'PHONE_INVALID_FORMAT',
        'Remove the 0 after +233 (for example, +233 24 123 4567).',
      );
    }
  } else if (compact.startsWith('00233')) {
    national = compact.slice(5);
    if (national.startsWith('0')) {
      return fail(
        'PHONE_INVALID_FORMAT',
        'Remove the 0 after 00233 (for example, +233 24 123 4567).',
      );
    }
  } else if (compact.startsWith('00') && !compact.startsWith('00233')) {
    return fail('PHONE_NON_GHANA', 'Only Ghana (+233) mobile numbers are supported.');
  } else if (compact.startsWith('233')) {
    national = compact.slice(3);
    if (national.startsWith('0')) {
      return fail('PHONE_INVALID_FORMAT', 'Remove the 0 after 233 (for example, 233 24 123 4567).');
    }
  } else if (compact.startsWith('0')) {
    national = compact.slice(1);
  } else if (compact.length === 9) {
    national = compact;
  } else if (compact.length > 10) {
    return fail('PHONE_NON_GHANA', 'Only Ghana (+233) mobile numbers are supported.');
  } else {
    return fail(
      'PHONE_INVALID_LENGTH',
      'Enter a valid 10-digit Ghana mobile number (for example, 024 123 4567).',
    );
  }

  if (!/^\d{9}$/.test(national)) {
    return fail(
      'PHONE_INVALID_LENGTH',
      'Enter a valid 10-digit Ghana mobile number (for example, 024 123 4567).',
    );
  }

  if (/^(\d)\1{6}$/.test(national.slice(2))) {
    return fail('PHONE_INVALID_FORMAT', 'Please enter a real Ghana mobile number.');
  }

  const prefix = national.slice(0, 2);
  if (!VALID_GH_MOBILE_PREFIXES.has(prefix)) {
    return fail('PHONE_INVALID_PREFIX', 'That prefix is not a valid Ghana mobile network prefix.');
  }

  return {
    ok: true,
    e164: `+233${national}`,
    local: `0${national}`,
    national,
    prefix,
    defaultNetwork: PREFIX_TO_NETWORK.get(prefix) ?? null,
  };
}

export function detectNetworkDefault(phoneOrE164) {
  const res = normalizeGhPhone(phoneOrE164);
  if (!res.ok) return null;
  return res.defaultNetwork;
}

export function toLocalGhPhone(phoneOrE164) {
  const res = normalizeGhPhone(phoneOrE164);
  if (!res.ok) return null;
  return res.local;
}

export function maskGhPhone(phoneOrE164) {
  if (!phoneOrE164 || typeof phoneOrE164 !== 'string') return '***';
  const res = normalizeGhPhone(phoneOrE164);
  if (res.ok) {
    return `${res.local.slice(0, 3)}****${res.local.slice(-3)}`;
  }
  const digits = phoneOrE164.replace(/\D/g, '');
  if (digits.length >= 6) {
    return `${digits.slice(0, 3)}****${digits.slice(-3)}`;
  }
  return '***';
}
