import test from 'node:test';
import assert from 'node:assert/strict';
import { verifiedMfa } from '../apps/api/src/auth/mfa.js';
import { readConfig } from '../apps/api/src/config.js';
import { pilotRealm } from '../scripts/identity/realm.js';
const now = Date.now(),
  start = new Date(now - 1000),
  auth_time = Math.floor(now / 1000);
void test('MFA exige os dois fatores e autenticação nova', () => {
  assert.equal(
    verifiedMfa({ amr: ['pwd', 'otp'], auth_time }, start, now).getTime(),
    auth_time * 1000,
  );
  for (const amr of [
    undefined,
    ['pwd'],
    ['otp'],
    'pwd otp',
    ['pwd', 'otp', 1],
    Array(21).fill('pwd'),
  ])
    assert.throws(() => verifiedMfa({ amr, auth_time }, start, now), { code: 'MFA_REQUIRED' });
  for (const value of [undefined, '123', 0, Infinity, auth_time - 600, auth_time + 120])
    assert.throws(() => verifiedMfa({ amr: ['pwd', 'otp'], auth_time: value }, start, now), {
      code: 'FRESH_AUTH_REQUIRED',
    });
});
void test('HTTP do piloto é opt-in e restrito a loopback fora de produção', () => {
  const base = {
    DATABASE_URL: 'postgresql://unused@localhost/prgd_test',
    AUTH_MODE: 'oidc',
    OIDC_ISSUER: 'http://127.0.0.1:8080/realms/prgd-piloto',
    OIDC_CLIENT_ID: 'prgd',
    OIDC_CLIENT_SECRET: 'test',
  };
  assert.throws(() => readConfig(base));
  assert.equal(readConfig({ ...base, OIDC_LOCAL_PILOT: 'true' }).OIDC_LOCAL_PILOT, true);
  for (const extra of [
    { NODE_ENV: 'production', APP_ORIGIN: 'https://localhost' },
    { HOST: '0.0.0.0' },
    { APP_ORIGIN: 'http://ati.example' },
    { OIDC_ISSUER: 'http://ati.example/realm' },
  ])
    assert.throws(() => readConfig({ ...base, OIDC_LOCAL_PILOT: 'true', ...extra }));
});
void test('realm exige senha, OTP e mapper baseado em execuções', () => {
  const realm = pilotRealm('secret-test');
  assert.deepEqual(
    realm.authenticationFlows[0].authenticationExecutions.map((x) => x.requirement),
    ['REQUIRED', 'REQUIRED'],
  );
  assert.ok(realm.clients[0].defaultClientScopes.includes('basic'));
  assert.equal(realm.clients[0].directAccessGrantsEnabled, false);
  assert.equal(realm.clients[0].protocolMappers[0].protocolMapper, 'oidc-amr-mapper');
  assert.equal(realm.otpPolicyCodeReusable, false);
});
