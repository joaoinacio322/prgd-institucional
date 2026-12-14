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

void test('Credenciamento: perfis exclusivos de operadores por evento (criar, listar, revogar e RBAC)', async (t) => {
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

  const eventId = randomUUID();
  await owner.query(
    `INSERT INTO events(id,title,description,starts_at,registration_opens_at,registration_closes_at,location,capacity,status,audience,responsible_id,created_by,event_format,ticket_check_in_enabled)
     VALUES($1,'Fórum de Teste Credenciamento','Descrição do evento',now()+interval '3 days',now()-interval '1 day',now()+interval '2 days','Auditório ATI',100,'open','all',$2,$2,'presencial',true)`,
    [eventId, ids.staff],
  );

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
  const manager = await login(ids.managerA);

  // Gestor comum não pode acessar operadores de credenciamento
  const denied = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/credenciamento/operadores`,
    headers: { cookie: manager.cookie },
  });
  assert.equal(denied.statusCode, 403);

  // Lista inicial vazia
  const initial = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/credenciamento/operadores`,
    headers: { cookie: admin.cookie },
  });
  assert.equal(initial.statusCode, 200);
  assert.deepEqual(initial.json().items, []);

  // Criar operador exclusivo
  const createdRes = await app.inject({
    method: 'POST',
    url: `/api/eventos/${eventId}/credenciamento/operadores`,
    headers: { origin, cookie: admin.cookie, 'x-csrf-token': admin.csrf },
    payload: {
      station: 'Equipe Recepção 01',
      operatorName: 'Lucas Ferreira',
      email: 'lucas.recepcao@ati.pe.gov.br',
      notifyEmail: true,
    },
  });
  assert.equal(createdRes.statusCode, 200, createdRes.body);
  const created = createdRes.json();
  assert.equal(created.station, 'Equipe Recepção 01');
  assert.equal(created.operator_name, 'Lucas Ferreira');
  assert.match(created.display_code, /^PRGD_LF\d{3}@ati$/);
  assert.equal(created.email_status, 'not_configured');

  // Conferir que o hash foi persistido e que a auditoria não gravou a senha em texto plano
  const {
    rows: [stored],
  } = await owner.query('SELECT access_code_hash FROM event_credentialing_operators WHERE id=$1', [
    created.id,
  ]);
  assert.ok(stored.access_code_hash.includes(':'));
  assert.notEqual(stored.access_code_hash, created.display_code);

  const {
    rows: [auditRow],
  } = await owner.query(
    "SELECT details FROM audit_events WHERE action='event.credentialing_operator.created' AND resource_id=$1",
    [eventId],
  );
  assert.ok(auditRow);
  assert.equal(JSON.stringify(auditRow.details).includes(created.display_code), false);

  // Listagem retorna o operador ativo
  const listed = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/credenciamento/operadores`,
    headers: { cookie: admin.cookie },
  });
  assert.equal(listed.json().items.length, 1);

  // Revogar operador
  const revoked = await app.inject({
    method: 'POST',
    url: `/api/eventos/${eventId}/credenciamento/operadores/${created.id}/revogar`,
    headers: { origin, cookie: admin.cookie, 'x-csrf-token': admin.csrf },
    payload: {},
  });
  assert.equal(revoked.statusCode, 200, revoked.body);
  assert.equal(revoked.json().revoked, true);

  // Lista volta vazia após revogação
  const after = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/credenciamento/operadores`,
    headers: { cookie: admin.cookie },
  });
  assert.deepEqual(after.json().items, []);
});
