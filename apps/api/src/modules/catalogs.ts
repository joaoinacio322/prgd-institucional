import { eventUpcomingSql, historicalRows } from './event-visibility.js';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { contextFor, viewerFor, isGrgd, assertScope, type AccessContext } from '../auth/access.js';
import { SESSION_COOKIE } from '../auth/session.js';
import { effectivePermissionsFor } from '../auth/permissions.js';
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
  app.get('/api/visao-geral', async (req) => {
    const ctx = await current(db, req),
      staff = isGrgd(ctx);
    const permissions = await effectivePermissionsFor(db, ctx.personId, ctx.role);
    const participants = permissions.orgaos.view || permissions.eventos.edit ? Number(
      (
        await db.query(
          'SELECT count(*) FROM participants t JOIN people p ON p.id=t.person_id JOIN sectors s ON s.id=t.sector_id JOIN organizations o ON o.id=t.organization_id WHERE t.active AND p.active AND s.active AND o.active AND($1::boolean OR(t.organization_id=$2 AND($3::uuid IS NULL OR t.sector_id=$3)))',
          [staff, ctx.organizationId, ctx.sectorId],
        )
      ).rows[0].count,
    ) : null;
    const events = permissions.eventos.view ? Number(
      (
        await db.query(
          `SELECT count(*) FROM events e WHERE($1::boolean OR ${managerAudience('$2', '$3', '$4')}) AND($1::boolean OR ${eventUpcomingSql})`,
          [staff, ctx.organizationId, ctx.sectorId, ctx.role],
        )
      ).rows[0].count,
    ) : null;
    const registrations = permissions.eventos.view ? Number(
      (
        await db.query(
          `SELECT count(*) FROM registrations r JOIN events e ON e.id=r.event_id JOIN participants t ON t.id=r.participant_id WHERE r.status='confirmed' AND($1::boolean OR(r.organization_id=$2 AND($3::uuid IS NULL OR r.sector_id=$3))) AND ${historicalRows('$1', '$4')}`,
          [staff, ctx.organizationId, ctx.sectorId, ctx.personId],
        )
      ).rows[0].count,
    ) : null;
    const activeEventsRows = permissions.eventos.view ? (
      await db.query(
        `SELECT e.id,e.title,e.starts_at,e.location,e.status,e.capacity,
          (SELECT count(*)::int FROM registrations r WHERE r.event_id=e.id AND r.status='confirmed') AS occupied
         FROM events e
         WHERE e.status IN ('open','draft')
           AND ($1::boolean OR ${managerAudience('$2', '$3', '$4')})
           AND ($1::boolean OR ${eventUpcomingSql})
         ORDER BY CASE WHEN e.starts_at >= now() THEN 0 ELSE 1 END, e.starts_at ASC
         LIMIT 5`,
        [staff, ctx.organizationId, ctx.sectorId, ctx.role],
      )
    ).rows : [];
    const activeEvents = activeEventsRows.map((row) => {
      const capacity = row.capacity == null ? null : Number(row.capacity);
      const occupied = Number(row.occupied ?? 0);
      const percent =
        capacity && capacity > 0 ? Math.min(100, Math.round((occupied / capacity) * 100)) : null;
      return {
        id: row.id as string,
        title: row.title as string,
        starts_at: row.starts_at as string,
        location: row.location as string,
        status: row.status as string,
        capacity,
        occupied,
        percent,
      };
    });

    let doeAlerts: number | null = null;
    let recentDoeAlerts: {
      id: string;
      person_name: string;
      act_type: string;
      organization_name: string | null;
      published_at: string | null;
      unread: boolean;
    }[] = [];
    if (staff && permissions.doe.view) {
      doeAlerts = Number(
        (
          await db.query(
            `SELECT count(*) FROM doe_occurrences o
             WHERE NOT EXISTS(SELECT 1 FROM doe_occurrence_reads r WHERE r.occurrence_id=o.id AND r.person_id=$1)`,
            [ctx.personId],
          )
        ).rows[0].count,
      );
      recentDoeAlerts = (
        await db.query(
          `SELECT o.id,
            COALESCE(NULLIF(o.search_data->>'pessoa',''), 'Ocorrência DOE') AS person_name,
            COALESCE(NULLIF(o.search_data->>'ato',''), NULLIF(o.search_data->>'tipo',''), 'Publicação') AS act_type,
            NULLIF(o.search_data->>'orgao','') AS organization_name,
            NULLIF(o.search_data->>'dataPublicacao','') AS published_at,
            NOT EXISTS(SELECT 1 FROM doe_occurrence_reads r WHERE r.occurrence_id=o.id AND r.person_id=$1) AS unread
           FROM doe_occurrences o
           ORDER BY (o.search_data->>'dataPublicacao') DESC NULLS LAST, o.received_at DESC, o.id DESC
           LIMIT 4`,
          [ctx.personId],
        )
      ).rows;
    }

    let recentAudit: {
      id: string;
      action: string;
      resource_type: string;
      created_at: string;
      actor_name: string | null;
    }[] = [];
    if (ctx.role === 'admin' && permissions.acessos.view) {
      recentAudit = (
        await db.query(
          `SELECT a.id,a.action,a.resource_type,a.created_at,p.full_name AS actor_name
           FROM audit_events a
           LEFT JOIN people p ON p.id=a.actor_id
           ORDER BY a.created_at DESC, a.id DESC
           LIMIT 4`,
        )
      ).rows;
    }

    return {
      kpis: { events, participants, registrations, doeAlerts },
      activeEvents,
      recentDoeAlerts,
      recentAudit,
    };
  });
  app.get('/api/busca', async (req) => {
    const ctx = await current(db, req),
      staff = isGrgd(ctx);
    const q = z
      .object({ q: z.string().trim().max(100).default('') })
      .parse(req.query).q;
    if (q.length < 2) {
      return { events: [], organizations: [], participants: [], doeAlerts: [] };
    }
    const permissions = await effectivePermissionsFor(db, ctx.personId, ctx.role);
    const empty = { rows: [] };
    const like = '%' + q + '%';
    const [eventsRes, orgsRes, partRes, doeRes] = await Promise.all([
      permissions.eventos.view ? db.query(
        `SELECT e.id,e.title,e.starts_at,e.location,e.status
         FROM events e
         WHERE (e.title ILIKE $1 OR e.location ILIKE $1)
           AND ($2::boolean OR ${managerAudience('$3', '$4', '$5')})
           AND ($2::boolean OR ${eventUpcomingSql})
         ORDER BY e.starts_at DESC
         LIMIT 5`,
        [like, staff, ctx.organizationId, ctx.sectorId, ctx.role],
      ) : empty,
      permissions.orgaos.view ? db.query(
        `SELECT id,code,name
         FROM organizations
         WHERE active AND ($1::boolean OR id=$2) AND (name ILIKE $3 OR code ILIKE $3)
         ORDER BY name
         LIMIT 5`,
        [staff, ctx.organizationId, like],
      ) : empty,
      permissions.orgaos.view || permissions.eventos.edit ? db.query(
        `SELECT t.id,t.person_id,p.full_name,t.work_email,o.name AS organization_name
         FROM participants t
         JOIN people p ON p.id=t.person_id
         JOIN organizations o ON o.id=t.organization_id
         JOIN sectors s ON s.id=t.sector_id
         WHERE t.active AND p.active AND o.active AND s.active
           AND ($1::boolean OR (t.organization_id=$2 AND ($3::uuid IS NULL OR t.sector_id=$3)))
           AND (p.full_name ILIKE $4 OR t.work_email ILIKE $4)
         ORDER BY p.full_name
         LIMIT 5`,
        [staff, ctx.organizationId, ctx.sectorId, like],
      ) : empty,
      staff && permissions.doe.view
        ? db.query(
            `SELECT o.id,
              COALESCE(NULLIF(o.search_data->>'pessoa',''), 'Ocorrência DOE') AS person_name,
              COALESCE(NULLIF(o.search_data->>'ato',''), NULLIF(o.search_data->>'tipo',''), 'Publicação') AS act_type,
              NULLIF(o.search_data->>'orgao','') AS organization_name,
              NULLIF(o.search_data->>'dataPublicacao','') AS published_at
             FROM doe_occurrences o
             WHERE (o.search_data->>'pessoa' ILIKE $1 OR o.search_data->>'orgao' ILIKE $1 OR o.search_data->>'ato' ILIKE $1 OR o.search_data->>'tema' ILIKE $1)
             ORDER BY o.received_at DESC
             LIMIT 5`,
            [like],
          )
        : Promise.resolve({ rows: [] }),
    ]);
    return {
      events: eventsRes.rows,
      organizations: orgsRes.rows,
      participants: partRes.rows,
      doeAlerts: doeRes.rows,
    };
  });
  app.get('/api/me', async (req) => {
    const ctx = await current(db, req);
    const { tokenHash, ...publicContext } = ctx;
    const permissions = await effectivePermissionsFor(db, ctx.personId, ctx.role);
    return { ...publicContext, permissions };
  });
  app.get('/api/orgaos', async (req) => {
    const ctx = await current(db, req),
      p = pagination.parse(req.query);
    const rows = (
      await db.query(
        `SELECT id,code,name,cnpj,phone,address,latitude,longitude,legal_nature,email,website,siafe_code,cep,street,address_number,address_complement,neighborhood,city,state,reference_point,contacts,logo_image,updated_at,version,active FROM organizations WHERE active AND($1::boolean OR id=$2) AND(name ILIKE $3 OR code ILIKE $3)ORDER BY name LIMIT $4 OFFSET $5`,
        [isGrgd(ctx), ctx.organizationId, '%' + p.q + '%', p.limit + 1, p.offset],
      )
    ).rows;
    return page(rows, p.limit, p.offset);
  });
  app.post('/api/orgaos', { bodyLimit: 196608 }, async (req) => {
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
        'INSERT INTO organizations(id,code,name,cnpj,phone,address,latitude,longitude,legal_nature,email,website,siafe_code,cep,street,address_number,address_complement,neighborhood,city,state,reference_point,contacts,logo_image,updated_at)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,now())',
        [
          id,
          body.code,
          body.name,
          body.cnpj,
          body.phone,
          body.address,
          body.latitude,
          body.longitude,
          body.legal_nature,
          body.email,
          body.website,
          body.siafe_code,
          body.cep,
          body.street,
          body.address_number,
          body.address_complement,
          body.neighborhood,
          body.city,
          body.state,
          body.reference_point,
          JSON.stringify(body.contacts),
          body.logo_image,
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
