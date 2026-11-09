import test from 'node:test';
import assert from 'node:assert/strict';
import { readConfig, authCallbackUrl, afterLoginUrl } from '../apps/api/src/config.js';
import { csvCell } from '../apps/api/src/modules/events.js';
const base = { DATABASE_URL: 'postgresql://local@localhost/prgd_test' };
void test('hostname do template separa retorno do provedor e retorno à interface sem confiar em cabeçalhos', () => {
  const config = readConfig({
    ...base,
    APP_ORIGIN: 'https://web.prgd.test',
    PRGD_API_SITE_MAIN_PUBLIC_HOST: 'api.prgd.test',
  });
  assert.equal(authCallbackUrl(config), 'https://api.prgd.test/auth/callback');
  assert.equal(afterLoginUrl(config), 'https://web.prgd.test/');
  assert.equal(afterLoginUrl(config, '/?loginError=1'), 'https://web.prgd.test/?loginError=1');
  assert.equal(authCallbackUrl(readConfig(base)), 'http://localhost:5173/auth/callback');
  assert.equal(afterLoginUrl(readConfig(base)), '/');
  for (const host of [
    'https://api.prgd.test',
    'api.prgd.test:8080',
    'api.prgd.test/path',
    'user@api.prgd.test',
    'api.prgd.test?x=1',
    'api.prgd.test\n',
    '-api.prgd.test',
  ])
    assert.throws(() =>
      readConfig({
        ...base,
        APP_ORIGIN: 'https://web.prgd.test',
        PRGD_API_SITE_MAIN_PUBLIC_HOST: host,
      }),
    );
  assert.throws(() => readConfig({ ...base, PRGD_API_SITE_MAIN_PUBLIC_HOST: 'api.prgd.test' }));
});
void test('produção recusa autenticação demonstrativa', () => {
  assert.throws(() =>
    readConfig({
      ...base,
      NODE_ENV: 'production',
      AUTH_MODE: 'development',
      APP_ORIGIN: 'https://prgd.example',
    }),
  );
});
void test('modo demonstrativo não pode escutar todas as interfaces', () => {
  assert.throws(() => readConfig({ ...base, AUTH_MODE: 'development', HOST: '0.0.0.0' }));
});
void test('produção exige identidade OIDC e endereço HTTPS', () => {
  assert.throws(() =>
    readConfig({
      ...base,
      NODE_ENV: 'production',
      AUTH_MODE: 'disabled',
      APP_ORIGIN: 'https://prgd.example',
    }),
  );
  assert.throws(() =>
    readConfig({
      ...base,
      NODE_ENV: 'production',
      AUTH_MODE: 'oidc',
      APP_ORIGIN: 'http://prgd.example',
    }),
  );
});
void test('autenticação fechada por padrão e parâmetros OIDC incompletos recusados', () => {
  assert.equal(readConfig(base).AUTH_MODE, 'disabled');
  assert.throws(() => readConfig({ ...base, AUTH_MODE: 'oidc' }));
});
void test('origem não aceita caminho e CSV neutraliza fórmulas', () => {
  assert.throws(() => readConfig({ ...base, APP_ORIGIN: 'http://localhost/path' }));
  assert.equal(csvCell('=1+1'), '"\'=1+1"');
  assert.equal(csvCell('  @formula'), '"\'  @formula"');
  assert.equal(csvCell('Nome "citado"'), '"Nome ""citado"""');
});
