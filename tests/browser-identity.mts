/** Integração real Keycloak/PostgreSQL. Somente com o piloto descartável preparado. Sem screenshots/segredos nos logs. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.ts';
import { readConfig } from '../apps/api/src/config.ts';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PRGD_BROWSER_PACKAGE || 'playwright');
const env = parseEnv(await readFile('.local/identity-pilot/prgd.env', 'utf8'));
assert.equal(new URL(env.DATABASE_URL!).pathname, '/prgd_identity_pilot');
// Observação limitada a métodos/horário para diagnosticar o contrato do provedor.
// Nenhum token, pessoa ou segredo entra no relatório de testes.
let observed: { methods: string[]; authTimePresent: boolean } | undefined;
const originalFetch = globalThis.fetch;
globalThis.fetch = async (...args: Parameters<typeof fetch>) => {
  const response = await originalFetch(...args);
  const target = String(args[0] instanceof Request ? args[0].url : args[0]);
  if (target.endsWith('/realms/prgd-piloto/protocol/openid-connect/token')) {
    const body = (await response.clone().json()) as { id_token?: string };
    if (body.id_token) {
      const claims = JSON.parse(Buffer.from(body.id_token.split('.')[1], 'base64url').toString());
      observed = {
        methods: Array.isArray(claims.amr)
          ? claims.amr.map((value: unknown) =>
              value === 'pwd' || value === 'otp' ? value : 'outro',
            )
          : [],
        authTimePresent: typeof claims.auth_time === 'number',
      };
    }
  }
  return response;
};
const db = new Pool({ connectionString: env.DATABASE_URL });
const app = await buildApp(readConfig({ ...env, NODE_ENV: 'test' }), db);
await app.register(require('@fastify/static'), { root: resolve('apps/web/dist'), prefix: '/' });
await app.listen({ host: '127.0.0.1', port: 3001 });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();
const accounts = await readFile('.local/identity-pilot/contas-iniciais.txt', 'utf8');
const password = accounts.match(/Usuário: administrador \| Senha temporária: (.+)/)![1];
const base = 'http://127.0.0.1:3001';
function totp(secret: string, offset = 0) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = secret
    .toUpperCase()
    .replace(/[^A-Z2-7]/g, '')
    .split('')
    .map((x) => alphabet.indexOf(x).toString(2).padStart(5, '0'))
    .join('');
  const key = Buffer.from((bits.match(/.{8}/g) || []).map((x) => parseInt(x, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
  const digest = createHmac('sha1', key).update(counter).digest();
  const i = digest[19] & 15;
  return String((digest.readUInt32BE(i) & 0x7fffffff) % 1000000).padStart(6, '0');
}
async function credentials(pass: string) {
  await page.locator('#username').fill('administrador');
  await page.locator('#password').fill(pass);
  await page.locator('#kc-login').click();
}
async function session() {
  return (await context.request.get(base + '/api/session')).json();
}
let phase = 'entrada inicial';
try {
  await page.goto(base);
  await page.getByRole('link', { name: 'Entrar no piloto com Authenticator' }).click();
  await credentials(password + '-incorreta');
  await page.locator('#password').waitFor();
  assert.equal((await session()).authenticated, false);
  await credentials(password);
  const newPassword = password + 'A7!';
  let secret = '',
    lastCode = '',
    lastUsedStep = 0;
  // A ordem das ações obrigatórias é decidida pelo Keycloak, não pela aplicação.
  for (let action = 0; action < 5; action++) {
    await page.waitForFunction(
      (base) =>
        location.origin === base ||
        document.querySelector('#password-new,#mode-manual,#kc-totp-secret-key'),
      base,
    );
    if (new URL(page.url()).origin === base) break;
    if (await page.locator('#password-new').count()) {
      phase = 'troca da senha temporária';
      await page.locator('#password-new').fill(newPassword);
      await page.locator('#password-confirm').fill(newPassword);
      await page.locator('[type=submit]').click();
    } else {
      phase = 'cadastro TOTP';
      if (await page.locator('#mode-manual').count()) await page.locator('#mode-manual').click();
      await page.locator('#kc-totp-secret-key').waitFor({ state: 'attached' });
      secret = (await page.locator('#kc-totp-secret-key').textContent())!;
      lastUsedStep = Math.floor(Date.now() / 30000);
      lastCode = totp(secret);
      await page.locator('#totp').fill(lastCode);
      const label = page.locator('#userLabel');
      if (await label.count()) await label.fill('CI fictício');
      await page.locator('[type=submit]').click();
    }
  }
  assert.ok(secret, 'Cadastro TOTP precisa ser executado');
  await page.waitForURL((url) => url.origin === base);
  // Algumas versões só registram a execução OTP no login seguinte ao cadastro.
  if (!(await session()).authenticated) {
    phase = 'novo login após cadastro TOTP';
    await page.goto(base + '/auth/login');
    await credentials(newPassword);
    lastUsedStep = Math.floor(Date.now() / 30000) + 1;
    lastCode = totp(secret, 1);
    await page.locator('#otp').fill(lastCode);
    await page.locator('#kc-login').click();
    await page.waitForURL((url) => url.origin === base);
  }
  phase = 'validação da sessão no PRGD';
  const verifiedSession = await session();
  console.log(
    'Contrato de identidade: ' +
      JSON.stringify({
        ...observed,
        authenticated: verifiedSession.authenticated,
        mfaVerified: verifiedSession.mfaVerified,
        error: new URL(page.url()).searchParams.get('loginError'),
      }),
  );
  assert.equal(verifiedSession.authenticated, true, 'Senha e OTP precisam criar sessão real');
  assert.equal((await session()).mfaVerified, true);
  assert.equal((await session()).developmentUsers.length, 0);
  console.log('OK: senha, cadastro TOTP e callback OIDC com MFA verificado.');
  phase = 'reconfirmação e código expirado';
  await page.goto(base + '/auth/login?reauth=1');
  await credentials(newPassword);
  await page.locator('#otp').fill(lastCode);
  await page.locator('#kc-login').click();
  await page.locator('#otp').waitFor();
  assert.equal(new URL(page.url()).port, '8080', 'Código usado não pode ser reutilizado');
  // Mantém as tentativas separadas do limiar de falhas rápidas do provedor.
  await new Promise((resolve) => setTimeout(resolve, 1200));
  await page.locator('#otp').fill(totp(secret, -10));
  await page.locator('#kc-login').click();
  await page.locator('#otp').waitFor();
  assert.equal(new URL(page.url()).port, '8080', 'Código expirado não pode retornar ao PRGD');
  console.log('OK: código já usado e código expirado recusados.');
  phase = 'reconfirmação completa com novo código';
  const deadline = Date.now() + 65000;
  while (Math.floor(Date.now() / 30000) <= lastUsedStep && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.ok(Math.floor(Date.now() / 30000) > lastUsedStep, 'Aguardar novo período TOTP');
  await page.locator('#otp').fill(totp(secret));
  await page.locator('#kc-login').click();
  await page.waitForURL((url) => url.origin === base);
  assert.equal((await session()).mfaVerified, true);
  console.log('OK: reconfirmação completa com senha e novo código TOTP.');
} catch {
  // Erros de automação podem conter valores de fill(); nunca publicar o erro bruto.
  console.error(
    'Falha no teste de identidade, etapa: ' + phase + '. Caminho: ' + new URL(page.url()).pathname,
  );
  console.error(
    'Campos presentes: ' +
      JSON.stringify(
        await page.locator('input,button').evaluateAll((elements) =>
          elements.map((element) => ({
            id: element.id,
            tag: element.tagName,
            type: element.getAttribute('type'),
          })),
        ),
      ),
  );
  process.exitCode = 1;
} finally {
  await browser.close();
  await app.close();
  await db.end();
  globalThis.fetch = originalFetch;
}
