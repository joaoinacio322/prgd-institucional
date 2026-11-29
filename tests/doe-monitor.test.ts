import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';
import { monitorEvent, monitorExamples } from './doe-monitor-fixture.js';
import {
  doeMonitorPath,
  monitorEventId,
  type MonitorEvent,
} from '../apps/api/src/modules/doe-monitor-contract.js';
import { manualReview } from './doe-monitor-review-fixture.js';
import { doeMonitorReviewPath } from '../apps/api/src/modules/doe-monitor-review-contract.js';
import { doeDelivery } from './doe-fixture.js';
import { doeReceivePath } from '../apps/api/src/modules/doe-contract.js';
void test('DOE-3: recebimento, projeção e acompanhamento restrito sem falsa conclusão', async (t) => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  if (!embedded)
    for (const u of [process.env.DATABASE_URL, process.env.MIGRATION_DATABASE_URL].filter(Boolean))
      assert.match(new URL(u!).pathname, /_test$/);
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
    DATABASE_URL: 'postgresql://unused@localhost/prgd_monitor_test',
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
  const get = (path: string, actor = admin) =>
    app.inject({ url: path, headers: { cookie: actor.cookie } });
  const send = (event: MonitorEvent = monitorEvent(), headers: Record<string, string> = {}) =>
    app.inject({
      method: 'POST',
      url: doeMonitorPath,
      headers: {
        authorization: 'Bearer ' + token,
        'content-type': 'application/json',
        'idempotency-key': event.id,
        ...headers,
      },
      payload: event,
    });
  const runId = async (execId: string) =>
    (await owner.query('SELECT id FROM doe_monitor_runs WHERE execution_id=$1', [execId])).rows[0]
      .id as string;
  const detail = async (execId: string) =>
    (await get('/api/monitoramento-doe/execucoes/' + (await runId(execId)))).json();
  const snapshot = async () => {
    const result: Record<string, unknown> = {};
    for (const table of [
      'people',
      'memberships',
      'events',
      'participants',
      'professional_profiles',
      'doe_occurrences',
      'doe_occurrence_reads',
      'doe_occurrence_reviews',
      'doe_occurrence_decisions',
    ])
      result[table] = (
        await owner.query(`SELECT to_jsonb(t) AS value FROM ${table} t ORDER BY to_jsonb(t)::text`)
      ).rows;
    return result;
  };
  const before = await snapshot();
  try {
    await t.test(
      'autenticação exclusiva de integração, receptor desabilitado sem token, usuário não substitui serviço',
      async () => {
        const disabled = await buildApp({ ...config, DOE_INTEGRACAO_TOKEN: undefined }, db);
        try {
          assert.equal(
            (
              await disabled.inject({
                method: 'POST',
                url: doeMonitorPath,
                payload: monitorEvent(),
              })
            ).statusCode,
            503,
          );
        } finally {
          await disabled.close();
        }
        for (const auth of [
          '',
          'Bearer errado',
          'Bearer ' + randomBytes(32).toString('hex'),
          'Basic ' + token,
        ])
          assert.equal(
            (
              await send(monitorEvent(), {
                authorization: auth,
                cookie: admin.cookie,
                origin,
                'x-csrf-token': admin.csrf,
              })
            ).statusCode,
            401,
          );
        assert.equal(
          (await owner.query('SELECT count(*)::int AS n FROM doe_monitor_events')).rows[0].n,
          0,
        );
      },
    );
    await t.test(
      'corpo, chave, fonte e identificador inválidos não são confirmados; desconhecidos ficam nulos',
      async () => {
        const e = monitorEvent();
        for (const patch of [
          { id: 'doe-v1-' + 'a'.repeat(64) },
          { sequencia: 0 },
          { contagens: { ...e.contagens, ocorrencias: -1 } },
          { dataPublicacao: undefined },
          { documento: { ...e.documento, tipoEdicao: 'principal' } },
          {
            documento: { ...e.documento, fonte: 'https://diariooficial.cepe.com.br/a.pdf?token=x' },
          },
          { tipo: 'sem_edicao_confirmada' },
        ]) {
          const r = await send({ ...e, ...patch } as MonitorEvent);
          assert.equal(r.statusCode, 400, r.body);
          assert.equal(r.json().recebido, undefined);
        }
        assert.equal((await send(e, { 'idempotency-key': 'outro' })).statusCode, 400);
        assert.equal((await send(e, { 'content-type': 'text/plain' })).statusCode, 415);
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: doeMonitorPath,
              headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
              payload: '{',
            })
          ).statusCode,
          400,
        );
      },
    );
    await t.test(
      'persiste corpo inteiro antes de projetar, não expõe extras na tela e confirma repetição sem sobrescrever',
      async () => {
        const e = monitorEvent({
          execucaoId: 'doe-exec-' + randomUUID(),
          extra: { texto: 'Sentinela privada \u0000\ud800' },
        });
        const first = await send(e);
        assert.equal(first.statusCode, 201, first.body);
        assert.deepEqual(first.json(), { recebido: true, id: e.id });
        assert.ok(!first.body.includes(token));
        assert.equal(first.headers['cache-control'], 'no-store');
        const row = (
          await owner.query('SELECT * FROM doe_monitor_events WHERE external_id=$1', [e.id])
        ).rows[0];
        assert.deepEqual(JSON.parse(row.payload_json), e);
        const second = await send(Object.fromEntries(Object.entries(e).reverse()) as MonitorEvent);
        assert.equal(second.statusCode, 200, second.body);
        assert.deepEqual(
          (await owner.query('SELECT * FROM doe_monitor_events WHERE external_id=$1', [e.id]))
            .rows[0],
          row,
        );
        const id = await runId(e.execucaoId);
        for (const path of [
          '/api/monitoramento-doe/resumo',
          '/api/monitoramento-doe/execucoes',
          '/api/monitoramento-doe/execucoes/' + id,
          '/api/monitoramento-doe/execucoes/' + id + '/eventos',
        ]) {
          const r = await get(path);
          assert.equal(r.statusCode, 200, r.body);
          assert.ok(!r.body.includes('Sentinela privada'));
          assert.ok(!r.body.includes(token));
        }
        assert.equal(
          (
            await owner.query(
              "SELECT count(*)::int AS n FROM audit_events WHERE action='doe.monitor_event_received' AND details->>'externalId'=$1",
              [e.id],
            )
          ).rows[0].n,
          1,
        );
        const a = (
          await owner.query(
            "SELECT * FROM audit_events WHERE action='doe.monitor_event_received' AND details->>'externalId'=$1",
            [e.id],
          )
        ).rows[0];
        assert.equal(a.actor_id, null);
        assert.equal(a.details.service, 'monitor_doe');
      },
    );
    await t.test(
      'repetições concorrentes gravam um evento e uma auditoria; execução não é duplicada',
      async () => {
        const e = monitorEvent({ execucaoId: 'doe-exec-' + randomUUID() });
        const r = await Promise.all(Array.from({ length: 8 }, () => send(e)));
        assert.equal(r.filter((x) => x.statusCode === 201).length, 1);
        assert.equal(r.filter((x) => x.statusCode === 200).length, 7);
        assert.equal(
          (
            await owner.query(
              'SELECT count(*)::int AS n FROM doe_monitor_runs WHERE execution_id=$1',
              [e.execucaoId],
            )
          ).rows[0].n,
          1,
        );
        assert.equal(
          (
            await owner.query(
              "SELECT count(*)::int AS n FROM audit_events WHERE action='doe.monitor_event_received' AND details->>'externalId'=$1",
              [e.id],
            )
          ).rows[0].n,
          1,
        );
      },
    );
    await t.test(
      'falha de auditoria desfaz evento e projeção; reenvio após recuperação confirma normalmente',
      async () => {
        const e = monitorEvent({ execucaoId: 'doe-exec-' + randomUUID() });
        await owner.query(
          "CREATE FUNCTION monitor_audit_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='doe.monitor_event_received' THEN RAISE EXCEPTION 'falha simulada'; END IF; RETURN NEW; END $$; CREATE TRIGGER monitor_audit_failure BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION monitor_audit_failure();",
        );
        try {
          assert.equal((await send(e)).statusCode, 500);
          assert.equal(
            (
              await owner.query('SELECT * FROM doe_monitor_runs WHERE execution_id=$1', [
                e.execucaoId,
              ])
            ).rows.length,
            0,
          );
          assert.equal(
            (await owner.query('SELECT * FROM doe_monitor_events WHERE external_id=$1', [e.id]))
              .rows.length,
            0,
          );
        } finally {
          await owner.query(
            'DROP TRIGGER monitor_audit_failure ON audit_events; DROP FUNCTION monitor_audit_failure();',
          );
        }
        assert.equal((await send(e)).statusCode, 201);
        assert.equal((await send(e)).statusCode, 200);
      },
    );
    await t.test(
      'ACK espera COMMIT, inclusive antes de evento e auditoria ficarem visíveis a outra conexão',
      async () => {
        const e = monitorEvent({ execucaoId: 'doe-exec-' + randomUUID() });
        let release!: () => void, atCommit!: () => void;
        const gate = new Promise<void>((r) => (release = r)),
          ready = new Promise<void>((r) => (atCommit = r));
        const wrapped = {
          query: db.query.bind(db),
          async connect() {
            const client = await db.connect();
            return {
              async query(sql: string, values?: unknown[]) {
                if (sql === 'COMMIT') {
                  atCommit();
                  await gate;
                }
                return client.query(sql, values);
              },
              release: () => client.release(),
            };
          },
        } as unknown as Pool;
        const gated = await buildApp(config, wrapped);
        let responded = false;
        const pending = gated
          .inject({
            method: 'POST',
            url: doeMonitorPath,
            headers: { authorization: 'Bearer ' + token, 'idempotency-key': e.id },
            payload: e,
          })
          .then((r) => {
            responded = true;
            return r;
          });
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            ready,
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(Error('Commit não alcançado')), 5000);
            }),
          ]);
          assert.equal(responded, false);
          if (!embedded)
            assert.equal(
              (await owner.query('SELECT * FROM doe_monitor_events WHERE external_id=$1', [e.id]))
                .rows.length,
              0,
            );
          release();
          assert.equal((await pending).statusCode, 201);
        } finally {
          if (timer) clearTimeout(timer);
          release();
          await pending;
          await gated.close();
        }
      },
    );
    await t.test(
      'eventos atrasados recompõem por sequência; encerramento não apaga pausa nem produz zero',
      async () => {
        const e = monitorExamples.slice(0, 6);
        for (const index of [5, 3, 1, 2, 0, 4])
          assert.equal((await send(e[index])).statusCode, 201);
        const d = await detail(e[0].execucaoId);
        assert.equal(d.status, 'interrompida');
        assert.equal(d.stageFinished, true);
        assert.equal(d.hasResults, null);
        assert.equal(d.publications[0].ocorrencias, null);
        assert.equal(d.publications[0].documento.paginas, null);
        assert.equal(d.publications.length, 1);
        const events = (
          await get('/api/monitoramento-doe/execucoes/' + d.id + '/eventos?limit=2')
        ).json();
        assert.deepEqual(
          events.items.map((x: { sequencia: number }) => x.sequencia),
          [1, 2],
        );
        assert.equal(events.nextOffset, 2);
        assert.ok(events.items[0].receivedAt);
        assert.equal(events.items[0].registradoEm, e[0].registradoEm);
      },
    );
    await t.test(
      'execução antiga com atividade posterior não substitui a mais recente iniciada; fila continua global',
      async () => {
        const older = monitorExamples[0].execucaoId,
          newer = monitorExamples[6].execucaoId;
        for (const e of monitorExamples.slice(6, 12)) assert.equal((await send(e)).statusCode, 201);
        const oldQueue = monitorEvent(
          {
            execucaoId: older,
            sequencia: 7,
            tipo: 'entregas_verificadas',
            registradoEm: '2026-11-16T20:00:00Z',
          },
          {},
          { confirmadasNaFila: 100, pendentesNaFila: 7, falhasImportacaoNaFila: 0 },
        );
        await send(oldQueue);
        const summary = (await get('/api/monitoramento-doe/resumo')).json();
        assert.equal(summary.latest.executionId, newer);
        assert.equal(summary.latest.status, 'concluida');
        assert.equal(summary.latest.hasResults, false);
        assert.equal(summary.queue.contagens.confirmadasNaFila, 100);
        assert.equal(summary.queue.execucaoId, older);
        assert.equal(summary.latest.publications[0].receivedOccurrences, 0);
        assert.equal(summary.latest.publications[0].ocorrencias, 0);
      },
    );
    await t.test(
      'não localizado não confirma ausência e nem recebe contagens de outra fila ou análise',
      async () => {
        for (const e of monitorExamples.slice(12)) await send(e);
        const d = await detail(monitorExamples[12].execucaoId);
        assert.equal(d.status, 'nao_localizada');
        assert.equal(d.hasResults, null);
        assert.equal(d.publications[0].ocorrencias, null);
        assert.equal(d.publications[0].receivedOccurrences, null);
        assert.equal(d.publications[0].documento.tipoEdicao, 'nao_identificada');
        assert.notEqual(d.dataAlvo, monitorExamples[0].dataAlvo);
      },
    );
    await t.test(
      'publicações diferentes na mesma data não são unificadas e filtros atuam antes da paginação',
      async () => {
        const exec = 'doe-exec-' + randomUUID();
        const rows = [...monitorExamples.slice(0, 4), ...monitorExamples.slice(7, 10)];
        for (let i = 0; i < rows.length; i++) {
          const e = rows[i];
          await send(
            monitorEvent({ ...e, execucaoId: exec, sequencia: i + 1 }, e.documento, e.contagens),
          );
        }
        const d = await detail(exec);
        assert.equal(d.publications.length, 2);
        assert.equal(d.publications[0].dataPublicacao, d.publications[1].dataPublicacao);
        assert.notEqual(d.publications[0].documento.sha256, d.publications[1].documento.sha256);
        assert.equal(d.status, 'interrompida');
        assert.ok(
          (
            await get(
              '/api/monitoramento-doe/execucoes?data=publicacao&de=2026-11-12&ate=2026-11-12&situacao=interrompida',
            )
          )
            .json()
            .items.some((x: { id: string }) => x.id === d.id),
        );
        assert.ok(
          !(await get('/api/monitoramento-doe/execucoes?data=alvo&de=2026-11-12&ate=2026-11-12'))
            .json()
            .items.some((x: { id: string }) => x.id === d.id),
        );
        for (let n = 0; n < 23; n++)
          await send(
            monitorEvent({
              execucaoId: 'doe-exec-' + randomUUID(),
              registradoEm: '2026-11-17T12:00:' + String(n).padStart(2, '0') + 'Z',
            }),
          );
        const first = (await get('/api/monitoramento-doe/execucoes?limit=20')).json();
        assert.equal(first.items.length, 20);
        assert.equal(first.nextOffset, 20);
        const second = (await get('/api/monitoramento-doe/execucoes?limit=20&offset=20')).json();
        assert.ok(second.items.length > 0);
        assert.ok(
          !second.items.some((x: { id: string }) =>
            first.items.some((y: { id: string }) => y.id === x.id),
          ),
        );
        const empty = (
          await get('/api/monitoramento-doe/execucoes?de=2001-01-01&ate=2001-01-01')
        ).json();
        assert.deepEqual(empty.items, []);
        for (const f of [
          'de=2026-02-30',
          'de=2026-11-13&ate=2026-11-01',
          'limit=101',
          'situacao=sucesso',
          'resultados=zero',
          'data=domingo',
        ])
          assert.equal((await get('/api/monitoramento-doe/execucoes?' + f)).statusCode, 400);
        const zero = (await get('/api/monitoramento-doe/execucoes?resultados=sem')).json();
        assert.ok(zero.items.length > 0);
        assert.ok(
          zero.items.every(
            (x: { hasResults: boolean; status: string }) =>
              x.hasResults === false && x.status === 'concluida',
          ),
        );
      },
    );
    await t.test('limite de 16 KiB aceita borda, recusa excesso sem confirmação', async () => {
      const e = monitorEvent({ execucaoId: 'doe-exec-' + randomUUID(), padding: '' });
      e.padding = 'x'.repeat(16384 - Buffer.byteLength(JSON.stringify(e)));
      e.id = monitorEventId(e);
      const raw = JSON.stringify(e);
      assert.equal(Buffer.byteLength(raw), 16384);
      const h = {
        authorization: 'Bearer ' + token,
        'idempotency-key': e.id,
        'content-type': 'application/json',
      };
      assert.equal(
        (await app.inject({ method: 'POST', url: doeMonitorPath, headers: h, payload: raw }))
          .statusCode,
        201,
      );
      assert.equal(
        (await app.inject({ method: 'POST', url: doeMonitorPath, headers: h, payload: raw + ' ' }))
          .statusCode,
        413,
      );
    });
    await t.test(
      'somente Admin/GRGD consultam; token não é sessão; origem/CSRF das ações existentes preservados',
      async () => {
        const id = await runId(monitorExamples[0].execucaoId);
        for (const path of [
          '/api/monitoramento-doe/resumo',
          '/api/monitoramento-doe/execucoes',
          '/api/monitoramento-doe/execucoes/' + id,
          '/api/monitoramento-doe/execucoes/' + id + '/eventos',
        ]) {
          for (const actor of [manager, sector, common])
            assert.equal((await get(path, actor)).statusCode, 403);
          assert.equal(
            (await app.inject({ url: path, headers: { authorization: 'Bearer ' + token } }))
              .statusCode,
            401,
          );
          assert.equal((await get(path, staff)).statusCode, 200);
        }
        assert.equal(
          (await get('/api/monitoramento-doe/execucoes/' + randomUUID())).statusCode,
          404,
        );
        assert.equal(
          (await get('/api/monitoramento-doe/execucoes/' + randomUUID() + '/eventos')).statusCode,
          404,
        );
        const denied = await app.inject({
          method: 'POST',
          url: '/api/alertas-doe/' + randomUUID() + '/leitura',
          headers: {
            authorization: 'Bearer ' + token,
            cookie: admin.cookie,
            origin: 'https://fora.example',
            'x-csrf-token': admin.csrf,
          },
          payload: { lido: true },
        });
        assert.equal(denied.statusCode, 403);
        for (const method of ['GET', 'PUT'] as const)
          assert.notEqual(
            (
              await app.inject({
                method,
                url: doeMonitorPath,
                headers: { authorization: 'Bearer ' + token, origin },
                payload: method === 'PUT' ? monitorEvent() : undefined,
              })
            ).statusCode,
            201,
          );
        assert.notEqual(
          (
            await app.inject({
              method: 'POST',
              url: doeMonitorPath + '/outro',
              headers: { authorization: 'Bearer ' + token, origin },
              payload: monitorEvent(),
            })
          ).statusCode,
          201,
        );
      },
    );
    await t.test(
      'histórico é imutável pelo runtime e monitoramento não altera cadastros ou decisões DOE',
      async () => {
        for (const sql of [
          'UPDATE doe_monitor_events SET event_type=event_type',
          'DELETE FROM doe_monitor_events',
          'TRUNCATE doe_monitor_events',
          'DELETE FROM doe_monitor_runs',
          'TRUNCATE doe_monitor_runs',
        ])
          await assert.rejects(db.query(sql));
        assert.deepEqual(await snapshot(), before);
      },
    );
    await t.test(
      'correlação por recebimento auditado preserva Unicode e estado humano; quantidade não comprova nova análise',
      async () => {
        const hash = createHash('sha256').update(randomUUID()).digest('hex');
        const occurrence = doeDelivery(
          { pessoa: 'Exemplo fictício \u0000\ud800', pendencias: ['Conferir dado fictício'] },
          { sha256: hash },
        );
        const receive = () =>
          app.inject({
            method: 'POST',
            url: doeReceivePath,
            headers: {
              authorization: 'Bearer ' + token,
              'idempotency-key': occurrence.ocorrencia.id,
            },
            payload: occurrence,
          });
        assert.equal((await receive()).statusCode, 201);
        const occurrenceId = (
          await owner.query('SELECT id FROM doe_occurrences WHERE external_id=$1', [
            occurrence.ocorrencia.id,
          ])
        ).rows[0].id;
        const h = { cookie: admin.cookie, origin, 'x-csrf-token': admin.csrf };
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: `/api/alertas-doe/${occurrenceId}/leitura`,
              headers: h,
              payload: { lido: true },
            })
          ).statusCode,
          200,
        );
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: `/api/alertas-doe/${occurrenceId}/decisoes`,
              headers: h,
              payload: { acao: 'validar', versao: 0, confirmar: true },
            })
          ).statusCode,
          200,
        );
        const original = (await get('/api/alertas-doe/' + occurrenceId)).json();
        const exec = 'doe-exec-' + randomUUID();
        for (const e of monitorExamples.slice(0, 6))
          await send(
            monitorEvent(
              { ...e, execucaoId: exec },
              { ...e.documento, sha256: e.documento.sha256 ? hash : null },
              e.contagens,
            ),
          );
        const d = await detail(exec);
        assert.equal(d.status, 'interrompida');
        assert.equal(d.publications[0].receivedOccurrences, 1);
        assert.equal(d.publications[0].ocorrencias, null);
        const filtered = (
          await get('/api/alertas-doe?documentoHash=' + hash + '&situacao=todos')
        ).json();
        assert.equal(filtered.items.length, 1);
        assert.equal(filtered.items[0].status, 'validado');
        assert.equal((await get('/api/alertas-doe?documentoHash=invalido')).statusCode, 400);
        assert.equal((await receive()).statusCode, 200);
        assert.deepEqual((await get('/api/alertas-doe/' + occurrenceId)).json(), original);
        const restart = await buildApp(config, db);
        try {
          assert.equal(
            (
              await restart.inject({
                url: '/api/monitoramento-doe/execucoes/' + d.id,
                headers: { cookie: admin.cookie },
              })
            ).json().publications[0].receivedOccurrences,
            1,
          );
        } finally {
          await restart.close();
        }
      },
    );
    await t.test(
      'cobertura parcial com alertas entregues e casos de revisão independentes',
      async () => {
        const execucaoId = 'doe-exec-' + randomUUID();
        const hash = createHash('sha256').update(execucaoId).digest('hex');
        const review = manualReview(execucaoId, hash);
        const reviewRequest = (payload = review, headers: Record<string, string> = {}) =>
          app.inject({
            method: 'POST',
            url: doeMonitorReviewPath,
            headers: { authorization: 'Bearer ' + token, 'idempotency-key': review.id, ...headers },
            payload,
          });
        assert.equal((await reviewRequest(review, { authorization: '' })).statusCode, 401);
        assert.equal((await reviewRequest(review, { 'idempotency-key': 'outro' })).statusCode, 400);
        assert.equal(
          (await reviewRequest({ ...review, segmentos: [{ pagina: 0, trechoLiteral: 'teste' }] }))
            .statusCode,
          400,
        );
        assert.equal(
          (
            await reviewRequest({
              ...review,
              segmentos: Array.from({ length: 8 }, () => ({
                pagina: 1,
                trechoLiteral: '漢'.repeat(2000),
              })),
            })
          ).statusCode,
          413,
        );
        const first = await Promise.all([reviewRequest(), reviewRequest()]);
        assert.deepEqual(first.map((r) => r.statusCode).sort(), [200, 201]);
        assert.deepEqual(first[0].json(), { recebido: true, id: review.id });
        assert.equal(
          (await reviewRequest({ ...review, motivo: 'Mudança não autorizada' })).statusCode,
          409,
        );

        const { documento } = review;
        const event = (tipo: MonitorEvent['tipo'], sequencia: number) =>
          monitorEvent(
            {
              execucaoId,
              tipo,
              sequencia,
              dataPublicacao: '2026-11-20',
              ...(tipo === 'analise_concluida' ? { cobertura: 'parcial' } : {}),
            },
            documento,
            { ocorrencias: 2, revisoes: 2 },
          );
        assert.equal((await send(event('documento_localizado', 1))).statusCode, 201);
        assert.equal((await send(event('analise_concluida', 2))).statusCode, 201);
        for (const [i, tipo] of (['designação', 'exoneração'] as const).entries()) {
          const occurrence = doeDelivery(
            { pessoa: i ? 'PESSOA  FICTÍCIA' : 'Pessoa fictícia', tipo },
            { sha256: hash, dataPublicacao: '2026-11-20' },
          );
          const receipt = await app.inject({
            method: 'POST',
            url: doeReceivePath,
            headers: {
              authorization: 'Bearer ' + token,
              'idempotency-key': occurrence.ocorrencia.id,
            },
            payload: occurrence,
          });
          assert.equal(receipt.statusCode, 201, receipt.body);
        }
        const data = await detail(execucaoId);
        assert.equal(data.status, 'concluida');
        assert.equal(data.publications[0].cobertura, 'parcial');
        assert.equal(data.publications[0].receivedOccurrences, 2);
        assert.equal(data.publications[0].revisoes, 2);
        const days = '/api/monitoramento-doe/dias';
        const date = '2026-11-20';
        const dayPage = await get(`${days}?de=${date}&ate=${date}`, staff);
        assert.equal(dayPage.statusCode, 200, dayPage.body);
        assert.deepEqual(
          dayPage.json().items.map((item: any) => ({
            date: item.date,
            total: item.total,
            people: item.people.length,
            partial: item.partial,
            extra: item.extra,
          })),
          [{ date, total: 2, people: 1, partial: true, extra: 'nao_verificada' }],
        );
        assert.equal((await get(days + '/' + date)).json().reviews.pending, 1);
        assert.equal((await get(days + '/' + date + '/revisoes', manager)).statusCode, 403);
        assert.equal((await get(days + '/' + date + '/revisoes', staff)).json().total, 1);
        assert.equal((await get(days + '/2026-11-21/revisoes', staff)).json().total, 0);
        assert.equal((await get(days + '?de=2026-01-01&ate=2026-12-31')).statusCode, 400);
        const linked = await get(
          '/api/alertas-doe?situacao=todos&de=2026-11-20&ate=2026-11-20&pessoa=' +
            encodeURIComponent('Pessoa fictícia'),
        );
        assert.equal(linked.statusCode, 200, linked.body);
        assert.equal(linked.json().items.length, 2);
        const list = `/api/monitoramento-doe/execucoes/${data.id}/publicacoes/${hash}/revisoes`;
        assert.equal((await get(list, manager)).statusCode, 403);
        const pending = (await get(list, staff)).json();
        assert.equal(pending.total, 1);
        assert.equal(pending.concluidas, 0);
        assert.deepEqual(pending.items[0].payload, review);
        const action = '/api/monitoramento-doe/revisoes/' + pending.items[0].id + '/concluir';
        const conclude = (actor: typeof staff, csrf = actor.csrf) =>
          app.inject({
            method: 'POST',
            url: action,
            headers: { cookie: actor.cookie, origin, 'x-csrf-token': csrf },
            payload: { observacao: 'Evidência conferida com o diário.' },
          });
        assert.equal((await conclude(manager)).statusCode, 403);
        assert.equal((await conclude(staff, 'errado')).statusCode, 403);
        const beforeDecision = await snapshot();
        const decisions = await Promise.all([conclude(staff), conclude(admin)]);
        assert.deepEqual(decisions.map((r) => r.statusCode).sort(), [200, 409]);
        assert.equal((await reviewRequest()).statusCode, 200);
        const completed = (await get(list)).json();
        assert.equal(completed.concluidas, 1);
        assert.equal((await get(days + '/' + date)).json().reviews.pending, 0);
        assert.deepEqual(completed.items[0].payload, review);
        assert.equal(completed.items[0].conclusao.observacao, 'Evidência conferida com o diário.');
        assert.ok(completed.items[0].conclusao.autor);
        assert.deepEqual(await snapshot(), beforeDecision);
        const audits = await owner.query(
          'SELECT action FROM audit_events WHERE resource_id=$1 ORDER BY action',
          [pending.items[0].id],
        );
        assert.deepEqual(
          audits.rows.map((r) => r.action),
          ['doe.monitor_case_completed', 'doe.monitor_case_received'],
        );
        assert.equal((await send(event('analise_pausada', 3))).statusCode, 201);
        const paused = await detail(execucaoId);
        assert.equal(paused.status, 'interrompida');
        assert.equal(paused.publications[0].cobertura, undefined);
        assert.equal(paused.publications[0].receivedOccurrences, 2);
        assert.equal((await get(list)).json().concluidas, 1);
      },
    );
  } finally {
    await app.close();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});
