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

void test('Divulgação anônima e gestão de páginas de Eventos', async (t) => {
  const pools = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  if (!pools) assert.match(new URL(process.env.DATABASE_URL!).pathname, /_test$/);
  const owner =
    pools?.owner ??
    new Pool({
      connectionString: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL,
    });
  const runtime =
    pools?.runtime ??
    new Pool({
      connectionString: process.env.DATABASE_URL,
      options: '-c role=prgd_app',
    });
  const origin = 'http://localhost:5173';
  await migrate(owner);
  await seedDevelopment(owner);
  await owner.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$",
  );
  await owner.query(await readFile('db/roles.sql', 'utf8'));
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
    await runtime.end();
    await owner.end();
  });

  const id = randomUUID();
  await owner.query(
    `INSERT INTO events(id,title,description,starts_at,ends_at,
    registration_opens_at,registration_closes_at,location,capacity,status,audience,responsible_id,created_by)
    VALUES($1,'Encontro de Exemplo','Observação interna',now()+interval '2 days',
      now()+interval '3 days',now()-interval '1 day',now()+interval '1 day',
      'Local interno',20,'draft','all',$2,$2)`,
    [id, ids.admin],
  );
  async function login(personId: string) {
    const r = await app.inject({
      method: 'POST',
      url: '/auth/development',
      headers: { origin },
      payload: { personId },
    });
    assert.equal(r.statusCode, 200, r.body);
    const cookie = r.cookies[0].name + '=' + r.cookies[0].value;
    const viewer = await app.inject({ url: '/api/session', headers: { cookie } });
    return { origin, cookie, 'x-csrf-token': viewer.json().csrfToken as string };
  }
  const path = '/api/eventos/' + id + '/pagina';
  const payload = {
    revision: 0,
    visible: false,
    description: 'Descrição aprovada',
    location: 'Auditório de Exemplo',
    organizer: 'GRGD',
    contact: 'eventos@example.org',
    accent: '#154b71',
    coverImage: null,
    logoImage: null,
    useCardCover: false,
  };
  const admin = await login(ids.admin);
  const manager = await login(ids.managerA);
  const grgd = await login(ids.staff);
  const post = (body: unknown, headers = admin) =>
    app.inject({ method: 'POST', url: path, headers, payload: body as object });

  await t.test(
    'Admin e GRGD têm acesso à gestão. Sessão, autorização, origem e CSRF são exigidos.',
    async () => {
      assert.equal((await app.inject(path)).statusCode, 401);
      assert.equal((await app.inject({ url: path, headers: manager })).statusCode, 403);
      assert.equal((await app.inject({ url: path, headers: grgd })).statusCode, 200);
      assert.equal((await post(payload, manager)).statusCode, 403);
      assert.equal(
        (await post(payload, { ...admin, origin: 'http://other.example' })).json().code,
        'ORIGIN_DENIED',
      );
      assert.equal(
        (await post(payload, { ...admin, 'x-csrf-token': 'wrong' })).json().code,
        'CSRF_DENIED',
      );
      assert.equal(
        (await post({ ...payload, logoImage: 'data:image/svg+xml;base64,AAAA' })).statusCode,
        400,
      );
    },
  );
  let slug: string;
  let revision: number;
  const read = () => app.inject('/api/divulgacao/eventos/' + slug);
  await t.test(
    'Salva prévia sem divulgar. Publica somente com opção expressa e evento elegível.',
    async () => {
      assert.equal((await post({ ...payload, visible: true })).statusCode, 409);
      const saved = await post(payload);
      assert.equal(saved.statusCode, 200, saved.body);
      ({ slug, revision } = saved.json());
      assert.match(slug, /^encontro-de-exemplo-/);
      assert.equal((await read()).statusCode, 404);
      await owner.query("UPDATE events SET status='open' WHERE id=$1", [id]);
      assert.equal((await read()).statusCode, 404);
      const enabled = await post({ ...payload, revision, visible: true }, grgd);
      assert.equal(enabled.statusCode, 200, enabled.body);
      revision = enabled.json().revision;
      const page = await read();
      assert.equal(page.statusCode, 200, page.body);
      const body = page.json();
      assert.equal(body.description, 'Descrição aprovada');
      assert.equal(body.location, 'Auditório de Exemplo');
      assert.equal(body.registrationState, 'open');
      assert.deepEqual(
        Object.keys(body).sort(),
        [
          'accent',
          'additional_days',
          'contact',
          'coverImage',
          'day_schedule',
          'description',
          'id',
          'location',
          'logoImage',
          'organizer',
          'registrationState',
          'starts_at',
          'title',
        ].sort(),
      );
    },
  );

  await t.test('Preserva o link, evita sobrescrita e oculta eventos indisponíveis.', async () => {
    await owner.query("UPDATE events SET title='Título revisado' WHERE id=$1", [id]);
    const edited = await post({ ...payload, revision, visible: true });
    assert.equal(edited.statusCode, 200, edited.body);
    assert.equal(edited.json().slug, slug);
    assert.equal((await post({ ...payload, revision })).statusCode, 409);
    assert.equal((await read()).json().title, 'Título revisado');
    await owner.query("UPDATE events SET status='closed' WHERE id=$1", [id]);
    assert.equal((await read()).json().registrationState, 'closed');
    for (const status of ['draft', 'cancelled']) {
      await owner.query('UPDATE events SET status=$2 WHERE id=$1', [id, status]);
      assert.equal((await read()).statusCode, 404);
    }
    await owner.query("UPDATE events SET status='open',audience='restricted' WHERE id=$1", [id]);
    assert.equal((await read()).statusCode, 404);
    await owner.query(
      "UPDATE events SET audience='all',starts_at=now()-interval '2 hours',ends_at=now()-interval '1 hour',registration_closes_at=now()-interval '3 hours' WHERE id=$1",
      [id],
    );
    assert.equal((await read()).statusCode, 404);
    await owner.query("UPDATE events SET ends_at=now()+interval '3 days' WHERE id=$1", [id]);
    const disabled = await post({ ...payload, revision: edited.json().revision });
    assert.equal(disabled.statusCode, 200, disabled.body);
    assert.equal((await read()).statusCode, 404);
    const audit = await owner.query(
      "SELECT count(*)::int AS total FROM audit_events WHERE action='event.public_page.saved'",
    );
    assert.equal(audit.rows[0].total, 4);
  });
});
