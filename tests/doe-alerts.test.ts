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
import { doeBodyLimit, doeReceivePath } from '../apps/api/src/modules/doe-contract.js';

void test('DOE: recebimento de serviço, histórico restrito e persistência transacional', async (t) => {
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
    DATABASE_URL: 'postgresql://unused@localhost/prgd_doe_test',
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
  const get = (actor: typeof admin, path = '/api/alertas-doe') =>
    app.inject({ url: path, headers: { cookie: actor.cookie } });
  function send(data = doeDelivery(), headers: Record<string, string> = {}) {
    return app.inject({
      method: 'POST',
      url: doeReceivePath,
      headers: {
        authorization: 'Bearer ' + token,
        'content-type': 'application/json',
        'idempotency-key': data.ocorrencia.id,
        ...headers,
      },
      payload: data,
    });
  }
  const totals = async () => {
    const result: Record<string, unknown> = {};
    for (const table of ['people', 'participants', 'memberships', 'professional_profiles'])
      result[table] = (
        await owner.query(
          `SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb) AS rows FROM ${table} t`.replace(
            'ORDER BY id',
            table === 'professional_profiles' ? 'ORDER BY person_id' : 'ORDER BY id',
          ),
        )
      ).rows[0].rows;
    return result;
  };
  const domainBefore = await totals();
  try {
    await t.test(
      'segredo ausente desabilita só o receptor; sessão de usuário não substitui Bearer',
      async () => {
        const disabled = await buildApp({ ...config, DOE_INTEGRACAO_TOKEN: undefined }, db);
        try {
          assert.equal(
            (await disabled.inject({ method: 'POST', url: doeReceivePath, payload: doeDelivery() }))
              .statusCode,
            503,
          );
        } finally {
          await disabled.close();
        }
        for (const authorization of [
          '',
          'Bearer ' + randomBytes(32).toString('hex'),
          'Basic ' + token,
          'Bearer curto',
        ]) {
          const r = await send(doeDelivery(), {
            authorization,
            cookie: admin.cookie,
            origin,
            'x-csrf-token': admin.csrf,
          });
          assert.equal(r.statusCode, 401, r.body);
          assert.equal(r.json().recebido, undefined);
          assert.ok(!r.body.includes(token));
        }
      },
    );
    await t.test(
      'Bearer só autentica o POST de integração; sessão, origem e CSRF continuam exigidos nas demais rotas',
      async () => {
        assert.equal(
          (
            await app.inject({
              url: '/api/alertas-doe',
              headers: { authorization: 'Bearer ' + token },
            })
          ).statusCode,
          401,
        );
        assert.equal(
          (await app.inject({ url: '/api/me', headers: { authorization: 'Bearer ' + token } }))
            .statusCode,
          401,
        );
        const data = doeDelivery();
        assert.equal(
          (
            await app.inject({
              method: 'GET',
              url: doeReceivePath,
              headers: { authorization: 'Bearer ' + token },
            })
          ).statusCode,
          404,
        );
        for (const path of ['/api/integracao/doe/outro', doeReceivePath + '/', '/api/orgaos'])
          assert.equal(
            (
              await app.inject({
                method: 'POST',
                url: path,
                headers: { authorization: 'Bearer ' + token },
                payload: data,
              })
            ).statusCode,
            403,
          );
        const body = { code: 'DOE-' + randomUUID(), name: 'Órgão fictício sem gravação' };
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: '/api/orgaos',
              headers: { authorization: 'Bearer ' + token, origin },
              payload: body,
            })
          ).statusCode,
          401,
        );
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: '/api/orgaos',
              headers: { authorization: 'Bearer ' + token, origin, cookie: admin.cookie },
              payload: body,
            })
          ).statusCode,
          403,
        );
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: '/api/orgaos',
              headers: {
                authorization: 'Bearer ' + token,
                origin: 'https://outra.example',
                cookie: admin.cookie,
                'x-csrf-token': admin.csrf,
              },
              payload: body,
            })
          ).statusCode,
          403,
        );
        assert.ok(!(await get(admin, '/api/session')).body.includes(token));
        const closed = await buildApp({ ...config, AUTH_MODE: 'disabled' }, db);
        const sample = doeDelivery({ pagina: 101 });
        try {
          assert.equal(
            (
              await closed.inject({
                method: 'POST',
                url: doeReceivePath,
                headers: {
                  authorization: 'Bearer ' + token,
                  'idempotency-key': sample.ocorrencia.id,
                },
                payload: sample,
              })
            ).statusCode,
            201,
          );
          assert.equal(
            (
              await closed.inject({
                url: '/api/alertas-doe',
                headers: { authorization: 'Bearer ' + token },
              })
            ).statusCode,
            503,
          );
        } finally {
          await closed.close();
        }
      },
    );
    await t.test(
      'rejeita contrato, ID recalculado, chave, mídia e JSON inválidos sem confirmação',
      async () => {
        const sample = doeDelivery();
        const bad: unknown[] = [
          { ...sample, versaoEsquema: 2 },
          { ...sample, documento: { ...sample.documento, sha256: 'X'.repeat(64) } },
          ...[
            { pessoa: '' },
            { pessoa: '   ' },
            { pessoa: 'a'.repeat(301) },
            { tema: 't'.repeat(161) },
            { tipo: 'nomeacao' },
            { pagina: 0 },
            { pagina: 1.5 },
            { pagina: Number.MAX_SAFE_INTEGER + 1 },
            { origemTexto: 'HTML' },
            { situacao: 'validado' },
            { funcao: '' },
            { orgao: undefined },
            { trecho: null },
            { pendencias: [''] },
            { pendencias: Array(21).fill('pendência') },
            { pendencias: ['p'.repeat(2001)] },
            { id: 'doe-v1-' + '0'.repeat(64) },
          ].map((patch) => ({ ...sample, ocorrencia: { ...sample.ocorrencia, ...patch } })),
          ...[
            { dataPublicacao: '2026-02-30' },
            { dataPublicacao: undefined },
            { fonte: 'http://example.com/x' },
            { fonte: 'https://usuario:senha@example.com/x' },
            { fonte: 'javascript:alert(1)' },
            { fonte: undefined },
          ].map((patch) => ({ ...sample, documento: { ...sample.documento, ...patch } })),
        ];
        for (const data of bad) {
          const r = await app.inject({
            method: 'POST',
            url: doeReceivePath,
            headers: { authorization: 'Bearer ' + token, 'idempotency-key': sample.ocorrencia.id },
            payload: data as object,
          });
          assert.equal(r.statusCode, 400, r.body);
          assert.equal(r.json().recebido, undefined);
        }
        for (const key of ['', randomUUID()])
          assert.equal((await send(sample, { 'idempotency-key': key })).statusCode, 400);
        const malformed = await app.inject({
          method: 'POST',
          url: doeReceivePath,
          headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
          payload: '{',
        });
        assert.equal(malformed.statusCode, 400);
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: doeReceivePath,
              headers: { authorization: 'Bearer ' + token, 'content-type': 'text/plain' },
              payload: JSON.stringify(sample),
            })
          ).statusCode,
          415,
        );
      },
    );
    let persistedId: string;
    const receipt = doeDelivery({
      pessoa: 'Pessoa fictícia ' + randomUUID(),
      trecho: '  Texto literal\ncom pontuação e evidência preservadas.  ',
      pagina: 22,
    });
    await t.test(
      'grava evidência original e auditoria sem pessoa/órgão fictício de sistema nem associação automática',
      async () => {
        const r = await send(receipt);
        assert.equal(r.statusCode, 201, r.body);
        assert.deepEqual(r.json(), { recebido: true, id: receipt.ocorrencia.id });
        assert.equal(r.headers['cache-control'], 'no-store');
        const row = (
          await db.query('SELECT * FROM doe_occurrences WHERE external_id=$1', [
            receipt.ocorrencia.id,
          ])
        ).rows[0];
        persistedId = row.id;
        assert.deepEqual(JSON.parse(row.payload_json), receipt);
        assert.ok(row.received_at);
        const a = (
          await db.query(
            "SELECT * FROM audit_events WHERE resource_type='doe_occurrence' AND resource_id=$1",
            [row.id],
          )
        ).rows;
        assert.equal(a.length, 1);
        assert.equal(a[0].action, 'doe.occurrence_received');
        assert.equal(a[0].actor_id, null);
        assert.equal(a[0].membership_id, null);
        assert.equal(a[0].organization_id, null);
        assert.equal(a[0].details.service, 'monitor_doe');
        assert.ok(!JSON.stringify(a).includes(token));
        assert.deepEqual(await totals(), domainBefore);
      },
    );
    await t.test(
      'repetição confirma o registro original sem duplicar alerta, auditoria ou substituir evidência',
      async () => {
        const changed = doeDelivery(
          { ...receipt.ocorrencia, funcao: 'Outra função informada', pendencias: [] },
          receipt.documento,
        );
        const r = await send(changed);
        assert.equal(r.statusCode, 200, r.body);
        assert.deepEqual(r.json(), { recebido: true, id: receipt.ocorrencia.id });
        const rows = (
          await db.query('SELECT id,payload_json FROM doe_occurrences WHERE external_id=$1', [
            receipt.ocorrencia.id,
          ])
        ).rows;
        assert.equal(rows.length, 1);
        assert.equal(rows[0].id, persistedId!);
        assert.deepEqual(JSON.parse(rows[0].payload_json), receipt);
        assert.equal(
          (await db.query('SELECT 1 FROM audit_events WHERE resource_id=$1', [persistedId!])).rows
            .length,
          1,
        );
      },
    );
    await t.test(
      'repetições concorrentes produzem uma gravação e uma auditoria, inclusive após resposta perdida',
      async () => {
        const data = doeDelivery({ pagina: 303, pessoa: 'Concorrência fictícia ' + randomUUID() });
        const replies = await Promise.all(Array.from({ length: 8 }, () => send(data)));
        assert.deepEqual(
          replies.map((r) => r.statusCode).sort(),
          [200, 200, 200, 200, 200, 200, 200, 201],
        );
        replies.forEach((r) =>
          assert.deepEqual(r.json(), { recebido: true, id: data.ocorrencia.id }),
        );
        assert.equal(
          Number(
            (
              await db.query('SELECT count(*) FROM doe_occurrences WHERE external_id=$1', [
                data.ocorrencia.id,
              ])
            ).rows[0].count,
          ),
          1,
        );
        assert.equal((await send(data)).statusCode, 200);
        assert.equal(
          Number(
            (
              await db.query(
                "SELECT count(*) FROM audit_events WHERE action='doe.occurrence_received' AND details->>'externalId'=$1",
                [data.ocorrencia.id],
              )
            ).rows[0].count,
          ),
          1,
        );
      },
    );
    await t.test(
      'falha na auditoria desfaz o alerta; nova tentativa só confirma depois da recuperação',
      async () => {
        const data = doeDelivery({ pagina: 404, pessoa: 'Rollback fictício ' + randomUUID() });
        await owner.query(
          "CREATE FUNCTION doe_receipt_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='doe.occurrence_received' THEN RAISE EXCEPTION 'simulação de auditoria indisponível'; END IF; RETURN NEW; END $$; CREATE TRIGGER doe_receipt_test_fail BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION doe_receipt_test_fail();",
        );
        try {
          const r = await send(data);
          assert.equal(r.statusCode, 500, r.body);
          assert.equal(r.json().recebido, undefined);
          assert.equal(
            (
              await db.query('SELECT 1 FROM doe_occurrences WHERE external_id=$1', [
                data.ocorrencia.id,
              ])
            ).rows.length,
            0,
          );
        } finally {
          await owner.query(
            'DROP TRIGGER doe_receipt_test_fail ON audit_events; DROP FUNCTION doe_receipt_test_fail();',
          );
        }
        assert.equal((await send(data)).statusCode, 201);
        assert.equal((await send(data)).statusCode, 200);
      },
    );
    await t.test('ACK aguarda o COMMIT definitivo', async () => {
      let release!: () => void, reached!: () => void;
      const gate = new Promise<void>((resolve) => {
          release = resolve;
        }),
        atCommit = new Promise<void>((resolve) => {
          reached = resolve;
        });
      const wrapped = {
        async connect() {
          const c = await db.connect();
          return {
            query: async (sql: string, values?: unknown[]) => {
              if (sql === 'COMMIT') {
                reached();
                await gate;
              }
              return values ? c.query(sql, values) : c.query(sql);
            },
            release: () => c.release(),
          };
        },
      } as unknown as Pool;
      const gated = await buildApp(config, wrapped),
        data = doeDelivery({ pagina: 505 });
      let responded = false;
      const response = gated
        .inject({
          method: 'POST',
          url: doeReceivePath,
          headers: { authorization: 'Bearer ' + token, 'idempotency-key': data.ocorrencia.id },
          payload: data,
        })
        .then((r) => {
          responded = true;
          return r;
        });
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          atCommit,
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error('COMMIT não alcançado')), 5000);
          }),
        ]);
        assert.equal(responded, false);
        if (!embedded)
          assert.equal(
            (
              await owner.query('SELECT 1 FROM doe_occurrences WHERE external_id=$1', [
                data.ocorrencia.id,
              ])
            ).rows.length,
            0,
          );
        release();
        assert.equal((await response).statusCode, 201);
        assert.equal(
          (
            await db.query('SELECT 1 FROM doe_occurrences WHERE external_id=$1', [
              data.ocorrencia.id,
            ])
          ).rows.length,
          1,
        );
      } finally {
        if (timer) clearTimeout(timer);
        release();
        await response;
        await gated.close();
      }
    });
    await t.test(
      'aceita 64 KiB, recusa excesso e descarta campos fora da projeção do contrato',
      async () => {
        const data = doeDelivery({ pagina: 606 });
        const payload = { ...data, ignorado: '' };
        const base = JSON.stringify(payload);
        payload.ignorado = 'x'.repeat(doeBodyLimit - Buffer.byteLength(base));
        const raw = JSON.stringify(payload);
        assert.equal(Buffer.byteLength(raw), doeBodyLimit);
        const headers = {
          authorization: 'Bearer ' + token,
          'content-type': 'application/json',
          'idempotency-key': data.ocorrencia.id,
        };
        assert.equal(
          (await app.inject({ method: 'POST', url: doeReceivePath, headers, payload: raw }))
            .statusCode,
          201,
        );
        assert.equal(
          (await app.inject({ method: 'POST', url: doeReceivePath, headers, payload: raw + ' ' }))
            .statusCode,
          413,
        );
        const row = (
          await db.query('SELECT payload_json FROM doe_occurrences WHERE external_id=$1', [
            data.ocorrencia.id,
          ])
        ).rows[0];
        assert.deepEqual(JSON.parse(row.payload_json), data);
      },
    );
    await t.test(
      'preserva caracteres aceitos pelo monitor que jsonb não representa, inclusive em busca e detalhe',
      async () => {
        for (const strange of ['\u0000', '\ud800']) {
          const data = doeDelivery(
            {
              pessoa: 'Unicode fictício ' + strange,
              pagina: 800,
              trecho: 'Trecho literal ' + strange + ' preservado',
              pendencias: ['Conferir caractere ' + strange],
            },
            { dataPublicacao: '0000-02-29' },
          );
          const r = await send(data);
          assert.equal(r.statusCode, 201, r.body);
          const row = (
            await db.query('SELECT id,payload_json FROM doe_occurrences WHERE external_id=$1', [
              data.ocorrencia.id,
            ])
          ).rows[0];
          assert.deepEqual(JSON.parse(row.payload_json), data);
          assert.deepEqual((await get(staff, '/api/alertas-doe/' + row.id)).json().payload, data);
          const history = (
            await get(staff, '/api/alertas-doe?q=' + encodeURIComponent('Unicode fictício'))
          ).json();
          assert.ok(history.items.some((item: any) => item.external_id === data.ocorrencia.id));
          assert.equal((await send(data)).statusCode, 200);
        }
      },
    );
    await t.test(
      'histórico e detalhe exigem Admin/GRGD, com filtros e paginação antes do limite',
      async () => {
        for (const actor of [manager, sector, common]) {
          assert.equal((await get(actor)).statusCode, 403);
          assert.equal((await get(actor, '/api/alertas-doe/' + persistedId!)).statusCode, 403);
        }
        assert.equal((await app.inject({ url: '/api/alertas-doe' })).statusCode, 401);
        assert.equal(
          (await get(staff, '/api/alertas-doe/' + persistedId!)).json().payload.ocorrencia.trecho,
          receipt.ocorrencia.trecho,
        );
        const prefix = 'Filtro DOE ' + randomUUID(),
          expected: string[] = [];
        for (let n = 0; n < 5; n++) {
          const data = doeDelivery(
            {
              pessoa: prefix,
              pagina: 700 + n,
              tipo: n % 2 ? 'retificação' : 'designação',
              pendencias: n % 2 ? [] : ['Pendência fictícia'],
            },
            { dataPublicacao: '2026-11-' + (10 + n) },
          );
          assert.equal((await send(data)).statusCode, 201);
          expected.unshift(data.ocorrencia.id);
        }
        const query = '/api/alertas-doe?q=' + encodeURIComponent(prefix);
        const first = (await get(admin, query + '&limit=2')).json();
        assert.equal(first.nextOffset, 2);
        assert.deepEqual(
          first.items.map((r: any) => r.external_id),
          expected.slice(0, 2),
        );
        assert.deepEqual(
          (await get(staff, query + '&limit=2&offset=2'))
            .json()
            .items.map((r: any) => r.external_id),
          expected.slice(2, 4),
        );
        assert.equal(
          (await get(staff, query + '&tipo=retifica%C3%A7%C3%A3o&pendencias=sem')).json().items
            .length,
          2,
        );
        assert.equal(
          (await get(staff, query + '&de=2026-11-11&ate=2026-11-13')).json().items.length,
          3,
        );
        assert.equal((await get(staff, query + '&pendencias=com')).json().items.length, 3);
        for (const bad of [
          'limit=101',
          'offset=-1',
          'tipo=invalido',
          'de=2026-02-30',
          'de=2026-11-20&ate=2026-11-01',
          'pendencias=validado',
        ])
          assert.equal((await get(staff, '/api/alertas-doe?' + bad)).statusCode, 400);
        assert.equal((await get(staff, '/api/alertas-doe/' + randomUUID())).statusCode, 404);
        const detail = await get(staff, '/api/alertas-doe/' + persistedId!);
        assert.ok(!detail.body.includes(token));
        assert.equal(detail.headers['cache-control'], 'no-store');
      },
    );
    await t.test(
      'papel limitado não atualiza, exclui ou trunca o histórico; recebimento não altera cadastros',
      async () => {
        for (const sql of [
          'UPDATE doe_occurrences SET received_at=now()',
          'DELETE FROM doe_occurrences',
          'TRUNCATE doe_occurrences',
        ])
          await assert.rejects(db.query(sql));
        assert.deepEqual(await totals(), domainBefore);
      },
    );
    await t.test(
      'reinício preserva o recebimento e a repetição; bloqueio da conta impede consultar o histórico',
      async () => {
        await app.close();
        const restarted = await buildApp(config, db);
        try {
          const r = await restarted.inject({
            method: 'POST',
            url: doeReceivePath,
            headers: { authorization: 'Bearer ' + token, 'idempotency-key': receipt.ocorrencia.id },
            payload: receipt,
          });
          assert.equal(r.statusCode, 200);
          assert.deepEqual(r.json(), { recebido: true, id: receipt.ocorrencia.id });
          assert.equal(
            (
              await restarted.inject({
                url: '/api/alertas-doe/' + persistedId!,
                headers: { cookie: staff.cookie },
              })
            ).statusCode,
            200,
          );
          await owner.query(
            "UPDATE access_accounts SET status='blocked',status_changed_by=$2 WHERE person_id=$1",
            [ids.staff, ids.admin],
          );
          assert.equal(
            (
              await restarted.inject({
                url: '/api/alertas-doe/' + persistedId!,
                headers: { cookie: staff.cookie },
              })
            ).statusCode,
            401,
          );
        } finally {
          await owner.query(
            "UPDATE access_accounts SET status='active',status_changed_by=$2 WHERE person_id=$1",
            [ids.staff, ids.admin],
          );
          await restarted.close();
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
