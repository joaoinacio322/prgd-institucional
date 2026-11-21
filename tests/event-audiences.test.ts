import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { buildApp } from '../apps/api/src/app.js';
import { createTestPools } from './pglite-pool.js';
const origin = 'http://localhost:5173';
void test('Órgãos reais, retirada da demonstração e público de eventos', async (t) => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  if (!embedded) {
    for (const url of [process.env.DATABASE_URL, process.env.MIGRATION_DATABASE_URL].filter(
      Boolean,
    ))
      assert.match(new URL(url!).pathname, /_test$/);
    assert.ok(process.env.DATABASE_URL);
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
    const session = (await app.inject({ url: '/api/session', headers: { cookie } })).json();
    return { cookie, csrf: session.csrfToken };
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
    manager = await login(ids.managerA),
    sectorManager = await login(ids.sectorManager),
    other = await login(ids.managerB),
    common = await login(ids.pending);
  const event = (extra: Record<string, unknown> = {}) => ({
    title: 'Público teste ' + randomUUID(),
    description: 'Evento restrito para validar elegibilidade.',
    startsAt: new Date(Date.now() + 86400000 * 3).toISOString(),
    registrationOpensAt: new Date(Date.now() - 86400000).toISOString(),
    registrationClosesAt: new Date(Date.now() + 86400000).toISOString(),
    location: 'Auditório teste',
    capacity: 20,
    responsibleId: ids.staff,
    audience: 'restricted',
    organizationIds: [ids.aurora],
    ...extra,
  });
  const reserve = (u: Login, eventId: string, participantId: string) =>
    call(u, '/api/eventos/' + eventId + '/inscricoes', { participantId, requestKey: randomUUID() });
  const created: string[] = [];
  async function create(extra: Record<string, unknown> = {}) {
    const r = await call(admin, '/api/eventos/publicar', event(extra));
    assert.equal(r.statusCode, 200, r.body);
    created.push(r.json().id);
    return r.json().id as string;
  }
  try {
    await t.test(
      'importação contém exatamente a aba ATUAL e preserva IDs e nomes preexistentes',
      async () => {
        const source = JSON.parse(await readFile('db/data/orgaos-pe.json', 'utf8'));
        assert.equal(source.sheet, 'ATUAL');
        assert.equal(source.organizations.length, 81);
        assert.equal(new Set(source.organizations.map((o: any) => o.code)).size, 81);
        assert.ok(!source.organizations.some((o: any) => o.code === 'DPEP'));
        const before = (
          await owner.query('SELECT id,code,name,active FROM organizations ORDER BY id')
        ).rows;
        await owner.query(await readFile('db/migrations/008_organizations_pe.sql', 'utf8'));
        assert.deepEqual(
          (await owner.query('SELECT id,code,name,active FROM organizations ORDER BY id')).rows,
          before,
        );
        assert.equal(
          (await owner.query("SELECT name FROM organizations WHERE code='ATI'")).rows[0].name,
          'Agência Estadual de Tecnologia da Informação',
        );
      },
    );
    await t.test(
      'retirada dos fictícios preserva históricos e transfere administração/GRGD para ATI real',
      async () => {
        const c = await owner.connect();
        await c.query('BEGIN');
        try {
          const count = (
            await c.query(
              'SELECT (SELECT count(*) FROM people)::int AS people,(SELECT count(*) FROM registrations)::int AS registrations',
            )
          ).rows[0];
          const ati = (await c.query("SELECT id FROM organizations WHERE code='ATI'")).rows[0].id;
          const sql = await readFile('db/migrations/010_remove_demo_organizations.sql', 'utf8');
          await c.query(sql);
          await c.query(sql);
          assert.equal(
            (
              await c.query('SELECT 1 FROM organizations WHERE id=ANY($1::uuid[]) AND active', [
                [ids.ati, ids.aurora, ids.horizonte],
              ])
            ).rows.length,
            0,
          );
          assert.equal(
            (
              await c.query(
                "SELECT 1 FROM memberships WHERE person_id IN($1,$2) AND role IN('admin','grgd') AND organization_id=$3 AND status='active'",
                [ids.admin, ids.staff, ati],
              )
            ).rows.length,
            2,
          );
          assert.deepEqual(
            (
              await c.query(
                'SELECT (SELECT count(*) FROM people)::int AS people,(SELECT count(*) FROM registrations)::int AS registrations',
              )
            ).rows[0],
            count,
          );
          assert.ok((await c.query('SELECT 1 FROM sectors WHERE id=$1', [ids.sectorA])).rows[0]);
          assert.equal(
            (
              await c.query(
                "SELECT count(*)::int AS n FROM organizations WHERE active AND code IN('ATI','SAD','SEFAZ','SES')",
              )
            ).rows[0].n,
            4,
          );
        } finally {
          await c.query('ROLLBACK');
          c.release();
        }
      },
    );
    await t.test(
      'setor de outro órgão, setor inativo, público vazio e filtros em evento público são recusados',
      async () => {
        for (const extra of [
          { sectorIds: [ids.sectorB] },
          { organizationIds: [] },
          { audience: 'all', sectorIds: [ids.sectorA] },
          { audience: 'all' },
        ])
          assert.equal((await call(admin, '/api/eventos', event(extra))).statusCode, 400);
        await owner.query('UPDATE sectors SET active=false WHERE id=$1', [ids.sectorA]);
        try {
          assert.equal(
            (await call(admin, '/api/eventos', event({ sectorIds: [ids.sectorA] }))).statusCode,
            400,
          );
        } finally {
          await owner.query('UPDATE sectors SET active=true WHERE id=$1', [ids.sectorA]);
        }
        assert.equal((await call(manager, '/api/eventos', event())).statusCode, 403);
      },
    );
    await t.test(
      'cargo somente pode ser alterado pela gestão dentro de seu escopo e tem auditoria',
      async () => {
        const url = '/api/colaboradores/' + ids.participantA + '/cargo';
        for (const u of [other, common])
          assert.equal((await call(u, url, { jobTitle: 'Analista de TIC' })).statusCode, 403);
        assert.equal(
          (await call(manager, url, { jobTitle: '  Analista de TIC  ' })).statusCode,
          200,
        );
        assert.equal(
          (await owner.query('SELECT job_title FROM participants WHERE id=$1', [ids.participantA]))
            .rows[0].job_title,
          'Analista de TIC',
        );
        assert.ok(
          (
            await owner.query(
              "SELECT 1 FROM audit_events WHERE action='participant.job_updated' AND resource_id=$1",
              [ids.participantA],
            )
          ).rows[0],
        );
        assert.equal(
          (
            await call(manager, '/api/colaboradores/' + ids.participantB + '/cargo', {
              jobTitle: 'Intruso',
            })
          ).statusCode,
          403,
        );
      },
    );
    await t.test('órgão, setor e cargo se acumulam no seletor e na inscrição direta', async () => {
      const id = await create({
        sectorIds: [ids.sectorA],
        jobTitles: ['analista de tic', 'ANALISTA DE TIC'],
      });
      assert.equal(
        (await owner.query('SELECT 1 FROM event_job_titles WHERE event_id=$1', [id])).rows.length,
        1,
      );
      const eligible = (await call(manager, '/api/colaboradores?eventId=' + id)).json().items;
      assert.ok(eligible.some((p: any) => p.id === ids.participantA));
      assert.ok(
        !eligible.some((p: any) => p.id === ids.participantA2 || p.id === ids.participantB),
      );
      assert.equal((await reserve(manager, id, ids.participantA2)).statusCode, 403);
      assert.equal((await reserve(admin, id, ids.participantB)).statusCode, 403);
      assert.equal((await reserve(manager, id, ids.participantA)).statusCode, 200);
      assert.equal((await reserve(manager, id, ids.participantA)).statusCode, 409);
    });
    await t.test(
      'setor errado e cargo errado são bloqueados separadamente, mesmo no órgão correto',
      async () => {
        const sector = await create({ sectorIds: [ids.sectorA2] });
        assert.equal((await reserve(manager, sector, ids.participantA)).statusCode, 403);
        const job = await create({ jobTitles: ['Diretor'] });
        assert.equal((await reserve(manager, job, ids.participantA)).statusCode, 403);
        const orgOnly = await create();
        assert.equal((await reserve(manager, orgOnly, ids.participantA)).statusCode, 200);
      },
    );
    await t.test(
      'gestor setorial não vê evento de outro setor no catálogo, seletor ou resumo',
      async () => {
        const title = 'Setor exclusivo ' + randomUUID();
        const id = await create({ title, sectorIds: [ids.sectorA2] });
        assert.equal(
          (await call(sectorManager, '/api/eventos?q=' + encodeURIComponent(title))).json().items
            .length,
          0,
        );
        assert.equal(
          (await call(manager, '/api/eventos?q=' + encodeURIComponent(title))).json().items.length,
          1,
        );
        assert.equal(
          (await call(other, '/api/eventos?q=' + encodeURIComponent(title))).json().items.length,
          0,
        );
        assert.equal(
          (await call(sectorManager, '/api/colaboradores?eventId=' + id)).json().items.length,
          0,
        );
        const visible = (await call(sectorManager, '/api/eventos?limit=100')).json().items.length;
        assert.equal((await call(sectorManager, '/api/resumo')).json().events, visible);
      },
    );
    await t.test('órgão declarado pelo usuário não autoriza participação restrita', async () => {
      const id = await create();
      await owner.query('UPDATE participants SET affiliation_verified=false WHERE id=$1', [
        ids.participantA,
      ]);
      try {
        assert.equal((await reserve(manager, id, ids.participantA)).statusCode, 403);
        assert.ok(
          !(await call(manager, '/api/colaboradores?eventId=' + id))
            .json()
            .items.some((p: any) => p.id === ids.participantA),
        );
      } finally {
        await owner.query('UPDATE participants SET affiliation_verified=true WHERE id=$1', [
          ids.participantA,
        ]);
      }
    });
    await t.test(
      'área comum e inscrição própria nunca expõem eventos restritos com filtros',
      async () => {
        const title = 'Reservado cargo ' + randomUUID();
        const id = await create({
          title,
          sectorIds: [ids.sectorA],
          jobTitles: ['Analista de TIC'],
        });
        assert.equal(
          (await call(common, '/api/area-eventos?q=' + encodeURIComponent(title))).json().items
            .length,
          0,
        );
        assert.equal(
          (
            await call(common, '/api/area-eventos/' + id + '/inscricao', {
              requestKey: randomUUID(),
            })
          ).statusCode,
          403,
        );
      },
    );
  } finally {
    // Não deixa restrições extras para as suítes seguintes no PostgreSQL compartilhado de CI.
    await owner.query("UPDATE participants SET job_title='' WHERE id=$1", [ids.participantA]);
    for (const id of created)
      await owner.query("UPDATE events SET status='cancelled' WHERE id=$1", [id]);
    await app.close();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});
