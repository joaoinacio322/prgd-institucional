import { agendaFields, agendaWhere, agendaOrder } from './event-agenda.js';
import { eventForAccess } from './event-presentation.js';
import { eventEndSql, eventUpcomingSql, historicalRows } from './event-visibility.js';
import { eventLifecycle } from './event-lifecycle.js';
import { randomUUID } from 'node:crypto';
import {
  assertAttendanceCancellation,
  effectiveAttendedAtSql,
  effectiveAttendedBoolSql,
  manualCheckinJoinSql,
} from './attendance-rules.js';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { isGrgd, assertScope, type AccessContext } from '../auth/access.js';
import { ensure } from '../shared/errors.js';
import { audit } from '../shared/audit.js';
import { current, mutate, pagination, page } from './catalogs.js';
import { managerAudience, participantAudience, lockParticipantAccess } from './event-audience.js';
import { enqueueReceipt } from './event-receipts.js';
async function eligible(client: PoolClient, eventId: string, participantId: string) {
  return Boolean(
    (
      await client.query(
        `SELECT e.id FROM events e JOIN participants t ON t.id=$2 WHERE e.id=$1 AND ${participantAudience}`,
        [eventId, participantId],
      )
    ).rows[0],
  );
}
const registrationBody = z
  .object({ participantId: z.string().uuid(), requestKey: z.string().uuid() })
  .strict();
const registrationFilters = pagination.pick({ q: true }).extend({
  eventId: z.uuid().optional(),
  organizationId: z.uuid().optional(),
  status: z.enum(['confirmed', 'cancelled']).optional(),
  checkin: z.enum(['yes', 'no']).optional(),
});
const registrationScope = `($1::boolean OR(r.organization_id=$2 AND($3::uuid IS NULL OR r.sector_id=$3)))
  AND ($4::uuid IS NULL OR r.event_id=$4) AND ($5::text IS NULL OR r.status=$5)
  AND (p.full_name ILIKE $6 OR t.work_email ILIKE $6 OR o.name ILIKE $6 OR o.code ILIKE $6 OR ($4::uuid IS NULL AND e.title ILIKE $6))
  AND ($7::uuid IS NULL OR r.organization_id=$7) AND ${historicalRows('$1', '$8')}`;
const registrationCheckinFilter = `($9::text IS NULL
  OR ($9='yes' AND r.status='confirmed' AND ${effectiveAttendedBoolSql})
  OR ($9='no' AND r.status='confirmed' AND NOT ${effectiveAttendedBoolSql}))`;
function registrationFilterValues(ctx: AccessContext, filters: z.infer<typeof registrationFilters>) {
  return [
    isGrgd(ctx), ctx.organizationId, ctx.sectorId, filters.eventId ?? null, filters.status ?? null,
    '%' + filters.q.trim() + '%', filters.organizationId ?? null, ctx.personId,
  ];
}
export function csvCell(value: unknown) {
  const raw = String(value ?? '');
  const safe = /^[\s]*[=+\-@]/.test(raw) || /^[\t\r]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export async function eventRoutes(app: FastifyInstance, db: Pool, receiptEmailEnabled: boolean) {
  app.get('/api/eventos', async (req) => {
    const ctx = await current(db, req),
      p = pagination
        .extend({
          ...agendaFields,
          publication: z.enum(['all', 'published', 'unpublished']).default('all'),
        })
        .parse(req.query);
    const rows = (
      await db.query(
        `SELECT e.* FROM (SELECT e.*,${eventEndSql} AS effective_ends_at,ARRAY(SELECT profile FROM event_profiles ep WHERE ep.event_id=e.id ORDER BY profile) AS eligible_profiles,p.full_name AS responsible_name,ARRAY(SELECT o.code FROM event_organizations a JOIN organizations o ON o.id=a.organization_id WHERE a.event_id=e.id ORDER BY o.code) AS audience_organizations,ARRAY(SELECT s.name FROM event_sectors a JOIN sectors s ON s.id=a.sector_id WHERE a.event_id=e.id ORDER BY s.name) AS audience_sectors,ARRAY(SELECT j.job_title FROM event_job_titles j WHERE j.event_id=e.id ORDER BY j.job_title) AS audience_job_titles,(SELECT count(*)::integer FROM registrations r WHERE r.event_id=e.id AND r.status='confirmed') AS occupied,
 (CASE WHEN $6::uuid IS NULL
   THEN (SELECT q.capacity FROM event_organization_quotas q WHERE q.event_id=e.id AND q.organization_id=$2)
   WHEN EXISTS(SELECT 1 FROM event_organization_releases rel WHERE rel.event_id=e.id AND rel.organization_id=$2 AND rel.mode='shared') THEN NULL
   ELSE (SELECT v.capacity FROM event_sector_reservations v WHERE v.event_id=e.id AND v.sector_id=$6)
 END) AS quota_capacity,
 (CASE WHEN $6::uuid IS NULL
   THEN (SELECT count(*)::integer FROM registrations r WHERE r.event_id=e.id AND r.organization_id=$2 AND r.status='confirmed')
   WHEN EXISTS(SELECT 1 FROM event_organization_releases rel WHERE rel.event_id=e.id AND rel.organization_id=$2 AND rel.mode='shared') THEN NULL
   ELSE (SELECT count(*)::integer FROM registrations r WHERE r.event_id=e.id AND r.registration_quota_sector_id=$6 AND r.status='confirmed')
 END) AS quota_occupied,
 (CASE WHEN $6::uuid IS NULL THEN
   greatest(0,coalesce((SELECT q.capacity FROM event_organization_quotas q WHERE q.event_id=e.id AND q.organization_id=$2),0)
   -coalesce((SELECT sum(v.capacity) FROM event_sector_reservations v WHERE v.event_id=e.id AND v.organization_id=$2),0)
   -(SELECT count(*) FROM registrations r WHERE r.event_id=e.id AND r.organization_id=$2 AND r.status='confirmed' AND r.registration_quota_sector_id IS NULL))
 ELSE NULL END)::int AS direct_available,
 (SELECT rel.mode FROM event_organization_releases rel
   WHERE rel.event_id=e.id AND rel.organization_id=$2) AS release_mode,
 ((e.capacity IS NOT NULL AND (SELECT count(*) FROM registrations r WHERE r.event_id=e.id AND r.status='confirmed')>=e.capacity)
  OR (e.organization_quota_enabled AND
    ((SELECT count(*) FROM registrations r WHERE r.event_id=e.id AND r.organization_id=$2 AND r.status='confirmed')
       >= (SELECT q.capacity FROM event_organization_quotas q WHERE q.event_id=e.id AND q.organization_id=$2)
    OR ($6::uuid IS NOT NULL AND EXISTS(SELECT 1 FROM event_organization_releases rel
      JOIN event_sector_reservations v ON v.event_id=rel.event_id AND v.organization_id=rel.organization_id AND v.sector_id=$6
      WHERE rel.event_id=e.id AND rel.organization_id=$2 AND rel.mode='sector'
        AND (SELECT count(*) FROM registrations r WHERE r.event_id=e.id AND r.registration_quota_sector_id=$6 AND r.status='confirmed')>=v.capacity))))) AS full
 FROM events e JOIN people p ON p.id=e.responsible_id WHERE($1::boolean OR ${managerAudience('$2', '$6', '$7')})AND ($1::boolean OR ${eventUpcomingSql}) AND e.title ILIKE $3 AND($8='all' OR($8='published' AND e.status<>'draft') OR($8='unpublished' AND e.status='draft')) ) e WHERE ${agendaWhere(p)} ORDER BY ${agendaOrder(p)} LIMIT $4 OFFSET $5`,
        [
          isGrgd(ctx),
          ctx.organizationId,
          '%' + p.q + '%',
          p.limit + 1,
          p.offset,
          ctx.sectorId,
          ctx.role,
          p.publication,
        ],
      )
    ).rows;
    return page(
      rows.map((e) => ({
        ...eventForAccess(e, isGrgd(ctx)),
        lifecycle: eventLifecycle({ ...e, ends_at: e.effective_ends_at }),
      })),
      p.limit,
      p.offset,
    );
  });
  app.get('/api/eventos/:id/participantes-elegiveis', async (req) => {
    const eventId = z
        .string()
        .uuid()
        .parse((req.params as { id: string }).id),
      ctx = await current(db, req),
      p = pagination.parse(req.query);
    const rows = (
      await db.query(
        `SELECT t.id,t.person_id,p.full_name,t.work_email,t.job_title,t.affiliation_verified,
                t.organization_id,t.sector_id,o.name AS organization_name,s.name AS sector_name
         FROM participants t
         JOIN people p ON p.id=t.person_id
         JOIN organizations o ON o.id=t.organization_id
         JOIN sectors s ON s.id=t.sector_id
         WHERE t.active AND p.active AND o.active AND s.active
           AND ($1::boolean OR (t.organization_id=$2 AND ($3::uuid IS NULL OR t.sector_id=$3)))
           AND (p.full_name ILIKE $4 OR t.work_email ILIKE $4)
           AND EXISTS (
             SELECT 1 FROM events e
             WHERE e.id=$7
               AND ($1::boolean OR ${managerAudience('$2', '$3', '$8')})
               AND ${participantAudience}
           )
         ORDER BY p.full_name,t.id LIMIT $5 OFFSET $6`,
        [
          isGrgd(ctx),
          ctx.organizationId,
          ctx.sectorId,
          '%' + p.q.trim() + '%',
          p.limit + 1,
          p.offset,
          eventId,
          ctx.role,
        ],
      )
    ).rows;
    return page(rows, p.limit, p.offset);
  });
  app.post('/api/eventos/:id/inscricoes', async (req) => {
    const eventId = z
        .string()
        .uuid()
        .parse((req.params as { id: string }).id),
      body = registrationBody.parse(req.body);
    return mutate(db, req, async (client, ctx) => {
      // Todas as operações de vaga bloqueiam primeiro o evento. Isso serializa a disputa pela última vaga.
      const event = (await client.query('SELECT * FROM events WHERE id=$1 FOR UPDATE', [eventId]))
        .rows[0];
      ensure(event, 404, 'Evento não encontrado.');
      ensure(isGrgd(ctx) || event.status !== 'draft', 403, 'Evento fora do público autorizado.');
      ensure(
        !event.organization_quota_enabled || ctx.role === 'manager',
        403,
        'Eventos com vagas por órgão recebem inscrições somente de gestores de TIC ou setor.',
        'MANAGER_REGISTRATION_REQUIRED',
      );
      const participant = (
        await client.query(
          `SELECT t.* FROM participants t JOIN people p ON p.id=t.person_id JOIN sectors s ON s.id=t.sector_id JOIN organizations o ON o.id=t.organization_id WHERE t.id=$1 AND t.active AND p.active AND s.active AND o.active FOR SHARE OF t,p,s,o`,
          [body.participantId],
        )
      ).rows[0];
      ensure(participant, 404, 'Colaborador não encontrado ou inativo.');
      assertScope(ctx, participant.organization_id, participant.sector_id);
      ensure(
        isGrgd(ctx) ||
          (
            await client.query(
              `SELECT e.id FROM events e WHERE e.id=$1 AND ${managerAudience('$2', '$3', '$4')}`,
              [eventId, ctx.organizationId, ctx.sectorId, ctx.role],
            )
          ).rows[0],
        403,
        'Evento fora do público autorizado.',
      );
      await lockParticipantAccess(client, participant.person_id);
      ensure(
        await eligible(client, eventId, body.participantId),
        403,
        'O colaborador não pertence ao público deste evento.',
      );
      const replay = (
        await client.query(
          'SELECT id,event_id,participant_id,status FROM registrations WHERE created_by=$1 AND request_key=$2',
          [ctx.personId, body.requestKey],
        )
      ).rows[0];
      if (replay) {
        ensure(
          replay.event_id === eventId && replay.participant_id === body.participantId,
          409,
          'Esta chave de requisição já foi usada para outra inscrição.',
        );
        return { id: replay.id, status: replay.status, replayed: true };
      }
      const now = new Date();
      ensure(
        event.status === 'open' &&
          event.registration_opens_at <= now &&
          event.registration_closes_at > now &&
          event.starts_at > now,
        409,
        'O período de inscrições não está aberto.',
        'REGISTRATIONS_CLOSED',
      );
      const existing = (
        await client.query(
          "SELECT r.id FROM registrations r JOIN participants t ON t.id=r.participant_id WHERE r.event_id=$1 AND t.person_id=$2 AND r.status='confirmed'",
          [eventId, participant.person_id],
        )
      ).rows[0];
      ensure(
        !existing,
        409,
        'Este colaborador já tem inscrição confirmada.',
        'DUPLICATE_REGISTRATION',
      );
      const count = Number(
        (
          await client.query(
            "SELECT count(*) FROM registrations WHERE event_id=$1 AND status='confirmed'",
            [eventId],
          )
        ).rows[0].count,
      );
      ensure(event.capacity === null || count < event.capacity, 409, 'Todas as vagas foram preenchidas.', 'EVENT_FULL');
      if (event.organization_quota_enabled) {
        const quota = (
          await client.query(
            'SELECT capacity FROM event_organization_quotas WHERE event_id=$1 AND organization_id=$2',
            [eventId, participant.organization_id],
          )
        ).rows[0];
        ensure(
          quota,
          403,
          'Seu órgão não recebeu vagas neste evento.',
          'ORGANIZATION_NOT_ALLOCATED',
        );
        const occupied = Number(
          (
            await client.query(
              "SELECT count(*) FROM registrations WHERE event_id=$1 AND organization_id=$2 AND status='confirmed'",
              [eventId, participant.organization_id],
            )
          ).rows[0].count,
        );
        ensure(
          occupied < quota.capacity,
          409,
          'As vagas destinadas a este órgão foram preenchidas.',
          'ORGANIZATION_QUOTA_FULL',
        );
        const release = (await client.query(
          'SELECT mode FROM event_organization_releases WHERE event_id=$1 AND organization_id=$2',
          [eventId, ctx.organizationId],
        )).rows[0];
        ensure(release,403,'A distribuição deste órgão ainda não foi concluída.','DISTRIBUTION_PENDING');
        if (ctx.sectorId && release.mode === 'sector') {
          const reserved = (
            await client.query(
              'SELECT capacity FROM event_sector_reservations WHERE event_id=$1 AND sector_id=$2 AND organization_id=$3',
              [eventId, ctx.sectorId, ctx.organizationId],
            )
          ).rows[0];
          const sectorOccupied = Number((
            await client.query(
              "SELECT count(*) FROM registrations WHERE event_id=$1 AND registration_quota_sector_id=$2 AND status='confirmed'",
              [eventId, ctx.sectorId],
            )
          ).rows[0].count);
          ensure(reserved && sectorOccupied < reserved.capacity,409,
            'O setor não possui vagas reservadas disponíveis. Procure o gestor de TIC.',
            'SECTOR_RESERVATION_FULL');
        } else {
          const reserved = release.mode === 'shared' ? 0 : Number((
            await client.query(
              'SELECT coalesce(sum(capacity),0)::int AS total FROM event_sector_reservations WHERE event_id=$1 AND organization_id=$2',
              [eventId, ctx.organizationId],
            )
          ).rows[0].total);
          const direct = Number((
            await client.query(
              "SELECT count(*) FROM registrations WHERE event_id=$1 AND organization_id=$2 AND registration_quota_sector_id IS NULL AND status='confirmed'",
              [eventId, ctx.organizationId],
            )
          ).rows[0].count);
          ensure(direct < quota.capacity-reserved,409,
            'As vagas não reservadas do órgão foram preenchidas. Reorganize as reservas setoriais.',
            'ORGANIZATION_DIRECT_FULL');
        }
      }
      const reservationSectorId = event.organization_quota_enabled && ctx.sectorId &&
        (await client.query(
          'SELECT mode FROM event_organization_releases WHERE event_id=$1 AND organization_id=$2',
          [eventId, ctx.organizationId],
        )).rows[0]?.mode === 'sector' ? ctx.sectorId : null;
      const id = randomUUID();
      await client.query(
        'INSERT INTO registrations(id,event_id,participant_id,organization_id,sector_id,created_by,membership_id,request_key,registration_quota_sector_id)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [
          id,
          eventId,
          body.participantId,
          participant.organization_id,
          participant.sector_id,
          ctx.personId,
          ctx.membershipId,
          body.requestKey,
          reservationSectorId,
        ],
      );
      await audit(client, ctx, 'registration.confirmed', 'registration', id, {
        eventId,
        participantId: body.participantId,
        organizationId: participant.organization_id,
        reservationSectorId,
      });
      if (receiptEmailEnabled) await enqueueReceipt(client, id);
      return { id, status: 'confirmed', replayed: false };
    });
  });
  app.get('/api/inscricoes', async (req) => {
    const ctx = await current(db, req),
      p = registrationFilters
        .extend(pagination.pick({ limit: true, offset: true }).shape)
        .parse(req.query);
    const rows = (
      await db.query(
        `SELECT r.id,r.event_id,r.participant_id,r.organization_id,r.sector_id,r.status,r.created_at,r.cancelled_at,p.id AS person_id,p.full_name AS participant_name,t.work_email,o.name AS organization_name,o.code AS organization_code,s.name AS sector_name,e.title AS event_title,actor.full_name AS operator_name,${effectiveAttendedAtSql} AS attended_at,(a.registration_id IS NOT NULL) AS attended_by_code,(ats.finalized_at IS NOT NULL) AS attendance_finalized,d.status AS receipt_email_status,e.status AS event_status,e.rotating_attendance_enabled,(ats.finalized_at IS NOT NULL OR ats.closes_at<=now() OR ${eventEndSql}<=now()) IS TRUE AS attendance_closed
 FROM registrations r JOIN participants t ON t.id=r.participant_id JOIN people p ON p.id=t.person_id JOIN organizations o ON o.id=r.organization_id JOIN sectors s ON s.id=r.sector_id JOIN events e ON e.id=r.event_id JOIN people actor ON actor.id=r.created_by LEFT JOIN event_attendances a ON a.registration_id=r.id ${manualCheckinJoinSql} LEFT JOIN event_attendance_settings ats ON ats.event_id=r.event_id
 LEFT JOIN event_receipt_deliveries d ON d.registration_id=r.id
 WHERE ${registrationScope} AND ${registrationCheckinFilter} ORDER BY r.created_at DESC,r.id DESC LIMIT $10 OFFSET $11`,
        [...registrationFilterValues(ctx, p), p.checkin ?? null, p.limit + 1, p.offset],
      )
    ).rows;
    const summaryRow = (
      await db.query(
        `SELECT
          count(*) FILTER (WHERE r.status='confirmed')::int AS confirmed,
          count(*) FILTER (WHERE r.status='cancelled')::int AS cancelled,
          count(*) FILTER (WHERE r.status='confirmed' AND ${effectiveAttendedBoolSql})::int AS checked_in,
          count(DISTINCT r.organization_id) FILTER (WHERE r.status='confirmed')::int AS organizations
        FROM registrations r
        JOIN participants t ON t.id=r.participant_id
        JOIN people p ON p.id=t.person_id
        JOIN organizations o ON o.id=r.organization_id
        JOIN events e ON e.id=r.event_id
        LEFT JOIN event_attendances a ON a.registration_id=r.id
        ${manualCheckinJoinSql}
        WHERE ${registrationScope}`,
        registrationFilterValues(ctx, {
          eventId: p.eventId,
          organizationId: p.organizationId,
          q: '',
        }),
      )
    ).rows[0];
    return {
      ...page(rows, p.limit, p.offset),
      receiptEmailEnabled,
      summary: {
        confirmed: Number(summaryRow?.confirmed ?? 0),
        cancelled: Number(summaryRow?.cancelled ?? 0),
        checkedIn: Number(summaryRow?.checked_in ?? 0),
        organizations: Number(summaryRow?.organizations ?? 0),
      },
    };
  });
  app.get('/api/inscricoes/orgaos', async (req) => {
    const ctx = await current(db, req);
    const p = pagination.extend({ eventId: z.uuid().optional() }).parse(req.query);
    const { rows } = await db.query(
      `SELECT DISTINCT o.id,o.name,o.code FROM registrations r JOIN participants t ON t.id=r.participant_id
       JOIN people p ON p.id=t.person_id JOIN events e ON e.id=r.event_id JOIN organizations o ON o.id=r.organization_id
       WHERE ${registrationScope} AND (o.name ILIKE $9 OR o.code ILIKE $9)
       ORDER BY o.name,o.id LIMIT $10 OFFSET $11`,
      [...registrationFilterValues(ctx, { ...p, q: '' }), '%' + p.q.trim() + '%', p.limit + 1, p.offset],
    );
    return page(rows, p.limit, p.offset);
  });
  app.post('/api/inscricoes/:id/cancelar', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    return mutate(db, req, async (client, ctx) => {
      const ref = (await client.query('SELECT event_id FROM registrations WHERE id=$1', [id]))
        .rows[0];
      ensure(ref, 404, 'Inscrição não encontrada.');
      await client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [ref.event_id]);
      const registration = (
        await client.query('SELECT * FROM registrations WHERE id=$1 FOR UPDATE', [id])
      ).rows[0];
      assertScope(ctx, registration.organization_id, registration.sector_id);
      if (registration.status === 'cancelled') return { ok: true, replayed: true };
      await assertAttendanceCancellation(client, id);
      await client.query(
        "UPDATE registrations SET status='cancelled',cancelled_at=now(),cancelled_by=$1 WHERE id=$2",
        [ctx.personId, id],
      );
      await audit(client, ctx, 'registration.cancelled', 'registration', id, {
        eventId: registration.event_id,
      });
      return { ok: true };
    });
  });
  app.post('/api/inscricoes/:id/checkin', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    return mutate(db, req, async (client, ctx) => {
      ensure(
        isGrgd(ctx),
        403,
        'Credenciamento manual restrito à equipe GRGD e administração PRGD.',
      );
      const ref = (await client.query('SELECT event_id FROM registrations WHERE id=$1', [id]))
        .rows[0];
      ensure(ref, 404, 'Inscrição não encontrada.');
      const event = (
        await client.query('SELECT id,status FROM events WHERE id=$1 FOR UPDATE', [ref.event_id])
      ).rows[0];
      ensure(event, 404, 'Evento não encontrado.');
      ensure(
        !['draft', 'cancelled'].includes(event.status),
        409,
        'Não é possível realizar check-in em evento não publicado ou cancelado.',
      );
      const registration = (
        await client.query(
          `SELECT r.id,r.event_id,r.status,a.confirmed_at AS code_confirmed_at,mc.action AS manual_action,mc.created_at AS manual_at,ats.finalized_at
           FROM registrations r
           LEFT JOIN event_attendances a ON a.registration_id=r.id
           ${manualCheckinJoinSql}
           LEFT JOIN event_attendance_settings ats ON ats.event_id=r.event_id
           WHERE r.id=$1 FOR UPDATE OF r`,
          [id],
        )
      ).rows[0];
      ensure(registration, 404, 'Inscrição não encontrada.');
      ensure(
        registration.status === 'confirmed',
        409,
        'Apenas inscrições confirmadas podem receber check-in.',
        'REGISTRATION_CANCELLED',
      );
      ensure(
        !registration.finalized_at,
        409,
        'A presença deste evento já foi encerrada definitivamente.',
        'ATTENDANCE_FINALIZED',
      );
      if (registration.code_confirmed_at || registration.manual_action === 'checkin') {
        return {
          ok: true,
          checkedIn: true,
          attendedAt: registration.code_confirmed_at ?? registration.manual_at,
          replayed: true,
        };
      }
      const inserted = (
        await client.query(
          `INSERT INTO event_checkin_events(id,registration_id,event_id,action,actor_id)
           VALUES($1,$2,$3,'checkin',$4) RETURNING created_at`,
          [randomUUID(), id, registration.event_id, ctx.personId],
        )
      ).rows[0];
      await audit(client, ctx, 'attendance.manual_confirmed', 'registration', id, {
        eventId: registration.event_id,
      });
      return { ok: true, checkedIn: true, attendedAt: inserted.created_at, replayed: false };
    });
  });
  app.post('/api/inscricoes/:id/desfazer-checkin', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    return mutate(db, req, async (client, ctx) => {
      ensure(
        isGrgd(ctx),
        403,
        'Credenciamento manual restrito à equipe GRGD e administração PRGD.',
      );
      const ref = (await client.query('SELECT event_id FROM registrations WHERE id=$1', [id]))
        .rows[0];
      ensure(ref, 404, 'Inscrição não encontrada.');
      const event = (
        await client.query('SELECT id,status FROM events WHERE id=$1 FOR UPDATE', [ref.event_id])
      ).rows[0];
      ensure(event, 404, 'Evento não encontrado.');
      const registration = (
        await client.query(
          `SELECT r.id,r.event_id,r.status,a.confirmed_at AS code_confirmed_at,mc.action AS manual_action,ats.finalized_at
           FROM registrations r
           LEFT JOIN event_attendances a ON a.registration_id=r.id
           ${manualCheckinJoinSql}
           LEFT JOIN event_attendance_settings ats ON ats.event_id=r.event_id
           WHERE r.id=$1 FOR UPDATE OF r`,
          [id],
        )
      ).rows[0];
      ensure(registration, 404, 'Inscrição não encontrada.');
      ensure(
        !registration.finalized_at,
        409,
        'A presença deste evento já foi encerrada definitivamente.',
        'ATTENDANCE_FINALIZED',
      );
      ensure(
        !registration.code_confirmed_at,
        409,
        'A presença confirmada pelo participante via código não pode ser desfeita manualmente.',
        'CODE_ATTENDANCE_IMMUTABLE',
      );
      if (registration.manual_action !== 'checkin') {
        return { ok: true, checkedIn: false, attendedAt: null, replayed: true };
      }
      await client.query(
        `INSERT INTO event_checkin_events(id,registration_id,event_id,action,actor_id)
         VALUES($1,$2,$3,'undo',$4)`,
        [randomUUID(), id, registration.event_id, ctx.personId],
      );
      await audit(client, ctx, 'attendance.manual_undone', 'registration', id, {
        eventId: registration.event_id,
      });
      return { ok: true, checkedIn: false, attendedAt: null, replayed: false };
    });
  });
  app.post('/api/inscricoes/exportar', async (req, reply) => {
    const body = registrationFilters.strict().parse(req.body);
    const csv = await mutate(db, req, async (client, ctx) => {
      const rows = (
        await client.query(
          `SELECT e.title,p.full_name,t.work_email,o.name AS organization_name,s.name AS sector_name,r.status,${effectiveAttendedAtSql} AS attended_at,actor.full_name AS operator_name,r.created_at
 FROM registrations r JOIN participants t ON t.id=r.participant_id JOIN people p ON p.id=t.person_id JOIN organizations o ON o.id=r.organization_id JOIN sectors s ON s.id=r.sector_id JOIN events e ON e.id=r.event_id JOIN people actor ON actor.id=r.created_by LEFT JOIN event_attendances a ON a.registration_id=r.id ${manualCheckinJoinSql}
 WHERE ${registrationScope} AND ${registrationCheckinFilter} ORDER BY e.title,p.full_name,r.id LIMIT 5001`,
          [...registrationFilterValues(ctx, body), body.checkin ?? null],
        )
      ).rows;
      ensure(rows.length <= 5000, 422, 'A exportação supera 5.000 registros. Selecione um evento.');
      await audit(client, ctx, 'registrations.exported', 'export', randomUUID(), {
        eventId: body.eventId ?? null,
        organizationId: body.organizationId ?? null,
        status: body.status ?? null,
        checkin: body.checkin ?? null,
        searched: Boolean(body.q.trim()),
        rows: rows.length,
      });
      return (
        '\ufeff' +
        [
          [
            'Evento',
            'Participante',
            'E-mail',
            'Órgão',
            'Setor',
            'Situação',
            'Inscrito por',
            'Data',
          ],
          ...rows.map((r) => [
            r.title,
            r.full_name,
            r.work_email,
            r.organization_name,
            r.sector_name,
            r.status === 'confirmed' ? (r.attended_at ? 'Check-in' : 'Confirmada') : 'Cancelada',
            r.operator_name,
            r.created_at.toISOString(),
          ]),
        ]
          .map((r) => r.map(csvCell).join(';'))
          .join('\r\n')
      );
    });
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="prgd-inscricoes.csv"')
      .send(csv);
  });
}
