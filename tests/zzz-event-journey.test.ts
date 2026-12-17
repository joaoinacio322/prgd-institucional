import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { deliverNextReceipt } from '../apps/api/src/modules/event-receipts.js';
import { createTestPools } from './pglite-pool.js';

const origin = 'http://localhost:5173';
const cover =
  'data:image/webp;base64,UklGRjoAAABXRUJQVlA4IC4AAACQAQCdASoCAAIAAUAmJaACdLoAA5gA/vtV4/+lwf/S4P/pcH/pcH8bss4bpAAA';

void test('Lote 5: encontro fictício da criação ao relatório final', async (t) => {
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
      EVENT_RECEIPT_EMAIL: 'true',
      SMTP_HOST: 'smtp.example.test',
      SMTP_FROM: 'prgd@example.test',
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
  for (const index of [1, 2, 3]) {
    const personId = `60000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    await owner.query(
      "INSERT INTO identities(id,person_id,issuer,subject) VALUES($1,$2,'urn:prgd:development',$3) ON CONFLICT(id) DO NOTHING",
      [randomUUID(), personId, 'journey-' + randomUUID()],
    );
    await owner.query('INSERT INTO access_accounts(person_id) VALUES($1) ON CONFLICT DO NOTHING', [
      personId,
    ]);
  }
  async function login(personId: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/auth/development',
      headers: { origin },
      payload: { personId },
    });
    assert.equal(response.statusCode, 200, response.body);
    const header = response.headers['set-cookie'];
    const cookie = (Array.isArray(header) ? header[0] : header)!.split(';')[0];
    const session = (await app.inject({ url: '/api/session', headers: { cookie } })).json();
    return { cookie, origin, 'x-csrf-token': session.csrfToken as string };
  }
  const staff = await login(ids.staff);
  const manager = await login(ids.managerA);
  const ana = await login('60000000-0000-4000-8000-000000000001');
  const participants = [ids.participantA, ids.participantA2, ids.participantB];
  const startsAt = new Date(Date.now() + 86400000).toISOString();
  const create = await app.inject({
    method: 'POST',
    url: '/api/eventos/publicar',
    headers: staff,
    payload: {
      title: 'Encontro integrado fictício ' + randomUUID().slice(0, 8),
      description: 'Notas internas do ensaio.',
      startsAt,
      registrationOpensAt: new Date(Date.now() - 3600000).toISOString(),
      registrationClosesAt: startsAt,
      location: 'Auditório de ensaio',
      capacity: 3,
      audience: 'all',
      responsibleId: ids.staff,
      ticketCheckInEnabled: true,
      rotatingAttendanceEnabled: true,
      coverImage: cover,
    },
  });
  assert.equal(create.statusCode, 200, create.body);
  const eventId = create.json().id as string;
  const path = '/api/eventos/' + eventId;
  const showcase = await app.inject({
    method: 'POST',
    url: path + '/divulgacao',
    headers: staff,
    payload: {
      action: 'publish',
      expectedRevision: 0,
      draft: {
        description: 'Encontro público de demonstração.',
        organizer: 'Equipe Fictícia',
        map: null,
        contact: 'eventos@example.test',
        accent: '#245ee6',
        cover,
        logo: null,
        useCardCover: false,
      },
    },
  });
  assert.equal(showcase.statusCode, 200, showcase.body);
  const publicPath = '/api/divulgacao/eventos/' + showcase.json().slug;
  const publicPage = await app.inject({ url: publicPath });
  assert.equal(publicPage.statusCode, 200, publicPage.body);
  assert.equal(publicPage.json().description, 'Encontro público de demonstração.');
  assert.ok(!publicPage.body.includes('Notas internas do ensaio.'));
  const registrations: string[] = [];
  for (const participantId of participants) {
    const result = await app.inject({
      method: 'POST',
      url: path + '/inscricoes',
      headers: staff,
      payload: { participantId, requestKey: randomUUID() },
    });
    assert.equal(result.statusCode, 200, result.body);
    registrations.push(result.json().id);
  }
  const ticket = await app.inject({
    url: '/api/minhas-inscricoes/' + registrations[0] + '/comprovante/dados',
    headers: ana,
  });
  assert.equal(ticket.statusCode, 200, ticket.body);
  assert.match(ticket.json().credential.code, /^PRGD1:[0-9a-f-]{36}$/);
  assert.equal(
    (
      await app.inject({
        url: '/api/minhas-inscricoes/' + registrations[0] + '/comprovante',
        headers: ana,
      })
    ).statusCode,
    200,
  );
  assert.equal(
    await deliverNextReceipt(runtime, async () => {
      throw Error('SMTP fictício indisponível');
    }),
    true,
  );
  assert.equal(
    (
      await app.inject({
        url: '/api/minhas-inscricoes/' + registrations[0] + '/comprovante',
        headers: ana,
      })
    ).statusCode,
    200,
  );
  assert.equal((await app.inject({ url: path + '/relatorios', headers: manager })).statusCode, 403);

  await owner.query(
    "UPDATE events SET starts_at=now()-interval '1 hour',ends_at=now()+interval '2 hours',registration_opens_at=now()-interval '3 hours',registration_closes_at=now()-interval '2 hours' WHERE id=$1",
    [eventId],
  );
  const settings = await app.inject({
    method: 'POST',
    url: path + '/presenca/configurar',
    headers: staff,
    payload: {
      expectedVersion: 0,
      opensAt: new Date(Date.now() - 3600000).toISOString(),
      closesAt: new Date(Date.now() + 3600000).toISOString(),
      reason: 'Ensaio integrado de presença',
    },
  });
  assert.equal(settings.statusCode, 200, settings.body);
  const projection = await app.inject({ url: path + '/presenca/projecao', headers: staff });
  assert.equal(projection.statusCode, 200, projection.body);
  const presence = await app.inject({
    method: 'POST',
    url: '/api/minhas-inscricoes/' + registrations[0] + '/presenca',
    headers: ana,
    payload: { code: projection.json().code },
  });
  assert.equal(presence.statusCode, 200, presence.body);
  const cancellation = await app.inject({
    method: 'POST',
    url: '/api/inscricoes/' + registrations[2] + '/cancelar',
    headers: staff,
    payload: {},
  });
  assert.equal(cancellation.statusCode, 200, cancellation.body);
  const before = (await app.inject({ url: path + '/relatorios', headers: staff })).json();
  assert.deepEqual(before.totals, { registered: 2, present: 1, absent: null, cancelled: 1 });
  const end = await app.inject({
    method: 'POST',
    url: path + '/presenca/encerrar',
    headers: staff,
    payload: { expectedVersion: 1, reason: 'Encerramento do ensaio integrado' },
  });
  assert.equal(end.statusCode, 200, end.body);
  const after = (await app.inject({ url: path + '/relatorios', headers: staff })).json();
  assert.deepEqual(after.totals, { registered: 2, present: 1, absent: 1, cancelled: 1 });
  const withdraw = await app.inject({
    method: 'POST',
    url: path + '/divulgacao',
    headers: staff,
    payload: { action: 'withdraw', expectedRevision: 1 },
  });
  assert.equal(withdraw.statusCode, 200, withdraw.body);
  assert.equal((await app.inject({ url: publicPath })).statusCode, 404);
});
