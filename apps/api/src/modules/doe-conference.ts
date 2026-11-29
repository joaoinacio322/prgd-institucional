import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { staffContext } from '../auth/administration.js';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { page, pagination } from './catalogs.js';
import { doeSearchText, doeTypes, validDoeDate, type DoeDelivery } from './doe-contract.js';

const statuses = ['pendente', 'validado', 'descartado'] as const;
const filters = pagination
  .extend({
    tipo: z.enum(doeTypes).optional(),
    pessoa: z.string().min(1).max(300).optional(),
    documentoHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    de: z.string().refine(validDoeDate).optional(),
    ate: z.string().refine(validDoeDate).optional(),
    data: z.enum(['publicacao', 'recebimento', 'conferencia']).default('publicacao'),
    pendencias: z.enum(['com', 'sem']).optional(),
    situacao: z.enum([...statuses, 'todos']).default('pendente'),
    leitura: z.enum(['todos', 'lidos', 'nao_lidos']).default('todos'),
  })
  .refine((f) => !f.de || !f.ate || f.de <= f.ate, { message: 'Período inválido.', path: ['ate'] });
const decision = z
  .object({
    acao: z.enum(['validar', 'descartar', 'reabrir']),
    versao: z.number().int().min(0).max(2147483646),
    confirmar: z.literal(true),
    observacao: z.string().trim().max(2000).default(''),
  })
  .refine((d) => d.acao === 'validar' || d.observacao.length > 0, {
    message: 'Informe uma justificativa para descartar ou reabrir.',
    path: ['observacao'],
  });
const occurrenceId = (params: unknown) => z.object({ id: z.string().uuid() }).parse(params).id;
// A leitura pertence à pessoa autenticada, independentemente do vínculo escolhido.
const joins = `FROM doe_occurrences o
 LEFT JOIN doe_occurrence_reviews s ON s.occurrence_id=o.id
 LEFT JOIN doe_occurrence_decisions d ON d.occurrence_id=o.id AND d.version=s.version
 LEFT JOIN doe_occurrence_reads r ON r.occurrence_id=o.id AND r.person_id=$1`;
const columns = `o.id,o.external_id,o.received_at,o.payload_json,
 o.search_data->>'dataPublicacao' AS publication_date,
 COALESCE(s.status,'pendente') AS status,COALESCE(s.version,0) AS version,
 r.read_at,d.author_id AS reviewer_id,d.author_name AS reviewer_name,
 d.decided_at AS reviewed_at,d.observation`;

// Somente nomes e contagem; a relação de marcações atuais é paginada no detalhe.
const readership = (alias: 'o' | 't') => `(SELECT jsonb_build_object(
 'count',count(*),'last_name',(array_agg(p.full_name ORDER BY reads.read_at DESC,reads.person_id))[1])
 FROM doe_occurrence_reads reads JOIN people p ON p.id=reads.person_id
 WHERE reads.occurrence_id=${alias}.id)`;

export async function doeConferenceRoutes(app: FastifyInstance, db: Pool) {
  app.get('/api/alertas-doe', async (req) => {
    const ctx = await staffContext(db, req);
    const f = filters.parse(req.query);
    // Um único snapshot SQL para página e contadores, inclusive quando a página está vazia.
    const result = (
      await db.query(
        `WITH base AS (
      SELECT ${columns} ${joins}
      WHERE ($12::text IS NULL OR EXISTS(SELECT 1 FROM audit_events receipt WHERE receipt.resource_id=o.id AND receipt.resource_type='doe_occurrence' AND receipt.action='doe.occurrence_received' AND receipt.details->>'documentSha256'=$12)) AND (o.search_data->>'pessoa' ILIKE $2 OR o.search_data->>'orgao' ILIKE $2
        OR o.search_data->>'ato' ILIKE $2 OR o.search_data->>'tema' ILIKE $2)
      AND ($13::text IS NULL OR lower(normalize(btrim(regexp_replace(
        o.search_data->>'pessoa','[[:space:]]+',' ','g')))) = lower(normalize($13)))
      AND ($3::text IS NULL OR o.search_data->>'tipo'=$3)
      AND ($4::text IS NULL OR ($4='com' AND (o.search_data->>'totalPendencias')::int>0)
        OR ($4='sem' AND (o.search_data->>'totalPendencias')::int=0))
      AND ($5::text IS NULL OR CASE $7 WHEN 'publicacao' THEN o.search_data->>'dataPublicacao'
        WHEN 'recebimento' THEN to_char(o.received_at AT TIME ZONE 'America/Recife','YYYY-MM-DD')
        ELSE to_char(d.decided_at AT TIME ZONE 'America/Recife','YYYY-MM-DD') END >= $5)
      AND ($6::text IS NULL OR CASE $7 WHEN 'publicacao' THEN o.search_data->>'dataPublicacao'
        WHEN 'recebimento' THEN to_char(o.received_at AT TIME ZONE 'America/Recife','YYYY-MM-DD')
        ELSE to_char(d.decided_at AT TIME ZONE 'America/Recife','YYYY-MM-DD') END <= $6)
    ), readable AS (
      SELECT * FROM base WHERE $9='todos' OR ($9='lidos' AND read_at IS NOT NULL)
        OR ($9='nao_lidos' AND read_at IS NULL)
    ) SELECT
      (SELECT jsonb_agg(listed ORDER BY listed.publication_date DESC NULLS LAST,listed.received_at DESC,listed.id DESC)
       FROM (SELECT t.*,${readership('t')} AS readership FROM (SELECT * FROM readable WHERE $8='todos' OR status=$8
         ORDER BY publication_date DESC NULLS LAST,received_at DESC,id DESC LIMIT $10 OFFSET $11) t) listed) AS rows,
      (SELECT jsonb_build_object('pendente',count(*) FILTER(WHERE status='pendente'),
        'validado',count(*) FILTER(WHERE status='validado'),
        'descartado',count(*) FILTER(WHERE status='descartado'),'todos',count(*)) FROM readable) AS counts,
      (SELECT jsonb_build_object('todos',count(*),'lidos',count(*) FILTER(WHERE read_at IS NOT NULL),
        'nao_lidos',count(*) FILTER(WHERE read_at IS NULL)) FROM base WHERE $8='todos' OR status=$8) AS reading_counts`,
        [
          ctx.personId,
          '%' + doeSearchText(f.q.trim()) + '%',
          f.tipo ?? null,
          f.pendencias ?? null,
          f.de ?? null,
          f.ate ?? null,
          f.data,
          f.situacao,
          f.leitura,
          f.limit + 1,
          f.offset,
          f.documentoHash ?? null,
          f.pessoa ?? null,
        ],
      )
    ).rows[0];
    const rows = (result.rows ?? []).map((row: Record<string, unknown>) => {
      const payload = JSON.parse(row.payload_json as string) as DoeDelivery;
      const { payload_json: _raw, publication_date: _date, ...review } = row;
      return {
        ...review,
        documento: payload.documento,
        pessoa: payload.ocorrencia.pessoa,
        tipo: payload.ocorrencia.tipo,
        tema: payload.ocorrencia.tema,
        orgao: payload.ocorrencia.orgao,
        pagina: payload.ocorrencia.pagina,
        total_pendencias: payload.ocorrencia.pendencias.length,
      };
    });
    return {
      ...page(rows, f.limit, f.offset),
      counts: result.counts,
      readingCounts: result.reading_counts,
    };
  });
  app.get('/api/alertas-doe/:id', async (req) => {
    const ctx = await staffContext(db, req),
      id = occurrenceId(req.params);
    const row = (
      await db.query(`SELECT ${columns},${readership('o')} AS readership ${joins} WHERE o.id=$2`, [
        ctx.personId,
        id,
      ])
    ).rows[0];
    ensure(row, 404, 'Alerta DOE não encontrado.');
    const { payload_json, publication_date: _date, ...review } = row;
    return { ...review, payload: JSON.parse(payload_json) };
  });
  app.get('/api/alertas-doe/:id/leituras', async (req) => {
    await staffContext(db, req);
    const id = occurrenceId(req.params),
      f = pagination.pick({ limit: true, offset: true }).parse(req.query);
    ensure(
      (await db.query('SELECT id FROM doe_occurrences WHERE id=$1', [id])).rows[0],
      404,
      'Alerta DOE não encontrado.',
    );
    const rows = (
      await db.query(
        `SELECT p.full_name AS name,r.read_at FROM doe_occurrence_reads r
       JOIN people p ON p.id=r.person_id WHERE r.occurrence_id=$1
       ORDER BY r.read_at DESC,r.person_id LIMIT $2 OFFSET $3`,
        [id, f.limit + 1, f.offset],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.get('/api/alertas-doe/:id/decisoes', async (req) => {
    await staffContext(db, req);
    const id = occurrenceId(req.params),
      f = pagination.pick({ limit: true, offset: true }).parse(req.query);
    ensure(
      (await db.query('SELECT id FROM doe_occurrences WHERE id=$1', [id])).rows[0],
      404,
      'Alerta DOE não encontrado.',
    );
    const rows = (
      await db.query(
        `SELECT id,version,action,previous_status,new_status,author_id,
      author_name,observation,decided_at FROM doe_occurrence_decisions WHERE occurrence_id=$1
      ORDER BY version DESC LIMIT $2 OFFSET $3`,
        [id, f.limit + 1, f.offset],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.post('/api/alertas-doe/:id/leitura', async (req) =>
    transaction(db, async (client) => {
      const ctx = await staffContext(client, req, true),
        id = occurrenceId(req.params);
      const { lido } = z.object({ lido: z.boolean() }).parse(req.body);
      ensure(
        (await client.query('SELECT id FROM doe_occurrences WHERE id=$1', [id])).rows[0],
        404,
        'Alerta DOE não encontrado.',
      );
      const changed = lido
        ? await client.query(
            `INSERT INTO doe_occurrence_reads(occurrence_id,person_id)VALUES($1,$2)
          ON CONFLICT DO NOTHING RETURNING read_at`,
            [id, ctx.personId],
          )
        : await client.query(
            'DELETE FROM doe_occurrence_reads WHERE occurrence_id=$1 AND person_id=$2 RETURNING read_at',
            [id, ctx.personId],
          );
      if (changed.rows.length)
        await audit(client, ctx, 'doe.read_changed', 'doe_occurrence', id, { lido });
      return { ok: true, lido };
    }),
  );
  app.post('/api/alertas-doe/:id/decisoes', async (req) =>
    transaction(db, async (client) => {
      const ctx = await staffContext(client, req, true),
        id = occurrenceId(req.params);
      const f = decision.parse(req.body);
      ensure(
        (await client.query('SELECT id FROM doe_occurrences WHERE id=$1', [id])).rows[0],
        404,
        'Alerta DOE não encontrado.',
      );
      await client.query(
        'INSERT INTO doe_occurrence_reviews(occurrence_id)VALUES($1) ON CONFLICT DO NOTHING',
        [id],
      );
      const current = (
        await client.query(
          'SELECT status,version FROM doe_occurrence_reviews WHERE occurrence_id=$1 FOR UPDATE',
          [id],
        )
      ).rows[0];
      ensure(
        current.version === f.versao,
        409,
        'Outra pessoa alterou esta ocorrência. Volte à ocorrência e confira a situação antes de decidir novamente.',
        'DOE_REVIEW_CONFLICT',
      );
      ensure(
        f.acao === 'reabrir' ? current.status !== 'pendente' : current.status === 'pendente',
        409,
        'Esta situação não permite a ação. Volte à ocorrência antes de decidir novamente.',
        'DOE_REVIEW_CONFLICT',
      );
      const next =
        f.acao === 'validar' ? 'validado' : f.acao === 'descartar' ? 'descartado' : 'pendente';
      const version = current.version + 1,
        observation = f.observacao || null;
      const row = (
        await client.query(
          `INSERT INTO doe_occurrence_decisions
      (id,occurrence_id,version,action,previous_status,new_status,author_id,author_name,membership_id,organization_id,observation)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,decided_at`,
          [
            randomUUID(),
            id,
            version,
            f.acao,
            current.status,
            next,
            ctx.personId,
            ctx.name,
            ctx.membershipId,
            ctx.organizationId,
            observation,
          ],
        )
      ).rows[0];
      await client.query(
        'UPDATE doe_occurrence_reviews SET status=$2,version=$3 WHERE occurrence_id=$1',
        [id, next, version],
      );
      await audit(client, ctx, 'doe.occurrence_decided', 'doe_occurrence', id, {
        decisionId: row.id,
        previousStatus: current.status,
        newStatus: next,
        action: f.acao,
        observation,
        version,
        decidedAt: row.decided_at,
      });
      return { ok: true, status: next, version };
    }),
  );
}
