import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { viewerFor } from '../auth/access.js';
import { effectivePermissionsFor } from '../auth/permissions.js';
import { SESSION_COOKIE } from '../auth/session.js';
import { ensure } from '../shared/errors.js';

async function requireViewer(db: Pool, cookie?: string) {
  const viewer = await viewerFor(db, cookie);
  ensure(viewer, 401, 'Sessão não autenticada.');
  return viewer;
}

export async function portalViewsV4Routes(app: FastifyInstance, db: Pool) {
  // -------------------------------------------------------------------------
  // GET /api/portal/primeiro-acesso — dados do usuário para completar cadastro
  // -------------------------------------------------------------------------
  app.get('/api/portal/primeiro-acesso', async (req) => {
    const viewer = await requireViewer(db, req.cookies[SESSION_COOKIE]);
    const personRow = (
      await db.query(
        `SELECT p.id, p.full_name,
                pp.phone, pp.job_title, pp.organization_id, pp.sector_id,
                idn.institutional_email AS email,
                idn.subject AS ldap_login,
                idn.ldap_org_code,
                idn.ldap_job_title,
                (SELECT m.organization_id FROM memberships m WHERE m.person_id = p.id AND m.status = 'active' ORDER BY m.valid_from DESC LIMIT 1) AS membership_org_id,
                (SELECT m.role FROM memberships m WHERE m.person_id = p.id AND m.status = 'active' ORDER BY m.valid_from DESC LIMIT 1) AS membership_role
         FROM people p
         LEFT JOIN professional_profiles pp ON pp.person_id = p.id
         LEFT JOIN LATERAL (
           SELECT i.institutional_email, i.subject, i.ldap_org_code, i.ldap_job_title
           FROM identities i
           WHERE i.person_id = p.id AND i.active
           ORDER BY (i.issuer = 'urn:prgd:ldap') DESC, i.id DESC
           LIMIT 1
         ) idn ON true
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
          ldap_login: string | null;
          ldap_org_code: string | null;
          ldap_job_title: string | null;
          membership_org_id: string | null;
          membership_role: string | null;
        }
      | undefined;
    ensure(personRow, 404, 'Cadastro não encontrado.');

    let orgId = personRow.organization_id || personRow.membership_org_id;
    let orgRow: { id: string; code: string; name: string } | null = null;
    if (orgId) {
      orgRow =
        (
          await db.query<{ id: string; code: string; name: string }>(
            'SELECT id, code, name FROM organizations WHERE id = $1 AND active',
            [orgId],
          )
        ).rows[0] ?? null;
    } else if (personRow.ldap_org_code) {
      orgRow =
        (
          await db.query<{ id: string; code: string; name: string }>(
            `SELECT id, code, name FROM organizations
             WHERE active AND (upper(code) = upper($1) OR lower(name) = lower($1))
             ORDER BY (upper(code) = upper($1)) DESC, name ASC LIMIT 1`,
            [personRow.ldap_org_code],
          )
        ).rows[0] ?? null;
      orgId = orgRow?.id ?? null;
    }

    const [sectorsRes, permissions] = await Promise.all([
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
      login: personRow.ldap_login || '',
      email: personRow.email || '',
      phone: personRow.phone || '',
      jobTitle: personRow.job_title || personRow.ldap_job_title || '',
      ldapOrgCode: personRow.ldap_org_code || '',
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
    const scopeRow = (
      await db.query(
        `SELECT m.organization_id, m.role, o.code, o.name
         FROM memberships m
         JOIN organizations o ON o.id = m.organization_id
         WHERE m.person_id = $1 AND m.status = 'active' AND o.active
         ORDER BY m.valid_from DESC LIMIT 1`,
        [viewer.personId],
      )
    ).rows[0] as { organization_id: string; role: string; code: string; name: string } | undefined;
    ensure(scopeRow, 403, 'Vínculo institucional ativo não encontrado.');

    const [sectorsRes, eventsRes, permissions] = await Promise.all([
      db.query(
        `SELECT s.id, s.code, s.name, s.responsible_name, s.responsible_phone, s.responsible_email
         FROM sectors s
         WHERE s.organization_id = $1 AND s.active
         ORDER BY s.name ASC`,
        [scopeRow.organization_id],
      ),
      db.query(
        `SELECT e.id, e.title, e.starts_at, e.ends_at, e.location,
                CASE WHEN e.audience = 'all' THEN 'public' ELSE 'restricted' END AS visibility,
                e.event_format,
                CASE WHEN es.published IS NOT NULL THEN es.slug ELSE NULL END AS public_slug, e.status,
                (SELECT r.ticket_credential FROM registrations r
                 JOIN participants pt ON pt.id = r.participant_id
                 WHERE r.event_id = e.id AND pt.person_id = $2 AND r.status = 'confirmed'
                 ORDER BY r.created_at DESC LIMIT 1) AS my_receipt_token
         FROM events e
         LEFT JOIN event_showcases es ON es.event_id = e.id
         WHERE e.status IN ('published', 'open')
           AND (
             e.audience = 'all'
             OR EXISTS (
               SELECT 1 FROM event_organizations eo
               WHERE eo.event_id = e.id AND eo.organization_id = $1
             )
           )
         ORDER BY e.starts_at ASC
         LIMIT 30`,
        [scopeRow.organization_id, viewer.personId],
      ),
      effectivePermissionsFor(db, viewer.personId, scopeRow.role),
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
    const sectorRow = (
      await db.query(
        `SELECT s.id, s.code, s.name, s.responsible_name, s.responsible_phone, s.responsible_email,
                o.id AS organization_id, o.code AS organization_code, o.name AS organization_name,
                COALESCE(m.role, 'manager') AS role
         FROM sectors s
         JOIN organizations o ON o.id = s.organization_id
         LEFT JOIN memberships m ON m.person_id = $1 AND m.status = 'active' AND (m.sector_id = s.id OR m.organization_id = o.id)
         LEFT JOIN professional_profiles pp ON pp.person_id = $1
         WHERE s.active AND (m.sector_id = s.id OR pp.sector_id = s.id OR m.organization_id = o.id)
         ORDER BY (m.sector_id = s.id) DESC, (pp.sector_id = s.id) DESC, s.name ASC
         LIMIT 1`,
        [viewer.personId],
      )
    ).rows[0] as
      | {
          id: string;
          code: string | null;
          name: string;
          responsible_name: string | null;
          responsible_phone: string | null;
          responsible_email: string | null;
          organization_id: string;
          organization_code: string;
          organization_name: string;
          role: string;
        }
      | undefined;
    ensure(sectorRow, 404, 'Setor de lotação não encontrado.');

    const [eventsRes, permissions] = await Promise.all([
      db.query(
        `SELECT e.id, e.title, e.starts_at, e.location,
                CASE WHEN e.audience = 'all' THEN 'public' ELSE 'restricted' END AS visibility,
                e.event_format,
                CASE WHEN es.published IS NOT NULL THEN es.slug ELSE NULL END AS public_slug
         FROM events e
         LEFT JOIN event_showcases es ON es.event_id = e.id
         WHERE e.status IN ('published', 'open')
           AND (
             e.audience = 'all'
             OR EXISTS (
               SELECT 1 FROM event_organizations eo
               WHERE eo.event_id = e.id AND eo.organization_id = $1
             )
           )
         ORDER BY e.starts_at ASC
         LIMIT 20`,
        [sectorRow.organization_id],
      ),
      effectivePermissionsFor(db, viewer.personId, sectorRow.role),
    ]);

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
        responsiblePhone: z.string().trim().max(40).default(''),
        responsibleEmail: z.string().trim().max(200).default(''),
      })
      .strict()
      .parse(req.body);

    const allowed = (
      await db.query(
        `SELECT s.id FROM sectors s
         LEFT JOIN memberships m ON m.person_id = $1 AND m.status = 'active'
         LEFT JOIN professional_profiles pp ON pp.person_id = $1
         WHERE s.id = $2 AND s.active
           AND (m.role IN ('admin','grgd') OR m.sector_id = s.id OR m.organization_id = s.organization_id OR pp.sector_id = s.id)
         LIMIT 1`,
        [viewer.personId, body.sectorId],
      )
    ).rows[0];
    ensure(allowed, 403, 'Sem permissão para atualizar este setor.');

    await db.query(
      `UPDATE sectors
       SET responsible_phone = $1,
           responsible_email = $2,
           updated_at = now()
       WHERE id = $3`,
      [body.responsiblePhone || null, body.responsibleEmail || null, body.sectorId],
    );

    return { ok: true };
  });

  // -------------------------------------------------------------------------
  // GET /api/portal/participante — visão do Usuário Padrão / Participante
  // -------------------------------------------------------------------------
  app.get('/api/portal/participante', async (req) => {
    const viewer = await requireViewer(db, req.cookies[SESSION_COOKIE]);
    const [eventsRes, regsRes] = await Promise.all([
      db.query(
        `SELECT e.id, e.title, e.starts_at, e.ends_at, e.location, e.event_format,
                CASE WHEN es.published IS NOT NULL THEN es.slug ELSE NULL END AS public_slug, e.description AS summary
         FROM events e
         LEFT JOIN event_showcases es ON es.event_id = e.id
         WHERE e.status IN ('published', 'open') AND e.audience = 'all'
         ORDER BY e.starts_at ASC
         LIMIT 30`,
      ),
      db.query(
        `SELECT r.id, r.event_id, e.title AS event_title, e.starts_at, e.event_format,
                CASE WHEN es.published IS NOT NULL THEN es.slug ELSE NULL END AS public_slug,
                r.status, r.ticket_credential AS receipt_token, r.created_at AS registered_at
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
