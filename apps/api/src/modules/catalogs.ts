import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { contextFor, viewerFor, isGrgd, assertScope, type AccessContext } from '../auth/access.js';
import { SESSION_COOKIE } from '../auth/session.js';
import { transaction } from '../db/database.js';
import { ensure } from '../shared/errors.js';
import { audit } from '../shared/audit.js';
export const pagination = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  q: z.string().max(100).default(''),
});
export function page<T>(rows: T[], limit: number, offset: number) {
  return { items: rows.slice(0, limit), nextOffset: rows.length > limit ? offset + limit : null };
}
export async function current(db: Pool, req: FastifyRequest) {
  return contextFor(db, await viewerFor(db, req.cookies[SESSION_COOKIE]));
}
export async function mutate<T>(
  db: Pool,
  req: FastifyRequest,
  work: (client: import('pg').PoolClient, ctx: AccessContext) => Promise<T>,
) {
  return transaction(db, async (client) => {
    const viewer = await viewerFor(client, req.cookies[SESSION_COOKIE]);
    const ctx = await contextFor(client, viewer, true);
    return work(client, ctx);
  });
}
export async function catalogRoutes(app: FastifyInstance, db: Pool) {
  app.get('/api/resumo', async (req) => {
    const ctx = await current(db, req),
      staff = isGrgd(ctx);
    const participants = Number(
      (
        await db.query(
          'SELECT count(*)FROM participants t JOIN people p ON p.id=t.person_id JOIN sectors s ON s.id=t.sector_id JOIN organizations o ON o.id=t.organization_id WHERE t.active AND p.active AND s.active AND o.active AND($1::boolean OR(t.organization_id=$2 AND($3::uuid IS NULL OR t.sector_id=$3)))',
          [staff, ctx.organizationId, ctx.sectorId],
        )
      ).rows[0].count,
    );
    const events = Number(
      (
        await db.query(
          "SELECT count(*)FROM events e WHERE($1::boolean OR(e.status<>'draft'AND(e.audience='all'OR EXISTS(SELECT 1 FROM event_organizations a WHERE a.event_id=e.id AND a.organization_id=$2))))",
          [staff, ctx.organizationId],
        )
      ).rows[0].count,
    );
    const registrations = Number(
      (
        await db.query(
          "SELECT count(*)FROM registrations r WHERE r.status='confirmed'AND($1::boolean OR(r.organization_id=$2 AND($3::uuid IS NULL OR r.sector_id=$3)))",
          [staff, ctx.organizationId, ctx.sectorId],
        )
      ).rows[0].count,
    );
    return { participants, events, registrations };
  });
  app.get('/api/me', async (req) => {
    const ctx = await current(db, req);
    return ctx;
  });
  app.get('/api/orgaos', async (req) => {
    const ctx = await current(db, req),
      p = pagination.parse(req.query);
    const rows = (
      await db.query(
        `SELECT id,code,name FROM organizations WHERE active AND($1::boolean OR id=$2) AND(name ILIKE $3 OR code ILIKE $3)ORDER BY name LIMIT $4 OFFSET $5`,
        [isGrgd(ctx), ctx.organizationId, '%' + p.q + '%', p.limit + 1, p.offset],
      )
    ).rows;
    return page(rows, p.limit, p.offset);
  });
  app.post('/api/orgaos', async (req) => {
    const body = z
      .object({
        code: z
          .string()
          .trim()
          .min(2)
          .max(30)
          .regex(/^[A-Z0-9_-]+$/),
        name: z.string().trim().min(3).max(160),
      })
      .strict()
      .parse(req.body);
    return mutate(db, req, async (client, ctx) => {
      ensure(ctx.role === 'admin', 403, 'Somente administradores podem cadastrar órgãos.');
      const id = randomUUID();
      await client.query('INSERT INTO organizations(id,code,name)VALUES($1,$2,$3)', [
        id,
        body.code,
        body.name,
      ]);
      await audit(client, ctx, 'organization.created', 'organization', id, {
        fields: ['code', 'name'],
      });
      return { id };
    });
  });
  app.get('/api/setores', async (req) => {
    const ctx = await current(db, req),
      p = pagination.extend({ organizationId: z.string().uuid().optional() }).parse(req.query);
    const rows = (
      await db.query(
        `SELECT s.id,s.organization_id,s.name,o.name AS organization_name FROM sectors s JOIN organizations o ON o.id=s.organization_id WHERE s.active AND o.active AND($1::boolean OR(s.organization_id=$2 AND($3::uuid IS NULL OR s.id=$3)))AND s.name ILIKE $4 AND($5::uuid IS NULL OR s.organization_id=$5) ORDER BY o.name,s.name,s.id LIMIT $6 OFFSET $7`,
        [
          isGrgd(ctx),
          ctx.organizationId,
          ctx.sectorId,
          '%' + p.q + '%',
          p.organizationId ?? null,
          p.limit + 1,
          p.offset,
        ],
      )
    ).rows;
    return page(rows, p.limit, p.offset);
  });
  app.post('/api/setores', async (req) => {
    const body = z
      .object({ organizationId: z.string().uuid(), name: z.string().trim().min(2).max(120) })
      .strict()
      .parse(req.body);
    return mutate(db, req, async (client, ctx) => {
      ensure(ctx.role === 'admin', 403, 'Somente administradores podem cadastrar setores.');
      ensure(
        (
          await client.query('SELECT id FROM organizations WHERE id=$1 AND active', [
            body.organizationId,
          ])
        ).rows[0],
        400,
        'Órgão inexistente ou inativo.',
      );
      const id = randomUUID();
      await client.query('INSERT INTO sectors(id,organization_id,name)VALUES($1,$2,$3)', [
        id,
        body.organizationId,
        body.name,
      ]);
      await audit(client, ctx, 'sector.created', 'sector', id, {
        organizationId: body.organizationId,
      });
      return { id };
    });
  });
  app.get('/api/responsaveis', async (req) => {
    const ctx = await current(db, req);
    ensure(isGrgd(ctx), 403, 'Consulta restrita à GRGD.');
    const rows = (
      await db.query(
        `SELECT DISTINCT p.id,p.full_name FROM people p JOIN memberships m ON m.person_id=p.id JOIN organizations o ON o.id=m.organization_id WHERE p.active AND o.active AND m.role IN('admin','grgd')AND m.status='active'AND m.approved_by IS NOT NULL AND m.valid_from<=now()AND(m.valid_until IS NULL OR m.valid_until>now()) ORDER BY p.full_name LIMIT 100`,
      )
    ).rows;
    return { items: rows };
  });
  app.get('/api/colaboradores', async (req) => {
    const ctx = await current(db, req),
      p = pagination.parse(req.query);
    const rows = (
      await db.query(
        `SELECT t.id,t.person_id,p.full_name,t.work_email,t.organization_id,t.sector_id,o.name AS organization_name,s.name AS sector_name FROM participants t JOIN people p ON p.id=t.person_id JOIN organizations o ON o.id=t.organization_id JOIN sectors s ON s.id=t.sector_id WHERE t.active AND p.active AND o.active AND s.active AND($1::boolean OR(t.organization_id=$2 AND($3::uuid IS NULL OR t.sector_id=$3)))AND(p.full_name ILIKE $4 OR t.work_email ILIKE $4) ORDER BY p.full_name LIMIT $5 OFFSET $6`,
        [isGrgd(ctx), ctx.organizationId, ctx.sectorId, '%' + p.q + '%', p.limit + 1, p.offset],
      )
    ).rows;
    return page(rows, p.limit, p.offset);
  });
  app.post('/api/colaboradores', async (req) => {
    const body = z
      .object({
        name: z.string().trim().min(3).max(150),
        email: z.string().trim().email().max(200),
        organizationId: z.string().uuid(),
        sectorId: z.string().uuid(),
      })
      .strict()
      .parse(req.body);
    return mutate(db, req, async (client, ctx) => {
      assertScope(ctx, body.organizationId, body.sectorId);
      ensure(
        (
          await client.query(
            'SELECT s.id FROM sectors s JOIN organizations o ON o.id=s.organization_id WHERE s.id=$1 AND s.organization_id=$2 AND s.active AND o.active',
            [body.sectorId, body.organizationId],
          )
        ).rows[0],
        400,
        'Setor inválido para o órgão informado.',
      );
      const personId = randomUUID(),
        id = randomUUID();
      await client.query('INSERT INTO people(id,full_name)VALUES($1,$2)', [personId, body.name]);
      await client.query(
        'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email)VALUES($1,$2,$3,$4,$5)',
        [id, personId, body.organizationId, body.sectorId, body.email.toLowerCase()],
      );
      await audit(client, ctx, 'participant.created', 'participant', id, {
        organizationId: body.organizationId,
        sectorId: body.sectorId,
      });
      return { id };
    });
  });
  app.get('/api/auditoria', async (req) => {
    const ctx = await current(db, req);
    ensure(ctx.role === 'admin', 403, 'Histórico restrito à administração.');
    const p = pagination.parse(req.query);
    const rows = (
      await db.query(
        'SELECT a.id,a.action,a.resource_type,a.resource_id,a.details,a.created_at,p.full_name AS actor_name FROM audit_events a LEFT JOIN people p ON p.id=a.actor_id ORDER BY a.created_at DESC,a.id DESC LIMIT $1 OFFSET $2',
        [p.limit + 1, p.offset],
      )
    ).rows;
    return page(rows, p.limit, p.offset);
  });
}
