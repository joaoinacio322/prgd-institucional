import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { doeReceivePath } from '../apps/api/src/modules/doe-contract.js';
import { doeMonitorPath } from '../apps/api/src/modules/doe-monitor-contract.js';
import { doeMonitorReviewPath } from '../apps/api/src/modules/doe-monitor-review-contract.js';
import { doeStakeholdersPath } from '../apps/api/src/modules/doe-stakeholders.js';
import { createTestPools } from './pglite-pool.js';

const readToken = randomBytes(32).toString('hex');
const writeToken = randomBytes(32).toString('hex');
const env = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://unused@localhost/prgd_test',
  DOE_STAKEHOLDERS_TOKEN: readToken,
  DOE_INTEGRACAO_TOKEN: writeToken,
};

void test('DOE stakeholders exige segredo válido e distinto do recebimento', () => {
  assert.throws(() => readConfig({ ...env, DOE_STAKEHOLDERS_TOKEN: 'curto' }));
  assert.throws(
    () => readConfig({ ...env, DOE_STAKEHOLDERS_TOKEN: writeToken }),
    /credenciais distintas/,
  );
});

void test('DOE stakeholders usa o papel limitado e retorna a lista completa em leitura única', async (t) => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  const runtimeUrl = process.env.DATABASE_URL;
  const ownerUrl = process.env.MIGRATION_DATABASE_URL || runtimeUrl;
  if (!embedded) {
    assert.ok(ownerUrl && runtimeUrl);
    for (const url of [ownerUrl, runtimeUrl]) assert.match(new URL(url).pathname, /_test$/);
  }
  const owner = embedded?.owner ?? new Pool({ connectionString: ownerUrl });
  const db =
    embedded?.runtime ?? new Pool({ connectionString: runtimeUrl, options: '-c role=prgd_app' });
  t.after(async () => {
    await db.end();
    await owner.end();
    await embedded?.close();
  });
  await migrate(owner);
  await seedDevelopment(owner);
  await owner.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$;",
  );
  await owner.query(await readFile('db/roles.sql', 'utf8'));
  const app = await buildApp(readConfig(env), db);
  t.after(() => app.close());
  const list = (authorization = 'Bearer ' + readToken, url = doeStakeholdersPath) =>
    app.inject({ url, headers: { authorization } });

  await t.test(
    'só aceita Bearer de leitura e funciona com autenticação de usuário desabilitada',
    async () => {
      for (const authorization of [
        '',
        'Bearer ' + writeToken,
        'Bearer curto',
        'Basic ' + readToken,
      ]) {
        const result = await list(authorization);
        assert.equal(result.statusCode, 401);
        assert.equal(result.json().code, 'DOE_SERVICE_UNAUTHORIZED');
        assert.equal(result.headers['x-stakeholder-count'], undefined);
      }
      assert.equal((await list()).statusCode, 200);
      assert.equal((await list(undefined, doeStakeholdersPath + '?limit=1')).statusCode, 400);
      assert.equal(
        (await app.inject({ method: 'HEAD', url: doeStakeholdersPath })).statusCode,
        503,
      );
      const disabled = await buildApp(
        readConfig({ ...env, DOE_STAKEHOLDERS_TOKEN: undefined }),
        db,
      );
      try {
        const result = await disabled.inject({ url: doeStakeholdersPath });
        assert.equal(result.statusCode, 503);
        assert.equal(result.json().code, 'DOE_STAKEHOLDERS_NOT_CONFIGURED');
        assert.equal(
          (
            await disabled.inject({
              method: 'POST',
              url: doeReceivePath,
              headers: { authorization: 'Bearer ' + writeToken },
              payload: {},
            })
          ).statusCode,
          400,
        );
      } finally {
        await disabled.close();
      }
    },
  );

  await t.test(
    'sessão Admin não substitui Bearer e o Bearer de leitura não autentica envios nem rotas de usuário',
    async () => {
      const web = await buildApp(readConfig({ ...env, AUTH_MODE: 'development' }), db);
      try {
        const login = await web.inject({
          method: 'POST',
          url: '/auth/development',
          headers: { origin: 'http://localhost:5173' },
          payload: { personId: ids.admin },
        });
        assert.equal(login.statusCode, 200, login.body);
        const cookie = String(login.headers['set-cookie']).split(';')[0];
        assert.equal(
          (await web.inject({ url: '/api/stakeholders', headers: { cookie } })).statusCode,
          200,
        );
        assert.equal(
          (await web.inject({ url: doeStakeholdersPath, headers: { cookie } })).statusCode,
          401,
        );
        const headers = { authorization: 'Bearer ' + readToken };
        assert.equal((await web.inject({ url: '/api/stakeholders', headers })).statusCode, 401);
        assert.equal(
          (await web.inject({ method: 'HEAD', url: doeStakeholdersPath, headers })).statusCode,
          404,
        );
        for (const url of [doeReceivePath, doeMonitorPath, doeMonitorReviewPath])
          assert.equal(
            (await web.inject({ method: 'POST', url, headers, payload: {} })).statusCode,
            401,
          );
        assert.equal(
          (await web.inject({ method: 'POST', url: doeStakeholdersPath, headers, payload: {} }))
            .statusCode,
          403,
        );
      } finally {
        await web.close();
      }
    },
  );

  await t.test('sem paginação, deduplica pelo ID e filtra pessoas e órgãos inativos', async () => {
    const baseline = (await list()).json<{ id: string; nomeCompleto: string }[]>();
    const [firstOrg, secondOrg, inactiveOrg] = Array.from({ length: 3 }, () => randomUUID());
    await owner.query(
      "INSERT INTO organizations(id,code,name,active) VALUES($1,left($1::uuid::text, 30),'Órgão QA A',true),($2,left($2::uuid::text, 30),'Órgão QA B',true),($3,left($3::uuid::text, 30),'Órgão QA inativo',false)",
      [firstOrg, secondOrg, inactiveOrg],
    );
    const people = Array.from({ length: 125 }, (_, i) => ({
      id: randomUUID(),
      nomeCompleto: i < 2 ? 'Pessoa Homônima Fictícia' : 'Pessoa Fictícia ' + i,
    }));
    const inactive = randomUUID(),
      inactiveOnly = randomUUID(),
      noLink = randomUUID();
    await owner.query(
      `INSERT INTO people(id,full_name,active)
       SELECT * FROM unnest($1::uuid[],$2::text[],$3::boolean[])`,
      [
        [...people.map((p) => p.id), inactive, inactiveOnly, noLink],
        [
          ...people.map((p) => p.nomeCompleto),
          'Pessoa inativa',
          'Vínculo inativo',
          'Pessoa sem vínculo',
        ],
        [...people.map(() => true), false, true, true],
      ],
    );
    await owner.query(
      `INSERT INTO stakeholders(id,person_id,organization_id)
       SELECT gen_random_uuid(), person_id, organization_id FROM unnest($1::uuid[],$2::uuid[]) AS links(person_id,organization_id)`,
      [
        [...people.map((p) => p.id), people[0].id, people[1].id, inactive, inactiveOnly],
        [...people.map(() => firstOrg), secondOrg, inactiveOrg, firstOrg, inactiveOrg],
      ],
    );
    const response = await list();
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.headers['cache-control'], 'no-store');
    const expected = [...baseline, ...people].sort((a, b) => (a.id < b.id ? -1 : 1));
    assert.equal(Number(response.headers['x-stakeholder-count']), expected.length);
    assert.deepEqual(response.json(), expected);
  });
});
