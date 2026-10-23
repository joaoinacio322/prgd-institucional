/** Integração real Keycloak/PostgreSQL. Somente com o piloto descartável preparado. Sem screenshots/segredos nos logs. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.ts';
import { readConfig } from '../apps/api/src/config.ts';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PRGD_BROWSER_PACKAGE || 'playwright');
const env = parseEnv(await readFile('.local/identity-pilot/prgd.env', 'utf8'));
assert.equal(new URL(env.DATABASE_URL!).pathname, '/prgd_identity_pilot');
const db = new Pool({connectionString:env.DATABASE_URL});
const app = await buildApp(readConfig({...env, NODE_ENV:'test'}), db);
await app.listen({host:'127.0.0.1', port:3001});
const browser = await chromium.launch({headless:true});
const context = await browser.newContext();
const page = await context.newPage();
const accounts = await readFile('.local/identity-pilot/contas-iniciais.txt','utf8');
const password = accounts.match(/Usuário: administrador \| Senha temporária: (.+)/)![1];
const base = 'http://127.0.0.1:3001';
function totp(secret:string, offset=0) {
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = secret.toUpperCase().replace(/[^A-Z2-7]/g,'').split('').map(x=>alphabet.indexOf(x).toString(2).padStart(5,'0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g)||[]).map(x=>parseInt(x,2)));
  const counter=Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)+offset));
  const digest=createHmac('sha1',key).update(counter).digest(); const i=digest[19]&15;
  return String((digest.readUInt32BE(i)&0x7fffffff)%1000000).padStart(6,'0');
}
async function credentials(pass:string) {
  await page.locator('#username').fill('administrador');
  await page.locator('#password').fill(pass);
  await page.locator('#kc-login').click();
}
async function session() { return (await context.request.get(base+'/api/session')).json(); }
let phase = 'entrada inicial';
try {
  await page.goto(base+'/auth/login');
  await credentials(password);
  phase = 'troca da senha temporária';
  const newPassword = password + 'A7!';
  await page.locator('#password-new').fill(newPassword);
  await page.locator('#password-confirm').fill(newPassword);
  await page.locator('input[type=submit]').click();
  phase = 'cadastro TOTP';
  await page.locator('#mode-manual').click();
  await page.locator('#kc-totp-secret-key').waitFor({state:'attached'});
  const secret = (await page.locator('#kc-totp-secret-key').textContent())!;
  await page.locator('#totp').fill(totp(secret));
  const label=page.locator('#userLabel'); if(await label.count()) await label.fill('CI fictício');
  await page.locator('input[type=submit]').click();
  await page.waitForURL(url=>url.origin===base);
  // Algumas versões só registram a execução OTP no login seguinte ao cadastro.
  if (!(await session()).authenticated) {
    phase = 'novo login após cadastro TOTP';
    await page.goto(base+'/auth/login'); await credentials(newPassword);
    await page.locator('#otp').fill(totp(secret,1));
    await page.locator('#kc-login').click();
    await page.waitForURL(url=>url.origin===base);
  }
  phase = 'validação da sessão no PRGD';
  assert.equal((await session()).authenticated,true, 'Senha e OTP precisam criar sessão real');
  assert.equal((await session()).mfaVerified,true);
  assert.equal((await session()).developmentUsers.length,0);
  console.log('OK: senha, cadastro TOTP e callback OIDC com MFA verificado.');
  phase = 'reconfirmação e código expirado';
  await page.goto(base+'/auth/login?reauth=1');
  await credentials(newPassword);
  await page.locator('#otp').fill(totp(secret,-10));
  await page.locator('#kc-login').click();
  await page.locator('#otp').waitFor();
  assert.equal(new URL(page.url()).port,'8080','Código expirado não pode retornar ao PRGD');
  console.log('OK: código expirado recusado; reconfirmação exige novamente senha e OTP.');
} catch {
  // Erros de automação podem conter valores de fill(); nunca publicar o erro bruto.
  console.error('Falha no teste de identidade, etapa: ' + phase + '. Caminho: ' + new URL(page.url()).pathname);
  process.exitCode=1;
} finally { await browser.close(); await app.close(); await db.end(); }
