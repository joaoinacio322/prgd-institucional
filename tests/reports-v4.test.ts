import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';

const origin = 'http://localhost:5173';

void test('Relatórios V4: painel consolidado, relatório completo do evento e PDF institucional customizável', async (t) => {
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

  async function login(personId: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/development',
      headers: { origin },
      payload: { personId },
    });
    assert.equal(res.statusCode, 200, res.body);
    const cookie = (Array.isArray(res.headers['set-cookie'])
      ? res.headers['set-cookie'][0]
      : res.headers['set-cookie'])!.split(';')[0];
    const sess = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
    return { cookie, csrf: sess.json().csrfToken as string };
  }

  const admin = await login(ids.admin);

  const eventId = randomUUID();
  await owner.query(
    `INSERT INTO events(id,title,description,starts_at,registration_opens_at,registration_closes_at,location,capacity,status,audience,responsible_id,created_by,event_format)
     VALUES($1,'Encontro de Gestores 02','Relatório completo',now()-interval '2 hours',now()-interval '5 days',now()-interval '2 hours','Auditório Principal da ATI',150,'open','all',$2,$2,'presencial')`,
    [eventId, ids.staff],
  );

  const reg1 = randomUUID();
  const reg2 = randomUUID();
  await owner.query(
    `INSERT INTO registrations(id,event_id,participant_id,organization_id,sector_id,status,source,created_by,request_key,created_at)
     VALUES
       ($1,$2,$3,$4,$5,'confirmed','self',$6,$7,now()-interval '2 days'),
       ($8,$2,$9,$10,$11,'confirmed','self',$6,$12,now())`,
    [
      reg1,
      eventId,
      ids.participantA,
      ids.aurora,
      ids.sectorA,
      ids.admin,
      randomUUID(),
      reg2,
      ids.participantB,
      ids.horizonte,
      ids.sectorB,
      randomUUID(),
    ],
  );

  // Confirmar check-in real do primeiro participante
  await owner.query(
    `INSERT INTO event_checkin_events(id,registration_id,event_id,action,actor_id)
     VALUES($1,$2,$3,'checkin',$4)`,
    [randomUUID(), reg1, eventId, ids.admin],
  );

  // 1. Painel consolidado (/api/relatorios/painel)
  const dashRes = await app.inject({
    method: 'GET',
    url: '/api/relatorios/painel?period=all',
    headers: { cookie: admin.cookie },
  });
  assert.equal(dashRes.statusCode, 200, dashRes.body);
  const dash = dashRes.json();
  const evRow = dash.events.find((e: { id: string }) => e.id === eventId);
  assert.ok(evRow);
  assert.equal(evRow.registered, 2);
  assert.equal(evRow.present, 1);
  assert.equal(evRow.notPresent, 1);
  assert.equal(evRow.sameDay, 1);
  assert.equal(evRow.attendanceRate, 50);

  // 2. Relatório completo do evento (/api/eventos/:id/relatorio-completo)
  const fullRes = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/relatorio-completo`,
    headers: { cookie: admin.cookie },
  });
  assert.equal(fullRes.statusCode, 200, fullRes.body);
  const full = fullRes.json();
  assert.equal(full.event.title, 'Encontro de Gestores 02');
  assert.equal(full.totals.registered, 2);
  assert.equal(full.totals.present, 1);
  assert.equal(full.totals.notPresent, 1);
  assert.equal(full.totals.sameDay, 1);
  assert.equal(full.totals.organizationsRegistered, 2);
  assert.equal(full.totals.organizationsPresent, 1);
  assert.equal(full.organizations.length, 2);
  assert.equal(full.checkinSlots.length, 1);
  assert.equal(full.presentParticipants.length, 1);

  // 3. Exportação real de PDF institucional customizável (/api/eventos/:id/relatorio-pdf)
  const pdfRes = await app.inject({
    method: 'POST',
    url: `/api/eventos/${eventId}/relatorio-pdf`,
    headers: { origin, cookie: admin.cookie, 'x-csrf-token': admin.csrf },
    payload: {
      includeHeader: true,
      includeKpis: true,
      includeOrgCoverage: true,
      includeOrgRanking: true,
      includeOrgTable: true,
      includeNominalList: true,
      includeFooter: true,
    },
  });
  assert.equal(pdfRes.statusCode, 200, pdfRes.body);
  assert.equal(pdfRes.headers['content-type'], 'application/pdf');
  assert.ok(pdfRes.rawPayload.subarray(0, 5).toString('ascii') === '%PDF-');
});
