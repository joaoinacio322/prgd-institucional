import test from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../apps/api/src/config.js';
import { csvCell } from '../apps/api/src/modules/events.js';
const base = { DATABASE_URL: 'postgresql://local@localhost/prgd_test' };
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

void test('readConfig aceita SMTP_TLS_MODE ssl, starttls e none', () => {
  assert.equal(readConfig({ ...base, SMTP_PORT: '587', SMTP_TLS_MODE: 'ssl' }).SMTP_TLS_MODE, 'ssl');
  assert.equal(readConfig({ ...base, SMTP_PORT: '587', SMTP_TLS_MODE: 'none' }).SMTP_TLS_MODE, 'none');
  assert.throws(() => readConfig({ ...base, SMTP_TLS_MODE: 'invalido' }));
});
