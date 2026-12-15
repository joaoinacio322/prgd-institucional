import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { escapeLdapFilterValue, LDAP_ISSUER } from '../apps/api/src/auth/ldap.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';

void test('escapeLdapFilterValue neutraliza caracteres especiais RFC 4515', () => {
  assert.equal(
    escapeLdapFilterValue('user)(|(uid=*)\\admin\0'),
    'user\\29\\28|\\28uid=\\2a\\29\\5cadmin\\00',
  );
});

void test('readConfig valida parâmetros LDAP com segurança', () => {
  const base = { DATABASE_URL: 'postgresql://local@localhost/prgd_test' };
  assert.throws(() => readConfig({ ...base, LDAP_ENABLED: 'true' }));
  assert.throws(() =>
    readConfig({
      ...base,
      NODE_ENV: 'production',
      AUTH_MODE: 'ldap',
      APP_ORIGIN: 'https://prgd.example',
      LDAP_URL: 'ldap://ldap.interno.example:389',
      LDAP_BASE_DN: 'dc=interno,dc=example',
    }),
  );
  assert.throws(() =>
    readConfig({
      ...base,
      LDAP_ENABLED: 'true',
      LDAP_URL: 'ldaps://ldap.interno.example:636',
      LDAP_BASE_DN: 'dc=interno,dc=example',
      LDAP_BIND_DN: 'cn=svc,dc=interno,dc=example',
    }),
  );
  const valid = readConfig({
    ...base,
    NODE_ENV: 'production',
    AUTH_MODE: 'ldap',
    APP_ORIGIN: 'https://prgd.example',
    LDAP_URL: 'ldaps://ldap.interno.example:636',
    LDAP_BASE_DN: 'dc=interno,dc=example',
  });
  assert.equal(valid.LDAP_ENABLED, true);
  assert.equal(valid.AUTH_MODE, 'ldap');
});

void test('autenticação LDAP simulada, segurança de sessão e indisponibilidade segura', async () => {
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

  // 1. Quando LDAP não está configurado, /auth/ldap retorna 503 sem derrubar a aplicação
  const disabledApp = await buildApp(
    readConfig({
      NODE_ENV: 'test',
      AUTH_MODE: 'development',
      APP_ORIGIN: origin,
      DATABASE_URL: url,
    }),
    db,
  );
  try {
    const sess = (await disabledApp.inject({ url: '/api/session' })).json();
    assert.equal(sess.ldapEnabled, false);
    const unavailable = await disabledApp.inject({
      method: 'POST',
      url: '/auth/ldap',
      headers: { origin },
      payload: { username: 'joao.silva@ati.pe.gov.br', password: 'SenhaFicticia123!' },
    });
    assert.equal(unavailable.statusCode, 503);
    assert.equal(unavailable.json().code, 'LDAP_NOT_CONFIGURED');
  } finally {
    await disabledApp.close();
  }

  // 2. Diretório LDAP simulado em ambiente de teste
  const directory = new Map([
    [
      'servidora.ficticia@ati.pe.gov.br',
      {
        uid: 'ldap-uid-servidora-001',
        email: 'servidora.ficticia@ati.pe.gov.br',
        name: 'Servidora Fictícia LDAP',
        password: 'SenhaLdapFicticia#2026',
      },
    ],
    [
      'predelegado.ficticio@ati.pe.gov.br',
      {
        uid: 'uid-real-diferente-do-email',
        email: 'predelegado.ficticio@ati.pe.gov.br',
        name: 'Pré-delegado Fictício',
        password: 'SenhaLdapFicticia#2026',
      },
    ],
  ]);

  const predelegatedPersonId = '21000000-0000-4000-8000-000000000010';
  await owner.query('INSERT INTO people(id,full_name) VALUES($1,$2)', [predelegatedPersonId, 'Pré-delegado Fictício']);
  await owner.query('INSERT INTO access_accounts(person_id) VALUES($1)', [predelegatedPersonId]);
  await owner.query(
    'INSERT INTO identities(id,person_id,issuer,subject,institutional_email) VALUES($1,$2,$3,$4,$5)',
    ['31000000-0000-4000-8000-000000000010', predelegatedPersonId, LDAP_ISSUER,
      'predelegacao:predelegado.ficticio@ati.pe.gov.br', 'predelegado.ficticio@ati.pe.gov.br'],
  );

  const app = await buildApp(
    readConfig({
      NODE_ENV: 'test',
      AUTH_MODE: 'development',
      APP_ORIGIN: origin,
      DATABASE_URL: url,
      LDAP_ENABLED: 'true',
      LDAP_URL: 'ldaps://ldap.ficticio.test:636',
      LDAP_BASE_DN: 'dc=ficticio,dc=test',
    }),
    db,
    undefined,
    {
      ldapAuth: async (username, password) => {
        const key = username.trim().toLowerCase();
        const entry =
          directory.get(key) ??
          [...directory.values()].find((item) => item.uid === username.trim());
        if (!entry || entry.password !== password) return null;
        return { uid: entry.uid, email: entry.email, name: entry.name };
      },
    },
  );

  try {
    const initialSession = (await app.inject({ url: '/api/session' })).json();
    assert.equal(initialSession.ldapEnabled, true);

    const predelegatedLogin = await app.inject({
      method: 'POST', url: '/auth/ldap', headers: { origin },
      payload: { username: 'predelegado.ficticio@ati.pe.gov.br', password: 'SenhaLdapFicticia#2026' },
    });
    assert.equal(predelegatedLogin.statusCode, 200, predelegatedLogin.body);
    const linked = (await owner.query(
      'SELECT person_id FROM identities WHERE issuer=$1 AND subject=$2',
      [LDAP_ISSUER, 'uid-real-diferente-do-email'],
    )).rows;
    assert.equal(linked[0]?.person_id, predelegatedPersonId);

    // Origem inválida rejeitada
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: '/auth/ldap',
          headers: { origin: 'https://externo.example' },
          payload: { username: 'servidora.ficticia@ati.pe.gov.br', password: 'SenhaLdapFicticia#2026' },
        })
      ).statusCode,
      403,
    );

    // Senha incorreta rejeitada
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: '/auth/ldap',
          headers: { origin },
          payload: { username: 'servidora.ficticia@ati.pe.gov.br', password: 'errada' },
        })
      ).statusCode,
      401,
    );

    // Login válido cria conta padrão (sem vínculos privilegiados) e nunca grava senha LDAP no banco
    const ok = await app.inject({
      method: 'POST',
      url: '/auth/ldap',
      headers: { origin },
      payload: {
        username: 'servidora.ficticia@ati.pe.gov.br',
        password: 'SenhaLdapFicticia#2026',
      },
    });
    assert.equal(ok.statusCode, 200, ok.body);
    const setCookie = ok.headers['set-cookie'];
    const cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie)!.split(';')[0];

    const session = (
      await app.inject({ url: '/api/session', headers: { cookie } })
    ).json();
    assert.equal(session.authenticated, true);
    assert.equal(session.person.name, 'Servidora Fictícia LDAP');
    assert.equal(session.memberships.length, 0);

    assert.equal(session.needsLdapProfile, true);
    const firstAccess = await app.inject({ url: '/api/portal/primeiro-acesso', headers: { cookie } });
    assert.equal(firstAccess.statusCode, 200, firstAccess.body);
    assert.equal(firstAccess.json().email, 'servidora.ficticia@ati.pe.gov.br');
    const profile = {
      phone: '(81) 99999-0000',
      jobTitle: 'Analista de TIC',
      organizationId: ids.aurora,
      sectorId: ids.sectorA,
    };
    const save = (sectorId: string) => app.inject({
      method: 'POST',
      url: '/api/portal/primeiro-acesso',
      headers: { origin, cookie, 'x-csrf-token': session.csrfToken },
      payload: { ...profile, sectorId },
    });
    assert.equal((await save(ids.sectorB)).statusCode, 400);
    const saved = await save(ids.sectorA);
    assert.equal(saved.statusCode, 200, saved.body);
    const completed = (await app.inject({ url: '/api/session', headers: { cookie } })).json();
    assert.equal(completed.needsLdapProfile, false);
    assert.equal(completed.memberships.length, 0);

    // Confirma que a identidade foi gravada com LDAP_ISSUER e sem senha em password_accounts
    const idRow = (
      await owner.query('SELECT * FROM identities WHERE issuer=$1 AND subject=$2', [
        LDAP_ISSUER,
        'ldap-uid-servidora-001',
      ])
    ).rows[0];
    assert.ok(idRow);
    assert.equal(idRow.institutional_email, 'servidora.ficticia@ati.pe.gov.br');
    const pwRows = (
      await owner.query('SELECT * FROM password_accounts WHERE person_id=$1', [idRow.person_id])
    ).rows;
    assert.equal(pwRows.length, 0);

    // Conta bloqueada não consegue entrar via LDAP
    await owner.query(
      "UPDATE access_accounts SET status='blocked', status_changed_by=$2, change_reason='Bloqueio de teste' WHERE person_id=$1",
      [idRow.person_id, ids.admin],
    );
    const blocked = await app.inject({
      method: 'POST',
      url: '/auth/ldap',
      headers: { origin },
      payload: {
        username: 'servidora.ficticia@ati.pe.gov.br',
        password: 'SenhaLdapFicticia#2026',
      },
    });
    assert.equal(blocked.statusCode, 403);
    assert.equal(blocked.json().code, 'ACCOUNT_BLOCKED');
  } finally {
    await app.close();
    if (embedded) await embedded.close();
    else {
      await db.end();
      await owner.end();
    }
  }
});
