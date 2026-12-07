import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GH_NETWORK_PREFIXES,
  normalizeGhPhone,
  detectNetworkDefault,
  toLocalGhPhone,
  maskGhPhone,
} from '../../../../packages/gh-phone/index.mjs';

test('normalizeGhPhone accepts all valid Ghana formats including spaces and dashes', () => {
  for (const input of [
    '0241234567',
    '241234567',
    '+233241234567',
    '233241234567',
    '024 123-4567',
    '+233 (24) 123 4567',
  ]) {
    const res = normalizeGhPhone(input);
    assert.equal(res.ok, true, `Expected valid for ${input}`);
    assert.equal(res.e164, '+233241234567');
    assert.equal(res.local, '0241234567');
    assert.equal(res.defaultNetwork, 'mtn');
  }
});

test('detectNetworkDefault maps every prefix for MTN, Telecel, AirtelTigo', () => {
  for (const p of GH_NETWORK_PREFIXES.mtn) {
    assert.equal(detectNetworkDefault(`0${p}1234567`), 'mtn');
  }
  for (const p of GH_NETWORK_PREFIXES.vod) {
    assert.equal(detectNetworkDefault(`0${p}1234567`), 'vod');
  }
  for (const p of GH_NETWORK_PREFIXES.atl) {
    assert.equal(detectNetworkDefault(`0${p}1234567`), 'atl');
  }
});

test('normalizeGhPhone rejects invalid inputs with typed error codes', () => {
  assert.equal(normalizeGhPhone('').error.code, 'PHONE_REQUIRED');
  assert.equal(normalizeGhPhone('+447700900123').error.code, 'PHONE_NON_GHANA');
  assert.equal(normalizeGhPhone('02412345').error.code, 'PHONE_INVALID_LENGTH');
  assert.equal(normalizeGhPhone('0191234567').error.code, 'PHONE_INVALID_PREFIX');
  assert.equal(normalizeGhPhone('024123abcd').error.code, 'PHONE_INVALID_FORMAT');
});

test('maskGhPhone masks as 024****123 and toLocalGhPhone returns 10 digits', () => {
  assert.equal(maskGhPhone('+233249876123'), '024****123');
  assert.equal(toLocalGhPhone('+233501234567'), '0501234567');
});
