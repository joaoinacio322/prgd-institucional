import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { contextFor, viewerFor } from '../auth/access.js';
import { effectivePermissionsFor } from '../auth/permissions.js';
import { SESSION_COOKIE } from '../auth/session.js';
import { managerAudience } from './event-audience.js';
import { ensure } from '../shared/errors.js';

async function requireViewer(db: Pool, cookie?: string) {
  const viewer = await viewerFor(db, cookie);
  ensure(viewer, 401, 'Sessão não autenticada.');
  return viewer;
}

export async function portalViewsV4Routes(app: FastifyInstance, db: Pool) {
  app.get('/api/portal/validador-eventos', async (req, reply) => {
    const viewer = await requireViewer(db, req.cookies[SESSION_COOKIE]);
    const ctx = viewer.membershipId ? await contextFor(db, viewer) : null;
    const permissions = await effectivePermissionsFor(db, viewer.personId, ctx?.role);
    ensure(
      permissions.checkin.edit && permissions.scope === 'global',
      403,
      'O validador não foi delegado para esta conta.',
    );
    const { rows } = await db.query<{ id: string; title: string; starts_at: Date; location: string }>(
      `SELECT id, title, starts_at, location FROM events
       WHERE status = 'open' AND ticket_check_in_enabled
       ORDER BY starts_at DESC LIMIT 50`,
    );
    reply.header('Cache-Control', 'private, no-store');
    return { items: rows };
  });

  // -------------------------------------------------------------------------
  // GET /api/portal/primeiro-acesso — dados do usuário para completar cadastro
  // -------------------------------------------------------------------------
  app.get('/api/portal/primeiro-acesso', async (req) => {
    const viewer = await requireViewer(db, req.cookies[SESSION_COOKIE]);
    const personRow = (
      await db.query(
        `SELECT p.id, p.full_name,
                pp.phone, pp.job_title, pp.organization_id, pp.sector_id,
                (SELECT min(i.institutional_email) FROM identities i WHERE i.person_id = p.id AND i.active) AS email,
                (SELECT m.organization_id FROM memberships m WHERE m.person_id = p.id AND m.status = 'active' ORDER BY m.valid_from DESC LIMIT 1) AS membership_org_id,
                (SELECT m.role FROM memberships m WHERE m.person_id = p.id AND m.status = 'active' ORDER BY m.valid_from DESC LIMIT 1) AS membership_role
         FROM people p
         LEFT JOIN professional_profiles pp ON pp.person_id = p.id
         WHERE p.id = $1`,
        [viewer.personId],
      )
    ).rows[0] as
      | {
          id: string;
          full_name: string;
          phone: string | null;
          job_title: string | null;
          organization_id: string | null;
          sector_id: string | null;
          email: string | null;
          membership_org_id: string | null;
          membership_role: string | null;
        }
      | undefined;
    ensure(personRow, 404, 'Cadastro não encontrado.');

    const orgId = personRow.organization_id || personRow.membership_org_id;
    const [orgRow, sectorsRes, permissions] = await Promise.all([
      orgId
        ? db
            .query('SELECT id, code, name FROM organizations WHERE id = $1 AND active', [orgId])
            .then((r) => r.rows[0] ?? null)
        : Promise.resolve(null),
      orgId
        ? db.query(
            'SELECT id, code, name FROM sectors WHERE organization_id = $1 AND active ORDER BY name ASC LIMIT 100',
            [orgId],
          )
        : db.query('SELECT id, code, name FROM sectors WHERE active ORDER BY name ASC LIMIT 50'),
      effectivePermissionsFor(db, viewer.personId, personRow.membership_role),
    ]);

    return {
      personId: personRow.id,
      fullName: personRow.full_name,
      email: personRow.email || '',
      phone: personRow.phone || '',
      jobTitle: personRow.job_title || '',
      organization: orgRow,
      sectorId: personRow.sector_id || '',
      sectors: sectorsRes.rows,
      permissions,
      hasPreDelegation:
        permissions.scope !== 'public' ||
        permissions.orgaos.view ||
        permissions.doe.view ||
        permissions.acessos.view,
    };
  });

  // -------------------------------------------------------------------------
  // GET /api/portal/gestor-orgao — visão do Gestor de Órgão (Ponto Focal TIC)
  // -------------------------------------------------------------------------
  app.get('/api/portal/gestor-orgao', async (req) => {
    const viewer = await requireViewer(db, req.cookies[SESSION_COOKIE]);
    const ctx = await contextFor(db, viewer);
    const permissions = await effectivePermissionsFor(db, viewer.personId, ctx.role);
    ensure(permissions.homeView === 'agency_manager' && permissions.orgaos.view && !ctx.sectorId,
      403, 'Consulta restrita ao órgão delegado.');
    const scopeRow = (await db.query(
      'SELECT id AS organization_id, code, name FROM organizations WHERE id=$1',
      [ctx.organizationId],
    )).rows[0];

    const [sectorsRes, eventsRes] = await Promise.all([
      db.query(
        `SELECT s.id, s.code, s.name, s.responsible_name, s.responsible_phone, s.responsible_email
         FROM sectors s
         WHERE s.organization_id = $1 AND s.active
         ORDER BY s.name ASC`,
        [scopeRow.organization_id],
      ),
      permissions.eventos.view ? db.query(
        `SELECT e.id, e.title, e.starts_at, e.ends_at, e.location, e.audience AS visibility, e.event_format,
                CASE WHEN es.published IS NOT NULL THEN es.slug END AS public_slug, e.status,
                (SELECT r.id FROM registrations r
                 JOIN participants pt ON pt.id = r.participant_id
                 WHERE r.event_id = e.id AND pt.person_id = $2 AND r.status = 'confirmed'
                 ORDER BY r.created_at DESC LIMIT 1) AS my_receipt_token
         FROM events e
         LEFT JOIN event_showcases es ON es.event_id = e.id
         WHERE e.status = 'open'
           AND ${managerAudience('$1', 'NULL')}
         ORDER BY e.starts_at ASC
         LIMIT 30`,
        [scopeRow.organization_id, viewer.personId],
      ) : Promise.resolve({ rows: [] }),
    ]);

    return {
      organization: {
        id: scopeRow.organization_id,
        code: scopeRow.code,
        name: scopeRow.name,
      },
      permissions,
      sectors: sectorsRes.rows,
      events: eventsRes.rows,
    };
  });

  // -------------------------------------------------------------------------
  // GET /api/portal/gestor-setor + PUT /api/portal/meu-setor
  // -------------------------------------------------------------------------
  app.get('/api/portal/gestor-setor', async (req) => {
    const viewer = await requireViewer(db, req.cookies[SESSION_COOKIE]);
    const ctx = await contextFor(db, viewer);
    const permissions = await effectivePermissionsFor(db, viewer.personId, ctx.role);
    ensure(permissions.homeView === 'sector_manager' && permissions.orgaos.view && ctx.sectorId,
      403, 'Consulta restrita ao setor delegado.');
    const sectorRow = (await db.query(
      `SELECT s.id, s.code, s.name, s.responsible_name, s.responsible_phone, s.responsible_email,
              o.id AS organization_id, o.code AS organization_code, o.name AS organization_name
       FROM sectors s JOIN organizations o ON o.id = s.organization_id
       WHERE s.id=$1 AND s.active`,
      [ctx.sectorId],
    )).rows[0];
    ensure(sectorRow, 404, 'Setor de lotação não encontrado.');

    const eventsRes = permissions.eventos.view ? await db.query(
        `SELECT e.id, e.title, e.starts_at, e.location, e.audience AS visibility, e.event_format,
                CASE WHEN es.published IS NOT NULL THEN es.slug END AS public_slug
         FROM events e
         LEFT JOIN event_showcases es ON es.event_id = e.id
         WHERE e.status = 'open'
           AND ${managerAudience('$1', '$2')}
         ORDER BY e.starts_at ASC
         LIMIT 20`,
        [sectorRow.organization_id, sectorRow.id],
      ) : { rows: [] };

    return {
      sector: {
        id: sectorRow.id,
        code: sectorRow.code || '',
        name: sectorRow.name,
        responsibleName: sectorRow.responsible_name || viewer.name,
        responsiblePhone: sectorRow.responsible_phone || '',
        responsibleEmail: sectorRow.responsible_email || '',
        organizationId: sectorRow.organization_id,
        organizationCode: sectorRow.organization_code,
        organizationName: sectorRow.organization_name,
      },
      permissions,
      events: eventsRes.rows,
    };
  });

  app.put('/api/portal/meu-setor', async (req) => {
    const viewer = await requireViewer(db, req.cookies[SESSION_COOKIE]);
    const body = z
      .object({
        sectorId: z.string().uuid(),
        responsiblePhone: z.string().trim().max(30).default(''),
        responsibleEmail: z.string().trim().max(200).default(''),
      })
      .strict()
      .parse(req.body);

    const ctx = await contextFor(db, viewer);
    const permissions = await effectivePermissionsFor(db, viewer.personId, ctx.role);
    ensure(permissions.orgaos.edit && permissions.homeView === 'sector_manager' &&
      ctx.sectorId === body.sectorId, 403, 'Sem permissão para atualizar este setor.');

    await db.query(
      `UPDATE sectors SET responsible_phone = $1, responsible_email = $2 WHERE id = $3`,
      [body.responsiblePhone, body.responsibleEmail, body.sectorId],
    );

    return { ok: true };
  });

  // -------------------------------------------------------------------------
  // GET /api/portal/participante — visão do Usuário Padrão / Participante
  // -------------------------------------------------------------------------
  app.get('/api/portal/participante', async (req) => {
    const viewer = await requireViewer(db, req.cookies[SESSION_COOKIE]);
    const ctx = viewer.membershipId ? await contextFor(db, viewer) : null;
    const permissions = await effectivePermissionsFor(db, viewer.personId, ctx?.role);
    ensure(permissions.eventos.view, 403, 'Agenda de eventos não delegada para esta conta.');
    const [eventsRes, regsRes] = await Promise.all([
      db.query(
        `SELECT e.id, e.title, e.starts_at, e.ends_at, e.location, e.event_format,
                CASE WHEN es.published IS NOT NULL THEN es.slug END AS public_slug, e.description AS summary
         FROM events e
         LEFT JOIN event_showcases es ON es.event_id = e.id
         WHERE e.status = 'open' AND e.audience = 'all' AND NOT e.organization_quota_enabled
         ORDER BY e.starts_at ASC
         LIMIT 30`,
      ),
      db.query(
        `SELECT r.id, r.event_id, e.title AS event_title, e.starts_at,
                CASE WHEN es.published IS NOT NULL THEN es.slug END AS public_slug,
                r.status, r.id AS receipt_token, r.created_at AS registered_at
         FROM registrations r
         JOIN participants pt ON pt.id = r.participant_id
         JOIN events e ON e.id = r.event_id
         LEFT JOIN event_showcases es ON es.event_id = e.id
         WHERE pt.person_id = $1 AND r.status = 'confirmed'
         ORDER BY e.starts_at ASC`,
        [viewer.personId],
      ),
    ]);

    return {
      events: eventsRes.rows,
      registrations: regsRes.rows,
    };
  });
}
