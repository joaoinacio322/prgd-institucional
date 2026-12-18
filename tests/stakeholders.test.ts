import assert from 'node:assert/strict';
import { hashToken } from '../apps/api/src/auth/access.js';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';

void test('migração retira vínculos setoriais com sessão ativa sem promover nem perder o histórico', async () => {
  const pools = await createTestPools();
  const before = await mkdtemp(join(tmpdir(), 'prgd-stakeholder-migrations-'));
  try {
    for (const file of await readdir('db/migrations')) {
      if (file.startsWith('028')) continue;
      await copyFile(join('db/migrations', file), join(before, file));
    }
    await migrate(pools.owner, before);
    const org = randomUUID(),
      sector = randomUUID(),
      actor = randomUUID(),
      target = randomUUID();
    const scoped = randomUUID(),
      whole = randomUUID(),
      identity = randomUUID();
    await pools.owner.query(
      "INSERT INTO organizations(id,code,name) VALUES($1,'FICT','Órgão fictício')",
      [org],
    );
    await pools.owner.query(
      "INSERT INTO sectors(id,organization_id,name) VALUES($1,$2,'Setor fictício')",
      [sector, org],
    );
    await pools.owner.query(
      "INSERT INTO people(id,full_name) VALUES($1,'Pessoa responsável'),($2,'Gestão setorial legada')",
      [actor, target],
    );
    await pools.owner.query(
      "INSERT INTO memberships(id,person_id,organization_id,sector_id,role,status,approved_by) VALUES($1,$2,$3,$4,'manager','active',$5),($6,$5,$3,NULL,'manager','active',$5)",
      [scoped, target, org, sector, actor, whole],
    );
    await pools.owner.query(
      "INSERT INTO identities(id,person_id,issuer,subject) VALUES($1,$2,'urn:prgd:development','ficticio')",
      [identity, target],
    );
    await pools.owner.query(
      "INSERT INTO sessions(token_hash,person_id,identity_id,active_membership_id,csrf_token,expires_at) VALUES('sessao-legada',$1,$2,$3,'csrf',now()+interval '5 minutes')",
      [target, identity, scoped],
    );
    await migrate(pools.owner);
    assert.deepEqual((await pools.owner.query('SELECT person_id FROM stakeholders')).rows, [
      { person_id: actor },
    ]);
    assert.deepEqual(
      (await pools.owner.query('SELECT status,sector_id FROM memberships WHERE id=$1', [scoped]))
        .rows,
      [{ status: 'revoked', sector_id: sector }],
    );
    assert.equal(
      (
        await pools.owner.query(
          "SELECT active_membership_id FROM sessions WHERE token_hash='sessao-legada'",
        )
      ).rows[0].active_membership_id,
      null,
    );
    await migrate(pools.owner);
    assert.equal(
      (await pools.owner.query('SELECT count(*)::int AS n FROM stakeholders')).rows[0].n,
      1,
    );
  } finally {
    await rm(before, { recursive: true, force: true });
    await pools.close();
  }
});

void test('stakeholders DOE e concessão direta de Gestor de TIC com papel limitado', async () => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  if (!embedded) assert.match(new URL(process.env.DATABASE_URL!).pathname, /_test$/);
  const owner = embedded?.owner ?? new Pool({ connectionString: process.env.DATABASE_URL });
  await migrate(owner);
  await seedDevelopment(owner);
  await owner.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app')THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$;",
  );
  await owner.query(await readFile('db/roles.sql', 'utf8'));
  const db =
    embedded?.runtime ??
    new Pool({ connectionString: process.env.DATABASE_URL, options: '-c role=prgd_app' });
  const origin = 'http://localhost:5173';
  const app = await buildApp(
    readConfig({
      NODE_ENV: 'test',
      AUTH_MODE: 'development',
      APP_ORIGIN: origin,
      DATABASE_URL: 'postgresql://unused@localhost/prgd_test',
    }),
    db,
  );
  try {
    async function login(personId: string) {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/development',
        headers: { origin },
        payload: { personId },
      });
      assert.equal(res.statusCode, 200, res.body);
      const raw = res.headers['set-cookie'];
      const cookie = (Array.isArray(raw) ? raw[0] : raw)!.split(';')[0];
      const session = (await app.inject({ url: '/api/session', headers: { cookie } })).json();
      return { origin, cookie, 'x-csrf-token': session.csrfToken as string };
    }
    const [staff, manager] = await Promise.all([login(ids.staff), login(ids.managerA)]);
    const common = await login(ids.pending);
    const get = (url: string, headers = staff) => app.inject({ url, headers });
    const post = (url: string, payload: object, headers = staff) =>
      app.inject({ method: 'POST', url, headers, payload });
    assert.equal((await app.inject({ url: '/api/stakeholders' })).statusCode, 401);
    for (const other of [manager, common]) {
      assert.equal((await get('/api/stakeholders', other)).statusCode, 403);
    }
    const retained = randomUUID(),
      archived = randomUUID(),
      homonym = randomUUID();
    const sameName = 'Homônimo fictício ' + randomUUID();
    const retainedEmail = 'teste-' + retained + '@example.test';
    await owner.query('INSERT INTO people(id,full_name) VALUES($1,$4),($2,$4),($3,$4)', [
      retained,
      archived,
      homonym,
      sameName,
    ]);
    await owner.query('INSERT INTO access_accounts(person_id) VALUES($1)', [retained]);
    await owner.query(
      "INSERT INTO access_accounts(person_id,status,status_changed_by,consolidated_into) VALUES($1,'blocked',$2,$3)",
      [archived, ids.admin, retained],
    );
    await owner.query(
      "INSERT INTO identities(id,person_id,issuer,subject,institutional_email) VALUES($1,$2,'https://ldap.example.test',$1::uuid::text,$3)",
      [randomUUID(), retained, retainedEmail],
    );
    const retainedGoogle = randomUUID();
    await owner.query(
      "INSERT INTO identities(id,person_id,issuer,subject) VALUES($1,$2,'https://accounts.google.com',$1::uuid::text)",
      [retainedGoogle, retained],
    );
    await owner.query('INSERT INTO google_profiles(identity_id,verified_email) VALUES($1,$2)', [
      retainedGoogle,
      retainedEmail,
    ]);
    const lookup = '/api/stakeholders/pessoas?q=';
    assert.equal((await get(lookup + sameName, manager)).statusCode, 403);
    const matches = (await get(lookup + encodeURIComponent(sameName))).json().items;
    assert.deepEqual(
      matches.map((item: { id: string }) => item.id).sort(),
      [retained, homonym].sort(),
    );
    const byEmail = (await get(lookup + encodeURIComponent(retainedEmail))).json().items;
    assert.deepEqual(
      byEmail.map((item: { id: string; login_email: string }) => [item.id, item.login_email]),
      [[retained, retainedEmail]],
    );
    assert.equal(
      (
        await post('/api/stakeholders', {
          personMode: 'existing',
          personId: archived,
          organizationId: ids.aurora,
        })
      ).statusCode,
      400,
    );
    const name = 'Stakeholder fictício ' + randomUUID();
    const input = { personMode: 'new', name, organizationId: ids.aurora };
    assert.equal(
      (await post('/api/stakeholders', input, { ...staff, 'x-csrf-token': '' })).statusCode,
      403,
    );
    assert.equal(
      (await post('/api/stakeholders', input, { ...staff, origin: 'https://other.example' }))
        .statusCode,
      403,
    );
    const created = await post('/api/stakeholders', input);
    assert.equal(created.statusCode, 201, created.body);
    const id = created.json().id;
    const path = '/api/stakeholders/' + id;
    const target = (await owner.query('SELECT person_id FROM stakeholders WHERE id=$1', [id]))
      .rows[0].person_id;
    assert.equal(
      (await owner.query('SELECT id FROM identities WHERE person_id=$1', [target])).rows.length,
      0,
    );
    assert.equal(
      (
        await post('/api/stakeholders', {
          personMode: 'existing',
          personId: target,
          organizationId: ids.aurora,
        })
      ).statusCode,
      409,
    );
    const initial = (await get('/api/stakeholders?q=' + encodeURIComponent(name))).json().items[0];
    assert.equal(initial.tic_manager, false);
    assert.equal(initial.login_status, 'unlinked');
    assert.equal((await post(path + '/gestao', {}, manager)).statusCode, 403);
    const older = await Promise.all([login(ids.staff), login(ids.admin)]);
    for (const actor of older)
      await owner.query(
        "UPDATE sessions SET authenticated_at=now()-interval '10 minutes' WHERE token_hash=$1",
        [hashToken(actor.cookie.split('=')[1])],
      );
    const grants = await Promise.all([
      post(path + '/gestao', {}, older[0]),
      post(path + '/gestao', {}, older[1]),
    ]);
    assert.deepEqual(
      grants.map((res) => res.statusCode).sort(),
      [200, 409],
      grants.map((r) => r.body).join('\n'),
    );
    const grant = (
      await owner.query(
        'SELECT id,role,organization_id,sector_id FROM memberships WHERE person_id=$1',
        [target],
      )
    ).rows;
    assert.equal(grant.length, 1);
    assert.equal(grant[0].role, 'manager');
    assert.equal(grant[0].organization_id, ids.aurora);
    assert.equal(grant[0].sector_id, null);
    const result = (await get('/api/stakeholders?q=' + encodeURIComponent(name))).json().items[0];
    assert.equal(result.tic_manager, true);
    assert.equal(result.login_status, 'unlinked');
    assert.equal(
      (await post(path + '/identidade', { subject: 'ficticio' }, staff)).statusCode,
      403,
    );
    assert.equal((await post('/api/stakeholders/exportar-doe', {})).statusCode, 404);
    assert.equal(
      (
        await owner.query(
          "SELECT 1 FROM audit_events WHERE resource_id=$1 AND action='stakeholder.created'",
          [id],
        )
      ).rows.length,
      1,
    );
    assert.equal(
      (
        await owner.query(
          "SELECT 1 FROM audit_events WHERE resource_id=$1 AND action='membership.approved'",
          [grant[0].id],
        )
      ).rows.length,
      1,
    );

    // Cadastro completo com nível de cargo, setor do catálogo único (vinculação automática) e contatos
    const invalidLevel = await post(
      '/api/stakeholders',
      {
        personMode: 'new',
        name: 'Nivel Invalido ' + randomUUID(),
        organizationId: ids.aurora,
        roleLevel: 'Presidente',
      },
      staff,
    );
    assert.equal(invalidLevel.statusCode, 400);

    const catSectorId = randomUUID();
    await owner.query(
      `INSERT INTO sector_catalog_definitions (id, code, name, area, description, active)
       VALUES ($1, 'DGOV', 'Diretoria de Governança Digital', 'Governança Digital e TIC', 'Setor de teste', true)`,
      [catSectorId],
    );
    const fullName = 'Coordenador Setorial ' + randomUUID();
    const fullRes = await post(
      '/api/stakeholders',
      {
        personMode: 'new',
        name: fullName,
        organizationId: ids.aurora,
        catalogSectorId: catSectorId,
        roleLevel: 'Coordenador',
        jobTitle: 'Coordenador de Dados',
        email: 'coord.dados@orgao.pe.gov.br',
        phone: '(81) 99999-8888',
        doeMonitored: false,
      },
      staff,
    );
    assert.equal(fullRes.statusCode, 201, fullRes.body);
    const fullItem = (await get('/api/stakeholders?q=' + encodeURIComponent(fullName))).json()
      .items[0];
    assert.equal(fullItem.role_level, 'Coordenador');
    assert.equal(fullItem.job_title, 'Coordenador de Dados');
    assert.equal(fullItem.sector_code, 'DGOV');
    assert.equal(fullItem.email, 'coord.dados@orgao.pe.gov.br');
    assert.equal(fullItem.phone, '(81) 99999-8888');
    assert.equal(fullItem.doe_monitored, false);

    // Pessoa participante de evento (sem login prévio) deve aparecer na busca com os dados da inscrição
    const evPersonId = randomUUID();
    const evPartId = randomUUID();
    const evEventId = randomUUID();
    const evRegId = randomUUID();
    const evSectorId = randomUUID();
    await owner.query(
      "INSERT INTO sectors(id, organization_id, code, name, active) VALUES($1, $2, 'SINT', 'Setor Integrado', true)",
      [evSectorId, ids.aurora],
    );
    await owner.query('INSERT INTO people(id, full_name) VALUES($1, $2)', [
      evPersonId,
      'Participante Evento Teste ' + evPersonId.slice(0, 8),
    ]);
    await owner.query(
      `INSERT INTO participants(id, person_id, organization_id, sector_id, work_email, phone, job_title, active)
       VALUES($1, $2, $3, $4, $5, '(81) 98888-7777', 'Coordenadora de Sistemas', true)`,
      [evPartId, evPersonId, ids.aurora, evSectorId, 'part.evento@orgao.pe.gov.br'],
    );
    await owner.query(
      `INSERT INTO events(id, title, description, starts_at, ends_at, registration_opens_at, registration_closes_at, location, audience, responsible_id, status, created_by)
       VALUES($1, 'Fórum PRGD', 'Evento de teste', now() + interval '1 day', now() + interval '1 day 2 hours', now() - interval '1 day', now() + interval '23 hours', 'Auditório', 'all', $2, 'open', $2)`,
      [evEventId, ids.staff],
    );
    await owner.query(
      `INSERT INTO registrations(id, event_id, participant_id, organization_id, sector_id, created_by, request_key, source, status)
       VALUES($1, $2, $3, $4, $5, $6, $7, 'self', 'confirmed')`,
      [evRegId, evEventId, evPartId, ids.aurora, evSectorId, ids.staff, randomUUID()],
    );

    const byEventEmail = (await get(lookup + encodeURIComponent('part.evento@orgao.pe.gov.br'))).json()
      .items;
    assert.equal(byEventEmail.length, 1);
    assert.equal(byEventEmail[0].id, evPersonId);
    assert.equal(byEventEmail[0].email, 'part.evento@orgao.pe.gov.br');
    assert.equal(byEventEmail[0].phone, '(81) 98888-7777');
    assert.equal(byEventEmail[0].job_title, 'Coordenadora de Sistemas');
    assert.equal(byEventEmail[0].organization_id, ids.aurora);
    assert.equal(byEventEmail[0].sector_id, evSectorId);
    assert.equal(byEventEmail[0].events_count, 1);
    assert.equal(byEventEmail[0].last_event_title, 'Fórum PRGD');
  } finally {
    await app.close();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});
