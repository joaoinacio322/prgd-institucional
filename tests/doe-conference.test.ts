import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';
import { doeDelivery } from './doe-fixture.js';
import { doeReceivePath } from '../apps/api/src/modules/doe-contract.js';

void test('DOE-2: leitura individual e decisões compartilhadas preservam o recebimento', async (t) => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  if (!embedded)
    for (const url of [process.env.DATABASE_URL, process.env.MIGRATION_DATABASE_URL].filter(
      Boolean,
    ))
      assert.match(new URL(url!).pathname, /_test$/);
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
  const token = randomBytes(32).toString('hex'),
    origin = 'http://localhost:5173';
  const config = readConfig({
    NODE_ENV: 'test',
    AUTH_MODE: 'development',
    APP_ORIGIN: origin,
    DATABASE_URL: 'postgresql://unused@localhost/prgd_doe2_test',
    DOE_INTEGRACAO_TOKEN: token,
  });
  const app = await buildApp(config, db);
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
    const s = (await app.inject({ url: '/api/session', headers: { cookie } })).json();
    return { cookie, csrf: s.csrfToken };
  }
  const admin = await login(ids.admin),
    staff = await login(ids.staff),
    manager = await login(ids.managerA),
    sector = await login(ids.sectorManager),
    common = await login(ids.pending);
  const prefix = 'DOE2-' + randomUUID();
  type Actor = typeof admin;
  const headers = (a: Actor) => ({ cookie: a.cookie, origin, 'x-csrf-token': a.csrf });
  const get = (a: Actor, url: string) => app.inject({ url, headers: { cookie: a.cookie } });
  const list = (a: Actor, extra = '') => get(a, '/api/alertas-doe?q=' + prefix + extra);
  const detail = (a: Actor, id: string) => get(a, '/api/alertas-doe/' + id);
  const read = (a: Actor, id: string, lido: boolean) =>
    app.inject({
      method: 'POST',
      url: `/api/alertas-doe/${id}/leitura`,
      headers: headers(a),
      payload: { lido },
    });
  const decide = (a: Actor, id: string, acao = 'validar', versao = 0, observacao = '') =>
    app.inject({
      method: 'POST',
      url: `/api/alertas-doe/${id}/decisoes`,
      headers: headers(a),
      payload: { acao, versao, observacao, confirmar: true },
    });
  const receive = (data: ReturnType<typeof doeDelivery>) =>
    app.inject({
      method: 'POST',
      url: doeReceivePath,
      headers: { authorization: 'Bearer ' + token, 'idempotency-key': data.ocorrencia.id },
      payload: data,
    });
  async function fixture(n: string) {
    const data = doeDelivery({
      pessoa: prefix + ' ' + n,
      trecho: 'Trecho fictício preservado ' + prefix + ' ' + n,
      pagina: 7,
    });
    const r = await receive(data);
    assert.equal(r.statusCode, 201, r.body);
    const row = (
      await owner.query('SELECT * FROM doe_occurrences WHERE external_id=$1', [data.ocorrencia.id])
    ).rows[0];
    return { id: row.id as string, data, original: row };
  }
  const domainTables = ['people', 'participants', 'memberships', 'professional_profiles'];
  const domainSnapshot = async () =>
    Promise.all(
      domainTables.map(
        async (table) =>
          (
            await owner.query(
              `SELECT to_jsonb(t) AS value FROM ${table} t ORDER BY to_jsonb(t)::text`,
            )
          ).rows,
      ),
    );
  const domainBefore = await domainSnapshot();
  const a = await fixture('A'),
    b = await fixture('B'),
    c = await fixture('C');
  try {
    await t.test(
      'novas e antigas sem revisão são pendentes/não lidas; GET não lê nem decide',
      async () => {
        const p = (await list(admin)).json();
        assert.equal(p.items.length, 3);
        assert.deepEqual(p.counts, { pendente: 3, validado: 0, descartado: 0, todos: 3 });
        assert.deepEqual(p.readingCounts, { todos: 3, lidos: 0, nao_lidos: 3 });
        for (const actor of [admin, staff]) {
          const d = (await detail(actor, a.id)).json();
          assert.equal(d.status, 'pendente');
          assert.equal(d.version, 0);
          assert.equal(d.read_at, null);
          assert.deepEqual(d.readership, { count: 0, last_name: null });
          assert.deepEqual(d.payload, a.data);
        }
        assert.equal(
          (await owner.query('SELECT * FROM doe_occurrence_reviews WHERE occurrence_id=$1', [a.id]))
            .rows.length,
          0,
        );
        assert.equal(
          (await owner.query('SELECT * FROM doe_occurrence_reads WHERE occurrence_id=$1', [a.id]))
            .rows.length,
          0,
        );
      },
    );
    await t.test(
      'leitura pertence a cada pessoa, é idempotente e não altera situação/evidência',
      async () => {
        assert.equal((await read(admin, a.id, true)).statusCode, 200);
        const first = (await detail(admin, a.id)).json().read_at;
        assert.ok(first);
        assert.equal((await detail(staff, a.id)).json().read_at, null);
        assert.equal((await read(admin, a.id, true)).statusCode, 200);
        assert.equal((await detail(admin, a.id)).json().read_at, first);
        for (const actor of [admin, staff]) {
          assert.deepEqual((await detail(actor, a.id)).json().readership, {
            count: 1,
            last_name: 'Administração PRGD',
          });
          assert.deepEqual(
            (await list(actor)).json().items.find((row: { id: string }) => row.id === a.id)
              .readership,
            {
              count: 1,
              last_name: 'Administração PRGD',
            },
          );
        }

        assert.equal((await list(admin, '&leitura=lidos')).json().items.length, 1);
        assert.equal((await list(staff, '&leitura=lidos')).json().items.length, 0);
        assert.equal((await list(admin, '&leitura=nao_lidos')).json().items.length, 2);
        await read(staff, a.id, true);
        const readersUrl = `/api/alertas-doe/${a.id}/leituras`;
        const readers = (await get(admin, readersUrl + '?limit=1')).json();
        assert.equal(readers.items.length, 1);
        assert.equal(readers.items[0].name, 'Marina — equipe GRGD');
        assert.ok(readers.items[0].read_at);
        assert.deepEqual(Object.keys(readers.items[0]).sort(), ['name', 'read_at']);
        assert.equal(readers.nextOffset, 1);
        const second = (await get(staff, readersUrl + '?limit=1&offset=1')).json();
        assert.equal(second.items[0].name, 'Administração PRGD');
        assert.equal(second.nextOffset, null);
        assert.equal((await detail(admin, a.id)).json().readership.count, 2);
        assert.equal((await get(admin, readersUrl + '?limit=0')).statusCode, 400);
        await read(admin, a.id, false);
        assert.deepEqual(
          (await get(admin, readersUrl)).json().items.map((r: { name: string }) => r.name),
          ['Marina — equipe GRGD'],
        );
        assert.deepEqual((await detail(admin, a.id)).json().readership, {
          count: 1,
          last_name: 'Marina — equipe GRGD',
        });
        assert.equal((await detail(admin, a.id)).json().read_at, null);
        assert.ok((await detail(staff, a.id)).json().read_at);
        assert.equal((await detail(staff, a.id)).json().status, 'pendente');
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: `/api/alertas-doe/${b.id}/leitura`,
              headers: headers(admin),
              payload: { lido: true, personId: ids.staff },
            })
          ).statusCode,
          200,
        );
        assert.ok((await detail(admin, b.id)).json().read_at);
        assert.equal((await detail(staff, b.id)).json().read_at, null);
        await read(admin, b.id, false);
      },
    );
    await t.test(
      'confirmação é obrigatória; descarte/reabertura exigem justificativa e limites',
      async () => {
        for (const payload of [
          { acao: 'validar', versao: 0 },
          { acao: 'validar', versao: 0, confirmar: false },
          { acao: 'descartar', versao: 0, confirmar: true },
          { acao: 'descartar', versao: 0, confirmar: true, observacao: ' \n\t ' },
          { acao: 'reabrir', versao: 0, confirmar: true, observacao: '' },
          { acao: 'validar', versao: -1, confirmar: true },
          { acao: 'validar', versao: 0.5, confirmar: true },
          { acao: 'validar', versao: '0', confirmar: true },
          { acao: 'validar', versao: 0, confirmar: true, observacao: 'a'.repeat(2001) },
          { acao: 'aplicar', versao: 0, confirmar: true },
        ]) {
          const r = await app.inject({
            method: 'POST',
            url: `/api/alertas-doe/${a.id}/decisoes`,
            headers: headers(admin),
            payload,
          });
          assert.equal(r.statusCode, 400, r.body);
        }
        assert.equal(
          (await decide(admin, a.id, 'reabrir', 0, 'Fora de transição')).statusCode,
          409,
        );
        assert.equal((await detail(admin, a.id)).json().version, 0);
      },
    );
    await t.test(
      'validação explícita sai dos pendentes e aparece no histórico compartilhado com autor',
      async () => {
        const r = await decide(admin, a.id, 'validar', 0, '  Conferida amostra fictícia.  ');
        assert.equal(r.statusCode, 200, r.body);
        const d = (await detail(staff, a.id)).json();
        assert.equal(d.status, 'validado');
        assert.equal(d.version, 1);
        assert.equal(d.reviewer_id, ids.admin);
        assert.equal(d.observation, 'Conferida amostra fictícia.');
        assert.ok(d.reviewed_at);
        assert.equal(d.read_at !== null, true);
        assert.equal((await detail(admin, a.id)).json().read_at, null);
        assert.equal((await list(admin)).json().items.length, 2);
        const all = (await list(staff, '&situacao=todos')).json();
        assert.equal(all.items.length, 3);
        assert.equal(all.counts.validado, 1);
        assert.equal((await list(admin, '&situacao=validado')).json().items[0].id, a.id);
        const h = (await get(staff, `/api/alertas-doe/${a.id}/decisoes`)).json();
        assert.equal(h.items[0].author_id, ids.admin);
        assert.equal(h.items[0].previous_status, 'pendente');
        const audit = (
          await owner.query(
            "SELECT * FROM audit_events WHERE action='doe.occurrence_decided' AND resource_id=$1",
            [a.id],
          )
        ).rows;
        assert.equal(audit.length, 1);
        assert.equal(audit[0].actor_id, ids.admin);
        assert.equal(audit[0].details.version, 1);
        assert.equal(audit[0].details.newStatus, 'validado');
        assert.ok(audit[0].details.decidedAt);
      },
    );
    await t.test(
      'descarte e reabertura preservam decisões, com versão monotônica contra ABA',
      async () => {
        assert.equal(
          (
            await decide(
              staff,
              b.id,
              'descartar',
              0,
              'Não corresponde ao objeto de acompanhamento.',
            )
          ).statusCode,
          200,
        );
        assert.equal((await list(admin, '&situacao=descartado')).json().items[0].id, b.id);
        assert.equal(
          (await decide(staff, a.id, 'descartar', 1, 'Não pode mudar diretamente')).statusCode,
          409,
        );
        assert.equal(
          (await decide(staff, a.id, 'reabrir', 1, 'Nova conferência solicitada.')).statusCode,
          200,
        );
        assert.equal((await decide(admin, a.id, 'validar', 0)).statusCode, 409);
        assert.equal((await detail(admin, a.id)).json().status, 'pendente');
        assert.equal((await decide(admin, a.id, 'validar', 2)).statusCode, 200);
        const h = (await get(admin, `/api/alertas-doe/${a.id}/decisoes?limit=1`)).json();
        assert.equal(h.items.length, 1);
        assert.equal(h.items[0].version, 3);
        assert.equal(h.nextOffset, 1);
        const rest = (await get(staff, `/api/alertas-doe/${a.id}/decisoes?offset=1`)).json();
        assert.deepEqual(
          rest.items.map((d: { version: number }) => d.version),
          [2, 1],
        );
        assert.equal(rest.items[0].author_id, ids.staff);
        assert.equal(rest.items[1].observation, 'Conferida amostra fictícia.');
        assert.equal(
          (await decide(admin, b.id, 'reabrir', 1, 'Reexaminar descarte.')).statusCode,
          200,
        );
        assert.equal((await detail(admin, b.id)).json().status, 'pendente');
      },
    );
    await t.test(
      'contadores e paginação respeitam filtros e leitura individual; datas distinguem origem',
      async () => {
        const p = (await list(admin, '&limit=1')).json();
        assert.equal(p.items.length, 1);
        assert.equal(p.nextOffset, 1);
        assert.equal(p.counts.pendente, 2);
        assert.equal(p.counts.validado, 1);
        assert.equal(
          (await list(admin, '&situacao=validado&leitura=lidos')).json().items.length,
          0,
        );
        assert.equal(
          (await list(staff, '&situacao=validado&leitura=lidos')).json().items.length,
          1,
        );
        const pub = a.data.documento.dataPublicacao!;
        const received = (await detail(admin, a.id)).json().received_at;
        const receivedDay = new Date(new Date(received).getTime() - 3 * 3600000)
          .toISOString()
          .slice(0, 10);
        assert.equal(
          (await list(admin, '&situacao=todos&data=publicacao&de=' + pub + '&ate=' + pub)).json()
            .items.length,
          3,
        );
        assert.equal(
          (
            await list(
              admin,
              '&situacao=todos&data=recebimento&de=' + receivedDay + '&ate=' + receivedDay,
            )
          ).json().items.length,
          3,
        );
        const day = (await detail(admin, a.id)).json().reviewed_at;
        const reviewDay = new Date(new Date(day).getTime() - 3 * 3600000)
          .toISOString()
          .slice(0, 10);
        assert.equal(
          (
            await list(
              admin,
              '&situacao=todos&data=conferencia&de=' + reviewDay + '&ate=' + reviewDay,
            )
          ).json().items.length,
          2,
        );
        assert.equal(
          (
            await list(admin, '&situacao=todos&data=conferencia&de=2001-01-01&ate=2001-01-01')
          ).json().counts.todos,
          0,
        );
        for (const query of [
          '&situacao=outro',
          '&leitura=outro',
          '&data=outro',
          '&data=conferencia&de=2026-02-30',
          '&de=2026-11-13&ate=2026-11-01',
          '&limit=101',
        ])
          assert.equal((await list(admin, query)).statusCode, 400);
        const empty = (await get(admin, '/api/alertas-doe?q=ausente-' + randomUUID())).json();
        assert.deepEqual(empty.items, []);
        assert.equal(empty.counts.todos, 0);
      },
    );
    await t.test(
      'duas pessoas decidem a mesma versão: uma decisão e conflitos, sem sobrescrita',
      async () => {
        const results = await Promise.all(
          Array.from({ length: 8 }, (_, i) =>
            decide(
              i % 2 ? admin : staff,
              c.id,
              i % 2 ? 'validar' : 'descartar',
              0,
              'Conferência concorrente fictícia.',
            ),
          ),
        );
        assert.equal(results.filter((r) => r.statusCode === 200).length, 1);
        assert.equal(results.filter((r) => r.statusCode === 409).length, 7);
        for (const r of results.filter((r) => r.statusCode === 409))
          assert.equal(r.json().code, 'DOE_REVIEW_CONFLICT');
        assert.equal(
          (await get(admin, `/api/alertas-doe/${c.id}/decisoes`)).json().items.length,
          1,
        );
        assert.equal(
          (
            await owner.query(
              "SELECT * FROM audit_events WHERE action='doe.occurrence_decided' AND resource_id=$1",
              [c.id],
            )
          ).rows.length,
          1,
        );
      },
    );
    await t.test(
      'reentrega confirma original e não toca situação, leituras nem decisões',
      async () => {
        const before = (await detail(staff, a.id)).json(),
          history = (await get(admin, `/api/alertas-doe/${a.id}/decisoes`)).json();
        for (let n = 0; n < 3; n++) {
          const r = await receive({
            ...a.data,
            ocorrencia: { ...a.data.ocorrencia, funcao: 'Outro metadado da reentrega' },
          });
          assert.equal(r.statusCode, 200);
          assert.deepEqual(r.json(), { recebido: true, id: a.data.ocorrencia.id });
        }
        assert.deepEqual((await detail(staff, a.id)).json(), before);
        assert.deepEqual((await get(admin, `/api/alertas-doe/${a.id}/decisoes`)).json(), history);
        assert.deepEqual(
          (await owner.query('SELECT * FROM doe_occurrences WHERE id=$1', [a.id])).rows[0],
          a.original,
        );
      },
    );
    await t.test('falha de auditoria desfaz decisão, estado e marcação de leitura', async () => {
      const x = await fixture('rollback');
      await owner.query(
        "CREATE FUNCTION doe2_audit_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action IN ('doe.occurrence_decided','doe.read_changed') THEN RAISE EXCEPTION 'auditoria indisponível no teste'; END IF; RETURN NEW; END $$; CREATE TRIGGER doe2_audit_failure BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION doe2_audit_failure();",
      );
      try {
        assert.equal((await decide(admin, x.id)).statusCode, 500);
        assert.equal((await read(admin, x.id, true)).statusCode, 500);
        const d = (await detail(admin, x.id)).json();
        assert.equal(d.status, 'pendente');
        assert.equal(d.version, 0);
        assert.equal(d.read_at, null);
        assert.equal(
          (await get(admin, `/api/alertas-doe/${x.id}/decisoes`)).json().items.length,
          0,
        );
      } finally {
        await owner.query(
          'DROP TRIGGER doe2_audit_failure ON audit_events; DROP FUNCTION doe2_audit_failure();',
        );
      }
      assert.equal((await decide(admin, x.id)).statusCode, 200);
    });
    await t.test(
      'autorização no servidor e sessão/origem/CSRF em todas as ações; Bearer não basta',
      async () => {
        for (const actor of [manager, sector, common]) {
          assert.equal((await detail(actor, a.id)).statusCode, 403);
          assert.equal((await get(actor, `/api/alertas-doe/${a.id}/leituras`)).statusCode, 403);
          assert.equal((await get(actor, `/api/alertas-doe/${a.id}/decisoes`)).statusCode, 403);
          assert.equal((await read(actor, a.id, true)).statusCode, 403);
          assert.equal((await decide(actor, a.id)).statusCode, 403);
        }
        for (const [suffix, payload] of [
          ['leitura', { lido: true }],
          ['decisoes', { acao: 'reabrir', versao: 3, confirmar: true, observacao: 'Teste' }],
        ] as const) {
          const url = `/api/alertas-doe/${a.id}/${suffix}`;
          for (const h of [
            {},
            { authorization: 'Bearer ' + token, origin },
            { cookie: admin.cookie, origin },
            { cookie: admin.cookie, origin, 'x-csrf-token': 'errado' },
            { cookie: admin.cookie, origin: 'http://outro.example', 'x-csrf-token': admin.csrf },
          ]) {
            const r = await app.inject({ method: 'POST', url, headers: h, payload });
            assert.ok([401, 403].includes(r.statusCode), r.body);
          }
        }
        for (const h of [{}, { authorization: 'Bearer ' + token }]) {
          const r = await app.inject({ url: `/api/alertas-doe/${a.id}/leituras`, headers: h });
          assert.equal(r.statusCode, 401);
        }
        assert.equal(
          (await get(admin, `/api/alertas-doe/${randomUUID()}/leituras`)).statusCode,
          404,
        );
        assert.equal((await read(admin, randomUUID(), true)).statusCode, 404);
        assert.equal((await decide(admin, randomUUID())).statusCode, 404);
        assert.equal(
          (await get(admin, `/api/alertas-doe/${randomUUID()}/decisoes`)).statusCode,
          404,
        );
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: `/api/alertas-doe/${a.id}/leitura`,
              headers: headers(admin),
              payload: { lido: 'sim', personId: ids.staff },
            })
          ).statusCode,
          400,
        );
        await owner.query(
          "UPDATE memberships SET role='manager' WHERE person_id=$1 AND role='grgd'",
          [ids.staff],
        );
        try {
          assert.equal((await read(staff, a.id, true)).statusCode, 403);
          assert.equal((await decide(staff, a.id, 'reabrir', 3, 'Revogado')).statusCode, 403);
          assert.equal((await list(staff)).statusCode, 403);
        } finally {
          await owner.query(
            "UPDATE memberships SET role='grgd' WHERE person_id=$1 AND role='manager'",
            [ids.staff],
          );
        }
      },
    );
    await t.test(
      'papel limitado preserva recebimento e decisões; leituras não podem ser truncadas',
      async () => {
        for (const sql of [
          'UPDATE doe_occurrences SET payload_json=payload_json',
          'DELETE FROM doe_occurrences',
          'UPDATE doe_occurrence_decisions SET author_name=author_name',
          'DELETE FROM doe_occurrence_decisions',
          'TRUNCATE doe_occurrence_decisions',
          'DELETE FROM doe_occurrence_reviews',
          'TRUNCATE doe_occurrence_reviews',
          'TRUNCATE doe_occurrence_reads',
        ])
          await assert.rejects(db.query(sql));
        const restart = await buildApp(config, db);
        try {
          const d = (
            await restart.inject({
              url: `/api/alertas-doe/${a.id}`,
              headers: { cookie: staff.cookie },
            })
          ).json();
          assert.equal(d.status, 'validado');
          assert.equal(d.version, 3);
          assert.ok(d.read_at);
          assert.deepEqual(d.payload, a.data);
        } finally {
          await restart.close();
        }
      },
    );
    assert.deepEqual(await domainSnapshot(), domainBefore);
  } finally {
    await app.close();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});
