import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';

const origin = 'http://localhost:5173';

void test('Credenciamento manual (check-in / desfazer), busca por órgão e resumo de inscritos', async () => {
  const embedded = await createTestPools();
  const { owner, runtime: db } = embedded;
  await migrate(owner);
  await seedDevelopment(owner);
  await owner.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$;",
  );
  await owner.query(await readFile('db/roles.sql', 'utf8'));

  const app = await buildApp(
    readConfig({
      NODE_ENV: 'test',
      AUTH_MODE: 'development',
      APP_ORIGIN: origin,
      DATABASE_URL: 'postgresql://unused@localhost/prgd_test',
    }),
    db,
  );

  async function login(personId: string) {
    const r = await app.inject({
      method: 'POST',
      url: '/auth/development',
      headers: { origin },
      payload: { personId },
    });
    assert.equal(r.statusCode, 200, r.body);
    const cookie = String(
      Array.isArray(r.headers['set-cookie']) ? r.headers['set-cookie'][0] : r.headers['set-cookie'],
    ).split(';')[0];
    const s = (await app.inject({ url: '/api/session', headers: { cookie } })).json();
    return { cookie, csrf: s.csrfToken as string };
  }

  type Login = Awaited<ReturnType<typeof login>>;
  const call = (u: Login, url: string, body?: Record<string, unknown>) =>
    app.inject({
      method: body === undefined ? 'GET' : 'POST',
      url,
      headers: { origin, cookie: u.cookie, 'x-csrf-token': u.csrf },
      ...(body === undefined ? {} : { payload: body }),
    });

  try {
    const staff = await login(ids.staff);
    const manager = await login(ids.managerA);
    const hour = 3600000;

    const created = await call(staff, '/api/eventos/publicar', {
      title: 'Encontro de Credenciamento ' + randomUUID(),
      description: 'Teste de check-in manual e resumo de inscritos.',
      startsAt: new Date(Date.now() + hour * 48).toISOString(),
      registrationOpensAt: new Date(Date.now() - hour).toISOString(),
      registrationClosesAt: new Date(Date.now() + hour * 47).toISOString(),
      location: 'Auditório Central',
      capacity: 50,
      audience: 'all',
      organizationIds: [],
      responsibleId: ids.staff,
    });
    assert.equal(created.statusCode, 200, created.body);
    const eventId = created.json().id as string;

    const p1 = randomUUID();
    const p2 = randomUUID();
    const person1 = (
      await call(await login(ids.admin), '/api/contas', {
        personMode: 'new',
        name: 'Mariana Teste',
      })
    ).json().personId as string;
    const person2 = (
      await call(await login(ids.admin), '/api/contas', {
        personMode: 'new',
        name: 'Rafael Teste',
      })
    ).json().personId as string;

    await owner.query(
      'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email,job_title)VALUES($1,$2,$3,$4,$5,$6),($7,$8,$9,$10,$11,$12)',
      [
        p1,
        person1,
        ids.aurora,
        ids.sectorA,
        'mariana.checkin@teste.pe.gov.br',
        'Analista',
        p2,
        person2,
        ids.horizonte,
        ids.sectorB,
        'rafael.checkin@teste.pe.gov.br',
        'Coordenador',
      ],
    );

    const reg1 = await call(staff, `/api/eventos/${eventId}/inscricoes`, {
      participantId: p1,
      requestKey: randomUUID(),
    });
    const reg2 = await call(staff, `/api/eventos/${eventId}/inscricoes`, {
      participantId: p2,
      requestKey: randomUUID(),
    });
    assert.equal(reg1.statusCode, 200, reg1.body);
    assert.equal(reg2.statusCode, 200, reg2.body);
    const reg1Id = reg1.json().id as string;
    const reg2Id = reg2.json().id as string;

    // Gestor de órgão não pode fazer check-in manual
    const denied = await call(manager, `/api/inscricoes/${reg1Id}/checkin`, {});
    assert.equal(denied.statusCode, 403);

    // Resumo inicial: 2 confirmados, 0 check-ins, 2 órgãos
    const initialList = await call(staff, `/api/inscricoes?eventId=${eventId}`);
    assert.equal(initialList.statusCode, 200, initialList.body);
    assert.deepEqual(initialList.json().summary, {
      confirmed: 2,
      cancelled: 0,
      checkedIn: 0,
      organizations: 2,
    });

    // Busca por órgão (código ou nome) funciona
    const orgSearch = await call(staff, `/api/inscricoes?eventId=${eventId}&q=Aurora`);
    assert.equal(orgSearch.statusCode, 200);
    assert.equal(orgSearch.json().items.length, 1);
    assert.equal(orgSearch.json().items[0].id, reg1Id);

    // Fazer check-in manual (idempotente)
    const ci1 = await call(staff, `/api/inscricoes/${reg1Id}/checkin`, {});
    assert.equal(ci1.statusCode, 200, ci1.body);
    assert.equal(ci1.json().checkedIn, true);
    assert.equal(ci1.json().replayed, false);

    const ci1Replay = await call(staff, `/api/inscricoes/${reg1Id}/checkin`, {});
    assert.equal(ci1Replay.statusCode, 200);
    assert.equal(ci1Replay.json().replayed, true);

    // Cancelamento bloqueado enquanto houver check-in ativo
    const cancelBlocked = await call(staff, `/api/inscricoes/${reg1Id}/cancelar`, {});
    assert.equal(cancelBlocked.statusCode, 409);

    // Filtros checkin=yes e checkin=no + summary atualizado + relatório do evento consistente
    const checkedOnly = await call(staff, `/api/inscricoes?eventId=${eventId}&checkin=yes`);
    assert.equal(checkedOnly.json().items.length, 1);
    assert.equal(checkedOnly.json().items[0].id, reg1Id);
    assert.equal(checkedOnly.json().summary.checkedIn, 1);

    const pendingOnly = await call(staff, `/api/inscricoes?eventId=${eventId}&checkin=no`);
    assert.equal(pendingOnly.json().items.length, 1);
    assert.equal(pendingOnly.json().items[0].id, reg2Id);

    const reportRes = await call(staff, `/api/eventos/${eventId}/relatorios`);
    assert.equal(reportRes.statusCode, 200);
    assert.equal(reportRes.json().totals.present, 1);

    // Imutabilidade do log de check-in manual no runtime
    await assert.rejects(db.query('DELETE FROM event_checkin_events WHERE registration_id=$1', [reg1Id]));

    // Desfazer check-in manual (idempotente) e permitir cancelamento posterior
    const undo1 = await call(staff, `/api/inscricoes/${reg1Id}/desfazer-checkin`, {});
    assert.equal(undo1.statusCode, 200, undo1.body);
    assert.equal(undo1.json().checkedIn, false);
    assert.equal(undo1.json().replayed, false);

    const afterUndo = await call(staff, `/api/inscricoes?eventId=${eventId}`);
    assert.equal(afterUndo.json().summary.checkedIn, 0);

    const cancelAfterUndo = await call(staff, `/api/inscricoes/${reg1Id}/cancelar`, {});
    assert.equal(cancelAfterUndo.statusCode, 200, cancelAfterUndo.body);

    const afterCancel = await call(staff, `/api/inscricoes?eventId=${eventId}`);
    assert.deepEqual(afterCancel.json().summary, {
      confirmed: 1,
      cancelled: 1,
      checkedIn: 0,
      organizations: 1,
    });

    // Auditoria registrada
    const auditActions = (
      await owner.query(
        "SELECT action FROM audit_events WHERE resource_id=$1 AND action IN ('attendance.manual_confirmed','attendance.manual_undone') ORDER BY created_at",
        [reg1Id],
      )
    ).rows.map((row) => row.action);
    assert.deepEqual(auditActions, ['attendance.manual_confirmed', 'attendance.manual_undone']);
  } finally {
    await app.close();
    await embedded.close();
  }
});
