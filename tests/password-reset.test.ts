import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';

void test('recuperação e redefinição de senha com link seguro, temporário e de uso único', async () => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  const url = process.env.DATABASE_URL ?? 'postgresql://unused@localhost/prgd_test';
  if (!embedded) assert.match(new URL(url).pathname, /_test$/);
  const owner = embedded?.owner ?? new Pool({ connectionString: url });
  await migrate(owner);
  await seedDevelopment(owner);
  await owner.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$",
  );
  await owner.query(await readFile('db/roles.sql', 'utf8'));
  const db = embedded?.runtime ?? new Pool({ connectionString: url, options: '-c role=prgd_app' });
  const origin = 'http://localhost:5173';
  const invites = new Map<string, string>();
  const resets = new Map<string, string>();

  const app = await buildApp(
    readConfig({
      NODE_ENV: 'test',
      AUTH_MODE: 'development',
      APP_ORIGIN: origin,
      DATABASE_URL: url,
      PASSWORD_LOGIN: 'true',
      PASSWORD_PEPPER: 'c'.repeat(64),
      SMTP_HOST: 'unused.example',
      SMTP_FROM: 'prgd@example.test',
    }),
    db,
    async (email, code) => {
      invites.set(email, code);
    },
    {
      sendReset: async (email, resetUrl) => {
        resets.set(email, resetUrl);
      },
    },
  );

  const post = (path: string, payload: object, headers = {}) =>
    app.inject({ method: 'POST', url: path, payload, headers: { origin, ...headers } });

  function cookieFrom(r: { headers: { 'set-cookie'?: string | string[] } }) {
    const value = r.headers['set-cookie'];
    return (Array.isArray(value) ? value[0] : value)!.split(';')[0];
  }

  try {
    // 1. Cria convite e ativa conta padrão
    const devLogin = await post('/auth/development', { personId: ids.staff });
    const staffCookie = cookieFrom(devLogin);
    const staffCsrf = (
      await app.inject({ url: '/api/session', headers: { cookie: staffCookie } })
    ).json().csrfToken as string;

    const email = `reset-${randomUUID()}@example.test`;
    const invited = await post(
      '/api/contas/convites',
      { mode: 'new', name: 'Pessoa Reset Fictícia', email },
      { cookie: staffCookie, 'x-csrf-token': staffCsrf },
    );
    assert.equal(invited.statusCode, 201, invited.body);

    const oldPassword = 'SenhaInicialFicticia#2026';
    const activated = await post('/auth/primeiro-acesso', {
      email,
      code: invites.get(email)!,
      password: oldPassword,
      phone: '(81) 99999-1111',
      affiliation: 'ATI Pernambuco',
    });
    assert.equal(activated.statusCode, 200, activated.body);
    const activeCookie = cookieFrom(activated);

    // 2. E-mail inexistente responde 200 (sem enumeração) e não envia link
    const unknownReset = await post('/auth/esqueci-senha', {
      email: 'inexistente@example.test',
    });
    assert.equal(unknownReset.statusCode, 200);
    assert.equal(resets.has('inexistente@example.test'), false);

    // 3. Solicita recuperação de senha para e-mail válido
    const requested = await post('/auth/esqueci-senha', { email });
    assert.equal(requested.statusCode, 200, requested.body);
    const resetUrl = resets.get(email);
    assert.ok(resetUrl && resetUrl.startsWith(`${origin}/?redefinir-senha=`));
    const token = new URL(resetUrl).searchParams.get('redefinir-senha')!;
    assert.ok(token.length >= 32);

    // Confirma que o token em texto puro NÃO está armazenado no banco
    const tokenRows = (
      await owner.query('SELECT token_hash FROM password_reset_tokens WHERE token_hash=$1', [
        token,
      ])
    ).rows;
    assert.equal(tokenRows.length, 0);

    // 4. Validação do link via GET
    const checkValid = await app.inject({
      url: `/auth/redefinir-senha?token=${encodeURIComponent(token)}`,
    });
    assert.equal(checkValid.statusCode, 200);
    assert.equal(checkValid.json().valid, true);

    // 5. Senha fraca rejeitada
    const weak = await post('/auth/redefinir-senha', { token, password: '123' });
    assert.equal(weak.statusCode, 400);

    // 6. Redefinição com senha forte funciona, invalida sessão anterior e consome token
    const newPassword = 'NovaSenhaSeguraFicticia#2026';
    const completed = await post('/auth/redefinir-senha', { token, password: newPassword });
    assert.equal(completed.statusCode, 200, completed.body);

    // Sessão antiga deve ter sido revogada
    const oldSession = (
      await app.inject({ url: '/api/session', headers: { cookie: activeCookie } })
    ).json();
    assert.equal(oldSession.authenticated, false);

    // Token não pode ser reutilizado (uso único)
    const reuse = await post('/auth/redefinir-senha', {
      token,
      password: 'OutraSenhaFicticia#2026',
    });
    assert.equal(reuse.statusCode, 400);
    assert.equal(reuse.json().code, 'RESET_TOKEN_INVALID');

    const checkUsed = await app.inject({
      url: `/auth/redefinir-senha?token=${encodeURIComponent(token)}`,
    });
    assert.equal(checkUsed.json().valid, false);

    // Senha antiga falha, nova senha autentica
    assert.equal((await post('/auth/senha', { email, password: oldPassword })).statusCode, 401);
    assert.equal((await post('/auth/senha', { email, password: newPassword })).statusCode, 200);

    // 7. Token expirado é recusado
    resets.clear();
    assert.equal((await post('/auth/esqueci-senha', { email })).statusCode, 200);
    const secondToken = new URL(resets.get(email)!).searchParams.get('redefinir-senha')!;
    await owner.query("UPDATE password_reset_tokens SET expires_at=now()-interval '1 minute'");
    const expired = await post('/auth/redefinir-senha', {
      token: secondToken,
      password: 'TerceiraSenhaFicticia#2026',
    });
    assert.equal(expired.statusCode, 400);
    assert.equal(expired.json().code, 'RESET_TOKEN_INVALID');

    // 8. Primeiro acesso com código provisório alfanumérico (PRGD-XXXXXX) gerado por /api/contas/conceder
    const adminLogin = await post('/auth/development', { personId: ids.admin });
    const adminCookie = cookieFrom(adminLogin);
    const adminCsrf = (
      await app.inject({ url: '/api/session', headers: { cookie: adminCookie } })
    ).json().csrfToken as string;

    const profilesRes = await app.inject({
      url: '/api/perfis-acesso',
      headers: { cookie: adminCookie },
    });
    assert.equal(profilesRes.statusCode, 200);
    const profiles = profilesRes.json().profiles as Array<{ id: string; base_role: string | null }>;
    const managerProfile = profiles.find((p) => p.base_role === 'manager') ?? profiles[0];
    assert.ok(managerProfile);

    const v4Email = 'novo.gestor.prgd@example.test';
    const grantV4 = await post(
      '/api/contas/conceder',
      {
        fullName: 'Novo Gestor PRGD',
        email: v4Email,
        phone: '(81) 98888-7777',
        organizationId: ids.aurora,
        authMode: 'padrao',
        profileId: managerProfile.id,
        scope: 'organization',
        modules: {
          eventos: true,
          checkin: false,
          orgaos: true,
          doe: false,
          acessos: false,
          stakeholder: false,
        },
        sendEmail: false,
      },
      { cookie: adminCookie, 'x-csrf-token': adminCsrf },
    );
    assert.equal(grantV4.statusCode, 201, grantV4.body);
    const provisionalCode = grantV4.json().provisionalCode as string;
    assert.match(provisionalCode, /^PRGD-[A-Z0-9]{6}$/);

    const v4Password = 'SenhaGestorPrgd#2026';
    const v4Activated = await post('/auth/primeiro-acesso', {
      email: v4Email,
      code: provisionalCode.toLowerCase(),
      password: v4Password,
      phone: '(81) 98888-7777',
      affiliation: 'Órgão Aurora',
    });
    assert.equal(v4Activated.statusCode, 200, v4Activated.body);

    const v4Login = await post('/auth/senha', { email: v4Email, password: v4Password });
    assert.equal(v4Login.statusCode, 200, v4Login.body);
  } finally {
    await app.close();
    if (embedded) await embedded.close();
    else {
      await db.end();
      await owner.end();
    }
  }
});
