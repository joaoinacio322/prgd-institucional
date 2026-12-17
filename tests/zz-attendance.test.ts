import { pdfText } from './pdf-text.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';
import { dateInRecife } from '../apps/api/src/modules/event-schedule.js';
const origin = 'http://localhost:5173';
// accounts.test.ts precisa executar primeiro: exercita a migração legada no banco nativo compartilhado.
void test('Presença por código, encerramento e relatório com escopo', async (t) => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  if (!embedded) {
    assert.ok(process.env.DATABASE_URL);
    for (const url of [process.env.DATABASE_URL, process.env.MIGRATION_DATABASE_URL].filter(
      Boolean,
    ))
      assert.match(new URL(url!).pathname, /_test$/);
  }
  const owner =
    embedded?.owner ??
    new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL });
  await migrate(owner);
  await seedDevelopment(owner, { legacySectorFixture: true });
  await owner.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app')THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$;",
  );
  await owner.query(await readFile('db/roles.sql', 'utf8'));
  const db =
    embedded?.runtime ??
    new Pool({ connectionString: process.env.DATABASE_URL, options: '-c role=prgd_app' });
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
  const admin = await login(ids.admin),
    staff = await login(ids.staff),
    manager = await login(ids.managerA),
    sectorManager = await login(ids.sectorManager),
    common = await login(ids.pending);
  const hour = 3600000;
  async function user(org = ids.aurora, sector = ids.sectorA, role = 'common') {
    const a = await call(admin, '/api/contas', {
      personMode: 'new',
      name: 'Presença ' + randomUUID(),
    });
    assert.equal(a.statusCode, 200, a.body);
    const id = a.json().personId as string,
      participantId = randomUUID();
    if (role !== 'common') {
      const g = await call(admin, '/api/vinculos', {
        personId: id,
        organizationId: org,
        sectorId: role === 'sector' ? sector : null,
        role: 'manager',
        validUntil: null,
      });
      assert.equal(g.statusCode, 200, g.body);
    }
    await owner.query(
      'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email,job_title)VALUES($1,$2,$3,$4,$5,$6)',
      [participantId, id, org, sector, randomUUID() + '@teste.example', 'Analista de TIC'],
    );
    return { ...(await login(id)), id, participantId };
  }
  const registrationEvents = new Map<string, string>();
  async function event(users: Awaited<ReturnType<typeof user>>[], restricted = false, past = true) {
    const created = await call(staff, '/api/eventos/publicar', {
      title: 'Presença do evento ' + randomUUID(),
      description: 'Conferência da confirmação de presença por inscrição.',
      startsAt: new Date(Date.now() + hour * 48).toISOString(),
      registrationOpensAt: new Date(Date.now() - hour).toISOString(),
      registrationClosesAt: new Date(Date.now() + hour * 47).toISOString(),
      location: 'Auditório de testes',
      capacity: 100,
      audience: restricted ? 'restricted' : 'all',
      organizationIds: restricted ? [ids.aurora] : [],
      responsibleId: ids.staff,
    });
    assert.equal(created.statusCode, 200, created.body);
    const id = created.json().id as string;
    const registrations: string[] = [];
    for (const u of users) {
      const r = await call(staff, '/api/eventos/' + id + '/inscricoes', {
        participantId: u.participantId,
        requestKey: randomUUID(),
      });
      assert.equal(r.statusCode, 200, r.body);
      registrations.push(r.json().id);
      registrationEvents.set(r.json().id, id);
    }
    if (past)
      await owner.query(
        "UPDATE events SET starts_at=now()-interval '1 hour',registration_closes_at=now()-interval '2 hours',registration_opens_at=now()-interval '3 hours',status='closed' WHERE id=$1",
        [id],
      );
    return { id, registrations };
  }
  const configure = (id: string, extra: Record<string, unknown> = {}, actor = staff) =>
    call(actor, '/api/eventos/' + id + '/presenca/configurar', {
      expectedVersion: 0,
      opensAt: new Date(Date.now() - hour).toISOString(),
      closesAt: new Date(Date.now() + hour).toISOString(),
      reason: 'Confirmação durante o encontro',
      ...extra,
    });
  async function projectedCode(eventId: string) {
    const r = await call(staff, '/api/eventos/' + eventId + '/presenca/projecao');
    assert.equal(r.statusCode, 200, r.body);
    return r.json().code ?? '000000';
  }
  async function confirm(u: Login, id: string, code?: string) {
    return call(u, '/api/minhas-inscricoes/' + id + '/presenca', {
      code: code ?? (await projectedCode(registrationEvents.get(id)!)),
    });
  }
  const state = (u: Login, id: string) => call(u, '/api/minhas-inscricoes/' + id + '/presenca');
  const report = (e: string, u = admin, more = '') =>
    call(u, '/api/presencas/relatorio?eventId=' + e + more);
  const end = (e: string, version = 1, actor = staff) =>
    call(actor, '/api/eventos/' + e + '/presenca/encerrar', {
      expectedVersion: version,
      reason: 'Evento e confirmação de presença encerrados',
    });
  try {
    await t.test(
      'QR direto libera apenas evento publicado e preserva versão em solicitações simultâneas',
      async () => {
        const e = await event([], false, false);
        const route = '/api/eventos/' + e.id + '/presenca/iniciar-projecao';
        assert.equal((await call(common, route, {})).statusCode, 403);
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: route,
              headers: { origin, cookie: staff.cookie },
              payload: {},
            })
          ).statusCode,
          403,
        );
        const released = await Promise.all([call(staff, route, {}), call(admin, route, {})]);
        for (const result of released) assert.equal(result.statusCode, 200, result.body);
        const history = await owner.query(
          "SELECT details FROM audit_events WHERE resource_id=$1 AND action='attendance.configured'",
          [e.id],
        );
        assert.equal(history.rows.length, 1);
        assert.equal(history.rows[0].details.version, 1);
        assert.match(await projectedCode(e.id), /^\d{6}$/);
        const settings = await call(staff, '/api/eventos/' + e.id + '/presenca');
        assert.equal(settings.json().settings.version, 1);
        await owner.query(
          "UPDATE events SET starts_at=now()-interval '1 hour',registration_opens_at=now()-interval '3 hours',registration_closes_at=now()-interval '2 hours',ends_at=now()+interval '2 hours' WHERE id=$1",
          [e.id],
        );
        assert.equal((await end(e.id)).statusCode, 200);
        assert.equal((await call(staff, route, {})).statusCode, 409);
        await owner.query("UPDATE events SET status='draft' WHERE id=$1", [e.id]);
        assert.equal((await call(staff, route, {})).statusCode, 409);
      },
    );
    await t.test(
      'migração aditiva é reaplicável e não transforma inscrição anterior em presença',
      async () => {
        await migrate(owner);
        assert.equal(
          Number((await owner.query('SELECT count(*) FROM event_attendances')).rows[0].count),
          0,
        );
        const u = await user(),
          e = await event([u]);
        assert.equal((await state(u, e.registrations[0])).json().state, 'unconfigured');
        const r = await report(e.id);
        assert.equal(r.statusCode, 200, r.body);
        assert.equal(r.json().totals.pending, 1);
        assert.equal(r.json().totals.absent, 0);
        await owner.query(
          "UPDATE events SET status='open',starts_at=now()-interval '2 days',registration_opens_at=now()-interval '4 days',registration_closes_at=now()-interval '3 days',ends_at=NULL WHERE id=$1",
          [e.id],
        );
        const organizerReport = (await call(staff, '/api/eventos/' + e.id + '/relatorios')).json();
        assert.equal(organizerReport.totals.absent, 1);
      },
    );
    await t.test(
      'interruptor audita liga/desliga e presença só abre no dia do evento em Recife',
      async () => {
        const u = await user();
        const e = await event([u]);
        const route = '/api/eventos/' + e.id + '/presenca/botao';
        const registration = e.registrations[0];
        assert.equal(
          (await call(staff, '/api/eventos/' + e.id + '/presenca')).json().event
            .presence_button_enabled,
          true,
        );
        for (const actor of [common, manager]) {
          assert.equal((await call(actor, route, { enabled: false })).statusCode, 403);
        }
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: route,
              headers: { origin },
              payload: { enabled: false },
            })
          ).statusCode,
          401,
        );
        assert.equal((await call(staff, route, { enabled: 'não' })).statusCode, 400);
        assert.equal((await configure(e.id)).statusCode, 200);
        assert.equal((await state(u, registration)).json().state, 'available');
        assert.deepEqual((await call(staff, route, { enabled: false })).json(), { enabled: false });
        assert.equal((await state(u, registration)).json().state, 'paused');
        assert.equal((await confirm(u, registration)).statusCode, 409);
        assert.equal(
          (
            await owner.query('SELECT 1 FROM event_attendances WHERE registration_id=$1', [
              registration,
            ])
          ).rowCount,
          0,
        );
        assert.deepEqual((await call(admin, route, { enabled: true })).json(), { enabled: true });
        assert.equal((await state(u, registration)).json().state, 'available');
        await owner.query(
          "UPDATE events SET starts_at=now()-interval '2 days', ends_at=now()+interval '1 day', registration_opens_at=now()-interval '3 days', registration_closes_at=now()-interval '2 days 1 hour', additional_days='{}' WHERE id=$1",
          [e.id],
        );
        assert.equal((await state(u, registration)).json().state, 'outside_day');
        assert.equal((await confirm(u, registration)).statusCode, 409);
        await owner.query('UPDATE events SET additional_days=ARRAY[$2::text] WHERE id=$1', [
          e.id,
          dateInRecife(new Date()),
        ]);
        assert.equal((await state(u, registration)).json().state, 'available');
        assert.equal((await confirm(u, registration)).statusCode, 200);
        assert.equal((await state(u, registration)).json().state, 'present');
        const organizerReport = (await call(staff, '/api/eventos/' + e.id + '/relatorios')).json();
        assert.equal(organizerReport.totals.registered, 1);
        assert.equal(organizerReport.totals.present, 1);
        assert.equal(organizerReport.organizations[0].present, 1);
        const changes = await owner.query(
          "SELECT details->>'enabled' AS enabled FROM audit_events WHERE resource_id=$1 AND action='attendance.button_changed' ORDER BY created_at,id",
          [e.id],
        );
        assert.deepEqual(changes.rows, [{ enabled: 'false' }, { enabled: 'true' }]);
      },
    );
    await t.test(
      'somente GRGD e administrador criam código e período; validação e versão',
      async () => {
        const e = await event([]);
        for (const u of [manager, sectorManager, common]) {
          assert.equal((await configure(e.id, {}, u)).statusCode, 403);
          assert.equal((await call(u, '/api/eventos/' + e.id + '/presenca')).statusCode, 403);
          assert.equal((await end(e.id, 1, u)).statusCode, 403);
        }
        for (const patch of [
          { code: '123' },
          { code: 'ESPACO AQUI' },
          { reason: '' },
          { opensAt: 'invalid' },
          { closesAt: new Date(Date.now() - hour * 2).toISOString() },
          { confirmedBy: ids.admin },
        ])
          assert.equal((await configure(e.id, patch)).statusCode, 400, JSON.stringify(patch));
        const ok = await configure(e.id, {}, admin);
        assert.equal(ok.statusCode, 200, ok.body);
        assert.equal(ok.json().codeMode, 'rotating');
        assert.equal(ok.json().code, undefined);
        assert.equal((await configure(e.id)).statusCode, 409);
      },
    );
    await t.test(
      'código de seis dígitos somente na projeção; chave ausente de listagens e auditoria',
      async () => {
        const u = await user(),
          e = await event([u]);
        assert.equal((await configure(e.id)).statusCode, 200);
        const saved = (
          await owner.query('SELECT * FROM event_attendance_settings WHERE event_id=$1', [e.id])
        ).rows[0];
        assert.equal(saved.code_mode, 'rotating');
        assert.equal(saved.code_hash, null);
        assert.equal(saved.code_salt, null);
        assert.match(saved.rotation_secret, /^[0-9a-f]{64}$/);
        for (const url of [
          '/api/eventos/' + e.id + '/presenca',
          '/api/eventos',
          '/api/area-eventos',
          '/api/minhas-inscricoes',
          '/api/presencas/relatorio',
        ]) {
          const r = await call(admin, url);
          assert.equal(r.statusCode, 200, r.body);
          assert.ok(
            !r.body.includes(saved.rotation_secret) && !r.body.includes('rotation_secret'),
            url,
          );
        }
        const projection = await call(staff, '/api/eventos/' + e.id + '/presenca/projecao');
        assert.equal(projection.statusCode, 200, projection.body);
        assert.match(projection.json().code, /^\d{6}$/);
        assert.equal(projection.headers['cache-control'], 'no-store');
        assert.equal(projection.json().attendanceUrl, origin + '/?presenca=' + e.id);
        assert.ok(!projection.body.includes(saved.rotation_secret));
        for (const actor of [manager, sectorManager, common])
          assert.equal(
            (await call(actor, '/api/eventos/' + e.id + '/presenca/projecao')).statusCode,
            403,
          );
        const logs = JSON.stringify(
          (await owner.query('SELECT details FROM audit_events WHERE resource_id=$1', [e.id])).rows,
        );
        assert.ok(!logs.includes(saved.rotation_secret) && !logs.includes('rotation_secret'));
      },
    );
    await t.test(
      'participante inscrito pela equipe confirma apenas a própria presença',
      async () => {
        const u = await user(),
          other = await user(),
          e = await event([u]);
        assert.equal((await configure(e.id)).statusCode, 200);
        assert.equal((await state(u, e.registrations[0])).json().state, 'available');
        for (const actor of [other, admin]) {
          assert.equal((await state(actor, e.registrations[0])).statusCode, 404);
          assert.equal((await confirm(actor, e.registrations[0])).statusCode, 404);
        }
        assert.equal(
          (
            await call(u, '/api/minhas-inscricoes/' + e.registrations[0] + '/presenca', {
              personId: other.id,
            })
          ).statusCode,
          400,
        );
        const ok = await confirm(u, e.registrations[0]);
        assert.equal(ok.statusCode, 200, ok.body);
        assert.equal(ok.json().replayed, false);
        assert.equal((await state(u, e.registrations[0])).json().state, 'present');
        assert.equal((await report(e.id)).json().totals.present, 1);
      },
    );
    await t.test(
      'código vencido é recusado exatamente na virada dos 30 segundos; QR permanece igual',
      async (t) => {
        const u = await user(),
          e = await event([u]);
        await configure(e.id);
        const settings = (
          await owner.query('SELECT * FROM event_attendance_settings WHERE event_id=$1', [e.id])
        ).rows[0];
        const started = new Date(settings.rotation_started_at).getTime();
        // Chave determinística do teste para conferir a fronteira e evitar colisão aleatória de PIN.
        const secret = '11'.repeat(32);
        await owner.query(
          'UPDATE event_attendance_settings SET rotation_secret=$2 WHERE event_id=$1',
          [e.id, secret],
        );
        let now = started + 29999;
        t.mock.method(Date, 'now', () => now);
        const before = (await call(staff, '/api/eventos/' + e.id + '/presenca/projecao')).json();
        assert.equal(before.expiresAt, started + 30000);
        assert.match(before.code, /^\d{6}$/);
        now = started + 30000;
        const after = (await call(staff, '/api/eventos/' + e.id + '/presenca/projecao')).json();
        assert.notEqual(after.code, before.code);
        assert.equal(after.expiresAt, started + 60000);
        assert.equal(after.attendanceUrl, before.attendanceUrl);
        assert.equal((await confirm(u, e.registrations[0], before.code)).statusCode, 400);
        assert.equal((await confirm(u, e.registrations[0], after.code)).statusCode, 200);
        t.mock.restoreAll();
      },
    );
    await t.test(
      'chaves exclusivas por evento; reiniciar não apaga presença e invalida a configuração anterior',
      async () => {
        const u = await user(),
          e = await event([u]),
          other = await event([u]);
        await configure(e.id);
        await configure(other.id);
        const rows = (
          await owner.query(
            'SELECT rotation_secret FROM event_attendance_settings WHERE event_id=ANY($1::uuid[])',
            [[e.id, other.id]],
          )
        ).rows;
        assert.notEqual(rows[0].rotation_secret, rows[1].rotation_secret);
        assert.equal((await confirm(u, e.registrations[0])).statusCode, 200);
        assert.equal((await configure(e.id, { expectedVersion: 1 })).statusCode, 200);
        const changed = (
          await owner.query(
            'SELECT rotation_secret,version FROM event_attendance_settings WHERE event_id=$1',
            [e.id],
          )
        ).rows[0];
        assert.ok(!rows.some((r) => r.rotation_secret === changed.rotation_secret));
        assert.equal(changed.version, 2);
        assert.equal((await confirm(u, e.registrations[0])).json().replayed, true);
      },
    );
    await t.test(
      'limite de cinco códigos incorretos persiste entre transações e reinício de sessão',
      async () => {
        const u = await user(),
          e = await event([u]);
        await configure(e.id);
        for (let i = 0; i < 5; i++)
          assert.equal(
            (await confirm(u, e.registrations[0], 'ERRADO-001')).statusCode,
            i === 4 ? 429 : 400,
          );
        assert.equal((await confirm(await login(u.id), e.registrations[0])).statusCode, 429);
        await owner.query(
          "UPDATE event_attendance_attempts SET window_started_at=now()-interval '11 minutes' WHERE event_id=$1",
          [e.id],
        );
        assert.equal((await confirm(u, e.registrations[0])).statusCode, 200);
      },
    );
    await t.test(
      'período, inscrição cancelada e evento cancelado bloqueiam confirmação',
      async () => {
        const u = await user(),
          e = await event([u]);
        assert.equal(
          (await configure(e.id, { opensAt: new Date(Date.now() + hour / 2).toISOString() }))
            .statusCode,
          200,
        );
        assert.equal((await state(u, e.registrations[0])).json().state, 'waiting');
        assert.equal((await confirm(u, e.registrations[0])).statusCode, 409);
        await configure(e.id, { expectedVersion: 1 });
        await owner.query(
          "UPDATE event_attendance_settings SET opens_at=now()-interval '2 hours',closes_at=now()-interval '1 minute' WHERE event_id=$1",
          [e.id],
        );
        assert.equal((await state(u, e.registrations[0])).json().state, 'closed');
        assert.equal((await confirm(u, e.registrations[0])).statusCode, 409);
        assert.equal((await configure(e.id, { expectedVersion: 2 })).statusCode, 409);
        assert.equal((await report(e.id)).json().totals.absent, 1);
        const cancelled = await event([u]);
        await configure(cancelled.id);
        assert.equal(
          (await call(staff, '/api/inscricoes/' + cancelled.registrations[0] + '/cancelar', {}))
            .statusCode,
          200,
        );
        assert.equal((await confirm(u, cancelled.registrations[0])).statusCode, 409);
        const eventCancelled = await event([u]);
        await configure(eventCancelled.id);
        await owner.query("UPDATE events SET status='cancelled' WHERE id=$1", [eventCancelled.id]);
        assert.equal((await confirm(u, eventCancelled.registrations[0])).statusCode, 409);
      },
    );
    await t.test(
      'fechamento definitivo gera ausentes, preserva canceladas e impede reabertura',
      async () => {
        const users = await Promise.all([user(), user(), user()]),
          e = await event(users);
        await configure(e.id);
        await confirm(users[0], e.registrations[0]);
        await call(staff, '/api/inscricoes/' + e.registrations[2] + '/cancelar', {});
        assert.deepEqual((await report(e.id)).json().totals, {
          total: 3,
          registered: 2,
          present: 1,
          absent: 0,
          pending: 1,
          cancelled: 1,
        });
        assert.equal((await end(e.id, 99)).statusCode, 409);
        assert.equal((await end(e.id)).statusCode, 200);
        assert.equal((await end(e.id)).json().replayed, true);
        assert.deepEqual((await report(e.id)).json().totals, {
          total: 3,
          registered: 2,
          present: 1,
          absent: 1,
          pending: 0,
          cancelled: 1,
        });
        assert.equal((await confirm(users[1], e.registrations[1])).statusCode, 409);
        assert.equal((await configure(e.id, { expectedVersion: 2 })).statusCode, 409);
        assert.equal(
          (await call(staff, '/api/inscricoes/' + e.registrations[1] + '/cancelar', {})).statusCode,
          409,
        );
        assert.equal(
          (await call(users[1], '/api/minhas-inscricoes/' + e.registrations[1] + '/cancelar', {}))
            .statusCode,
          409,
        );
        assert.equal((await confirm(users[0], e.registrations[0])).json().replayed, true);
      },
    );
    await t.test(
      'não permite encerrar antes do evento nem abrir presença para rascunho',
      async () => {
        const e = await event([], false, false);
        assert.equal(
          (await configure(e.id, { closesAt: new Date(Date.now() + hour * 49).toISOString() }))
            .statusCode,
          200,
        );
        assert.equal((await end(e.id)).statusCode, 409);
        await owner.query("UPDATE events SET status='draft' WHERE id=$1", [e.id]);
        assert.equal((await configure(e.id, { expectedVersion: 1 })).statusCode, 409);
      },
    );
    await t.test(
      'relatório e exportação usam órgão e setor da inscrição e escopo do gestor',
      async () => {
        const users = await Promise.all([
            user(),
            user(ids.aurora, ids.sectorA2),
            user(ids.horizonte, ids.sectorB),
          ]),
          e = await event(users);
        await configure(e.id);
        await confirm(users[0], e.registrations[0]);
        await end(e.id);
        assert.equal((await report(e.id, manager)).json().totals.registered, 2);
        assert.equal((await report(e.id, sectorManager)).json().totals.registered, 1);
        assert.equal(
          (await report(e.id, manager, '&organizationId=' + ids.horizonte)).json().items.length,
          0,
        );
        assert.equal(
          (await report(e.id, sectorManager, '&sectorId=' + ids.sectorA2)).json().items.length,
          0,
        );
        assert.equal(
          (await report(e.id, admin, '&attendance=absent&organizationId=' + ids.aurora)).json()
            .items[0].id,
          e.registrations[1],
        );
        const csv = await call(manager, '/api/presencas/exportar', { eventId: e.id });
        assert.equal(csv.statusCode, 200, csv.body);
        assert.ok(csv.body.includes('Ausente') && csv.body.includes('Consolidado'));
        assert.ok(!csv.body.includes('Horizonte'));
        assert.equal((await call(common, '/api/presencas/relatorio')).statusCode, 403);
        assert.equal((await call(common, '/api/presencas/exportar', {})).statusCode, 403);
        assert.equal((await call(common, '/api/presencas/filtros')).statusCode, 403);
        const pickers = (await call(sectorManager, '/api/presencas/filtros')).json();
        assert.deepEqual(
          pickers.sectors.map((s: any) => s.id),
          [ids.sectorA],
        );
      },
    );
    await t.test('filtros, totais e paginação não mostram outras inscrições', async () => {
      const users = await Promise.all([user(), user()]),
        e = await event(users);
      await configure(e.id);
      await confirm(users[0], e.registrations[0]);
      const first = (await report(e.id, admin, '&limit=1')).json();
      assert.equal(first.items.length, 1);
      assert.equal(first.nextOffset, 1);
      assert.equal(first.totals.total, 2);
      assert.equal((await report(e.id, admin, '&limit=1&offset=1')).json().items.length, 1);
      assert.equal((await report(e.id, admin, '&attendance=present')).json().totals.total, 1);
      assert.equal((await report(e.id, admin, '&q=Analista')).json().totals.total, 2);
      assert.equal((await report(e.id, admin, '&q=sem-resultado')).json().totals.total, 0);
    });
    await t.test(
      'evento restrito permite presença do próprio gestor inscrito; comum sem vínculo não contorna',
      async () => {
        const u = await user(ids.aurora, ids.sectorA, 'manager'),
          commonUser = await user(),
          e = await event([u, commonUser], true);
        await configure(e.id);
        assert.equal((await confirm(u, e.registrations[0])).statusCode, 200);
        assert.equal((await confirm(commonUser, e.registrations[1])).statusCode, 403);
        assert.equal(
          (await call(commonUser, '/api/minhas-inscricoes'))
            .json()
            .items.some((r: any) => r.event_id === e.id),
          true,
        );
        await owner.query("UPDATE memberships SET status='revoked' WHERE person_id=$1", [u.id]);
        assert.equal((await state(u, e.registrations[0])).statusCode, 200);
        assert.equal((await confirm(u, e.registrations[0])).statusCode, 403);
      },
    );
    await t.test(
      'conta bloqueada, ausência de sessão e falta de CSRF não confirmam presença',
      async () => {
        const u = await user(),
          e = await event([u]);
        await configure(e.id);
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: '/api/minhas-inscricoes/' + e.registrations[0] + '/presenca',
              headers: { origin, cookie: u.cookie },
              payload: { code: 'PRGD-2026' },
            })
          ).statusCode,
          403,
        );
        assert.equal(
          (await app.inject({ url: '/api/minhas-inscricoes/' + e.registrations[0] + '/presenca' }))
            .statusCode,
          401,
        );
        await owner.query("UPDATE access_accounts SET status='blocked' WHERE person_id=$1", [u.id]);
        assert.equal((await confirm(u, e.registrations[0])).statusCode, 401);
      },
    );
    await t.test(
      'confirmações concorrentes são idempotentes e geram uma única auditoria',
      async () => {
        const u = await user(),
          e = await event([u]);
        await configure(e.id);
        const rs = await Promise.all([
          confirm(u, e.registrations[0]),
          confirm(u, e.registrations[0]),
        ]);
        assert.deepEqual(
          rs.map((r) => r.statusCode),
          [200, 200],
        );
        assert.deepEqual(rs.map((r) => r.json().replayed).sort(), [false, true]);
        assert.equal(
          Number(
            (await owner.query('SELECT count(*) FROM event_attendances WHERE event_id=$1', [e.id]))
              .rows[0].count,
          ),
          1,
        );
        assert.equal(
          Number(
            (
              await owner.query(
                "SELECT count(*) FROM audit_events WHERE resource_id=$1 AND action='attendance.confirmed'",
                [e.registrations[0]],
              )
            ).rows[0].count,
          ),
          1,
        );
        for (const actor of [u, staff])
          assert.equal(
            (
              await call(
                actor,
                (actor === u ? '/api/minhas-inscricoes/' : '/api/inscricoes/') +
                  e.registrations[0] +
                  '/cancelar',
                {},
              )
            ).statusCode,
            409,
          );
      },
    );
    await t.test(
      'disputa com cancelamento ou encerramento mantém inscrição e presença consistentes',
      async () => {
        for (const mode of ['cancel', 'end']) {
          const u = await user(),
            e = await event([u]);
          await configure(e.id);
          const [presence] = await Promise.all([
            confirm(u, e.registrations[0]),
            mode === 'end'
              ? end(e.id)
              : call(staff, '/api/inscricoes/' + e.registrations[0] + '/cancelar', {}),
          ]);
          assert.ok([200, 409].includes(presence.statusCode), presence.body);
          const rows = (await report(e.id)).json().items;
          assert.ok(rows.length === 1);
          assert.ok(!(rows[0].status === 'cancelled' && rows[0].confirmed_at));
          if (presence.statusCode === 200) assert.equal(rows[0].attendance_status, 'present');
        }
      },
    );
    await t.test(
      'falha de auditoria desfaz a presença; runtime não pode alterar ou apagar o registro',
      async () => {
        const u = await user(),
          e = await event([u]);
        await configure(e.id);
        await owner.query(
          "CREATE FUNCTION fail_attendance_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='attendance.confirmed' THEN RAISE EXCEPTION 'test rollback'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_attendance_test BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION fail_attendance_test();",
        );
        try {
          assert.equal((await confirm(u, e.registrations[0])).statusCode, 500);
          assert.equal((await report(e.id)).json().totals.present, 0);
        } finally {
          await owner.query(
            'DROP TRIGGER fail_attendance_test ON audit_events; DROP FUNCTION fail_attendance_test()',
          );
        }
        assert.equal((await confirm(u, e.registrations[0])).statusCode, 200);
        await assert.rejects(
          db.query('DELETE FROM event_attendances WHERE registration_id=$1', [e.registrations[0]]),
        );
        await assert.rejects(
          db.query('UPDATE event_attendances SET confirmed_at=now() WHERE registration_id=$1', [
            e.registrations[0],
          ]),
        );
      },
    );
    await t.test('CSV protege fórmulas e inclui data e cargo, sem código ou segredo', async () => {
      const u = await user(),
        e = await event([u]);
      await configure(e.id);
      await confirm(u, e.registrations[0]);
      await end(e.id);
      await owner.query("UPDATE people SET full_name='=FORMULA()' WHERE id=$1", [u.id]);
      const csv = await call(admin, '/api/presencas/exportar', {
        eventId: e.id,
        attendance: 'present',
      });
      assert.equal(csv.statusCode, 200, csv.body);
      assert.ok(csv.body.includes("'=FORMULA()"));
      assert.ok(csv.body.includes('Analista de TIC'));
      assert.ok(csv.body.includes('Confirmada em (UTC)'));
      assert.ok(!csv.body.includes('PRGD-2026') && !csv.body.includes('code_hash'));
    });
    await t.test(
      'código fixo legado continua válido até a conversão explícita, preservando a presença',
      async () => {
        const u = await user(),
          e = await event([u]),
          salt = 'ab'.repeat(16),
          code = 'PRGD-2026';
        await owner.query(
          `INSERT INTO event_attendance_settings(event_id,code_hash,code_salt,version,opens_at,closes_at,updated_by)
        VALUES($1,$2,$3,1,now()-interval '1 hour',now()+interval '1 hour',$4)`,
          [
            e.id,
            createHash('sha256')
              .update(salt + ':' + code)
              .digest('hex'),
            salt,
            ids.staff,
          ],
        );
        assert.equal((await state(u, e.registrations[0])).json().codeMode, 'static');
        assert.equal(
          (await call(staff, '/api/eventos/' + e.id + '/presenca/projecao')).json().state,
          'legacy',
        );
        assert.equal((await confirm(u, e.registrations[0], code)).statusCode, 200);
        assert.equal((await configure(e.id, { expectedVersion: 1 })).statusCode, 200);
        assert.equal((await state(u, e.registrations[0])).json().state, 'present');
        assert.match(await projectedCode(e.id), /^\d{6}$/);
      },
    );
    await t.test(
      'destino do QR só resolve a própria inscrição e aceita vínculo aprovado sem contexto selecionado',
      async () => {
        const u = await user(ids.aurora, ids.sectorA, 'manager'),
          other = await user(),
          e = await event([u], true);
        await configure(e.id);
        assert.equal(
          (await call(other, '/api/presenca/' + e.id + '/minha-inscricao')).statusCode,
          404,
        );
        assert.equal(
          (await app.inject({ url: '/api/presenca/' + e.id + '/minha-inscricao' })).statusCode,
          401,
        );
        const grant = await call(admin, '/api/vinculos', {
          personId: u.id,
          organizationId: ids.horizonte,
          sectorId: null,
          role: 'manager',
          validUntil: null,
        });
        assert.equal(grant.statusCode, 200, grant.body);
        await owner.query('UPDATE sessions SET active_membership_id=NULL WHERE person_id=$1', [
          u.id,
        ]);
        const landing = await call(u, '/api/presenca/' + e.id + '/minha-inscricao');
        assert.equal(landing.statusCode, 200, landing.body);
        assert.equal(landing.json().registrationId, e.registrations[0]);
        assert.equal((await confirm(u, e.registrations[0])).statusCode, 200);
        assert.equal(
          (
            await owner.query('SELECT active_membership_id FROM sessions WHERE person_id=$1', [
              u.id,
            ])
          ).rows[0].active_membership_id,
          null,
        );
      },
    );
    await t.test(
      'liberação imediata exige equipe, audita horário real e inicia código mesmo com abertura futura',
      async () => {
        const u = await user(),
          e = await event([u]);
        const future = new Date(Date.now() + hour / 2).toISOString();
        assert.equal((await configure(e.id, { opensAt: future })).statusCode, 200);
        assert.equal((await state(u, e.registrations[0])).json().state, 'waiting');
        assert.equal(
          (
            await configure(
              e.id,
              { expectedVersion: 1, opensAt: future, releaseNow: true },
              manager,
            )
          ).statusCode,
          403,
        );
        assert.equal(
          (await configure(e.id, { expectedVersion: 1, opensAt: future, releaseNow: true }))
            .statusCode,
          200,
        );
        assert.equal((await state(u, e.registrations[0])).json().state, 'available');
        assert.match(await projectedCode(e.id), /^\d{6}$/);
      },
    );
    await t.test(
      'término finaliza evento, bloqueia presença e consolida ausentes sem depender da janela antiga',
      async () => {
        const u = await user(),
          e = await event([u]);
        await configure(e.id);
        await owner.query("UPDATE events SET ends_at=now()-interval '1 minute' WHERE id=$1", [
          e.id,
        ]);
        assert.equal((await state(u, e.registrations[0])).json().state, 'closed');
        assert.equal((await confirm(u, e.registrations[0])).statusCode, 409);
        assert.equal((await report(e.id)).json().totals.absent, 1);
        assert.equal(
          (await call(staff, '/api/eventos/' + e.id + '/presenca/projecao')).json().code,
          null,
        );
        assert.equal(
          (await call(manager, '/api/presencas/acompanhamento?eventId=' + e.id)).statusCode,
          404,
        );
        const live = await call(staff, '/api/presencas/acompanhamento?eventId=' + e.id);
        assert.equal(live.statusCode, 200, live.body);
        assert.equal(live.json().event.lifecycle, 'finished');
        assert.equal(live.json().registered, 1);
        assert.equal(live.json().presence, 'closed');
        assert.equal(
          (await call(common, '/api/presencas/acompanhamento?eventId=' + e.id)).statusCode,
          403,
        );
        assert.equal(
          (await call(await login(ids.managerB), '/api/presencas/acompanhamento?eventId=' + e.id))
            .statusCode,
          404,
        );
      },
    );
    await t.test(
      'gráficos agregam todas as páginas, eventos e unidades sem ampliar o acesso',
      async () => {
        const a = await user(),
          b = await user(),
          c = await user(),
          d = await user(ids.horizonte, ids.sectorB);
        const e = await event([a, b, c, d]),
          other = await event([a]);
        await configure(e.id);
        assert.equal((await confirm(a, e.registrations[0])).statusCode, 200);
        await owner.query(
          "UPDATE registrations SET status='cancelled',cancelled_at=now(),cancelled_by=created_by WHERE id=$1",
          [e.registrations[2]],
        );
        const r = (await report(e.id, admin, '&limit=1')).json();
        assert.equal(r.items.length, 1);
        assert.equal(r.nextOffset, 1);
        assert.deepEqual(r.totals, {
          total: 4,
          registered: 3,
          present: 1,
          absent: 0,
          pending: 2,
          cancelled: 1,
        });
        assert.equal(r.charts.events.length, 1);
        assert.equal(r.charts.events[0].id, e.id);
        assert.equal(r.charts.events[0].registered, 3);
        assert.equal(r.charts.organizations.length, 2);
        assert.equal(r.charts.sectors.length, 2);
        const own = (await report(e.id, manager)).json();
        assert.equal(own.charts.organizations.length, 1);
        assert.equal(own.charts.organizations[0].id, ids.aurora);
        assert.equal(own.charts.organizations[0].registered, 2);
        assert.equal(own.charts.organizations[0].cancelled, 1);
        const narrowed = (await report(e.id, manager, '&organizationId=' + ids.horizonte)).json();
        assert.deepEqual(narrowed.charts, { events: [], organizations: [], sectors: [] });
        const filtered = (await report(e.id, admin, '&attendance=present')).json();
        assert.equal(filtered.charts.events[0].registered, 1);
        assert.equal(filtered.charts.events[0].present, 1);
        const all = (await call(admin, '/api/presencas/relatorio?limit=1')).json();
        assert.ok(all.charts.events.some((g: any) => g.id === other.id));
        assert.ok(all.charts.events.some((g: any) => g.id === e.id));
        const partial = await call(manager, '/api/presencas/imprimir', { eventId: e.id });
        assert.match(partial.body, /PARCIAL/);
        assert.match(partial.body, /Indicadores gráficos/);
        assert.match(partial.body, /Distribuição institucional/);
        assert.match(partial.body, /Relação detalhada dos participantes/);
        assert.match(partial.body, /2 inscritos, 1 presentes, 0 não presentes, 1 aguardando/);
        assert.ok(!partial.body.includes(d.id));
        const emissionId = partial.body.match(
          /Identificador da emissão:<\/strong> ([a-f0-9-]+)/,
        )![1];
        assert.equal(
          (
            await owner.query(
              "SELECT count(*)::int AS n FROM audit_events WHERE resource_id=$1 AND action='attendance.printed'",
              [emissionId],
            )
          ).rows[0].n,
          1,
        );
        await owner.query("UPDATE events SET ends_at=now()-interval '1 minute' WHERE id=$1", [
          e.id,
        ]);
        const closed = (await report(e.id, admin)).json();
        assert.equal(closed.charts.events[0].pending, 0);
        assert.equal(closed.charts.events[0].absent, 2);
        assert.equal(closed.charts.events[0].registered, 3);
        const final = await call(admin, '/api/presencas/imprimir', { eventId: e.id });
        assert.match(final.body, /CONSOLIDADO/);
        assert.match(final.body, /3 inscritos, 1 presentes, 2 não presentes, 0 aguardando/);
        const empty = await call(admin, '/api/presencas/imprimir', {
          eventId: e.id,
          q: 'nenhum-' + randomUUID(),
          organizationId: ids.aurora,
        });
        assert.match(empty.body, /SEM REGISTROS/);
        assert.match(empty.body, /Nenhuma inscrição encontrada/);
        assert.match(empty.body, /Órgão: Órgão Aurora/);
        assert.equal(
          (await call(common, '/api/presencas/relatorio?eventId=' + e.id)).statusCode,
          403,
        );
      },
    );
    await t.test(
      'relatório imprimível aplica filtros e escopo e escapa conteúdo HTML',
      async () => {
        const a = await user(),
          b = await user(ids.horizonte, ids.sectorB),
          e = await event([a, b]);
        await configure(e.id);
        await owner.query('UPDATE people SET full_name=$2 WHERE id=$1', [
          a.id,
          '<script>alert(1)</script>',
        ]);
        const printable = await call(manager, '/api/presencas/imprimir', { eventId: e.id });
        assert.equal(printable.statusCode, 200, printable.body);
        assert.match(printable.headers['content-type']!, /text\/html/);
        assert.ok(printable.body.includes('&lt;script&gt;'));
        assert.ok(!printable.body.includes('<script>'));
        assert.ok(!printable.body.includes('Horizonte'));
        assert.equal((await call(common, '/api/presencas/imprimir', {})).statusCode, 403);
        assert.match(printable.body, /alt="ATI"|institutional-ati/);
        assert.match(printable.body, /alt="GRGD"/);
        const pdf = await call(manager, '/api/presencas/pdf', { eventId: e.id });
        assert.equal(pdf.statusCode, 200, pdf.body.slice(0, 120));
        assert.match(String(pdf.headers['content-type']), /^application\/pdf/);
        const pages = await pdfText(pdf.rawPayload),
          text = pages.join(' ');
        assert.ok(text.replace(/\s+/g, '').includes('<script>alert(1)</script>'));
        assert.ok(!pdf.rawPayload.includes(Buffer.from('/JavaScript')));
        assert.ok(!text.includes('Horizonte'));
        assert.ok(text.includes('Relatório de participação'));
        for (let n = 0; n < pages.length; n++)
          assert.ok(pages[n].includes(`Página ${n + 1} de ${pages.length}`));
        assert.equal((await call(common, '/api/presencas/pdf', {})).statusCode, 403);
        const denied = await app.inject({
          method: 'POST',
          url: '/api/presencas/pdf',
          headers: { origin, cookie: manager.cookie },
          payload: { eventId: e.id },
        });
        assert.equal(denied.statusCode, 403);
        assert.equal(
          (
            await owner.query(
              "SELECT count(*)::int AS n FROM audit_events WHERE action='attendance.pdf_exported' AND details->'filters'->>'eventId'=$1",
              [e.id],
            )
          ).rows[0].n,
          1,
        );
      },
    );
    await t.test('término é validado e eventos legados mantêm data desconhecida', async () => {
      const e = await event([]);
      const record = (await call(staff, '/api/eventos/' + e.id + '/edicao')).json();
      assert.equal(record.ends_at, null);
      const starts = new Date(Date.now() + hour * 2).toISOString();
      const body = {
        title: 'Evento com término ' + randomUUID(),
        description: 'Descrição da programação e término.',
        startsAt: starts,
        endsAt: new Date(Date.now() + hour).toISOString(),
        registrationOpensAt: new Date(Date.now() - hour).toISOString(),
        registrationClosesAt: starts,
        location: 'Sala de testes',
        capacity: 10,
        audience: 'all',
        responsibleId: ids.staff,
      };
      assert.equal((await call(staff, '/api/eventos', body)).statusCode, 400);
      const valid = await call(staff, '/api/eventos/publicar', {
        ...body,
        endsAt: new Date(Date.now() + hour * 3).toISOString(),
      });
      assert.equal(valid.statusCode, 200, valid.body);
      const id = valid.json().id;
      await owner.query(
        "UPDATE events SET registration_opens_at=now()-interval '4 hours',registration_closes_at=now()-interval '3 hours',starts_at=now()-interval '2 hours',ends_at=now()-interval '1 hour',status='closed' WHERE id=$1",
        [id],
      );
      const current = (await call(staff, '/api/eventos/' + id + '/edicao')).json();
      const edit = await call(staff, '/api/eventos/' + id + '/editar', {
        expectedVersion: current.version,
        reason: 'Tentar reabrir o evento finalizado',
        data: {
          ...body,
          startsAt: current.starts_at,
          registrationOpensAt: current.registration_opens_at,
          registrationClosesAt: current.registration_closes_at,
          status: 'closed',
          endsAt: new Date(Date.now() + hour).toISOString(),
        },
      });
      assert.equal(edit.statusCode, 409, edit.body);
    });
  } finally {
    await app.close();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});
