import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { adminContext } from '../auth/administration.js';
import { ensure } from '../shared/errors.js';
import { pagination, page } from './catalogs.js';

const filters = pagination
  .extend({
    action: z
      .string()
      .regex(/^[a-z][a-z0-9_.]{0,79}$/)
      .optional(),
    organizationId: z.string().uuid().optional(),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
  })
  .refine((f) => !f.from || !f.to || new Date(f.from) <= new Date(f.to), {
    message: 'O fim deve ser posterior ao início.',
    path: ['to'],
  });
const select = `SELECT a.id,a.action,a.resource_type,a.resource_id,a.details,a.created_at,
  p.full_name AS actor_name,subject.full_name AS person_name,o.name AS organization_name
  FROM audit_events a LEFT JOIN people p ON p.id=a.actor_id
  LEFT JOIN people subject ON subject.id::text=COALESCE(a.details->>'personId',CASE WHEN a.resource_type='account' THEN a.resource_id::text END)
  LEFT JOIN organizations o ON o.id::text=COALESCE(a.details->>'organizationId',a.organization_id::text)`;
export async function auditHistoryRoutes(app: FastifyInstance, db: Pool) {
  app.get('/api/auditoria', async (req) => {
    await adminContext(db, req);
    const f = filters.parse(req.query);
    const rows = (
      await db.query(
        `${select} WHERE
      (p.full_name ILIKE $1 OR subject.full_name ILIKE $1 OR o.name ILIKE $1 OR a.action ILIKE $1 OR a.resource_id::text ILIKE $1 OR a.id::text ILIKE $1)
      AND($2::text IS NULL OR a.action=$2)
      AND($3::text IS NULL OR o.id::text=$3)
      AND($4::timestamptz IS NULL OR a.created_at >= $4)
      AND($5::timestamptz IS NULL OR a.created_at <= $5)
      ORDER BY a.created_at DESC,a.id DESC LIMIT $6 OFFSET $7`,
        [
          '%' + f.q.trim() + '%',
          f.action ?? null,
          f.organizationId ?? null,
          f.from ?? null,
          f.to ?? null,
          f.limit + 1,
          f.offset,
        ],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.get('/api/auditoria/:id', async (req) => {
    await adminContext(db, req);
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const row = (await db.query(select + ' WHERE a.id=$1', [id])).rows[0];
    ensure(row, 404, 'Registro não encontrado.');
    return row;
  });
}
