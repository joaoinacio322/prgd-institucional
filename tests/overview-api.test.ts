import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';

void test('visão geral e busca global respeitam escopo de perfil (admin, grgd e manager)', async () => {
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

  const app = await buildApp(
    readConfig({
      NODE_ENV: 'test',
      AUTH_MODE: 'development',
      APP_ORIGIN: origin,
      DATABASE_URL: url,
    }),
    db,
  );

  async function loginAs(personId: string) {
    const r = await app.inject({
      method: 'POST',
      url: '/auth/development',
      headers: { origin },
      payload: { personId },
    });
    assert.equal(r.statusCode, 200, r.body);
    const sc = r.headers['set-cookie'];
    return (Array.isArray(sc) ? sc[0] : sc)!.split(';')[0];
  }

  try {
    // Sem sessão -> 401
    assert.equal((await app.inject({ url: '/api/visao-geral' })).statusCode, 401);
    assert.equal((await app.inject({ url: '/api/busca?q=Aurora' })).statusCode, 401);

    // Admin vê KPIs completos, DOE e auditoria
    const adminCookie = await loginAs(ids.admin);
    const adminOverview = await app.inject({
      url: '/api/visao-geral',
      headers: { cookie: adminCookie },
    });
    assert.equal(adminOverview.statusCode, 200, adminOverview.body);
    const adminBody = adminOverview.json();
    assert.equal(typeof adminBody.kpis.events, 'number');
    assert.equal(typeof adminBody.kpis.participants, 'number');
    assert.equal(typeof adminBody.kpis.doeAlerts, 'number');
    assert.ok(adminBody.activeEvents.some((event: { id: string }) => event.id === ids.event));
    assert.ok(Array.isArray(adminBody.recentDoeAlerts));
    assert.ok(Array.isArray(adminBody.recentAudit));

    // Busca global como Admin encontra órgão Aurora
    const adminSearch = await app.inject({
      url: '/api/busca?q=Aurora',
      headers: { cookie: adminCookie },
    });
    assert.equal(adminSearch.statusCode, 200, adminSearch.body);
    assert.ok(adminSearch.json().organizations.length >= 1);

    // Manager NÃO recebe alertas DOE nem auditoria
    const managerCookie = await loginAs(ids.managerA);
    const managerOverview = await app.inject({
      url: '/api/visao-geral',
      headers: { cookie: managerCookie },
    });
    assert.equal(managerOverview.statusCode, 200, managerOverview.body);
    const managerBody = managerOverview.json();
    assert.equal(managerBody.kpis.doeAlerts, null);
    assert.deepEqual(managerBody.recentDoeAlerts, []);
    assert.deepEqual(managerBody.recentAudit, []);

    const managerSearch = await app.inject({
      url: '/api/busca?q=Aurora',
      headers: { cookie: managerCookie },
    });
    assert.equal(managerSearch.statusCode, 200);
    assert.deepEqual(managerSearch.json().doeAlerts, []);
  } finally {
    await app.close();
    if (embedded) await embedded.close();
    else {
      await db.end();
      await owner.end();
    }
  }
});
