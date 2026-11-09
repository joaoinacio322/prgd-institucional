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

void test('L2: divulgação mínima e proteção uniforme em acesso direto', async (t) => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  if (!embedded) assert.match(new URL(process.env.DATABASE_URL!).pathname, /_test$/);
  const owner =
    embedded?.owner ??
    new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL });
  await migrate(owner);
  await seedDevelopment(owner);
  await owner.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app')THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$;",
  );
  await owner.query(await readFile('db/roles.sql', 'utf8'));
  const db =
    embedded?.runtime ??
    new Pool({ connectionString: process.env.DATABASE_URL, options: '-c role=prgd_app' });
  const config = {
    NODE_ENV: 'test',
    AUTH_MODE: 'development',
    APP_ORIGIN: 'http://localhost:5173',
    DATABASE_URL: 'postgresql://unused@localhost/prgd_test',
  };
  const app = await buildApp(readConfig(config), db);
  async function event(status = 'open', audience = 'all') {
    const id = randomUUID();
    await owner.query(
      `INSERT INTO events(id,title,description,starts_at,registration_opens_at,registration_closes_at,location,capacity,status,audience,responsible_id,created_by)
      VALUES($1,'Divulgação fictícia','Descrição autorizada',now()+interval '2 days',now()-interval '1 hour',now()+interval '1 day','Sala autorizada',10,$2,$3,$4,$4)`,
      [id, status, audience, ids.admin],
    );
    return id;
  }
  const get = (id: string, cookie?: string) =>
    app.inject({ url: '/api/public/eventos/' + id, headers: cookie ? { cookie } : {} });
  try {
    const login = await app.inject({
      method: 'POST',
      url: '/auth/development',
      headers: { origin: config.APP_ORIGIN },
      payload: { personId: ids.admin },
    });
    const cookie = String(login.headers['set-cookie']).split(';')[0];
    const id = await event();
    const expectedFields = [
      'id',
      'title',
      'description',
      'starts_at',
      'ends_at',
      'location',
      'registration_opens_at',
      'registration_closes_at',
      'registration_state',
    ].sort();
    await t.test(
      'anônimo e administrador recebem somente a mesma lista autorizada de campos',
      async () => {
        const anonymous = await get(id);
        assert.equal(anonymous.statusCode, 200, anonymous.body);
        assert.equal(anonymous.headers['cache-control'], 'no-store');
        assert.deepEqual(Object.keys(anonymous.json()), ['event']);
        assert.deepEqual(Object.keys(anonymous.json().event).sort(), expectedFields);
        assert.equal(anonymous.json().event.registration_state, 'open');
        assert.deepEqual((await get(id, cookie)).json(), anonymous.json());
        for (const secret of [
          ids.admin,
          'responsible',
          'capacity',
          'occupied',
          'organization',
          'participant',
          'email',
          'phone',
          'created_by',
        ])
          assert.ok(!anonymous.body.includes(secret), secret);
        assert.equal((await app.inject({ url: '/api/area-eventos/' + id })).statusCode, 401);
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: '/api/area-eventos/' + id + '/inscricao',
              headers: { origin: config.APP_ORIGIN },
              payload: { requestKey: randomUUID() },
            })
          ).statusCode,
          401,
        );
      },
    );
    await t.test(
      'ID inválido/inexistente, restrito, rascunho, cancelado e encerrado são indistinguíveis',
      async () => {
        const hidden = [
          'invalido',
          randomUUID(),
          await event('open', 'restricted'),
          await event('draft'),
          await event('cancelled'),
        ];
        const ended = await event();
        await owner.query(
          "UPDATE events SET registration_opens_at=now()-interval '4 days',registration_closes_at=now()-interval '3 days',starts_at=now()-interval '2 days',ends_at=now()-interval '1 day' WHERE id=$1",
          [ended],
        );
        hidden.push(ended);
        const legacy = await event();
        await owner.query(
          "UPDATE events SET registration_opens_at=now()-interval '4 days',registration_closes_at=now()-interval '3 days',starts_at=now()-interval '2 days' WHERE id=$1",
          [legacy],
        );
        hidden.push(legacy);
        for (const target of hidden)
          for (const actor of [undefined, cookie]) {
            const r = await get(target, actor);
            assert.equal(r.statusCode, 404, r.body);
            assert.deepEqual(r.json(), {
              error: 'Evento indisponível.',
              code: 'EVENT_UNAVAILABLE',
            });
          }
        await owner.query("UPDATE events SET audience='restricted' WHERE id=$1", [id]);
        assert.equal((await get(id)).statusCode, 404);
        await owner.query("UPDATE events SET audience='all' WHERE id=$1", [id]);
      },
    );
    await t.test(
      'situação de inscrição acompanha prazo e fechamento; não expõe vagas ou cotas',
      async () => {
        const closed = await event('closed');
        assert.equal((await get(closed)).json().event.registration_state, 'closed');
        await owner.query(
          "UPDATE events SET registration_opens_at=now()+interval '1 hour' WHERE id=$1",
          [id],
        );
        assert.equal((await get(id)).json().event.registration_state, 'upcoming');
        await owner.query(
          "UPDATE events SET registration_opens_at=now()-interval '2 hours',registration_closes_at=now()-interval '1 hour' WHERE id=$1",
          [id],
        );
        assert.equal((await get(id)).json().event.registration_state, 'closed');
      },
    );
    await t.test(
      'divulgação continua acessível quando identidade está desabilitada, sem liberar API interna',
      async () => {
        const disabled = await buildApp(readConfig({ ...config, AUTH_MODE: 'disabled' }), db);
        try {
          assert.equal(
            (await disabled.inject({ url: '/api/public/eventos/' + id })).statusCode,
            200,
          );
          assert.equal((await disabled.inject({ url: '/api/eventos' })).statusCode, 503);
        } finally {
          await disabled.close();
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
