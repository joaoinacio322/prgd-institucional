import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { isGrgd, type AccessContext } from '../auth/access.js';
import { LDAP_ISSUER } from '../auth/ldap.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import {
  effectiveAttendedAtSql,
  effectiveAttendedBoolSql,
  manualCheckinJoinSql,
} from './attendance-rules.js';
import { current, mutate } from './catalogs.js';
import { eventEndSql } from './event-visibility.js';

const uuidSchema = z.string().uuid();

const updateParticipantProfileSchema = z
  .object({
    fullName: z.string().trim().min(3, 'Informe o nome completo.').max(150),
    workEmail: z.string().trim().email('Informe um e-mail institucional válido.').max(200),
    phone: z.string().trim().max(30).default(''),
    organizationId: uuidSchema,
    jobTitle: z.string().trim().max(120).default(''),
  })
  .strict();

function roundPct(num: number, den: number) {
  if (!den || den <= 0) return 0;
  return Math.round((num * 1000) / den) / 10;
}

type AuthInfo = {
  authMode: 'LDAP' | 'Conta Padrão' | 'Institucional' | 'Cadastro local';
  authModeLabel: string;
  ldapUid: string | null;
  isLdapOrInstitutional: boolean;
};

function classifyAuth(identities: Array<{ issuer: string; subject: string }>): AuthInfo {
  const ldap = identities.find((i) => i.issuer === LDAP_ISSUER);
  if (ldap) {
    return {
      authMode: 'LDAP',
      authModeLabel: 'Autenticação via LDAP',
      ldapUid: ldap.subject,
      isLdapOrInstitutional: true,
    };
  }
  const oidc = identities.find(
    (i) =>
      i.issuer !== 'urn:prgd:password' &&
      i.issuer !== 'urn:prgd:development' &&
      i.issuer !== 'https://accounts.google.com',
  );
  if (oidc) {
    return {
      authMode: 'LDAP',
      authModeLabel: 'Autenticação via LDAP',
      ldapUid: oidc.subject,
      isLdapOrInstitutional: true,
    };
  }
  const pwd = identities.find((i) => i.issuer === 'urn:prgd:password');
  if (pwd) {
    return {
      authMode: 'Conta Padrão',
      authModeLabel: 'Conta Padrão',
      ldapUid: null,
      isLdapOrInstitutional: false,
    };
  }
  const dev = identities.find((i) => i.issuer === 'urn:prgd:development');
  if (dev) {
    return {
      authMode: 'Institucional',
      authModeLabel: 'Acesso institucional',
      ldapUid: dev.subject,
      isLdapOrInstitutional: false,
    };
  }
  return {
    authMode: 'Cadastro local',
    authModeLabel: 'Cadastro no PRGD',
    ldapUid: null,
    isLdapOrInstitutional: false,
  };
}

function canAccessScope(
  ctx: AccessContext,
  orgIds: Array<string | null | undefined>,
  sectorIds: Array<string | null | undefined>,
): boolean {
  if (isGrgd(ctx)) return true;
  if (!ctx.organizationId) return false;
  const orgMatch = orgIds.some((id) => id === ctx.organizationId);
  if (!orgMatch) return false;
  if (ctx.sectorId) {
    return sectorIds.some((id) => id === ctx.sectorId);
  }
  return true;
}

async function loadPersonProfile(db: Pool | PoolClient, personId: string, ctx: AccessContext) {
  const {
    rows: [person],
  } = await db.query<{
    id: string;
    full_name: string;
    active: boolean;
    created_at: Date;
    prof_full_name: string | null;
    prof_email: string | null;
    prof_phone: string | null;
    prof_job_title: string | null;
    prof_reg_number: string | null;
    prof_org_id: string | null;
    prof_org_name: string | null;
    prof_org_code: string | null;
    prof_sector_id: string | null;
    prof_sector_name: string | null;
    prof_updated_at: Date | null;
    part_id: string | null;
    part_email: string | null;
    part_phone: string | null;
    part_job_title: string | null;
    part_reg_number: string | null;
    part_org_id: string | null;
    part_org_name: string | null;
    part_org_code: string | null;
    part_sector_id: string | null;
    part_sector_name: string | null;
    part_verified: boolean | null;
    part_created_at: Date | null;
    login_email: string | null;
  }>(
    `SELECT p.id, p.full_name, p.active, p.created_at,
            pp.full_name AS prof_full_name,
            pp.work_email AS prof_email,
            pp.phone AS prof_phone,
            pp.job_title AS prof_job_title,
            pp.registration_number AS prof_reg_number,
            pp.organization_id AS prof_org_id,
            po.name AS prof_org_name,
            po.code AS prof_org_code,
            pp.sector_id AS prof_sector_id,
            ps.name AS prof_sector_name,
            pp.updated_at AS prof_updated_at,
            lp.id AS part_id,
            lp.work_email AS part_email,
            lp.phone AS part_phone,
            lp.job_title AS part_job_title,
            lp.registration_number AS part_reg_number,
            lp.organization_id AS part_org_id,
            lo.name AS part_org_name,
            lo.code AS part_org_code,
            lp.sector_id AS part_sector_id,
            ls.name AS part_sector_name,
            lp.affiliation_verified AS part_verified,
            lp.created_at AS part_created_at,
            COALESCE(
              (SELECT w.email FROM password_accounts w JOIN identities iw ON iw.id=w.identity_id AND iw.active WHERE w.person_id=p.id ORDER BY w.email LIMIT 1),
              (SELECT ii.institutional_email FROM identities ii WHERE ii.person_id=p.id AND ii.active AND ii.institutional_email IS NOT NULL ORDER BY ii.institutional_email LIMIT 1)
            ) AS login_email
     FROM people p
     LEFT JOIN professional_profiles pp ON pp.person_id = p.id
     LEFT JOIN organizations po ON po.id = pp.organization_id
     LEFT JOIN sectors ps ON ps.id = pp.sector_id
     LEFT JOIN LATERAL (
       SELECT pt.*
       FROM participants pt
       WHERE pt.person_id = p.id AND pt.active
       ORDER BY pt.created_at DESC
       LIMIT 1
     ) lp ON true
     LEFT JOIN organizations lo ON lo.id = lp.organization_id
     LEFT JOIN sectors ls ON ls.id = lp.sector_id
     WHERE p.id = $1
       AND p.active
       AND NOT EXISTS (
         SELECT 1 FROM access_accounts aa
         WHERE aa.person_id = p.id AND aa.consolidated_into IS NOT NULL
       )`,
    [personId],
  );
  ensure(person, 404, 'Participante não encontrado.');

  const { rows: allPartScope } = await db.query<{
    organization_id: string;
    sector_id: string;
  }>(`SELECT organization_id, sector_id FROM participants WHERE person_id = $1 AND active`, [
    personId,
  ]);

  const scopeOrgIds = [
    person.prof_org_id,
    person.part_org_id,
    ...allPartScope.map((r) => r.organization_id),
  ];
  const scopeSectorIds = [
    person.prof_sector_id,
    person.part_sector_id,
    ...allPartScope.map((r) => r.sector_id),
  ];
  ensure(
    canAccessScope(ctx, scopeOrgIds, scopeSectorIds),
    403,
    'Você não tem permissão para acessar este perfil.',
  );

  const { rows: identityRows } = await db.query<{ issuer: string; subject: string }>(
    `SELECT issuer, subject FROM identities WHERE person_id = $1 AND active ORDER BY issuer`,
    [personId],
  );
  const authInfo = classifyAuth(identityRows);

  const admin = isGrgd(ctx);
  const { rows: historyRows } = await db.query<{
    registration_id: string;
    event_id: string;
    event_title: string;
    event_format: string | null;
    location: string;
    starts_at: Date;
    ends_at: Date;
    event_status: string;
    registration_status: string;
    registered_at: Date;
    attended: boolean;
    attended_at: Date | null;
    attendance_finalized_at: Date | null;
    attendance_closes_at: Date | null;
  }>(
    `SELECT r.id AS registration_id,
            e.id AS event_id,
            e.title AS event_title,
            e.event_format,
            e.location,
            e.starts_at,
            ${eventEndSql} AS ends_at,
            e.status AS event_status,
            r.status AS registration_status,
            r.created_at AS registered_at,
            ${effectiveAttendedBoolSql} AS attended,
            ${effectiveAttendedAtSql} AS attended_at,
            ats.finalized_at AS attendance_finalized_at,
            ats.closes_at AS attendance_closes_at
     FROM registrations r
     JOIN participants pt ON pt.id = r.participant_id
     JOIN events e ON e.id = r.event_id
     LEFT JOIN event_attendances a ON a.registration_id = r.id
     ${manualCheckinJoinSql}
     LEFT JOIN event_attendance_settings ats ON ats.event_id = e.id
     WHERE pt.person_id = $1
       AND ($2::boolean OR (r.organization_id = $3 AND ($4::uuid IS NULL OR r.sector_id = $4)))
     ORDER BY e.starts_at DESC, r.created_at DESC`,
    [personId, admin, ctx.organizationId, ctx.sectorId],
  );

  const nowMs = Date.now();
  const history = historyRows.map((row) => {
    const ended =
      row.event_status === 'closed' ||
      row.event_status === 'cancelled' ||
      Boolean(row.attendance_finalized_at) ||
      (row.attendance_closes_at && new Date(row.attendance_closes_at).getTime() <= nowMs) ||
      new Date(row.ends_at).getTime() <= nowMs;

    let situation: 'Presente' | 'Inscrito' | 'Ausente' | 'Cancelada';
    let certificateStatus: 'Emitido' | 'Aguardando' | 'Não emitido';
    if (row.registration_status === 'cancelled') {
      situation = 'Cancelada';
      certificateStatus = 'Não emitido';
    } else if (row.attended) {
      situation = 'Presente';
      certificateStatus = 'Emitido';
    } else if (ended) {
      situation = 'Ausente';
      certificateStatus = 'Não emitido';
    } else {
      situation = 'Inscrito';
      certificateStatus = 'Aguardando';
    }

    return {
      registrationId: row.registration_id,
      eventId: row.event_id,
      eventTitle: row.event_title,
      eventFormat: row.event_format || 'presencial',
      location: row.location,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      eventStatus: row.event_status,
      registrationStatus: row.registration_status,
      registeredAt: row.registered_at,
      attended: row.attended,
      attendedAt: row.attended_at,
      situation,
      certificateStatus,
      canViewReport: row.event_status !== 'draft' && row.event_status !== 'cancelled',
    };
  });

  const confirmedHistory = history.filter((h) => h.registrationStatus === 'confirmed');
  const registrationsCount = confirmedHistory.length;
  const attendancesCount = confirmedHistory.filter((h) => h.attended).length;
  const certificatesCount = confirmedHistory.filter((h) => h.certificateStatus === 'Emitido').length;

  const confirmedDates = confirmedHistory
    .map((h) => new Date(h.registeredAt).getTime())
    .filter((t) => Number.isFinite(t));
  const firstRegistrationAt =
    confirmedDates.length > 0 ? new Date(Math.min(...confirmedDates)).toISOString() : null;
  const latestRegAt =
    confirmedDates.length > 0 ? new Date(Math.max(...confirmedDates)).toISOString() : null;
  const lastConfirmedAt =
    latestRegAt ??
    (person.prof_updated_at ? new Date(person.prof_updated_at).toISOString() : null) ??
    (person.part_created_at ? new Date(person.part_created_at).toISOString() : null);

  const { rows: orgOptions } = await db.query<{ id: string; code: string; name: string }>(
    `SELECT id, code, name
     FROM organizations
     WHERE active AND ($1::boolean OR id = $2)
     ORDER BY code, name`,
    [admin, ctx.organizationId],
  );

  const organizationId = person.prof_org_id ?? person.part_org_id ?? null;
  const organizationName = person.prof_org_name ?? person.part_org_name ?? '';
  const organizationCode = person.prof_org_code ?? person.part_org_code ?? '';
  const sectorId = person.prof_sector_id ?? person.part_sector_id ?? null;
  const sectorName = person.prof_sector_name ?? person.part_sector_name ?? '';
  const email = (person.prof_email || person.part_email || person.login_email || '').trim();
  const phone = (person.prof_phone || person.part_phone || '').trim();
  const jobTitle = (person.prof_job_title || person.part_job_title || '').trim();
  const registrationNumber = (person.prof_reg_number || person.part_reg_number || '').trim();

  return {
    person: {
      personId: person.id,
      fullName: (person.full_name || person.prof_full_name || '').trim(),
      email,
      phone,
      organizationId,
      organizationCode,
      organizationName,
      sectorId,
      sectorName,
      jobTitle,
      registrationNumber,
      authMode: authInfo.authMode,
      authModeLabel: authInfo.authModeLabel,
      ldapUid: authInfo.ldapUid,
      confirmed: Boolean(person.prof_updated_at || person.part_verified),
      lastConfirmedAt,
      firstRegistrationAt,
    },
    summary: {
      registrationsCount,
      attendancesCount,
      attendanceRate: roundPct(attendancesCount, registrationsCount),
      certificatesCount,
      certificatesRate: roundPct(certificatesCount, attendancesCount),
    },
    canEdit: admin || (ctx.role === 'manager' && Boolean(ctx.organizationId)),
    organizations: orgOptions,
    history,
  };
}

export async function participantsProfilesRoutes(app: FastifyInstance, db: Pool) {
  app.get<{
    Querystring: { q?: string; organizationId?: string; eventId?: string };
  }>('/api/participantes-perfis', async (req, reply) => {
    const ctx = await current(db, req);
    const admin = isGrgd(ctx);
    const q = z.string().trim().max(150).default('').parse(req.query?.q ?? '');
    const filterOrgId = req.query?.organizationId
      ? uuidSchema.parse(req.query.organizationId)
      : null;
    const filterEventId = req.query?.eventId ? uuidSchema.parse(req.query.eventId) : null;

    const { rows } = await db.query<{
      person_id: string;
      full_name: string;
      email: string | null;
      phone: string | null;
      job_title: string | null;
      organization_id: string | null;
      organization_code: string | null;
      organization_name: string | null;
      sector_id: string | null;
      sector_name: string | null;
      confirmed: boolean;
      registrations_count: number;
      attendances_count: number;
      event_ids: string[] | null;
    }>(
      `WITH base_people AS (
         SELECT p.id AS person_id,
                p.full_name,
                COALESCE(NULLIF(pp.work_email, ''), NULLIF(lp.work_email, ''), login_mail.email, '') AS email,
                COALESCE(NULLIF(pp.phone, ''), NULLIF(lp.phone, ''), '') AS phone,
                COALESCE(NULLIF(pp.job_title, ''), NULLIF(lp.job_title, ''), '') AS job_title,
                COALESCE(pp.organization_id, lp.organization_id) AS organization_id,
                COALESCE(po.code, lo.code, '') AS organization_code,
                COALESCE(po.name, lo.name, '') AS organization_name,
                COALESCE(pp.sector_id, lp.sector_id) AS sector_id,
                COALESCE(ps.name, ls.name, '') AS sector_name,
                (pp.person_id IS NOT NULL OR COALESCE(lp.affiliation_verified, false)) AS confirmed
         FROM people p
         LEFT JOIN professional_profiles pp ON pp.person_id = p.id
         LEFT JOIN organizations po ON po.id = pp.organization_id
         LEFT JOIN sectors ps ON ps.id = pp.sector_id
         LEFT JOIN LATERAL (
           SELECT pt.*
           FROM participants pt
           WHERE pt.person_id = p.id AND pt.active
           ORDER BY pt.created_at DESC
           LIMIT 1
         ) lp ON true
         LEFT JOIN organizations lo ON lo.id = lp.organization_id
         LEFT JOIN sectors ls ON ls.id = lp.sector_id
         LEFT JOIN LATERAL (
           SELECT COALESCE(
             (SELECT w.email FROM password_accounts w JOIN identities iw ON iw.id=w.identity_id AND iw.active WHERE w.person_id=p.id ORDER BY w.email LIMIT 1),
             (SELECT ii.institutional_email FROM identities ii WHERE ii.person_id=p.id AND ii.active AND ii.institutional_email IS NOT NULL ORDER BY ii.institutional_email LIMIT 1)
           ) AS email
         ) login_mail ON true
         WHERE p.active
           AND NOT EXISTS (
             SELECT 1 FROM access_accounts aa
             WHERE aa.person_id = p.id AND aa.consolidated_into IS NOT NULL
           )
           AND (
             pp.person_id IS NOT NULL
             OR lp.id IS NOT NULL
             OR EXISTS (
               SELECT 1 FROM registrations rx
               JOIN participants ptx ON ptx.id = rx.participant_id
               WHERE ptx.person_id = p.id
             )
           )
           AND (
             $1::boolean
             OR pp.organization_id = $2
             OR EXISTS (
               SELECT 1 FROM participants psc
               WHERE psc.person_id = p.id AND psc.active
                 AND psc.organization_id = $2
                 AND ($3::uuid IS NULL OR psc.sector_id = $3)
             )
           )
       ),
       reg_stats AS (
         SELECT pt.person_id,
                count(r.id) FILTER (WHERE r.status = 'confirmed')::int AS registrations_count,
                count(r.id) FILTER (WHERE r.status = 'confirmed' AND ${effectiveAttendedBoolSql})::int AS attendances_count,
                array_agg(DISTINCT r.event_id) FILTER (WHERE r.status = 'confirmed') AS event_ids
         FROM registrations r
         JOIN participants pt ON pt.id = r.participant_id
         LEFT JOIN event_attendances a ON a.registration_id = r.id
         ${manualCheckinJoinSql}
         WHERE $1::boolean OR (r.organization_id = $2 AND ($3::uuid IS NULL OR r.sector_id = $3))
         GROUP BY pt.person_id
       )
       SELECT b.person_id, b.full_name, b.email, b.phone, b.job_title,
              b.organization_id, b.organization_code, b.organization_name,
              b.sector_id, b.sector_name, b.confirmed,
              COALESCE(rs.registrations_count, 0)::int AS registrations_count,
              COALESCE(rs.attendances_count, 0)::int AS attendances_count,
              rs.event_ids
       FROM base_people b
       LEFT JOIN reg_stats rs ON rs.person_id = b.person_id
       ORDER BY lower(b.full_name) ASC, b.person_id ASC`,
      [admin, ctx.organizationId, ctx.sectorId],
    );

    const personIds = rows.map((r) => r.person_id);
    const identitiesByPerson = new Map<string, Array<{ issuer: string; subject: string }>>();
    if (personIds.length > 0) {
      const { rows: idRows } = await db.query<{
        person_id: string;
        issuer: string;
        subject: string;
      }>(
        `SELECT person_id, issuer, subject
         FROM identities
         WHERE active AND person_id = ANY($1::uuid[])`,
        [personIds],
      );
      for (const idRow of idRows) {
        const list = identitiesByPerson.get(idRow.person_id) ?? [];
        list.push({ issuer: idRow.issuer, subject: idRow.subject });
        identitiesByPerson.set(idRow.person_id, list);
      }
    }

    const allMapped = rows.map((row) => {
      const auth = classifyAuth(identitiesByPerson.get(row.person_id) ?? []);
      return {
        personId: row.person_id,
        fullName: row.full_name,
        email: row.email || '',
        phone: row.phone || '',
        jobTitle: row.job_title || '',
        organizationId: row.organization_id,
        organizationCode: row.organization_code || '',
        organizationName: row.organization_name || '',
        sectorName: row.sector_name || '',
        confirmed: row.confirmed,
        authMode: auth.authMode,
        isLdapOrInstitutional: auth.isLdapOrInstitutional,
        ldapUid: auth.ldapUid,
        registrationsCount: row.registrations_count,
        attendancesCount: row.attendances_count,
        eventIds: row.event_ids ?? [],
      };
    });

    const totalMapped = allMapped.length;
    const ldapAuthenticated = allMapped.filter((p) => p.isLdapOrInstitutional).length;
    const recurrentParticipants = allMapped.filter((p) => p.registrationsCount >= 2).length;
    const distinctOrgIds = new Set(
      allMapped.map((p) => p.organizationId).filter((id): id is string => Boolean(id)),
    );

    const qLower = q.toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    const filtered = allMapped.filter((p) => {
      if (filterOrgId && p.organizationId !== filterOrgId) return false;
      if (filterEventId && !p.eventIds.includes(filterEventId)) return false;
      if (qLower) {
        const haystack = [
          p.fullName,
          p.email,
          p.phone,
          p.organizationCode,
          p.organizationName,
          p.jobTitle,
          p.sectorName,
          p.ldapUid ?? '',
        ]
          .join(' ')
          .toLowerCase();
        const phoneDigits = p.phone.replace(/\D/g, '');
        const matchText = haystack.includes(qLower);
        const matchDigits = qDigits.length >= 3 && phoneDigits.includes(qDigits);
        if (!matchText && !matchDigits) return false;
      }
      return true;
    });

    const { rows: orgFilterRows } = await db.query<{ id: string; code: string; name: string }>(
      `SELECT id, code, name
       FROM organizations
       WHERE active AND ($1::boolean OR id = $2)
       ORDER BY code, name`,
      [admin, ctx.organizationId],
    );

    const { rows: eventFilterRows } = await db.query<{
      id: string;
      title: string;
      status: string;
      audience: string;
      public_published: boolean;
    }>(
      `SELECT e.id, e.title, e.status, e.audience,
              (sc.published IS NOT NULL) AS public_published
       FROM events e
       LEFT JOIN event_showcases sc ON sc.event_id = e.id
       WHERE e.status NOT IN ('draft', 'cancelled')
         AND ($1::boolean OR EXISTS (
           SELECT 1 FROM registrations r
           WHERE r.event_id = e.id AND r.organization_id = $2 AND ($3::uuid IS NULL OR r.sector_id = $3)
         ))
       ORDER BY e.starts_at DESC, e.title ASC`,
      [admin, ctx.organizationId, ctx.sectorId],
    );

    const latestPublic =
      eventFilterRows.find(
        (ev) => ev.status === 'open' && ev.audience === 'all' && ev.public_published,
      ) ??
      eventFilterRows.find((ev) => ev.status === 'open') ??
      null;

    reply.header('Cache-Control', 'private, no-store');
    return {
      totals: {
        totalMapped,
        ldapAuthenticated,
        ldapConfirmedRate: roundPct(ldapAuthenticated, totalMapped),
        recurrentParticipants,
        organizationsRepresented: distinctOrgIds.size,
      },
      latestPublicEvent: latestPublic ? { id: latestPublic.id, title: latestPublic.title } : null,
      filters: {
        organizations: orgFilterRows,
        events: eventFilterRows.map((e) => ({ id: e.id, title: e.title })),
      },
      totalFiltered: filtered.length,
      participants: filtered.map(({ isLdapOrInstitutional: _unused, ...item }) => item),
    };
  });

  app.get<{ Params: { personId: string } }>('/api/participantes-perfis/:personId', async (req, reply) => {
    const ctx = await current(db, req);
    const personId = uuidSchema.parse(req.params.personId);
    const payload = await loadPersonProfile(db, personId, ctx);
    reply.header('Cache-Control', 'private, no-store');
    return payload;
  });

  app.put<{ Params: { personId: string } }>('/api/participantes-perfis/:personId', async (req, reply) => {
    const personId = uuidSchema.parse(req.params.personId);
    const body = updateParticipantProfileSchema.parse(req.body);
    const normalizedEmail = body.workEmail.toLowerCase();

    const refreshed = await mutate(db, req, async (client, ctx) => {
      const admin = isGrgd(ctx);
      if (!admin) {
        ensure(
          ctx.role === 'manager' && ctx.organizationId === body.organizationId,
          403,
          'Apenas a equipe GRGD/Administração ou o gestor do próprio órgão pode atualizar estes dados.',
        );
      }

      // Verifica existência e escopo atual antes da edição
      const currentProfile = await loadPersonProfile(client, personId, ctx);
      ensure(currentProfile.canEdit, 403, 'Sem permissão para editar este participante.');

      const {
        rows: [targetOrg],
      } = await client.query<{ id: string }>(
        `SELECT id FROM organizations WHERE id = $1 AND active FOR SHARE`,
        [body.organizationId],
      );
      ensure(targetOrg, 400, 'Órgão selecionado é inexistente ou está inativo.');

      // Escolhe setor válido dentro do órgão de destino
      let targetSectorId: string | null = null;
      if (
        currentProfile.person.organizationId === body.organizationId &&
        currentProfile.person.sectorId
      ) {
        const {
          rows: [existingSector],
        } = await client.query<{ id: string }>(
          `SELECT id FROM sectors WHERE id = $1 AND organization_id = $2 AND active`,
          [currentProfile.person.sectorId, body.organizationId],
        );
        if (existingSector) targetSectorId = existingSector.id;
      }
      if (!targetSectorId) {
        const {
          rows: [fallbackSector],
        } = await client.query<{ id: string }>(
          `SELECT id FROM sectors WHERE organization_id = $1 AND active ORDER BY name ASC LIMIT 1`,
          [body.organizationId],
        );
        ensure(
          fallbackSector,
          400,
          'O órgão selecionado não possui nenhum setor ativo cadastrado.',
        );
        targetSectorId = fallbackSector.id;
      }

      // Verifica conflito de e-mail ativo no órgão alvo para outra pessoa
      const {
        rows: [emailConflict],
      } = await client.query<{ id: string }>(
        `SELECT id FROM participants
         WHERE organization_id = $1 AND lower(work_email) = $2 AND active AND person_id <> $3
         LIMIT 1`,
        [body.organizationId, normalizedEmail, personId],
      );
      ensure(
        !emailConflict,
        409,
        'Já existe outro participante ativo neste órgão utilizando este e-mail institucional.',
      );

      // 1. Atualiza nome oficial em people
      await client.query(`UPDATE people SET full_name = $2 WHERE id = $1`, [
        personId,
        body.fullName,
      ]);

      // 2. Faz upsert do perfil armazenado em professional_profiles
      await client.query(
        `INSERT INTO professional_profiles (
           person_id, full_name, phone, work_email, registration_number,
           organization_id, sector_id, job_title, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
         ON CONFLICT (person_id) DO UPDATE
           SET full_name = EXCLUDED.full_name,
               phone = EXCLUDED.phone,
               work_email = EXCLUDED.work_email,
               organization_id = EXCLUDED.organization_id,
               sector_id = EXCLUDED.sector_id,
               job_title = EXCLUDED.job_title,
               updated_at = now()`,
        [
          personId,
          body.fullName,
          body.phone,
          normalizedEmail,
          currentProfile.person.registrationNumber || '',
          body.organizationId,
          targetSectorId,
          body.jobTitle,
        ],
      );

      // 3. Sincroniza registro ativo em participants no órgão selecionado (ou cria se não existir)
      const {
        rows: [existingPart],
      } = await client.query<{ id: string }>(
        `SELECT id FROM participants
         WHERE person_id = $1 AND organization_id = $2 AND active
         ORDER BY created_at DESC LIMIT 1`,
        [personId, body.organizationId],
      );

      if (existingPart) {
        await client.query(
          `UPDATE participants
           SET work_email = $2, phone = $3, job_title = $4, sector_id = $5
           WHERE id = $1`,
          [existingPart.id, normalizedEmail, body.phone, body.jobTitle, targetSectorId],
        );
      } else {
        await client.query(
          `INSERT INTO participants (
             id, person_id, organization_id, sector_id, work_email,
             phone, registration_number, job_title, affiliation_verified, active
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, true)`,
          [
            randomUUID(),
            personId,
            body.organizationId,
            targetSectorId,
            normalizedEmail,
            body.phone,
            currentProfile.person.registrationNumber || '',
            body.jobTitle,
          ],
        );
      }

      await audit(client, ctx, 'participant_profile.updated', 'people', personId, {
        fullName: body.fullName,
        workEmail: normalizedEmail,
        organizationId: body.organizationId,
        jobTitle: body.jobTitle,
      });

      return loadPersonProfile(client, personId, ctx);
    });

    reply.header('Cache-Control', 'private, no-store');
    return refreshed;
  });
}
