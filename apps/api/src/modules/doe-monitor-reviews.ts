import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { staffContext } from '../auth/administration.js';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { page, pagination } from './catalogs.js';
import { validDoeDate } from './doe-contract.js';
import { reviewOnPublicationDate } from './doe-history.js';
import {
  documentHash,
  doeMonitorReviewBodyLimit,
  doeMonitorReviewPath,
  monitorReviewDelivery,
  monitorReviewId,
  validReviewText,
} from './doe-monitor-review-contract.js';

export async function doeMonitorReviewRoutes(app: FastifyInstance, db: Pool) {
  app.post(doeMonitorReviewPath, { bodyLimit: doeMonitorReviewBodyLimit }, async (req, reply) => {
    ensure(
      req.headers['content-type']?.split(';')[0].trim().toLowerCase() === 'application/json',
      415,
      'Use Content-Type application/json.',
    );
    const item = monitorReviewDelivery.parse(req.body);
    ensure(
      req.headers['idempotency-key'] === item.id && item.id === monitorReviewId(item),
      400,
      'O identificador e a chave de idempotência devem corresponder ao caso.',
      'DOE_REVIEW_INVALID_KEY',
    );
    const payload = JSON.stringify(item);
    const created = await transaction(db, async (client) => {
      const result = await client.query(
        `INSERT INTO doe_monitor_cases(id,external_id,execution_id,document_sha256,payload)
         VALUES($1,$2,$3,$4,$5) ON CONFLICT(external_id) DO NOTHING RETURNING id`,
        [randomUUID(), item.id, item.execucaoId, item.documento.sha256, payload],
      );
      if (!result.rows.length) {
        const existing = await client.query(
          'SELECT payload=$2::jsonb AS same FROM doe_monitor_cases WHERE external_id=$1',
          [item.id, payload],
        );
        ensure(
          existing.rows[0]?.same,
          409,
          'O identificador já está associado a uma evidência diferente.',
          'DOE_REVIEW_ID_CONFLICT',
        );
        return false;
      }
      await audit(
        client,
        { personId: null, membershipId: null, organizationId: null },
        'doe.monitor_case_received',
        'doe_monitor_case',
        result.rows[0].id,
        {
          externalId: item.id,
          executionId: item.execucaoId,
          documentSha256: item.documento.sha256,
        },
      );
      return true;
    });
    return reply.code(created ? 201 : 200).send({ recebido: true, id: item.id });
  });

  async function listReviews(where: string, scope: string[], query: unknown) {
    const f = pagination.pick({ limit: true, offset: true }).parse(query);
    const match = `FROM doe_monitor_cases c
      LEFT JOIN doe_monitor_case_completions done ON done.case_id=c.id WHERE ${where}`;
    const [totals, rows] = await Promise.all([
      db.query(
        `SELECT count(*)::int AS total,count(done.case_id)::int AS concluidas ${match}`,
        scope,
      ),
      db.query(
        `SELECT c.id,c.payload,c.received_at AS "recebidoEm",
          CASE WHEN done.case_id IS NOT NULL THEN jsonb_build_object(
            'autor',(SELECT full_name FROM people WHERE id=done.person_id),
            'em',done.completed_at,'observacao',done.note) END AS conclusao
         ${match} ORDER BY (done.case_id IS NOT NULL),c.received_at,c.id
         LIMIT $${scope.length + 1} OFFSET $${scope.length + 2}`,
        [...scope, f.limit + 1, f.offset],
      ),
    ]);
    return { ...page(rows.rows, f.limit, f.offset), ...totals.rows[0] };
  }

  app.get('/api/monitoramento-doe/execucoes/:id/publicacoes/:hash/revisoes', async (req) => {
    await staffContext(db, req);
    const { id, hash } = z.object({ id: z.uuid(), hash: documentHash }).parse(req.params);
    const run = await db.query<{ execution_id: string }>(
      `SELECT execution_id FROM doe_monitor_runs WHERE id=$1
       AND EXISTS(SELECT 1 FROM jsonb_array_elements(summary->'publications') p
                  WHERE p->'documento'->>'sha256'=$2)`,
      [id, hash],
    );
    ensure(run.rows[0], 404, 'Publicação não encontrada.');
    return listReviews(
      'c.execution_id=$1 AND c.document_sha256=$2',
      [run.rows[0].execution_id, hash],
      req.query,
    );
  });

  app.get('/api/monitoramento-doe/dias/:date/revisoes', async (req) => {
    await staffContext(db, req);
    const { date } = z.object({ date: z.string().refine(validDoeDate) }).parse(req.params);
    return listReviews(reviewOnPublicationDate, [date], req.query);
  });

  app.post('/api/monitoramento-doe/revisoes/:id/concluir', async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const { observacao } = z
      .object({
        observacao: z.string().trim().max(500).refine(validReviewText),
      })
      .strict()
      .parse(req.body);
    return transaction(db, async (client) => {
      const ctx = await staffContext(client, req, true);
      const item = await client.query(
        `SELECT 1 FROM doe_monitor_cases c JOIN doe_monitor_runs r ON r.execution_id=c.execution_id
         WHERE c.id=$1 AND EXISTS(SELECT 1 FROM jsonb_array_elements(r.summary->'publications') p
         WHERE p->'documento'->>'sha256'=c.document_sha256)`,
        [id],
      );
      ensure(item.rows.length, 404, 'Caso de conferência não encontrado.');
      const result = await client.query(
        `INSERT INTO doe_monitor_case_completions(case_id,person_id,note)
         VALUES($1,$2,$3) ON CONFLICT(case_id) DO NOTHING RETURNING completed_at`,
        [id, ctx.personId, observacao],
      );
      ensure(
        result.rows.length,
        409,
        'Outra pessoa já concluiu a conferência.',
        'DOE_REVIEW_ALREADY_COMPLETE',
      );
      await audit(client, ctx, 'doe.monitor_case_completed', 'doe_monitor_case', id);
      return { concluida: true, em: result.rows[0].completed_at };
    });
  });
}
