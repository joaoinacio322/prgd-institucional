import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { staffContext } from '../auth/administration.js';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { pagination, page } from './catalogs.js';
import {
  doeBodyLimit,
  doeReceivePath,
  doeTypes,
  parseDoeDelivery,
  validDoeDate,
  doeSearchData,
  doeSearchText,
  type DoeDelivery,
} from './doe-contract.js';
const filters = pagination
  .extend({
    tipo: z.enum(doeTypes).optional(),
    de: z.string().refine(validDoeDate).optional(),
    ate: z.string().refine(validDoeDate).optional(),
    pendencias: z.enum(['com', 'sem']).optional(),
  })
  .refine((f) => !f.de || !f.ate || f.de <= f.ate, { message: 'Período inválido.', path: ['ate'] });

export async function doeAlertRoutes(app: FastifyInstance, db: Pool) {
  app.post(doeReceivePath, { bodyLimit: doeBodyLimit }, async (req, reply) => {
    ensure(
      req.headers['content-type']?.split(';')[0].trim().toLowerCase() === 'application/json',
      415,
      'Use Content-Type application/json.',
      'DOE_INVALID_CONTENT_TYPE',
    );
    const data = parseDoeDelivery(req.body);
    ensure(
      req.headers['idempotency-key'] === data.ocorrencia.id,
      400,
      'A chave de idempotência deve corresponder à ocorrência.',
      'DOE_INVALID_IDEMPOTENCY_KEY',
    );
    const created = await transaction(db, async (client) => {
      const row = (
        await client.query(
          'INSERT INTO doe_occurrences(id,external_id,payload_json,search_data)VALUES($1,$2,$3,$4) ON CONFLICT(external_id) DO NOTHING RETURNING id',
          [
            randomUUID(),
            data.ocorrencia.id,
            JSON.stringify(data),
            JSON.stringify(doeSearchData(data)),
          ],
        )
      ).rows[0];
      if (!row) {
        const existing = (
          await client.query('SELECT id FROM doe_occurrences WHERE external_id=$1', [
            data.ocorrencia.id,
          ])
        ).rows[0];
        ensure(existing, 500, 'Não foi possível confirmar o recebimento.', 'DOE_RECEIPT_FAILED');
        return false;
      }
      await audit(
        client,
        { personId: null, membershipId: null, organizationId: null },
        'doe.occurrence_received',
        'doe_occurrence',
        row.id,
        {
          service: 'monitor_doe',
          externalId: data.ocorrencia.id,
          documentSha256: data.documento.sha256,
          versaoEsquema: 1,
        },
      );
      return true;
    });
    // A transação já confirmou: nunca devolver ACK de uma gravação ainda pendente.
    return reply.code(created ? 201 : 200).send({ recebido: true, id: data.ocorrencia.id });
  });
  app.get('/api/alertas-doe', async (req) => {
    await staffContext(db, req);
    const f = filters.parse(req.query);
    const rows = (
      await db.query(
        `SELECT id,external_id,received_at,payload_json
       FROM doe_occurrences WHERE (
         search_data->>'pessoa' ILIKE $1 OR search_data->>'orgao' ILIKE $1
         OR search_data->>'ato' ILIKE $1 OR search_data->>'tema' ILIKE $1)
       AND($2::text IS NULL OR search_data->>'tipo'=$2)
       AND($3::text IS NULL OR search_data->>'dataPublicacao'>=$3)
       AND($4::text IS NULL OR search_data->>'dataPublicacao'<=$4)
       AND($5::text IS NULL OR ($5='com' AND (search_data->>'totalPendencias')::int>0)
         OR ($5='sem' AND (search_data->>'totalPendencias')::int=0))
       ORDER BY search_data->>'dataPublicacao' DESC NULLS LAST,received_at DESC,id DESC LIMIT $6 OFFSET $7`,
        [
          '%' + doeSearchText(f.q.trim()) + '%',
          f.tipo ?? null,
          f.de ?? null,
          f.ate ?? null,
          f.pendencias ?? null,
          f.limit + 1,
          f.offset,
        ],
      )
    ).rows;
    return page(
      rows.map((row) => {
        const payload = JSON.parse(row.payload_json) as DoeDelivery;
        const o = payload.ocorrencia;
        return {
          id: row.id,
          external_id: row.external_id,
          received_at: row.received_at,
          documento: payload.documento,
          pessoa: o.pessoa,
          tipo: o.tipo,
          tema: o.tema,
          orgao: o.orgao,
          pagina: o.pagina,
          total_pendencias: o.pendencias.length,
        };
      }),
      f.limit,
      f.offset,
    );
  });
  app.get('/api/alertas-doe/:id', async (req) => {
    await staffContext(db, req);
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const row = (
      await db.query(
        'SELECT id,external_id,received_at,payload_json FROM doe_occurrences WHERE id=$1',
        [id],
      )
    ).rows[0];
    ensure(row, 404, 'Alerta DOE não encontrado.');
    return {
      id: row.id,
      external_id: row.external_id,
      received_at: row.received_at,
      payload: JSON.parse(row.payload_json),
    };
  });
}
