import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { staffContext } from '../auth/administration.js';
import { page, pagination } from './catalogs.js';
import { validDoeDate } from './doe-contract.js';
import {
  doeMonitorPath,
  doeMonitorBodyLimit,
  parseMonitorEvent,
  monitorData,
  type MonitorData,
} from './doe-monitor-contract.js';
import { summarizeMonitor, type MonitorSummary } from './doe-monitor-model.js';
const idParam = (p: unknown) => z.object({ id: z.string().uuid() }).parse(p).id;
const filters = pagination
  .pick({ limit: true, offset: true })
  .extend({
    de: z.string().refine(validDoeDate).optional(),
    ate: z.string().refine(validDoeDate).optional(),
    data: z.enum(['alvo', 'publicacao']).default('publicacao'),
    situacao: z
      .enum([
        'todas',
        'iniciada',
        'localizado',
        'andamento',
        'interrompida',
        'concluida',
        'concluida_parcial',
        'nao_localizada',
        'atencao',
        'nao_informada',
      ])
      .default('todas'),
    resultados: z.enum(['todos', 'com', 'sem', 'desconhecidos']).default('todos'),
  })
  .refine((f) => !f.de || !f.ate || f.de <= f.ate, { message: 'Período inválido.', path: ['ate'] });
const selectRun = `SELECT r.id,r.summary,(SELECT max(received_at) FROM doe_monitor_events e WHERE e.run_id=r.id) AS last_received_at FROM doe_monitor_runs r`;
// Os recebimentos próprios do PRGD comprovam existência por documento, não a entrega da análise atual.
async function runsForBrowser(
  db: Pool,
  rows: { id: string; summary: MonitorSummary; last_received_at: Date }[],
) {
  const hashes = [
    ...new Set(
      rows.flatMap((r) =>
        r.summary.publications.flatMap((p) => (p.documento.sha256 ? [p.documento.sha256] : [])),
      ),
    ),
  ];
  const counts = hashes.length
    ? (
        await db.query(
          `SELECT a.details->>'documentSha256' AS hash,count(DISTINCT o.id) AS n
  FROM audit_events a JOIN doe_occurrences o ON o.id=a.resource_id
  WHERE a.action='doe.occurrence_received' AND a.resource_type='doe_occurrence'
  AND a.details->>'documentSha256'=ANY($1::text[]) GROUP BY 1`,
          [hashes],
        )
      ).rows
    : [];
  const byHash = new Map(counts.map((r) => [r.hash, Number(r.n)]));
  return rows.map((r) => ({
    id: r.id,
    ...r.summary,
    lastReceivedAt: r.last_received_at,
    publications: r.summary.publications.map((p) => ({
      ...p,
      receivedOccurrences: p.documento.sha256 ? (byHash.get(p.documento.sha256) ?? 0) : null,
    })),
  }));
}
export async function doeMonitorRoutes(app: FastifyInstance, db: Pool) {
  app.post(doeMonitorPath, { bodyLimit: doeMonitorBodyLimit }, async (req, reply) => {
    ensure(
      req.headers['content-type']?.split(';')[0].trim().toLowerCase() === 'application/json',
      415,
      'Use Content-Type application/json.',
      'DOE_MONITOR_INVALID_MEDIA',
    );
    const event = parseMonitorEvent(req.body),
      data = monitorData(event);
    ensure(
      req.headers['idempotency-key'] === event.id,
      400,
      'A chave de idempotência deve corresponder ao evento.',
      'DOE_MONITOR_INVALID_KEY',
    );
    const created = await transaction(db, async (client) => {
      await client.query(
        'INSERT INTO doe_monitor_runs(id,execution_id)VALUES($1,$2) ON CONFLICT(execution_id) DO NOTHING',
        [randomUUID(), data.execucaoId],
      );
      const run = (
        await client.query('SELECT id FROM doe_monitor_runs WHERE execution_id=$1 FOR UPDATE', [
          data.execucaoId,
        ])
      ).rows[0];
      const inserted = (
        await client.query(
          `INSERT INTO doe_monitor_events(id,external_id,run_id,sequence,registered_epoch,event_type,payload_json,event_data)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(external_id) DO NOTHING RETURNING id`,
          [
            randomUUID(),
            event.id,
            run.id,
            data.sequencia,
            Date.parse(data.registradoEm),
            data.tipo,
            JSON.stringify(event),
            JSON.stringify(data),
          ],
        )
      ).rows[0];
      if (!inserted) {
        ensure(
          (await client.query('SELECT id FROM doe_monitor_events WHERE external_id=$1', [event.id]))
            .rows[0],
          500,
          'Não foi possível confirmar o recebimento.',
        );
        return false;
      }
      const events = (
        await client.query(
          'SELECT event_data FROM doe_monitor_events WHERE run_id=$1 ORDER BY sequence,registered_epoch,external_id',
          [run.id],
        )
      ).rows.map((r) => r.event_data as MonitorData);
      const summary = summarizeMonitor(events);
      await client.query(
        `UPDATE doe_monitor_runs SET sort_epoch=$2,start_known=$3,target_date=$4,worked_dates=$5,
    status=$6,has_results=$7,attention=$8,summary=$9 WHERE id=$1`,
        [
          run.id,
          summary.sortEpoch,
          summary.startKnown,
          summary.dataAlvo,
          summary.workedDates,
          summary.status,
          summary.hasResults,
          summary.attention,
          JSON.stringify(summary),
        ],
      );
      await audit(
        client,
        { personId: null, membershipId: null, organizationId: null },
        'doe.monitor_event_received',
        'doe_monitor_event',
        inserted.id,
        {
          service: 'monitor_doe',
          externalId: event.id,
          executionId: data.execucaoId,
          sequence: data.sequencia,
          type: data.tipo,
          versaoEsquema: 1,
        },
      );
      return true;
    });
    return reply.code(created ? 201 : 200).send({ recebido: true, id: event.id });
  });
  app.get('/api/monitoramento-doe/resumo', async (req) => {
    await staffContext(db, req);
    const latest = (
      await db.query(selectRun + ' ORDER BY r.start_known DESC,r.sort_epoch DESC,r.id DESC LIMIT 1')
    ).rows;
    const queue = (
      await db.query(
        "SELECT event_data,received_at FROM doe_monitor_events WHERE event_type='entregas_verificadas' ORDER BY registered_epoch DESC,external_id DESC LIMIT 1",
      )
    ).rows[0];
    const totals = (
      await db.query(
        'SELECT count(*)::int AS execucoes,count(*) FILTER(WHERE attention)::int AS atencao FROM doe_monitor_runs',
      )
    ).rows[0];
    return {
      latest: (await runsForBrowser(db, latest))[0] ?? null,
      queue: queue ? { ...queue.event_data, receivedAt: queue.received_at } : null,
      totals,
    };
  });
  app.get('/api/monitoramento-doe/execucoes', async (req) => {
    await staffContext(db, req);
    const f = filters.parse(req.query);
    const rows = (
      await db.query(
        selectRun +
          ` WHERE
   ($1::text IS NULL OR $3='alvo' AND r.target_date >= $1 OR $3='publicacao' AND EXISTS(SELECT 1 FROM unnest(r.worked_dates) d WHERE d >= $1 AND ($2::text IS NULL OR d <= $2)))
   AND ($2::text IS NULL OR $3='alvo' AND r.target_date <= $2 OR $3='publicacao' AND EXISTS(SELECT 1 FROM unnest(r.worked_dates) d WHERE d <= $2 AND ($1::text IS NULL OR d >= $1)))
   AND ($4='todas' OR $4='atencao' AND r.attention OR $4<>'atencao' AND r.status=$4
        OR $4='concluida_parcial' AND r.status='concluida' AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(r.summary->'publications') p
          WHERE p->>'cobertura'='parcial' OR (p->>'revisoes')::bigint>0))
   AND ($5='todos' OR $5='com' AND r.has_results=true OR $5='sem' AND r.has_results=false OR $5='desconhecidos' AND r.has_results IS NULL)
   ORDER BY r.start_known DESC,r.sort_epoch DESC,r.id DESC LIMIT $6 OFFSET $7`,
        [f.de ?? null, f.ate ?? null, f.data, f.situacao, f.resultados, f.limit + 1, f.offset],
      )
    ).rows;
    return page(await runsForBrowser(db, rows), f.limit, f.offset);
  });
  app.get('/api/monitoramento-doe/execucoes/:id', async (req) => {
    await staffContext(db, req);
    const id = idParam(req.params);
    const rows = (await db.query(selectRun + ' WHERE r.id=$1', [id])).rows;
    ensure(rows[0], 404, 'Execução não encontrada.');
    return (await runsForBrowser(db, rows))[0];
  });
  app.get('/api/monitoramento-doe/execucoes/:id/eventos', async (req) => {
    await staffContext(db, req);
    const id = idParam(req.params),
      f = pagination.pick({ limit: true, offset: true }).parse(req.query);
    ensure(
      (await db.query('SELECT id FROM doe_monitor_runs WHERE id=$1', [id])).rows[0],
      404,
      'Execução não encontrada.',
    );
    const rows = (
      await db.query(
        `SELECT event_data,received_at FROM doe_monitor_events WHERE run_id=$1
   ORDER BY sequence,registered_epoch,external_id LIMIT $2 OFFSET $3`,
        [id, f.limit + 1, f.offset],
      )
    ).rows;
    return page(
      rows.map((r) => ({ ...r.event_data, receivedAt: r.received_at })),
      f.limit,
      f.offset,
    );
  });
}
