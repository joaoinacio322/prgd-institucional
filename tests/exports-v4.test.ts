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

void test('Exportações Personalizadas V4: inscritos (preview/CSV/XLSX/PDF) e participantes (CSV/XLSX/PDF)', async (t) => {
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
    assert.equal(res.statusCode, 200);
    const cookie = res.cookies.find((c) => c.name === 'prgd_session')?.value ?? '';
    const sess = await app.inject({
      method: 'GET',
      url: '/api/session',
      cookies: { prgd_session: cookie },
    });
    const csrf = sess.json().csrfToken as string;
    return { cookie, csrf };
  }

  const admin = await loginAs(ids.admin);
  const evRow = (await owner.query('SELECT id FROM events ORDER BY created_at DESC LIMIT 1')).rows[0] as {
    id: string;
  };
  assert.ok(evRow?.id);

  // 1. Preview JSON da lista de inscritos
  const previewRes = await app.inject({
    method: 'POST',
    url: `/api/eventos/${evRow.id}/inscritos/exportar`,
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: {
      columns: ['name', 'email', 'attendance'],
      attendanceFilter: 'all',
      sortBy: 'name',
      groupByOrganization: true,
      format: 'preview',
    },
  });
  assert.equal(previewRes.statusCode, 200, previewRes.body);
  const previewBody = previewRes.json();
  assert.equal(previewBody.columns.length, 3);
  assert.ok(Array.isArray(previewBody.groups));

  // 2. CSV de inscritos
  const csvRes = await app.inject({
    method: 'POST',
    url: `/api/eventos/${evRow.id}/inscritos/exportar`,
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: {
      columns: ['name', 'organization', 'attendance'],
      attendanceFilter: 'present',
      sortBy: 'organization',
      groupByOrganization: false,
      format: 'csv',
    },
  });
  assert.equal(csvRes.statusCode, 200);
  assert.match(csvRes.headers['content-type'] ?? '', /text\/csv/);

  // 3. XLSX de inscritos
  const xlsxRes = await app.inject({
    method: 'POST',
    url: `/api/eventos/${evRow.id}/inscritos/exportar`,
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: {
      columns: ['name', 'email', 'phone'],
      attendanceFilter: 'all',
      sortBy: 'registered_at',
      groupByOrganization: true,
      format: 'xlsx',
    },
  });
  assert.equal(xlsxRes.statusCode, 200);
  assert.match(xlsxRes.headers['content-type'] ?? '', /spreadsheetml/);

  // 4. PDF de inscritos
  const pdfRes = await app.inject({
    method: 'POST',
    url: `/api/eventos/${evRow.id}/inscritos/exportar`,
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: {
      columns: ['name', 'email', 'phone', 'registered_at', 'attendance'],
      attendanceFilter: 'all',
      sortBy: 'name',
      groupByOrganization: true,
      format: 'pdf',
    },
  });
  assert.equal(pdfRes.statusCode, 200);
  assert.equal(pdfRes.headers['content-type'], 'application/pdf');
  assert.ok(pdfRes.rawPayload.subarray(0, 5).toString('ascii') === '%PDF-');

  // 5. Base Geral de Participantes: CSV, XLSX e PDF
  for (const fmt of ['csv', 'xlsx', 'pdf'] as const) {
    const pRes = await app.inject({
      method: 'POST',
      url: '/api/participantes-perfis/exportar',
      headers: { origin, 'x-csrf-token': admin.csrf },
      cookies: { prgd_session: admin.cookie },
      payload: {
        columns: ['name', 'organization', 'job_title', 'email', 'account_type', 'events_count'],
        scopeFilter: 'all',
        sortBy: 'events_count',
        groupByOrganization: fmt === 'pdf',
        format: fmt,
      },
    });
    assert.equal(pRes.statusCode, 200, `Participantes ${fmt}: ${pRes.body}`);
    if (fmt === 'pdf') {
      assert.ok(pRes.rawPayload.subarray(0, 5).toString('ascii') === '%PDF-');
    }
  }
});
