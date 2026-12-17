import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';

const origin = 'http://localhost:5173';

void test('Nova Conta e Matriz de Permissões V4: perfis RBAC, edição da matriz e concessão LDAP/Padrão', async (t) => {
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

  async function loginAs(personId: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/development',
      headers: { origin },
      payload: { personId },
    });
    assert.equal(res.statusCode, 200, res.body);
    const cookie = res.cookies.find((c) => c.name === 'prgd_session')!;
    const sess = await app.inject({
      method: 'GET',
      url: '/api/session',
      cookies: { prgd_session: cookie.value },
    });
    return { cookie: cookie.value, csrf: sess.json().csrfToken as string };
  }

  const admin = await loginAs(ids.admin);
  const grgd = await loginAs(ids.staff);

  // 1. Listar perfis semeados pela migração 049
  const listRes = await app.inject({
    method: 'GET',
    url: '/api/perfis-acesso',
    cookies: { prgd_session: admin.cookie },
  });
  assert.equal(listRes.statusCode, 200, listRes.body);
  const listBody = listRes.json();
  assert.equal(listBody.canManage, true);
  assert.equal(listBody.profiles.length, 7);
  const nonAdminDoe = listBody.profiles.filter(
    (p: { baseRole: string; matrix: { doe: boolean[] } }) =>
      p.baseRole !== 'admin' && p.matrix.doe.some(Boolean),
  );
  assert.equal(nonAdminDoe.length, 0, 'Nenhum perfil padrão além do Admin deve ter DOE ativo');
  const gestorProfile = listBody.profiles.find((p: { slug: string }) => p.slug === 'gestor');
  assert.ok(gestorProfile);

  // 2. Criar novo perfil personalizado na matriz
  const createRes = await app.inject({
    method: 'POST',
    url: '/api/perfis-acesso',
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: {
      name: 'Auditor de Relatórios',
      scopeLabel: 'Global (Todos os órgãos)',
      description: 'Consulta relatórios consolidados e exporta evidências institucionais.',
      matrix: {
        eventos: [true, false, false, true],
        checkin: [true, false, false, false],
        orgaos: [true, false, false, false],
        doe: [true, false, false, true],
        acessos: [false, false, false, false],
      },
    },
  });
  assert.equal(createRes.statusCode, 201, createRes.body);
  const customProfile = createRes.json();
  assert.equal(customProfile.name, 'Auditor de Relatórios');

  // 3. Atualizar perfil existente
  const updateRes = await app.inject({
    method: 'PUT',
    url: `/api/perfis-acesso/${customProfile.id}`,
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: {
      name: 'Auditor de Relatórios PE',
      scopeLabel: 'Global (Todos os órgãos)',
      description: 'Consulta e audita relatórios e eventos estaduais.',
      matrix: {
        eventos: [true, false, false, true],
        checkin: [true, false, false, true],
        orgaos: [true, false, false, false],
        doe: [true, false, false, true],
        acessos: [false, false, false, false],
      },
    },
  });
  assert.equal(updateRes.statusCode, 200, updateRes.body);
  assert.equal(updateRes.json().name, 'Auditor de Relatórios PE');
  assert.deepEqual(updateRes.json().matrix.checkin, [true, false, false, true]);

  // 4. Conceder nova conta LDAP + stakeholder
  const grantLdap = await app.inject({
    method: 'POST',
    url: '/api/contas/conceder',
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: {
      authMode: 'ldap',
      fullName: 'Camila Ferreira Santos',
      email: 'camila.ferreira@ati.pe.gov.br',
      organizationId: ids.aurora,
      phone: '(81) 99603-7715',
      profileId: gestorProfile.id,
      scope: 'global',
      modules: {
        eventos: true,
        checkin: true,
        orgaos: false,
        doe: false,
        acessos: false,
        stakeholder: true,
      },
      sendEmail: false,
    },
  });
  assert.equal(grantLdap.statusCode, 201, grantLdap.body);
  const ldapBody = grantLdap.json();
  assert.equal(ldapBody.authMode, 'ldap');
  assert.equal(ldapBody.membershipRole, 'grgd');

  // Confirma stakeholder criado
  const { rows: stkRows } = await owner.query(
    `SELECT id FROM stakeholders WHERE person_id = $1 AND organization_id = $2`,
    [ldapBody.personId, ids.aurora],
  );
  assert.equal(stkRows.length, 1);

  // 5. Conceder nova conta Padrão com código provisório seguro
  const grantPadrao = await app.inject({
    method: 'POST',
    url: '/api/contas/conceder',
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: {
      authMode: 'padrao',
      fullName: 'Lucas Oliveira Barbosa',
      email: 'lucas.barbosa@sefaz.pe.gov.br',
      organizationId: ids.horizonte,
      phone: '(81) 99455-1190',
      profileId: customProfile.id,
      scope: 'organization',
      modules: {
        eventos: true,
        checkin: false,
        orgaos: false,
        doe: false,
        acessos: false,
        stakeholder: false,
      },
      sendEmail: true,
    },
  });
  assert.equal(grantPadrao.statusCode, 201, grantPadrao.body);
  const padraoBody = grantPadrao.json();
  assert.equal(padraoBody.authMode, 'padrao');
  assert.ok(padraoBody.provisionalCode?.startsWith('PRGD-'));

  // 6. RBAC: GRGD não-admin não pode alterar matriz de perfis
  const forbiddenRes = await app.inject({
    method: 'POST',
    url: '/api/perfis-acesso',
    headers: { origin, 'x-csrf-token': grgd.csrf },
    cookies: { prgd_session: grgd.cookie },
    payload: {
      name: 'Perfil Indevido',
      scopeLabel: 'Global (Todos os órgãos)',
      description: 'Tentativa sem permissão administrativa.',
      matrix: {
        eventos: [true, false, false, false],
        checkin: [false, false, false, false],
        orgaos: [false, false, false, false],
        doe: [false, false, false, false],
        acessos: [false, false, false, false],
      },
    },
  });
  assert.equal(forbiddenRes.statusCode, 403);

  // 7. PUT /api/contas/:id/editar-v4: edita nome, e-mail, perfil e stakeholder
  const editAccountRes = await app.inject({
    method: 'PUT',
    url: `/api/contas/${padraoBody.personId}/editar-v4`,
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: {
      fullName: 'Lucas Oliveira Atualizado',
      email: 'lucas.atualizado@sefaz.pe.gov.br',
      profileId: customProfile.id,
      stakeholder: true,
    },
  });
  assert.equal(editAccountRes.statusCode, 200, editAccountRes.body);
  const editAccountBody = editAccountRes.json();
  assert.equal(editAccountBody.fullName, 'Lucas Oliveira Atualizado');
  assert.equal(editAccountBody.email, 'lucas.atualizado@sefaz.pe.gov.br');
  assert.equal(editAccountBody.stakeholder, true);

  const contasAfter = await app.inject({
    method: 'GET',
    url: '/api/contas?q=lucas.atualizado@sefaz.pe.gov.br',
    cookies: { prgd_session: admin.cookie },
  });
  assert.equal(contasAfter.statusCode, 200);
  const editedAcc = contasAfter.json().items.find((a: { person_id: string }) => a.person_id === padraoBody.personId);
  assert.ok(editedAcc);
  assert.equal(editedAcc.full_name, 'Lucas Oliveira Atualizado');
  assert.equal(editedAcc.stakeholder_monitored, true);

  const auditRow = (
    await owner.query(
      "SELECT action FROM audit_events WHERE action = 'account.updated' AND resource_id = $1 LIMIT 1",
      [padraoBody.personId],
    )
  ).rows[0];
  assert.ok(auditRow);

  const forbiddenEdit = await app.inject({
    method: 'PUT',
    url: `/api/contas/${padraoBody.personId}/editar-v4`,
    headers: { origin, 'x-csrf-token': grgd.csrf },
    cookies: { prgd_session: grgd.cookie },
    payload: {
      fullName: 'Tentativa Indevida',
      email: 'lucas.atualizado@sefaz.pe.gov.br',
      profileId: customProfile.id,
      stakeholder: false,
    },
  });
  assert.equal(forbiddenEdit.statusCode, 403);
});
