import {
  GH_NETWORK_PREFIXES,
  normalizeGhPhone,
  detectNetworkDefault,
  toLocalGhPhone,
  maskGhPhone,
} from './gh-phone';

describe('Shared Ghana phone utility (T1.2)', () => {
  describe('normalizeGhPhone() valid formats', () => {
    it.each([
      ['0241234567', '+233241234567', '0241234567', 'mtn'],
      ['241234567', '+233241234567', '0241234567', 'mtn'],
      ['+233241234567', '+233241234567', '0241234567', 'mtn'],
      ['233241234567', '+233241234567', '0241234567', 'mtn'],
      ['00233241234567', '+233241234567', '0241234567', 'mtn'],
      ['024 123 4567', '+233241234567', '0241234567', 'mtn'],
      ['+233 24-123-4567', '+233241234567', '0241234567', 'mtn'],
      ['(024) 123-4567', '+233241234567', '0241234567', 'mtn'],
      ['  233-50-987-6543  ', '+233509876543', '0509876543', 'vod'],
      ['026.555.1234', '+233265551234', '0265551234', 'atl'],
    ])(
      'normalizes %s -> %s (local %s, default %s)',
      (input, expectedE164, expectedLocal, expectedNet) => {
        const res = normalizeGhPhone(input);
        expect(res.ok).toBe(true);
        if (res.ok) {
          expect(res.e164).toBe(expectedE164);
          expect(res.local).toBe(expectedLocal);
          expect(res.defaultNetwork).toBe(expectedNet);
        }
      },
    );
  });

  describe('detectNetworkDefault() covers every prefix for MTN, Telecel (vod), AirtelTigo (atl)', () => {
    it.each(GH_NETWORK_PREFIXES.mtn)('MTN prefix 0%s -> mtn', (prefix) => {
      expect(detectNetworkDefault(`0${prefix}1234567`)).toBe('mtn');
      expect(detectNetworkDefault(`+233${prefix}1234567`)).toBe('mtn');
    });

    it.each(GH_NETWORK_PREFIXES.vod)('Telecel prefix 0%s -> vod', (prefix) => {
      expect(detectNetworkDefault(`0${prefix}1234567`)).toBe('vod');
      expect(detectNetworkDefault(`+233${prefix}1234567`)).toBe('vod');
    });

    it.each(GH_NETWORK_PREFIXES.atl)(
      'AirtelTigo prefix 0%s -> atl',
      (prefix) => {
        expect(detectNetworkDefault(`0${prefix}1234567`)).toBe('atl');
        expect(detectNetworkDefault(`+233${prefix}1234567`)).toBe('atl');
      },
    );

    it('returns null for valid non-MoMo Ghana prefixes and invalid inputs', () => {
      expect(detectNetworkDefault('0231234567')).toBeNull();
      expect(detectNetworkDefault('not-a-phone')).toBeNull();
      expect(detectNetworkDefault(null)).toBeNull();
    });
  });

  describe('normalizeGhPhone() invalid inputs return typed errors', () => {
    it.each([
      ['', 'PHONE_REQUIRED'],
      ['   ', 'PHONE_REQUIRED'],
      [null, 'PHONE_REQUIRED'],
      [undefined, 'PHONE_REQUIRED'],
      ['+447700900123', 'PHONE_NON_GHANA'],
      ['+12345678901', 'PHONE_NON_GHANA'],
      ['00447700900123', 'PHONE_NON_GHANA'],
      ['+2330241234567', 'PHONE_INVALID_FORMAT'],
      ['2330241234567', 'PHONE_INVALID_FORMAT'],
      ['024abc4567', 'PHONE_INVALID_FORMAT'],
      ['024+1234567', 'PHONE_INVALID_FORMAT'],
      ['0240000000', 'PHONE_INVALID_FORMAT'],
      ['02412345', 'PHONE_INVALID_LENGTH'],
      ['02412345678', 'PHONE_INVALID_LENGTH'],
      ['0101234567', 'PHONE_INVALID_PREFIX'],
      ['0991234567', 'PHONE_INVALID_PREFIX'],
    ] as const)('rejects %p with %s', (input, expectedCode) => {
      const res = normalizeGhPhone(input);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe(expectedCode);
        expect(res.error.message.length).toBeGreaterThan(0);
      }
    });
  });

  describe('toLocalGhPhone() and maskGhPhone()', () => {
    it('formats local phone for Paystack charge payload', () => {
      expect(toLocalGhPhone('+233241234567')).toBe('0241234567');
      expect(toLocalGhPhone('invalid')).toBeNull();
    });

    it('masks phone numbers as 024****123 without exposing full digits', () => {
      expect(maskGhPhone('+233249876123')).toBe('024****123');
      expect(maskGhPhone('024 987 6123')).toBe('024****123');
      expect(maskGhPhone('')).toBe('***');
    });
  });
});
