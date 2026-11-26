import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';
const origin = 'http://localhost:5173';
// accounts.test.ts precisa executar primeiro: exercita a migração legada no banco nativo compartilhado.
void test('Eventos editáveis, públicos por perfil e inscrição pessoal autorizada', async (t) => {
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
  const day = 86400000;
  const data = (extra: Record<string, unknown> = {}) => ({
    title: 'Evento elegível ' + randomUUID(),
    description: 'Encontro para conferir o público autorizado.',
    startsAt: new Date(Date.now() + day * 3).toISOString(),
    registrationOpensAt: new Date(Date.now() - day).toISOString(),
    registrationClosesAt: new Date(Date.now() + day * 2).toISOString(),
    location: 'Sala de testes',
    capacity: 10,
    audience: 'restricted',
    organizationIds: [ids.aurora],
    sectorIds: [],
    jobTitles: [],
    eligibleProfiles: ['nsi_manager'],
    responsibleId: ids.staff,
    status: 'open',
    ...extra,
  });
  async function create(extra: Record<string, unknown> = {}) {
    const { status: _status, ...body } = data(extra);
    const r = await call(staff, '/api/eventos/publicar', body);
    assert.equal(r.statusCode, 200, r.body);
    return r.json().id as string;
  }
  async function record(id: string) {
    const r = await call(admin, '/api/eventos/' + id + '/edicao');
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  }
  function payload(r: any) {
    return {
      title: r.title,
      description: r.description,
      startsAt: r.starts_at,
      registrationOpensAt: r.registration_opens_at,
      registrationClosesAt: r.registration_closes_at,
      location: r.location,
      capacity: r.capacity,
      audience: r.audience,
      organizationIds: r.organization_ids,
      sectorIds: r.sector_ids,
      jobTitles: r.job_titles,
      eligibleProfiles: r.eligible_profiles,
      responsibleId: r.responsible_id,
      status: r.status,
    };
  }
  async function edit(id: string, patch: Record<string, unknown> = {}, u = staff) {
    const r = await record(id);
    return call(u, '/api/eventos/' + id + '/editar', {
      expectedVersion: r.version,
      reason: 'Revisão do público e da programação',
      data: { ...payload(r), ...patch },
    });
  }
  async function user(kind = 'nsi_manager', org = ids.aurora, sector = ids.sectorA, job = '') {
    const name = 'Participação ' + randomUUID(),
      email = randomUUID() + '@teste.example';
    const a = await call(admin, '/api/contas', { personMode: 'new', name });
    assert.equal(a.statusCode, 200, a.body);
    const id = a.json().personId as string;
    if (kind === 'sector_manager') {
      await owner.query(
        "INSERT INTO memberships(id,person_id,organization_id,sector_id,role,status,approved_by) VALUES($1,$2,$3,$4,'manager','active',$5)",
        [randomUUID(), id, org, sector, ids.admin],
      );
    } else if (kind !== 'common') {
      const g = await call(admin, '/api/vinculos', {
        personId: id,
        organizationId: org,
        sectorId: null,
        role: ['admin', 'grgd'].includes(kind) ? kind : 'manager',
        validUntil: null,
      });
      assert.equal(g.statusCode, 200, g.body);
    }
    const loginState = await login(id);
    const saved = await call(loginState, '/api/meu-cadastro/salvar', {
      name,
      phone: '81999991234',
      workEmail: email,
      registrationNumber: '',
      organizationId: org,
      sectorId: sector,
    });
    assert.equal(saved.statusCode, 200, saved.body);
    let participantId: string | undefined;
    if (job) {
      participantId = randomUUID();
      await owner.query(
        'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email,job_title,affiliation_verified)VALUES($1,$2,$3,$4,$5,$6,false)',
        [participantId, id, org, sector, email, job],
      );
    }
    return { ...loginState, id, email, participantId };
  }
  type User = Awaited<ReturnType<typeof user>>;
  const own = (u: Login, id: string, key = randomUUID()) =>
    call(u, '/api/eventos/' + id + '/inscricao-pessoal', { requestKey: key });
  async function participant(u: User, verified = true) {
    if (u.participantId) {
      await owner.query('UPDATE participants SET affiliation_verified=$2 WHERE id=$1', [
        u.participantId,
        verified,
      ]);
      return u.participantId;
    }
    const p = (await owner.query('SELECT * FROM professional_profiles WHERE person_id=$1', [u.id]))
      .rows[0];
    const id = randomUUID();
    await owner.query(
      'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email,affiliation_verified)VALUES($1,$2,$3,$4,$5,$6)',
      [id, u.id, p.organization_id, p.sector_id, p.work_email, verified],
    );
    u.participantId = id;
    return id;
  }
  const managed = (id: string, p: string, u = staff) =>
    call(u, '/api/eventos/' + id + '/inscricoes', { participantId: p, requestKey: randomUUID() });
  try {
    await t.test('horários por dia persistem na edição e na agenda pública', async () => {
      const date = (offset: number) =>
        new Date(Date.now() + day * offset).toLocaleDateString('sv-SE', {
          timeZone: 'America/Recife',
        });
      const startsAt = date(3) + 'T12:00:00.000Z';
      const daySchedule = [
        { startsAt, endsAt: date(3) + 'T15:00:00.000Z' },
        { startsAt: date(5) + 'T17:30:00.000Z', endsAt: date(5) + 'T21:00:00.000Z' },
      ];
      const id = await create({
        audience: 'all', organizationIds: [], eligibleProfiles: [], startsAt, daySchedule,
      });
      const saved = await record(id);
      assert.deepEqual(saved.day_schedule, daySchedule);
      assert.deepEqual(saved.additional_days, [date(5)]);
      assert.equal(saved.ends_at, daySchedule[1].endsAt);
      const detail = await call(common, '/api/area-eventos/' + id);
      assert.equal(detail.statusCode, 200, detail.body);
      assert.deepEqual(detail.json().event.day_schedule, daySchedule);

      const unchanged = await edit(id, { title: 'Programação preservada' });
      assert.equal(unchanged.statusCode, 200, unchanged.body);
      assert.deepEqual((await record(id)).day_schedule, daySchedule);
      for (const schedule of [
        [daySchedule[0], { ...daySchedule[1], endsAt: date(5) + 'T16:00:00.000Z' }],
        [daySchedule[0], { ...daySchedule[1], endsAt: date(6) + 'T04:00:00.000Z' }],
        [daySchedule[0], daySchedule[0]],
      ]) {
        const response = await edit(id, { daySchedule: schedule });
        assert.equal(response.statusCode, 400, response.body);
      }
      assert.deepEqual((await record(id)).day_schedule, daySchedule);

      const legacy = await create({ startsAt, additionalDays: [date(5)] });
      const oldEnd = (await record(legacy)).ends_at;
      const legacyEdit = await edit(legacy, { title: 'Agenda antiga preservada' });
      assert.equal(legacyEdit.statusCode, 200, legacyEdit.body);
      assert.equal((await record(legacy)).day_schedule, null);
      assert.equal((await record(legacy)).ends_at, oldEnd);
    });
    await t.test('agenda rejeita dias inválidos, capa externa e local indisponível', async () => {
      const future = (offset: number) =>
        new Date(Date.now() + offset * day).toLocaleDateString('sv-SE', {
          timeZone: 'America/Recife',
        });
      for (const extra of [
        { additionalDays: [future(2)] },
        { additionalDays: [future(5), future(5)] },
        { additionalDays: ['2027-02-30'] },
        { coverImage: 'https://example.invalid/capa.png' },
        { venueId: randomUUID() },
      ]) {
        const { status: _status, ...body } = data(extra);
        const result = await call(staff, '/api/eventos/publicar', body);
        assert.equal(result.statusCode, 400, result.body);
      }
    });
    await t.test(
      'rotas de rascunhos retiradas preservam os dados legados sem exposição ou conversão',
      async () => {
        const id = randomUUID();
        const archived = { title: 'Planejamento legado preservado', description: '' };
        await owner.query(
          'INSERT INTO event_drafts(id,data,created_by,updated_by)VALUES($1,$2,$3,$3)',
          [id, JSON.stringify(archived), ids.staff],
        );
        for (const actor of [admin, staff, manager, common]) {
          for (const path of ['/api/eventos/rascunhos', '/api/eventos/rascunhos/' + id])
            assert.equal((await call(actor, path)).statusCode, 404);
          for (const path of [
            '/api/eventos/rascunhos',
            '/api/eventos/rascunhos/' + id,
            ...['criar', 'publicar', 'excluir'].map(
              (action) => '/api/eventos/rascunhos/' + id + '/' + action,
            ),
          ])
            assert.equal(
              (await call(actor, path, { expectedVersion: 1, data: archived })).statusCode,
              404,
            );
        }
        assert.equal((await app.inject({ url: '/api/eventos/rascunhos/' + id })).statusCode, 404);
        const row = (await owner.query('SELECT data,version FROM event_drafts WHERE id=$1', [id]))
          .rows[0];
        assert.deepEqual(row.data, archived);
        assert.equal(row.version, 1);
        assert.equal((await owner.query('SELECT 1 FROM events WHERE id=$1', [id])).rows.length, 0);
        assert.equal(
          (await call(staff, '/api/eventos?q=' + encodeURIComponent(archived.title))).json().items
            .length,
          0,
        );
        assert.equal(
          (await call(common, '/api/area-eventos?q=' + encodeURIComponent(archived.title))).json()
            .items.length,
          0,
        );
      },
    );
    await t.test('evento publicado não retorna a não publicado', async () => {
      const id = await create();
      const response = await edit(id, { status: 'draft' });
      assert.equal(response.statusCode, 409, response.body);
      assert.equal((await record(id)).status, 'open');
    });
    await t.test('criar mantém o evento invisível até a publicação explícita', async () => {
      const { status: _status, ...body } = data({
        audience: 'all',
        organizationIds: [],
        eligibleProfiles: [],
      });
      const created = await call(staff, '/api/eventos', body);
      assert.equal(created.statusCode, 200, created.body);
      const id = created.json().id;
      assert.equal((await record(id)).status, 'draft');
      assert.equal(
        (
          await call(
            staff,
            '/api/eventos?publication=unpublished&q=' + encodeURIComponent(body.title),
          )
        ).json().items[0].id,
        id,
      );
      assert.equal(
        (
          await call(
            staff,
            '/api/eventos?publication=published&q=' + encodeURIComponent(body.title),
          )
        ).json().items.length,
        0,
      );
      assert.equal(
        (await call(manager, '/api/eventos?q=' + encodeURIComponent(body.title))).json().items
          .length,
        0,
      );
      assert.equal(
        (await call(common, '/api/area-eventos?q=' + encodeURIComponent(body.title))).json().items
          .length,
        0,
      );
      assert.equal((await call(common, '/api/area-eventos/' + id)).statusCode, 404);
      assert.equal((await own(manager, id)).statusCode, 403);
      assert.equal(
        (await call(staff, '/api/eventos', { ...body, status: 'open' })).statusCode,
        400,
      );
      const initial = await record(id);
      const incomplete = await call(staff, '/api/eventos', { ...body, description: '' });
      assert.equal(incomplete.statusCode, 400);
      const prepared = await call(admin, '/api/eventos/' + id + '/editar', {
        expectedVersion: initial.version,
        reason: 'Preparação antes da publicação',
        data: { ...body, description: 'X', status: 'draft' },
      });
      assert.equal(prepared.statusCode, 200, prepared.body);
      body.description = 'X';
      const preparedRecord = await record(id);
      assert.equal(preparedRecord.status, 'draft');
      assert.equal(preparedRecord.description, 'X');
      assert.equal(preparedRecord.version, initial.version + 1);
      assert.equal((await call(manager, '/api/eventos/' + id + '/edicao')).statusCode, 403);
      const stale = await call(staff, '/api/eventos/' + id + '/editar', {
        expectedVersion: initial.version,
        reason: 'Versão anterior',
        data: { ...body, status: 'draft' },
      });
      assert.equal(stale.statusCode, 409);
      assert.equal((await call(common, '/api/area-eventos/' + id)).statusCode, 404);
      const before = await record(id);
      assert.equal(
        (
          await call(staff, '/api/eventos/' + id + '/editar', {
            expectedVersion: before.version,
            reason: 'Tentativa de divulgação pela edição',
            data: { ...body, status: 'open' },
          })
        ).statusCode,
        409,
      );
      assert.equal(
        (
          await call(manager, '/api/eventos/' + id + '/publicar', {
            expectedVersion: before.version,
            data: body,
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await call(staff, '/api/eventos/' + id + '/publicar', {
            expectedVersion: before.version + 1,
            data: body,
          })
        ).statusCode,
        409,
      );
      const published = await call(staff, '/api/eventos/' + id + '/publicar', {
        expectedVersion: before.version,
        data: body,
      });
      assert.equal(published.statusCode, 200, published.body);
      assert.equal((await record(id)).status, 'open');
      assert.equal(
        (
          await call(
            staff,
            '/api/eventos?publication=published&q=' + encodeURIComponent(body.title),
          )
        ).json().items[0].id,
        id,
      );
      assert.equal(
        (await call(manager, '/api/eventos?q=' + encodeURIComponent(body.title))).json().items[0]
          .id,
        id,
      );
      assert.equal(
        (await call(common, '/api/area-eventos?q=' + encodeURIComponent(body.title))).json()
          .items[0].id,
        id,
      );
      assert.equal(
        (
          await call(staff, '/api/eventos/' + id + '/publicar', {
            expectedVersion: before.version,
            data: body,
          })
        ).statusCode,
        409,
      );
      assert.equal((await edit(id, { status: 'draft' })).statusCode, 409);
    });
    await t.test(
      'migração preserva eventos anteriores sem restringir perfis automaticamente',
      async () => {
        const r = await record(ids.event);
        assert.equal(r.version, 1);
        assert.deepEqual(r.eligible_profiles, []);
        assert.equal((await call(common, '/api/area-eventos')).statusCode, 200);
      },
    );
    await t.test(
      'criação valida público e perfis e recusa concessões por parâmetros extras',
      async () => {
        const id = await create({ eligibleProfiles: ['nsi_manager', 'nsi_manager'] });
        assert.deepEqual((await record(id)).eligible_profiles, ['nsi_manager']);
        for (const patch of [
          { eligibleProfiles: ['common'] },
          { eligibleProfiles: ['root'] },
          { eligibleProfiles: ['sector_manager'] },
          { audience: 'all' },
          { organizationIds: [] },
          { sectorIds: [ids.sectorB] },
          { role: 'admin' },
        ]) {
          const { status: _status, ...body } = data(patch);
          assert.equal((await call(staff, '/api/eventos/publicar', body)).statusCode, 400);
        }
        const { status: _status, ...managerBody } = data();
        assert.equal((await call(manager, '/api/eventos', managerBody)).statusCode, 403);
      },
    );
    await t.test('catálogo, resumo e seletor respeitam o perfil e o escopo do gestor', async () => {
      const title = 'Público por perfil ' + randomUUID(),
        id = await create({
          title,
          eligibleProfiles: ['nsi_manager'],
          sectorIds: [ids.sectorA],
        });
      await owner.query("UPDATE event_profiles SET profile='sector_manager' WHERE event_id=$1", [
        id,
      ]);
      assert.equal(
        (await call(manager, '/api/eventos?q=' + encodeURIComponent(title))).json().items.length,
        0,
      );
      assert.equal(
        (await call(sectorManager, '/api/eventos?q=' + encodeURIComponent(title))).json().items[0]
          .id,
        id,
      );
      assert.equal(
        (await call(staff, '/api/eventos?q=' + encodeURIComponent(title))).json().items[0].id,
        id,
      );
      assert.equal(
        (await call(manager, '/api/colaboradores?eventId=' + id)).json().items.length,
        0,
      );
      assert.equal((await call(manager, '/api/resumo')).statusCode, 200);
    });
    await t.test(
      'comum permanece somente nos públicos e não usa a rota interna para privados',
      async () => {
        const u = await user('common'),
          id = await create();
        assert.equal(
          (
            await call(u, '/api/area-eventos?q=' + encodeURIComponent((await record(id)).title))
          ).json().items.length,
          0,
        );
        assert.equal(
          (await call(u, '/api/area-eventos/' + id + '/inscricao', { requestKey: randomUUID() }))
            .statusCode,
          403,
        );
        assert.equal((await own(u, id)).statusCode, 403);
        assert.equal((await call(u, '/api/eventos/' + id + '/minha-inscricao')).statusCode, 403);
        const pub = await create({ audience: 'all', organizationIds: [], eligibleProfiles: [] });
        assert.equal(
          (await call(u, '/api/area-eventos/' + pub + '/inscricao', { requestKey: randomUUID() }))
            .statusCode,
          200,
        );
      },
    );
    await t.test(
      'NSI aprovado pode se inscrever pessoalmente sem transformar declaração em validação permanente',
      async () => {
        const u = await user(),
          id = await create(),
          before = await call(u, '/api/eventos/' + id + '/minha-inscricao');
        assert.equal(before.statusCode, 200, before.body);
        assert.equal(before.json().eligible, true);
        const key = randomUUID(),
          r = await own(u, id, key);
        assert.equal(r.statusCode, 200, r.body);
        assert.equal((await own(u, id, key)).json().replayed, true);
        const row = (
          await owner.query(
            'SELECT r.*,t.affiliation_verified,t.person_id FROM registrations r JOIN participants t ON t.id=r.participant_id WHERE r.id=$1',
            [r.json().id],
          )
        ).rows[0];
        assert.equal(row.source, 'self');
        assert.equal(row.membership_id, null);
        assert.equal(row.person_id, u.id);
        assert.equal(row.affiliation_verified, false);
        assert.equal((await own(u, id)).statusCode, 409);
        assert.equal(
          (await call(u, '/api/eventos/' + id + '/minha-inscricao')).json().registration.status,
          'confirmed',
        );
      },
    );
    await t.test(
      'administra eventos sem ganhar elegibilidade pessoal e sem inscrever perfis incompatíveis',
      async () => {
        const nsi = await user(),
          operator = await user('admin', ids.aurora),
          regular = await user('common'),
          id = await create();
        assert.equal(
          (await call(operator, '/api/eventos/' + id + '/minha-inscricao')).json().eligible,
          false,
        );
        assert.equal((await own(operator, id)).statusCode, 403);
        assert.equal((await managed(id, await participant(operator), operator)).statusCode, 403);
        assert.equal((await managed(id, await participant(regular), operator)).statusCode, 403);
        assert.equal((await managed(id, await participant(nsi), operator)).statusCode, 200);
        assert.equal(
          (
            await call(nsi, '/api/eventos/' + id + '/inscricao-pessoal', {
              requestKey: randomUUID(),
              personId: regular.id,
            })
          ).statusCode,
          400,
        );
      },
    );
    await t.test('órgão, setor, cargo e perfil se acumulam na inscrição pessoal', async () => {
      const good = await user('nsi_manager', ids.aurora, ids.sectorA, 'Analista de TIC'),
        wrongSector = await user('nsi_manager', ids.aurora, ids.sectorA2, 'Analista de TIC'),
        wrongJob = await user('nsi_manager', ids.aurora, ids.sectorA, 'Assistente');
      const id = await create({ sectorIds: [ids.sectorA], jobTitles: ['analista de tic'] });
      assert.equal((await own(good, id)).statusCode, 200);
      assert.equal((await own(wrongSector, id)).statusCode, 403);
      assert.equal((await own(wrongJob, id)).statusCode, 403);
    });
    await t.test(
      'um NSI de outro órgão não valida perfil para o órgão do participante',
      async () => {
        const u = await user('nsi_manager', ids.horizonte, ids.sectorB),
          p = await participant(u);
        await owner.query(
          'UPDATE participants SET organization_id=$2,sector_id=$3,affiliation_verified=true WHERE id=$1',
          [p, ids.aurora, ids.sectorA],
        );
        assert.equal((await managed(await create(), p)).statusCode, 403);
      },
    );
    await t.test(
      'vínculos pendentes, futuros, vencidos e contas bloqueadas não satisfazem perfil',
      async () => {
        for (const mode of ['pending', 'future', 'expired', 'blocked', 'identity']) {
          const u = await user(),
            p = await participant(u),
            id = await create();
          if (mode === 'pending')
            await owner.query(
              "UPDATE memberships SET status='pending',approved_by=NULL WHERE person_id=$1",
              [u.id],
            );
          if (mode === 'future')
            await owner.query(
              "UPDATE memberships SET valid_from=now()+interval '1 day' WHERE person_id=$1",
              [u.id],
            );
          if (mode === 'expired')
            await owner.query(
              "UPDATE memberships SET valid_from=now()-interval '2 days',valid_until=now()-interval '1 day' WHERE person_id=$1",
              [u.id],
            );
          if (mode === 'blocked')
            await owner.query("UPDATE access_accounts SET status='blocked' WHERE person_id=$1", [
              u.id,
            ]);
          if (mode === 'identity')
            await owner.query('UPDATE identities SET active=false WHERE person_id=$1', [u.id]);
          assert.equal((await managed(id, p)).statusCode, 403, mode);
          assert.equal(
            (
              await call(
                staff,
                '/api/colaboradores?eventId=' + id + '&q=' + encodeURIComponent(u.email),
              )
            ).json().items.length,
            0,
            mode,
          );
        }
      },
    );
    await t.test(
      'gestor excluído do público não usa inscrição gerencial por conhecer o evento',
      async () => {
        const target = await user(),
          id = await create(),
          p = await participant(target);
        assert.equal((await managed(id, p, sectorManager)).statusCode, 403);
      },
    );
    await t.test(
      'edição troca filtros atomicamente, incrementa versão e preserva inscrições',
      async () => {
        const u = await user(),
          id = await create(),
          r = await own(u, id);
        assert.equal(r.statusCode, 200, r.body);
        const before = await record(id);
        const changed = await edit(id, {
          title: 'Evento revisado ' + randomUUID(),
          sectorIds: [ids.sectorA2],
          eligibleProfiles: ['nsi_manager'],
        });
        assert.equal(changed.statusCode, 200, changed.body);
        const after = await record(id);
        assert.equal(after.version, before.version + 1);
        assert.deepEqual(after.sector_ids, [ids.sectorA2]);
        assert.deepEqual(after.eligible_profiles, ['nsi_manager']);
        assert.equal(after.occupied, 1);
        assert.equal(
          (await owner.query('SELECT status FROM registrations WHERE id=$1', [r.json().id])).rows[0]
            .status,
          'confirmed',
        );
        assert.equal((await call(manager, '/api/eventos/' + id + '/edicao')).statusCode, 403);
        assert.equal(
          (
            await call(manager, '/api/eventos/' + id + '/editar', {
              expectedVersion: after.version,
              reason: 'Tentativa sem permissão',
              data: payload(after),
            })
          ).statusCode,
          403,
        );
        assert.equal(
          (
            await call(staff, '/api/eventos/' + id + '/editar', {
              expectedVersion: before.version,
              reason: 'Ficha antiga',
              data: payload(before),
            })
          ).statusCode,
          409,
        );
      },
    );
    await t.test(
      'editar para público remove filtros anteriores e respeita a capacidade ocupada',
      async () => {
        const id = await create(),
          a = await user(),
          b = await user();
        assert.equal((await own(a, id)).statusCode, 200);
        assert.equal((await own(b, id)).statusCode, 200);
        assert.equal((await edit(id, { capacity: 1 })).statusCode, 409);
        const r = await edit(id, {
          audience: 'all',
          organizationIds: [],
          sectorIds: [],
          eligibleProfiles: [],
          jobTitles: [],
        });
        assert.equal(r.statusCode, 200, r.body);
        const saved = await record(id);
        assert.deepEqual(saved.organization_ids, []);
        assert.deepEqual(saved.eligible_profiles, []);
        assert.equal(saved.occupied, 2);
      },
    );
    await t.test('duas edições concorrentes recusam a versão antiga', async () => {
      const id = await create(),
        r = await record(id),
        results = await Promise.all(
          ['Um', 'Dois'].map((title) =>
            call(staff, '/api/eventos/' + id + '/editar', {
              expectedVersion: r.version,
              reason: 'Edição concorrente',
              data: { ...payload(r), title: 'Evento ' + title + ' ' + randomUUID() },
            }),
          ),
        );
      assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409]);
      assert.equal((await record(id)).version, 2);
    });
    await t.test('inscrição pessoal e gerencial disputam a mesma última vaga', async () => {
      const id = await create({ capacity: 1 }),
        a = await user(),
        b = await user(),
        p = await participant(b),
        results = await Promise.all([own(a, id), managed(id, p)]);
      assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409]);
      assert.equal((await record(id)).occupied, 1);
    });
    await t.test(
      'rebaixamento para comum bloqueia novas inscrições restritas e preserva a anterior',
      async () => {
        const u = await user(),
          id = await create(),
          first = await own(u, id);
        assert.equal(first.statusCode, 200, first.body);
        const state = (await call(admin, '/api/contas/' + u.id + '/permissoes')).json();
        const changed = await call(admin, '/api/contas/' + u.id + '/perfil', {
          expectedVersion: state.version,
          reason: 'Encerramento da função NSI',
          proposal: { profile: 'common' },
        });
        assert.equal(changed.statusCode, 200, changed.body);
        assert.equal((await own(u, await create())).statusCode, 403);
        assert.equal(
          (await owner.query('SELECT status FROM registrations WHERE id=$1', [first.json().id]))
            .rows[0].status,
          'confirmed',
        );
      },
    );
    await t.test('falha de auditoria desfaz edição e seus filtros', async () => {
      const id = await create(),
        before = await record(id);
      await owner.query(
        "CREATE FUNCTION fail_event_edit_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='event.updated' THEN RAISE EXCEPTION 'test rollback'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_event_edit_test BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION fail_event_edit_test();",
      );
      try {
        assert.equal(
          (await edit(id, { eligibleProfiles: ['grgd'], sectorIds: [ids.sectorA] })).statusCode,
          500,
        );
        assert.deepEqual(await record(id), before);
      } finally {
        await owner.query(
          'DROP TRIGGER fail_event_edit_test ON audit_events; DROP FUNCTION fail_event_edit_test()',
        );
      }
    });
  } finally {
    await app.close();
    await db.end();
    await owner.end();
  }
});
