import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { staffContext } from '../auth/administration.js';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { page, pagination } from './catalogs.js';
import {
  venueText,
  venueBody,
  venueUpdate,
  venueColumns,
  venueIdentity,
  venueResources,
  venueNatures,
  venueStatuses,
  resourceKeys,
  type VenueData,
  type Venue,
} from './venue-contract.js';
import { parseVenueCsv, venueImportHeaders, type VenueImportRow } from './venue-import.js';
import { venuePdf, venueWorkbook } from './venue-exports.js';
const filters = pagination
  .extend({
    q: venueText(100).default(''),
    municipality: venueText(120).default(''),
    administrator: venueText(180).default(''),
    nature: z
      .enum(
        Object.keys(venueNatures) as [keyof typeof venueNatures, ...(keyof typeof venueNatures)[]],
      )
      .optional(),
    status: z.enum(['ativo', 'indisponivel', 'inativo', 'todos']).default('ativo'),
    capacityMin: z.coerce.number().int().min(0).max(1000000).optional(),
    chairsMin: z.coerce.number().int().min(0).max(1000000).optional(),
    resources: z
      .string()
      .max(400)
      .default('')
      .refine(
        (s) =>
          s === '' ||
          (s.split(',').length <= resourceKeys.length &&
            s.split(',').every((k) => resourceKeys.includes(k as keyof typeof venueResources))),
        'Recurso inválido.',
      ),
  })
  .strict();
const idOf = (p: unknown) => z.object({ id: z.uuid() }).parse(p).id;
const select = `SELECT v.id,${venueColumns.map((k) => `v."${k}"`).join(',')},v.version,v.created_at,v.updated_at,p.full_name AS updated_by_name FROM event_venues v JOIN people p ON p.id=v.updated_by`;
function where(f: z.infer<typeof filters>) {
  return {
    sql: ` WHERE(v.name ILIKE $1 OR v.space ILIKE $1 OR COALESCE(v.neighborhood,'') ILIKE $1 OR COALESCE(v.address,'') ILIKE $1)
  AND COALESCE(v.municipality,'') ILIKE $2 AND COALESCE(v.administrator,'') ILIKE $3
  AND($4::text IS NULL OR v.nature=$4) AND($5='todos' OR v.status=$5)
  AND($6::int IS NULL OR v.capacity >= $6) AND($7::int IS NULL OR v.chair_count >= $7)
  AND v.resources @> $8::jsonb`,
    params: [
      '%' + f.q.trim() + '%',
      '%' + f.municipality.trim() + '%',
      '%' + f.administrator.trim() + '%',
      f.nature ?? null,
      f.status,
      f.capacityMin ?? null,
      f.chairsMin ?? null,
      JSON.stringify(
        Object.fromEntries(
          f.resources
            .split(',')
            .filter(Boolean)
            .map((k) => [k, true]),
        ),
      ),
    ],
  };
}
async function add(
  client: PoolClient,
  data: VenueData,
  personId: string,
  importKey: string | null = null,
) {
  const id = randomUUID(),
    cols = venueColumns.map((k) => `"${k}"`),
    values = venueColumns.map((k) => (k === 'resources' ? JSON.stringify(data[k]) : data[k]));
  const row = (
    await client.query(
      `INSERT INTO event_venues(id,${cols.join(',')},identity_key,import_key,created_by,updated_by)
    VALUES(${Array.from({ length: values.length + 5 }, (_, i) => '$' + (i + 1)).join(',')}) ON CONFLICT DO NOTHING RETURNING id`,
      [id, ...values, venueIdentity(data), importKey, personId, personId],
    )
  ).rows[0];
  return row?.id as string | undefined;
}
async function markExisting(db: Pool | PoolClient, rows: VenueImportRow[]) {
  const keys = rows.map((r) => r.identity).filter(Boolean),
    importKeys = rows.map((r) => r.importKey).filter(Boolean);
  const existing = (
    await db.query(
      'SELECT identity_key,import_key FROM event_venues WHERE identity_key=ANY($1::text[]) OR import_key=ANY($2::text[])',
      [keys, importKeys],
    )
  ).rows;
  for (const row of rows)
    row.exists = existing.some(
      (e) =>
        e.identity_key === row.identity || Boolean(row.importKey && e.import_key === row.importKey),
    );
}
export async function venueRoutes(app: FastifyInstance, db: Pool) {
  app.get('/api/locais/opcoes', async (req) => {
    await staffContext(db, req);
    return {
      resources: venueResources,
      natures: venueNatures,
      statuses: venueStatuses,
      importHeaders: venueImportHeaders,
    };
  });
  app.get('/api/locais', async (req) => {
    await staffContext(db, req);
    const f = filters.parse(req.query),
      w = where(f);
    const rows = (
      await db.query(
        `${select}${w.sql} ORDER BY lower(v.name),lower(v.space),v.id LIMIT $9 OFFSET $10`,
        [...w.params, f.limit + 1, f.offset],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.get('/api/locais/:id', async (req) => {
    await staffContext(db, req);
    const row = (await db.query(select + ' WHERE v.id=$1', [idOf(req.params)])).rows[0];
    ensure(row, 404, 'Local não encontrado.');
    return row;
  });
  app.post('/api/locais', async (req, reply) => {
    const data = venueBody.parse(req.body);
    const result = await transaction(db, async (client) => {
      const ctx = await staffContext(client, req, true),
        id = await add(client, data, ctx.personId);
      ensure(
        id,
        409,
        'Já existe um espaço com a mesma identificação. Confira o catálogo, inclusive os inativos.',
        'DUPLICATE_VENUE',
      );
      await audit(client, ctx, 'venue.created', 'event_venue', id, { fields: venueColumns });
      return { id };
    });
    return reply.code(201).send(result);
  });
  app.post('/api/locais/:id', async (req) => {
    const { version, ...data } = venueUpdate.parse(req.body),
      id = idOf(req.params);
    return transaction(db, async (client) => {
      const ctx = await staffContext(client, req, true);
      const existing = (
        await client.query('SELECT version,status FROM event_venues WHERE id=$1 FOR UPDATE', [id])
      ).rows[0];
      ensure(existing, 404, 'Local não encontrado.');
      ensure(
        existing.version === version,
        409,
        'Outra pessoa atualizou este local. Feche o formulário e abra novamente para conferir os dados.',
        'VENUE_CONFLICT',
      );
      const values = venueColumns.map((k) =>
        k === 'resources' ? JSON.stringify(data[k]) : data[k],
      );
      await client.query(
        `UPDATE event_venues SET ${venueColumns.map((k, i) => `"${k}"=$${i + 2}`).join(',')},identity_key=$${values.length + 2},updated_by=$${values.length + 3},updated_at=clock_timestamp(),version=version+1 WHERE id=$1`,
        [id, ...values, venueIdentity(data), ctx.personId],
      );
      await audit(client, ctx, 'venue.updated', 'event_venue', id, {
        previousStatus: existing.status,
        newStatus: data.status,
        version: version + 1,
        fields: venueColumns,
      });
      return { id, version: version + 1 };
    });
  });
  const importBody = z.object({ csv: z.string().max(262144) }).strict();
  app.post('/api/locais/importar/previa', { bodyLimit: 524288 }, async (req) => {
    await staffContext(db, req);
    const { csv } = importBody.parse(req.body),
      result = parseVenueCsv(csv);
    await markExisting(db, result.rows);
    return result;
  });
  app.post('/api/locais/importar/confirmar', { bodyLimit: 524288 }, async (req) => {
    const { csv, sourceHash } = importBody
      .extend({ sourceHash: z.string().regex(/^[a-f0-9]{64}$/), confirm: z.literal(true) })
      .parse(req.body);
    const result = parseVenueCsv(csv);
    ensure(
      result.sourceHash === sourceHash,
      409,
      'O arquivo mudou. Gere e confira uma nova prévia.',
    );
    ensure(
      result.rows.every((r) => r.data && !r.issues.length),
      400,
      'Corrija as linhas com erro antes de importar.',
    );
    return transaction(db, async (client) => {
      const ctx = await staffContext(client, req, true);
      let created = 0,
        skipped = 0;
      for (const row of result.rows) {
        if (row.duplicate) {
          skipped++;
          continue;
        }
        const id = await add(client, row.data!, ctx.personId, row.importKey);
        if (id) {
          created++;
          await audit(client, ctx, 'venue.created', 'event_venue', id, {
            source: 'csv',
            sourceHash,
            row: row.rowNumber,
          });
        } else skipped++;
      }
      await audit(client, ctx, 'venue.imported', 'venue_import', randomUUID(), {
        sourceHash,
        created,
        skipped,
      });
      return { created, skipped };
    });
  });
  app.post('/api/locais/exportar', async (req, reply) => {
    const {
      format,
      ids,
      filters: input,
    } = z
      .object({
        format: z.enum(['pdf', 'xlsx']),
        ids: z.array(z.uuid()).max(500).default([]),
        filters: filters.omit({ limit: true, offset: true }).default(() => filters.parse({})),
      })
      .strict()
      .parse(req.body);
    const f = filters.parse(input),
      w = where(f),
      emissionId = randomUUID();
    const output = await transaction(db, async (client) => {
      const ctx = await staffContext(client, req, true);
      const rows = (
        await client.query(
          `${select}${w.sql} AND($9::uuid[]='{}'::uuid[] OR v.id=ANY($9::uuid[])) ORDER BY lower(v.name),lower(v.space),v.id LIMIT 501`,
          [...w.params, [...new Set(ids)]],
        )
      ).rows as Venue[];
      ensure(rows.length <= 500, 422, 'O comparativo supera 500 espaços. Refine os filtros.');
      const input = { rows, emissionId, filters: f, emittedBy: ctx.name };
      const file = format === 'pdf' ? await venuePdf(input) : await venueWorkbook(input);
      await audit(client, ctx, 'venue.exported', 'export', emissionId, {
        format,
        filters: f,
        selected: ids.length,
        rows: rows.length,
      });
      return file;
    });
    return reply
      .header(
        'Content-Type',
        format === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      )
      .header('Content-Disposition', `attachment; filename="prgd-comparativo-locais.${format}"`)
      .send(output);
  });
}
