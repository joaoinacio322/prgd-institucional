import { eventUpcomingSql, historicalRows } from './event-visibility.js';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { contextFor, viewerFor, isGrgd, assertScope, type AccessContext } from '../auth/access.js';
import { SESSION_COOKIE } from '../auth/session.js';
import { transaction } from '../db/database.js';
import { ensure } from '../shared/errors.js';
import { audit } from '../shared/audit.js';
import { managerAudience, participantAudience } from './event-audience.js';
import { saveSector, sectorBody } from './sector-catalog.js';
import { organizationData } from './catalog-validation.js';
import { catalogWrite } from './catalog-write.js';
import { accessProfiles, personAccessCtes } from './person-access.js';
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
          `SELECT count(*)FROM events e WHERE($1::boolean OR ${managerAudience('$2', '$3', '$4')}) AND($1::boolean OR ${eventUpcomingSql})`,
          [staff, ctx.organizationId, ctx.sectorId, ctx.role],
        )
      ).rows[0].count,
    );
    const registrations = Number(
      (
        await db.query(
          `SELECT count(*)FROM registrations r JOIN events e ON e.id=r.event_id JOIN participants t ON t.id=r.participant_id WHERE r.status='confirmed'AND($1::boolean OR(r.organization_id=$2 AND($3::uuid IS NULL OR r.sector_id=$3))) AND ${historicalRows('$1', '$4')}`,
          [staff, ctx.organizationId, ctx.sectorId, ctx.personId],
        )
      ).rows[0].count,
    );
    return { participants, events, registrations };
  });
  app.get('/api/me', async (req) => {
    const ctx = await current(db, req);
    const { tokenHash, ...publicContext } = ctx;
    return publicContext;
  });
  app.get('/api/orgaos', async (req) => {
    const ctx = await current(db, req),
      p = pagination.parse(req.query);
    const rows = (
      await db.query(
        `SELECT id,code,name,cnpj,phone,address,latitude,longitude,version,active FROM organizations WHERE active AND($1::boolean OR id=$2) AND(name ILIKE $3 OR code ILIKE $3)ORDER BY name LIMIT $4 OFFSET $5`,
        [isGrgd(ctx), ctx.organizationId, '%' + p.q + '%', p.limit + 1, p.offset],
      )
    ).rows;
    return page(rows, p.limit, p.offset);
  });
  app.post('/api/orgaos', async (req) => {
    const body = organizationData.parse(req.body);
    return catalogWrite(db, req, async (client, ctx) => {
      ensure(
        !(
          await client.query('SELECT id FROM organizations WHERE lower(code)=lower($1)', [
            body.code,
          ])
        ).rows[0],
        409,
        'A sigla já está reservada para outro órgão.',
      );
      const id = randomUUID();
      await client.query(
        'INSERT INTO organizations(id,code,name,cnpj,phone,address,latitude,longitude)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          id,
          body.code,
          body.name,
          body.cnpj,
          body.phone,
          body.address,
          body.latitude,
          body.longitude,
        ],
      );
      await audit(client, ctx, 'organization.created', 'organization', id, {
        fields: Object.keys(body),
      });
      return { id };
    });
  });
  app.get('/api/setores', async (req) => {
    const ctx = await current(db, req),
      p = pagination.extend({ organizationId: z.string().uuid().optional() }).parse(req.query);
    const rows = (
      await db.query(
        `SELECT s.id,s.organization_id,s.name,s.code,s.phone,s.email,s.type,s.version,s.active,o.name AS organization_name FROM sectors s JOIN organizations o ON o.id=s.organization_id WHERE s.active AND o.active AND($1::boolean OR(s.organization_id=$2 AND($3::uuid IS NULL OR s.id=$3)))AND s.name ILIKE $4 AND($5::uuid IS NULL OR s.organization_id=$5) ORDER BY o.name,s.name,s.id LIMIT $6 OFFSET $7`,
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
    const body = sectorBody.parse(req.body);
    return catalogWrite(db, req, (client, ctx) => saveSector(client, ctx, body));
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
      p = pagination
        .extend({
          eventId: z.string().uuid().optional(),
          organizationId: z.string().uuid().optional(),
          sectorId: z.string().uuid().optional(),
          jobTitle: z.string().trim().max(120).optional(),
          accessStatus: z
            .enum(['enabled', 'no_access', 'no_account', 'blocked', 'unavailable'])
            .optional(),
          accessProfile: z.enum(accessProfiles).optional(),
        })
        .parse(req.query);
    const rows = (
      await db.query(
        `WITH ${personAccessCtes}
        SELECT t.id,t.person_id,p.full_name,t.work_email,t.job_title,t.affiliation_verified,t.organization_id,t.sector_id,o.name AS organization_name,s.name AS sector_name,
        pa.access_status,pa.access_profiles FROM participants t JOIN people p ON p.id=t.person_id
        JOIN person_access pa ON pa.person_id=p.id
        JOIN organizations o ON o.id=t.organization_id JOIN sectors s ON s.id=t.sector_id
        WHERE t.active AND p.active AND o.active AND s.active
        AND($1::boolean OR(t.organization_id=$2 AND($3::uuid IS NULL OR t.sector_id=$3)))
        AND(p.full_name ILIKE $4 OR t.work_email ILIKE $4)
        AND($8::uuid IS NULL OR t.organization_id=$8) AND($9::uuid IS NULL OR t.sector_id=$9)
        AND($10::text IS NULL OR t.job_title ILIKE $10)
        AND($11::text IS NULL OR pa.access_status=$11 OR($11='no_access' AND pa.access_status<>'enabled'))
        AND($12::text IS NULL OR $12=ANY(pa.access_profiles))
        AND ($7::uuid IS NULL OR EXISTS(SELECT 1 FROM events e WHERE e.id=$7 AND ($1::boolean OR ${managerAudience('$2', '$3', '$13')}) AND ${participantAudience}))
        ORDER BY p.full_name,t.id LIMIT $5 OFFSET $6`,
        [
          isGrgd(ctx),
          ctx.organizationId,
          ctx.sectorId,
          '%' + p.q + '%',
          p.limit + 1,
          p.offset,
          p.eventId ?? null,
          p.organizationId ?? null,
          p.sectorId ?? null,
          p.jobTitle ? '%' + p.jobTitle + '%' : null,
          p.accessStatus ?? null,
          p.accessProfile ?? null,
          ctx.role,
        ],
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
        jobTitle: z.string().trim().max(120).default(''),
      })
      .strict()
      .parse(req.body);
    return mutate(db, req, async (client, ctx) => {
      assertScope(ctx, body.organizationId, body.sectorId);
      ensure(
        (
          await client.query(
            'SELECT s.id FROM sectors s JOIN organizations o ON o.id=s.organization_id WHERE s.id=$1 AND s.organization_id=$2 AND s.active AND o.active FOR SHARE OF s,o',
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
        'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email,job_title)VALUES($1,$2,$3,$4,$5,$6)',
        [id, personId, body.organizationId, body.sectorId, body.email.toLowerCase(), body.jobTitle],
      );
      await audit(client, ctx, 'participant.created', 'participant', id, {
        organizationId: body.organizationId,
        sectorId: body.sectorId,
      });
      return { id };
    });
  });
  app.post('/api/colaboradores/:id/cargo', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const body = z
      .object({ jobTitle: z.string().trim().max(120) })
      .strict()
      .parse(req.body);
    return mutate(db, req, async (client, ctx) => {
      const person = (
        await client.query(
          `SELECT t.* FROM participants t JOIN sectors s ON s.id=t.sector_id JOIN organizations o ON o.id=t.organization_id WHERE t.id=$1 AND t.active AND s.active AND o.active FOR UPDATE OF t`,
          [id],
        )
      ).rows[0];
      ensure(person, 404, 'Colaborador não encontrado.');
      assertScope(ctx, person.organization_id, person.sector_id);
      await client.query('UPDATE participants SET job_title=$1 WHERE id=$2', [body.jobTitle, id]);
      await audit(client, ctx, 'participant.job_updated', 'participant', id, {
        previousJobTitle: person.job_title,
        jobTitle: body.jobTitle,
      });
      return { ok: true };
    });
  });
}
