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
  const invitations = new Map<string, string>();
  const app = await buildApp(
    readConfig({
      NODE_ENV: 'test',
      AUTH_MODE: 'development',
      APP_ORIGIN: origin,
      DATABASE_URL: 'postgresql://unused@localhost/prgd_test',
      PASSWORD_LOGIN: 'true',
      PASSWORD_PEPPER: 'a'.repeat(64),
      SMTP_HOST: 'unused.example',
      SMTP_FROM: 'prgd@example.test',
    }),
    runtime,
    async (email, code) => { invitations.set(email, code); },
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
  assert.equal(listBody.profiles.length, 8);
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
  assert.equal(ldapBody.membershipRole, null, 'Uma concessão parcial não pode herdar privilégios GRGD legados');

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
  assert.equal(padraoBody.emailSent, true);
  assert.equal(padraoBody.provisionalCode, undefined);
  const emailedCode = invitations.get('lucas.barbosa@sefaz.pe.gov.br');
  assert.ok(emailedCode);
  assert.match(emailedCode, /^PRGD-[A-Z0-9]{4}-[A-Z]{2}$/);

  const activation = await app.inject({
    method: 'POST',
    url: '/auth/primeiro-acesso',
    headers: { origin },
    payload: {
      email: 'lucas.barbosa@sefaz.pe.gov.br',
      code: emailedCode,
      password: 'Senha definitiva fictícia 2026!',
      phone: '(81) 99455-1190',
      affiliation: 'Órgão fictício',
    },
  });
  assert.equal(activation.statusCode, 200, activation.body);
  const login = await app.inject({
    method: 'POST',
    url: '/auth/senha',
    headers: { origin },
    payload: {
      email: 'lucas.barbosa@sefaz.pe.gov.br',
      password: 'Senha definitiva fictícia 2026!',
    },
  });
  assert.equal(login.statusCode, 200, login.body);
  const passwordCookie = login.cookies.find((c) => c.name === 'prgd_session')?.value;
  assert.ok(passwordCookie);
  const passwordSession = await app.inject({
    method: 'GET',
    url: '/api/session',
    cookies: { prgd_session: passwordCookie },
  });
  assert.equal(passwordSession.statusCode, 200, passwordSession.body);
  assert.equal(passwordSession.json().person.id, padraoBody.personId);
  assert.equal(passwordSession.json().permissions.scope, 'organization');
  const participantPortal = await app.inject({
    url: '/api/portal/participante', cookies: { prgd_session: passwordCookie },
  });
  assert.equal(participantPortal.statusCode, 200, participantPortal.body);
  assert.ok(participantPortal.json().events.some((event: { id: string }) => event.id === ids.event));
  assert.ok(!participantPortal.json().events.some((event: { id: string }) => event.id === ids.restrictedEvent));

  const operatorProfile = listBody.profiles.find((p: { slug: string }) => p.slug === 'credenciamento');
  assert.ok(operatorProfile);
  const operatorGrant = await app.inject({
    method: 'POST',
    url: '/api/contas/conceder',
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: {
      authMode: 'padrao', fullName: 'Operadora Fictícia', email: 'operadora@example.test',
      organizationId: ids.ati, phone: '', profileId: operatorProfile.id,
      scope: 'global',
      modules: { eventos: false, checkin: true, orgaos: false, doe: false, acessos: false, stakeholder: false },
      sendEmail: false,
    },
  });
  assert.equal(operatorGrant.statusCode, 201, operatorGrant.body);
  const operator = operatorGrant.json();
  assert.equal(operator.membershipRole, null);
  const operatorActivation = await app.inject({
    method: 'POST', url: '/auth/primeiro-acesso', headers: { origin },
    payload: {
      email: 'operadora@example.test', code: operator.provisionalCode,
      password: 'Senha de operação fictícia 2026!', phone: '(81) 99999-0000',
      affiliation: 'ATI fictícia',
    },
  });
  assert.equal(operatorActivation.statusCode, 200, operatorActivation.body);
  const operatorCookie = operatorActivation.cookies.find((c) => c.name === 'prgd_session')?.value;
  assert.ok(operatorCookie);
  const operatorSession = await app.inject({
    method: 'GET', url: '/api/session', cookies: { prgd_session: operatorCookie },
  });
  assert.equal(operatorSession.json().permissions.homeView, 'operator');
  assert.equal(operatorSession.json().permissions.eventos.view, false);
  await owner.query('UPDATE events SET ticket_check_in_enabled=true WHERE id=$1', [ids.event]);
  const allowedEvents = await app.inject({
    method: 'GET', url: '/api/portal/validador-eventos',
    cookies: { prgd_session: operatorCookie },
  });
  assert.equal(allowedEvents.statusCode, 200, allowedEvents.body);
  assert.ok(allowedEvents.json().items.some((event: { id: string }) => event.id === ids.event));
  const unrelatedValidator = await app.inject({
    url: `/api/eventos/${ids.restrictedEvent}/validador/resumo`,
    cookies: { prgd_session: operatorCookie },
  });
  assert.equal(unrelatedValidator.statusCode, 403, unrelatedValidator.body);
  const validator = await app.inject({
    method: 'GET', url: `/api/eventos/${ids.event}/validador/resumo`,
    cookies: { prgd_session: operatorCookie },
  });
  assert.equal(validator.statusCode, 200, validator.body);
  const deniedAccounts = await app.inject({
    method: 'GET', url: '/api/contas', cookies: { prgd_session: operatorCookie },
  });
  assert.equal(deniedAccounts.statusCode, 403, deniedAccounts.body);

  const sectorProfile = listBody.profiles.find((p: { slug: string }) => p.slug === 'gestor-de-setor');
  assert.ok(sectorProfile);
  const sectorGrant = await app.inject({
    method: 'POST', url: '/api/contas/conceder',
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: {
      authMode: 'padrao', fullName: 'Gestora Setorial Fictícia',
      email: 'gestora.setor@ati.pe.gov.br', organizationId: ids.aurora,
      sectorId: ids.sectorA2, phone: '', profileId: sectorProfile.id, scope: 'sector',
      modules: { eventos: true, checkin: false, orgaos: true, doe: false, acessos: false, stakeholder: false },
      sendEmail: false,
    },
  });
  assert.equal(sectorGrant.statusCode, 201, sectorGrant.body);
  const sectorMembership = (await owner.query(
    'SELECT role,organization_id,sector_id FROM memberships WHERE person_id=$1',
    [sectorGrant.json().personId],
  )).rows[0];
  assert.equal(sectorMembership.role, 'manager');
  assert.equal(sectorMembership.organization_id, ids.aurora);
  assert.equal(sectorMembership.sector_id, ids.sectorA2);

  const sectorActivation = await app.inject({
    method: 'POST', url: '/auth/primeiro-acesso', headers: { origin },
    payload: {
      email: 'gestora.setor@ati.pe.gov.br', code: sectorGrant.json().provisionalCode,
      password: 'Senha setorial fictícia 2026!', phone: '(81) 99999-0000',
      affiliation: 'Aurora fictícia',
    },
  });
  assert.equal(sectorActivation.statusCode, 200, sectorActivation.body);
  const sectorCookie = sectorActivation.cookies.find((cookie) => cookie.name === 'prgd_session')?.value;
  assert.ok(sectorCookie);
  const sectorSessionRes = await app.inject({
    url: '/api/session', cookies: { prgd_session: sectorCookie },
  });
  const scopedPortal = await app.inject({
    url: '/api/portal/gestor-setor', cookies: { prgd_session: sectorCookie },
  });
  assert.equal(scopedPortal.statusCode, 200, scopedPortal.body);
  assert.equal(scopedPortal.json().sector.id, ids.sectorA2);
  for (const [sectorId, expectedStatus] of [[ids.sectorA, 403], [ids.sectorA2, 200]] as const) {
    const changeSector: { statusCode: number; body: string } = await app.inject({
      method: 'PUT', url: '/api/portal/meu-setor',
      headers: { origin, 'x-csrf-token': sectorSessionRes.json().csrfToken },
      cookies: { prgd_session: sectorCookie },
      payload: { sectorId, responsiblePhone: '(81) 99999-0000', responsibleEmail: 'setor@example.test' },
    });
    assert.equal(changeSector.statusCode, expectedStatus, changeSector.body);
  }

  const reduceSectorAccess = await app.inject({
    method: 'PUT', url: `/api/contas/${sectorGrant.json().personId}/permissoes-v4`,
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: {
      profileId: operatorProfile.id,
      modules: { eventos: false, checkin: true, orgaos: false, doe: false, acessos: false, stakeholder: false },
    },
  });
  assert.equal(reduceSectorAccess.statusCode, 200, reduceSectorAccess.body);
  const revokedSector = (await owner.query(
    'SELECT status FROM memberships WHERE person_id=$1', [sectorGrant.json().personId],
  )).rows[0];
  assert.equal(revokedSector.status, 'revoked', 'Reduzir permissões deve revogar o vínculo legado');

  const previousSectorSession = await app.inject({
    url: '/api/portal/gestor-setor', cookies: { prgd_session: sectorCookie },
  });
  assert.equal(previousSectorSession.statusCode, 403, previousSectorSession.body);

  const manager = await loginAs(ids.managerA);
  const managerPortal = await app.inject({
    method: 'GET', url: '/api/portal/gestor-orgao',
    cookies: { prgd_session: manager.cookie },
  });
  assert.equal(managerPortal.statusCode, 200, managerPortal.body);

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
});
