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

const origin = 'http://localhost:5173';

function cookieHeader(res: { headers: Record<string, unknown> }) {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  const session = list.find((c) => c.startsWith('prgd_session='));
  return session ? session.split(';')[0] : '';
}

void test('Inscrição pública direta: identificar, catálogo mínimo, cadastro-publico, inscrição e login tradicional', async (t) => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  if (!embedded) assert.match(new URL(process.env.DATABASE_URL!).pathname, /_test$/);
  const owner =
    embedded?.owner ??
    new Pool({
      connectionString: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL,
    });
  await migrate(owner);
  await seedDevelopment(owner);
  await owner.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$",
  );
  await owner.query(await readFile('db/roles.sql', 'utf8'));
  const runtime =
    embedded?.runtime ??
    new Pool({
      connectionString: process.env.DATABASE_URL,
      options: '-c role=prgd_app',
    });
  const app = await buildApp(
    readConfig({
      NODE_ENV: 'test',
      AUTH_MODE: 'development',
      PASSWORD_LOGIN: 'true',
      PASSWORD_PEPPER: 'a'.repeat(64),
      SMTP_HOST: 'localhost',
      SMTP_PORT: '1025',
      SMTP_FROM: 'noreply@prgd.pe.gov.br',
      APP_ORIGIN: origin,
      DATABASE_URL: 'postgresql://unused@localhost/prgd_test',
    }),
    runtime,
  );
  t.after(async () => {
    await app.close();
    if (embedded) await embedded.close();
    else {
      await runtime.end();
      await owner.end();
    }
  });

  // 1. Public minimal catalogs
  const orgRes = await app.inject({ method: 'GET', url: '/api/divulgacao/orgaos' });
  assert.equal(orgRes.statusCode, 200);
  const orgs = orgRes.json().items as { id: string; code: string; name: string }[];
  assert.ok(orgs.length > 0);
  assert.deepEqual(Object.keys(orgs[0]).sort(), ['code', 'id', 'name']);

  const secRes = await app.inject({
    method: 'GET',
    url: `/api/divulgacao/setores?organizationId=${ids.aurora}`,
  });
  assert.equal(secRes.statusCode, 200);
  const sectors = secRes.json().items as { id: string; name: string; organization_id: string }[];
  assert.ok(sectors.length > 0);
  assert.deepEqual(Object.keys(sectors[0]).sort(), ['id', 'name', 'organization_id']);

  // 2. Identifier lookup: unknown email -> signup, username without @ -> ldap, existing LDAP -> ldap
  const unknownId = await app.inject({
    method: 'POST',
    url: '/auth/identificar',
    headers: { origin },
    payload: { identifier: 'visitante.novo@exemplo.pe.gov.br' },
  });
  assert.equal(unknownId.statusCode, 200);
  assert.deepEqual(unknownId.json(), {
    mode: 'signup',
    ldapEnabled: false,
    passwordLogin: true,
  });

  const ldapLoginNoAt = await app.inject({
    method: 'POST',
    url: '/auth/identificar',
    headers: { origin },
    payload: { identifier: 'joao.silva' },
  });
  assert.equal(ldapLoginNoAt.statusCode, 200);
  assert.equal(ldapLoginNoAt.json().mode, 'ldap');

  const ldapPersonId = randomUUID();
  await owner.query("INSERT INTO people(id,full_name) VALUES($1,'Servidora LDAP Teste')", [
    ldapPersonId,
  ]);
  await owner.query('INSERT INTO access_accounts(person_id) VALUES($1)', [ldapPersonId]);
  await owner.query(
    "INSERT INTO identities(id,person_id,issuer,subject,institutional_email) VALUES($1,$2,'urn:prgd:ldap','maria.ldap','maria.ldap@ati.pe.gov.br')",
    [randomUUID(), ldapPersonId],
  );
  const ldapEmailMatch = await app.inject({
    method: 'POST',
    url: '/auth/identificar',
    headers: { origin },
    payload: { identifier: 'Maria.LDAP@ati.pe.gov.br' },
  });
  assert.equal(ldapEmailMatch.statusCode, 200);
  assert.deepEqual(ldapEmailMatch.json(), {
    mode: 'ldap',
    ldapEnabled: false,
    passwordLogin: true,
  });

  // 3. Public quick signup + duplicate rejection
  const signupEmail = 'nova.participante@externo.org.br';
  const signupPass = 'SenhaForte!2026';
  const signupRes = await app.inject({
    method: 'POST',
    url: '/auth/cadastro-publico',
    headers: { origin },
    payload: {
      name: 'Nova Participante Externa',
      email: signupEmail,
      phone: '(81) 99988-7766',
      password: signupPass,
      organizationId: ids.aurora,
      sectorId: sectors[0].id,
      jobTitle: 'Analista de Sistemas',
    },
  });
  assert.equal(signupRes.statusCode, 201);
  const signupBody = signupRes.json() as { ok: boolean; csrfToken: string };
  assert.equal(signupBody.ok, true);
  assert.ok(signupBody.csrfToken);
  const cookie = cookieHeader(signupRes);
  assert.ok(cookie.startsWith('prgd_session='));

  const dupRes = await app.inject({
    method: 'POST',
    url: '/auth/cadastro-publico',
    headers: { origin },
    payload: {
      name: 'Duplicada',
      email: signupEmail,
      phone: '(81) 99988-7766',
      password: signupPass,
      organizationId: ids.aurora,
      sectorId: sectors[0].id,
    },
  });
  assert.equal(dupRes.statusCode, 409);

  // Lookup now returns password mode
  const pwdLookup = await app.inject({
    method: 'POST',
    url: '/auth/identificar',
    headers: { origin },
    payload: { identifier: signupEmail },
  });
  assert.equal(pwdLookup.statusCode, 200);
  assert.equal(pwdLookup.json().mode, 'password');

  // 4. Immediate self-registration on open public event
  const regRes = await app.inject({
    method: 'POST',
    url: `/api/area-eventos/${ids.event}/inscricao`,
    headers: { origin, cookie, 'x-csrf-token': signupBody.csrfToken },
    payload: { requestKey: randomUUID() },
  });
  assert.equal(regRes.statusCode, 200);
  const createdReg = regRes.json() as { id: string; status: string };
  assert.equal(createdReg.status, 'confirmed');

  // 5. Verify registration shows up in Participant Portal (/api/portal/participante)
  const portalRes = await app.inject({
    method: 'GET',
    url: '/api/portal/participante',
    headers: { cookie },
  });
  assert.equal(portalRes.statusCode, 200);
  const portalRegs = portalRes.json().registrations as { id: string; event_id: string }[];
  assert.ok(portalRegs.some((r) => r.id === createdReg.id && r.event_id === ids.event));

  // 6. Logout & traditional login via /auth/senha still works
  const logoutRes = await app.inject({
    method: 'POST',
    url: '/auth/logout',
    headers: { origin, cookie, 'x-csrf-token': signupBody.csrfToken },
  });
  assert.equal(logoutRes.statusCode, 200);

  const pwdLoginRes = await app.inject({
    method: 'POST',
    url: '/auth/senha',
    headers: { origin },
    payload: { email: signupEmail, password: signupPass },
  });
  assert.equal(pwdLoginRes.statusCode, 200);
});
