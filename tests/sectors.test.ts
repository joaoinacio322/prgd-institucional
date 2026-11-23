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
void test('Setores específicos e cadastro em todos os órgãos', async (t) => {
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
    const session = (await app.inject({ url: '/api/session', headers: { cookie } })).json();
    return { cookie, csrf: session.csrfToken as string };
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
  const name = () => 'Setor de teste ' + randomUUID();
  const activeCount = async () =>
    Number((await owner.query('SELECT count(*) FROM organizations WHERE active')).rows[0].count);
  try {
    await t.test(
      'cadastro específico grava somente no órgão escolhido e preserva o contrato anterior',
      async () => {
        const value = name();
        const r = await call(staff, '/api/setores', { organizationId: ids.aurora, name: value });
        assert.equal(r.statusCode, 200, r.body);
        assert.equal(r.json().createdCount, 1);
        assert.ok(r.json().id);
        const sectors = (
          await owner.query('SELECT id,organization_id FROM sectors WHERE name=$1', [value])
        ).rows;
        assert.deepEqual(sectors, [{ id: r.json().id, organization_id: ids.aurora }]);
        assert.equal(
          (
            await call(
              manager,
              '/api/setores?organizationId=' + ids.horizonte + '&q=' + encodeURIComponent(value),
            )
          ).json().items.length,
          0,
        );
      },
    );
    await t.test(
      'nomes equivalentes e setor inativo não são duplicados nem reativados',
      async () => {
        const value = 'Setor Padrão ' + randomUUID();
        const first = await call(admin, '/api/setores', {
          organizationId: ids.aurora,
          name: '  ' + value + '  ',
        });
        const repeated = await call(admin, '/api/setores', {
          organizationId: ids.aurora,
          name: value.toLocaleUpperCase('pt-BR').replace(' ', '   '),
        });
        assert.equal(repeated.statusCode, 200, repeated.body);
        assert.equal(repeated.json().id, first.json().id);
        assert.equal(repeated.json().createdCount, 0);
        assert.equal(repeated.json().existingCount, 1);
        await owner.query('UPDATE sectors SET active=false WHERE id=$1', [first.json().id]);
        const inactive = await call(admin, '/api/setores', {
          organizationId: ids.aurora,
          name: value,
        });
        assert.equal(inactive.json().id, first.json().id);
        assert.equal(inactive.json().inactiveCount, 1);
        assert.equal(
          (await owner.query('SELECT active FROM sectors WHERE id=$1', [first.json().id])).rows[0]
            .active,
          false,
        );
        assert.equal(
          (
            await owner.query(
              "SELECT count(*)::int AS n FROM audit_events WHERE resource_id=$1 AND action='sector.created'",
              [first.json().id],
            )
          ).rows[0].n,
          1,
        );
      },
    );
    await t.test(
      'todos cria registros independentes só nos órgãos ativos e informa os existentes',
      async () => {
        const value = name(),
          inactiveOrg = randomUUID();
        await owner.query('INSERT INTO organizations(id,code,name,active)VALUES($1,$2,$3,false)', [
          inactiveOrg,
          'INATIVO-' + randomUUID().slice(0, 8),
          'Órgão inativo de teste',
        ]);
        const before = await call(admin, '/api/setores', {
          organizationId: ids.aurora,
          name: value,
        });
        const total = await activeCount();
        const r = await call(staff, '/api/setores', { allOrganizations: true, name: value });
        assert.equal(r.statusCode, 200, r.body);
        assert.equal(r.json().totalOrganizations, total);
        assert.equal(r.json().createdCount, total - 1);
        assert.equal(r.json().existingCount, 1);
        const sectors = (
          await owner.query('SELECT id,organization_id FROM sectors WHERE name=$1', [value])
        ).rows;
        assert.equal(sectors.length, total);
        assert.equal(new Set(sectors.map((s) => s.id)).size, total);
        assert.ok(!sectors.some((s) => s.organization_id === inactiveOrg));
        assert.equal(sectors.find((s) => s.organization_id === ids.aurora)!.id, before.json().id);
        const history = (
          await owner.query(
            "SELECT details FROM audit_events WHERE action='sectors.created_all' AND resource_id=$1",
            [r.json().batchId],
          )
        ).rows[0].details;
        assert.equal(history.createdCount, total - 1);
        assert.equal(history.existingCount, 1);
        assert.equal(
          (await call(manager, '/api/setores?q=' + encodeURIComponent(value))).json().items.length,
          1,
        );
        assert.equal(
          (await call(sectorManager, '/api/setores?q=' + encodeURIComponent(value))).json().items
            .length,
          0,
        );
        const retry = await call(admin, '/api/setores', {
          allOrganizations: true,
          name: value.toUpperCase(),
        });
        assert.equal(retry.json().createdCount, 0);
        assert.equal(retry.json().existingCount, total);
      },
    );
    await t.test(
      'todos informa setores inativos existentes e não inclui órgãos futuros automaticamente',
      async () => {
        const value = name();
        const first = await call(admin, '/api/setores', {
          organizationId: ids.aurora,
          name: value,
        });
        await owner.query('UPDATE sectors SET active=false WHERE id=$1', [first.json().id]);
        const r = await call(admin, '/api/setores', { allOrganizations: true, name: value });
        assert.equal(r.json().inactiveCount, 1);
        assert.equal(r.json().existingCount, 1);
        const laterOrg = randomUUID();
        await owner.query('INSERT INTO organizations(id,code,name)VALUES($1,$2,$3)', [
          laterOrg,
          'FUTURO-' + randomUUID().slice(0, 8),
          'Órgão criado depois do lote',
        ]);
        assert.equal(
          (
            await owner.query('SELECT 1 FROM sectors WHERE organization_id=$1 AND name=$2', [
              laterOrg,
              value,
            ])
          ).rows.length,
          0,
        );
        const repeated = await call(admin, '/api/setores', { allOrganizations: true, name: value });
        assert.equal(repeated.json().createdCount, 1);
        assert.equal(repeated.json().inactiveCount, 1);
      },
    );
    await t.test(
      'gestor, gestor setorial e usuário comum não cadastram em um órgão nem em todos',
      async () => {
        for (const u of [manager, sectorManager, common])
          for (const body of [
            { organizationId: ids.aurora, name: name() },
            { allOrganizations: true, name: name() },
          ])
            assert.equal((await call(u, '/api/setores', body)).statusCode, 403);
        const r = await app.inject({
          method: 'POST',
          url: '/api/setores',
          headers: { origin, cookie: admin.cookie },
          payload: { allOrganizations: true, name: name() },
        });
        assert.equal(r.statusCode, 403);
      },
    );
    await t.test(
      'destinos ambíguos, UUID inválido, órgão inexistente/inativo e nomes inválidos são recusados',
      async () => {
        const inactiveOrg = randomUUID();
        await owner.query('INSERT INTO organizations(id,code,name,active)VALUES($1,$2,$3,false)', [
          inactiveOrg,
          'SEM-ACESSO-' + randomUUID().slice(0, 8),
          'Órgão inativo para validação',
        ]);
        for (const body of [
          { allOrganizations: true, organizationId: ids.aurora, name: name() },
          { allOrganizations: false, name: name() },
          { organizationId: 'all', name: name() },
          { organizationId: randomUUID(), name: name() },
          { organizationId: inactiveOrg, name: name() },
          { allOrganizations: true, name: ' ' },
          { allOrganizations: true, name: 'X'.repeat(121) },
        ])
          assert.equal((await call(admin, '/api/setores', body)).statusCode, 400);
      },
    );
    await t.test(
      'requisições concorrentes de cadastro específico e todos não duplicam nomes equivalentes',
      async () => {
        const value = name(),
          total = await activeCount();
        const results = await Promise.all([
          call(admin, '/api/setores', { allOrganizations: true, name: value }),
          call(staff, '/api/setores', { allOrganizations: true, name: value.toUpperCase() }),
          call(admin, '/api/setores', { organizationId: ids.aurora, name: value }),
        ]);
        for (const r of results) assert.equal(r.statusCode, 200, r.body);
        assert.equal(
          results.reduce((sum, r) => sum + r.json().createdCount, 0),
          total,
        );
        assert.equal(
          (
            await owner.query(
              'SELECT count(*)::int AS n,count(DISTINCT organization_id)::int AS orgs FROM sectors WHERE lower(name)=lower($1)',
              [value],
            )
          ).rows[0].n,
          total,
        );
      },
    );
    await t.test(
      'falha no histórico desfaz todo o lote sem alterar setores já existentes',
      async () => {
        const value = name();
        const first = await call(admin, '/api/setores', {
          organizationId: ids.aurora,
          name: value,
        });
        await owner.query(
          "CREATE FUNCTION fail_sector_batch_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='sectors.created_all' THEN RAISE EXCEPTION 'test rollback'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_sector_batch_test BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION fail_sector_batch_test();",
        );
        try {
          assert.equal(
            (await call(admin, '/api/setores', { allOrganizations: true, name: value })).statusCode,
            500,
          );
          const remaining = (
            await owner.query('SELECT id,organization_id FROM sectors WHERE name=$1', [value])
          ).rows;
          assert.deepEqual(remaining, [{ id: first.json().id, organization_id: ids.aurora }]);
          assert.equal(
            (
              await owner.query(
                "SELECT 1 FROM audit_events WHERE action='sectors.created_all' AND details->>'name'=$1",
                [value],
              )
            ).rows.length,
            0,
          );
        } finally {
          await owner.query(
            'DROP TRIGGER fail_sector_batch_test ON audit_events; DROP FUNCTION fail_sector_batch_test();',
          );
        }
      },
    );
  } finally {
    await app.close();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});
