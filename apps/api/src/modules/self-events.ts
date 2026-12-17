import { agendaFields, agendaWhere, agendaOrder } from './event-agenda.js';
import { eventForAccess } from './event-presentation.js';
import { eventEndSql, eventUpcomingSql, ownEvent } from './event-visibility.js';
import { eventLifecycle } from './event-lifecycle.js';
import { randomUUID } from 'node:crypto';
import { assertAttendanceCancellation } from './attendance-rules.js';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import {
  contextFor,
  isGrgd,
  assertScope,
  membershipsFor,
  type AccessContext,
} from '../auth/access.js';
import { candidateEligible, lockParticipantAccess, managerAudience, participantAudience, releasedAudience } from './event-audience.js';
import { current } from './catalogs.js';
import { signedIn } from '../auth/signed-in.js';
import { SESSION_COOKIE } from '../auth/session.js';
import { transaction } from '../db/database.js';
import { ensure } from '../shared/errors.js';
import { audit } from '../shared/audit.js';
import { pagination, page } from './catalogs.js';
import { enqueueReceipt } from './event-receipts.js';

// A liberação do órgão só vale para pessoas elegíveis no vínculo profissional ativo.
function releasedForPerson(person: string) {
  return `EXISTS(SELECT 1 FROM professional_profiles pp
    JOIN organizations o ON o.id=pp.organization_id AND o.active
    JOIN sectors s ON s.id=pp.sector_id AND s.active
    LEFT JOIN LATERAL (
      SELECT job_title,affiliation_verified FROM participants pt
      WHERE pt.person_id=pp.person_id AND pt.organization_id=pp.organization_id
        AND pt.sector_id=pp.sector_id AND pt.active
      ORDER BY pt.affiliation_verified DESC,pt.id LIMIT 1
    ) pt ON true
    JOIN LATERAL (
      SELECT pp.person_id,pp.organization_id,pp.sector_id,
        coalesce(pt.job_title,'') AS job_title,
        coalesce(pt.affiliation_verified,false) AS affiliation_verified
    ) t ON true
    WHERE pp.person_id=${person} AND ${releasedAudience('t.organization_id','t.sector_id')}
      AND ${participantAudience})`;
}
// A resposta pública informa apenas se esgotou; totais e cotas permanecem internos.
function fullForPerson(person: string) {
  return `((e.capacity IS NOT NULL AND
      (SELECT count(*) FROM registrations r WHERE r.event_id=e.id AND r.status='confirmed')>=e.capacity)
    OR (e.organization_quota_enabled AND EXISTS(
      SELECT 1 FROM professional_profiles pp
      JOIN event_organization_quotas q ON q.event_id=e.id AND q.organization_id=pp.organization_id
      LEFT JOIN event_organization_releases rel ON rel.event_id=e.id AND rel.organization_id=pp.organization_id
      LEFT JOIN event_sector_reservations v ON v.event_id=e.id AND v.sector_id=pp.sector_id
      WHERE pp.person_id=${person} AND (
        (SELECT count(*) FROM registrations r WHERE r.event_id=e.id
          AND r.organization_id=pp.organization_id AND r.status='confirmed')>=q.capacity
        OR (rel.mode='sector' AND v.capacity>0 AND
          (SELECT count(*) FROM registrations r WHERE r.event_id=e.id
            AND r.registration_quota_sector_id=pp.sector_id AND r.status='confirmed')>=v.capacity)
      )
    )))`;
}
// Área comum contém eventos públicos e eventos restritos já liberados ao vínculo.
async function eventFor(
  client: PoolClient,
  eventId: string,
  personId: string,
  publicOnly = true,
  ctx?: AccessContext,
) {
  const e = (await client.query('SELECT * FROM events WHERE id=$1 FOR UPDATE', [eventId])).rows[0];
  ensure(e, 404, 'Evento não encontrado.');
  ensure(e.status !== 'draft', 403, 'Evento fora do público autorizado.');
  const released = e.organization_quota_enabled && Boolean((await client.query(
    `SELECT e.id FROM events e WHERE e.id=$1 AND ${releasedForPerson('$2')}`,
    [eventId,personId],
  )).rows[0]);
  ensure(!e.organization_quota_enabled || released,403,
    'A distribuição do seu órgão ou setor ainda não foi concluída.','DISTRIBUTION_PENDING');
  if (publicOnly) ensure(e.audience === 'all' || released, 403, 'Evento fora do público autorizado.');
  else
    ensure(
      ctx &&
        (isGrgd(ctx) ||
          (
            await client.query(
              `SELECT e.id FROM events e WHERE e.id=$1 AND ${managerAudience('$2', '$3', '$4')}`,
              [eventId, ctx.organizationId, ctx.sectorId, ctx.role],
            )
          ).rows[0]),
      403,
      'Evento fora do público autorizado.',
    );
  return e;
}
export async function selfEventRoutes(app: FastifyInstance, db: Pool, receiptEmailEnabled: boolean) {
  app.get('/api/area-eventos', async (req) => {
    const v = await signedIn(db, req.cookies[SESSION_COOKIE]),
      f = pagination.extend(agendaFields).parse(req.query);
    const rows = (
      await db.query(
        `SELECT e.* FROM (SELECT e.id,e.title,e.description,e.starts_at,e.ends_at,e.registration_opens_at,e.registration_closes_at,e.location,e.venue_address,e.additional_days,e.day_schedule,e.cover_image,e.status,e.audience,${eventEndSql} AS effective_ends_at,
      mr.id AS registration_id,mr.status AS registration_status,
      ${fullForPerson('$4')} AS full
      FROM events e JOIN people p ON p.id=e.responsible_id
      LEFT JOIN LATERAL(SELECT r.id,r.status FROM registrations r JOIN participants t ON t.id=r.participant_id WHERE r.event_id=e.id AND t.person_id=$4 ORDER BY r.created_at DESC,r.id DESC LIMIT 1) mr ON true WHERE e.status<>'draft' AND
        ((e.audience='all' AND NOT e.organization_quota_enabled)
          OR (e.organization_quota_enabled AND ${releasedForPerson('$4')}))
      AND ${eventUpcomingSql} AND e.title ILIKE $1 ) e WHERE ${agendaWhere(f)} ORDER BY ${agendaOrder(f)} LIMIT $2 OFFSET $3`,
        ['%' + f.q.trim() + '%', f.limit + 1, f.offset, v.personId],
      )
    ).rows;
    return page(
      rows.map((e) => ({
        ...e,
        lifecycle: eventLifecycle({ ...e, ends_at: e.effective_ends_at }),
      })),
      f.limit,
      f.offset,
    );
  });
  app.get('/api/area-eventos/:id', async (req) => {
    const v = await signedIn(db, req.cookies[SESSION_COOKIE]);
    const id = z.object({ id: z.string().uuid() }).parse(req.params).id;
    const staff = (await membershipsFor(db, v.personId)).some((m) =>
      ['admin', 'grgd'].includes(m.role),
    );
    const e = (
      await db.query(
        `SELECT e.id,e.title,e.description,e.starts_at,e.ends_at,e.registration_opens_at,e.registration_closes_at,
        e.location,e.venue_address,e.additional_days,e.day_schedule,e.cover_image,e.status,e.audience,p.full_name AS responsible_name,
        ${eventEndSql} AS effective_ends_at,
        ${fullForPerson('$2')} AS full
        FROM events e JOIN people p ON p.id=e.responsible_id WHERE e.id=$1 AND e.status<>'draft'
        AND ($3::boolean OR ((e.audience='all' AND NOT e.organization_quota_enabled
          OR e.organization_quota_enabled AND ${releasedForPerson('$2')}) AND ${eventUpcomingSql}) OR ${ownEvent('$2')})`,
        [id, v.personId, staff],
      )
    ).rows[0];
    ensure(e, 404, 'Evento não encontrado no seu acesso.');
    const registration =
      (
        await db.query(
          `SELECT r.id,r.status,r.created_at,a.confirmed_at AS attended_at,e.rotating_attendance_enabled,
        (ats.finalized_at IS NOT NULL OR ats.closes_at<=now() OR ${eventEndSql}<=now()) IS TRUE AS attendance_closed
        FROM registrations r JOIN participants t ON t.id=r.participant_id JOIN events e ON e.id=r.event_id
        LEFT JOIN event_attendances a ON a.registration_id=r.id LEFT JOIN event_attendance_settings ats ON ats.event_id=r.event_id
        WHERE r.event_id=$1 AND t.person_id=$2 ORDER BY r.created_at DESC,r.id DESC LIMIT 1`,
          [id, v.personId],
        )
      ).rows[0] ?? null;
    return {
      event: {
        ...eventForAccess(e, staff),
        lifecycle: eventLifecycle({ ...e, ends_at: e.effective_ends_at }),
      },
      registration,
    };
  });
  app.get('/api/eventos/:id/minha-inscricao', async (req) => {
    const ctx = await current(db, req),
      id = z
        .string()
        .uuid()
        .parse((req.params as { id: string }).id);
    const e = (
      await db.query(
        `SELECT e.id,e.organization_quota_enabled FROM events e WHERE e.id=$1 AND e.status<>'draft' AND($2::boolean OR ${managerAudience('$3', '$4', '$5')}) AND($2::boolean OR ${eventUpcomingSql} OR ${ownEvent('$6')})`,
        [id, isGrgd(ctx), ctx.organizationId, ctx.sectorId, ctx.role, ctx.personId],
      )
    ).rows[0];
    ensure(e, 404, 'Evento não encontrado no seu acesso.');
    const p = (
      await db.query(
        `SELECT p.*,coalesce(t.job_title,'') AS job_title,coalesce(t.affiliation_verified,false) AS affiliation_verified
      FROM professional_profiles p JOIN organizations o ON o.id=p.organization_id JOIN sectors s ON s.id=p.sector_id
      LEFT JOIN LATERAL(SELECT t.job_title,t.affiliation_verified FROM participants t WHERE t.person_id=p.person_id AND t.organization_id=p.organization_id AND t.sector_id=p.sector_id AND t.active ORDER BY t.affiliation_verified DESC,t.id LIMIT 1)t ON true
      WHERE p.person_id=$1 AND o.active AND s.active`,
        [ctx.personId],
      )
    ).rows[0];
    const inScope =
      p &&
      (isGrgd(ctx) ||
        (p.organization_id === ctx.organizationId &&
          (!ctx.sectorId || p.sector_id === ctx.sectorId)));
    const eligible = Boolean(
      inScope && (await candidateEligible(db, id, p)) &&
       (!e.organization_quota_enabled || Boolean((await db.query(
         `SELECT e.id FROM events e WHERE e.id=$1 AND ${releasedForPerson('$2')}`,
         [id,ctx.personId],
       )).rows[0])),
    );
    const registration =
      (
        await db.query(
          'SELECT r.id,r.status FROM registrations r JOIN participants t ON t.id=r.participant_id WHERE r.event_id=$1 AND t.person_id=$2 ORDER BY r.created_at DESC,r.id DESC LIMIT 1',
          [id, ctx.personId],
        )
      ).rows[0] ?? null;
    return {
      eligible,
      registration,
      reason: e.organization_quota_enabled && !eligible
        ? 'O gestor ainda não liberou o evento para o seu órgão ou setor, ou seu vínculo não é elegível.'
        : eligible
          ? ''
          : !p
            ? 'Complete seu cadastro profissional antes de se inscrever.'
            : !inScope
              ? 'Seu cadastro profissional precisa corresponder ao órgão/setor do acesso selecionado.'
              : 'Seu perfil, órgão, setor ou cargo não pertence ao público deste evento.',
    };
  });
  app.get('/api/minhas-inscricoes', async (req) => {
    const v = await signedIn(db, req.cookies[SESSION_COOKIE]),
      f = pagination
        .extend({ period: z.enum(['all', 'upcoming', 'past']).default('all') })
        .parse(req.query);
    const rows = (
      await db.query(
        `SELECT r.id,r.event_id,r.status,r.created_at,r.source,a.confirmed_at AS attended_at,e.rotating_attendance_enabled,(ats.finalized_at IS NOT NULL OR ats.closes_at<=now() OR ${eventEndSql}<=now()) IS TRUE AS attendance_closed,e.title AS event_title,e.starts_at,e.ends_at,${eventEndSql} AS effective_ends_at,e.status AS event_status,e.audience,e.location,
      o.name AS organization_name,s.name AS sector_name,d.status AS receipt_email_status FROM registrations r JOIN participants t ON t.id=r.participant_id
      JOIN events e ON e.id=r.event_id JOIN organizations o ON o.id=r.organization_id JOIN sectors s ON s.id=r.sector_id LEFT JOIN event_attendances a ON a.registration_id=r.id LEFT JOIN event_attendance_settings ats ON ats.event_id=r.event_id
      LEFT JOIN event_receipt_deliveries d ON d.registration_id=r.id
      WHERE t.person_id=$1 AND e.status<>'draft' AND e.title ILIKE $2 AND($5='all' OR ($5='upcoming' AND ${eventUpcomingSql}) OR ($5='past' AND NOT ${eventUpcomingSql})) ORDER BY r.created_at DESC,r.id DESC LIMIT $3 OFFSET $4`,
        [v.personId, '%' + f.q.trim() + '%', f.limit + 1, f.offset, f.period],
      )
    ).rows;
    return { ...page(
      rows.map((e) => ({
        ...e,
        lifecycle: eventLifecycle({
          status: e.event_status,
          starts_at: e.starts_at,
          ends_at: e.effective_ends_at,
        }),
      })),
      f.limit,
      f.offset,
    ), receiptEmailEnabled };
  });
  for (const [path, publicOnly] of [
    ['/api/area-eventos/:id/inscricao', true],
    ['/api/eventos/:id/inscricao-pessoal', false],
  ] as const)
    app.post(path, async (req) => {
      const id = z
        .string()
        .uuid()
        .parse((req.params as { id: string }).id);
      const b = z.object({ requestKey: z.string().uuid() }).strict().parse(req.body);
      return transaction(db, async (client) => {
        const v = await signedIn(client, req.cookies[SESSION_COOKIE], true);
        const ctx = publicOnly ? undefined : await contextFor(client, v, true);
        const e = await eventFor(client, id, v.personId, publicOnly, ctx);
        const replay = (
          await client.query(
            'SELECT id,event_id,status,source FROM registrations WHERE created_by=$1 AND request_key=$2',
            [v.personId, b.requestKey],
          )
        ).rows[0];
        if (replay) {
          ensure(
            replay.event_id === id && replay.source === 'self',
            409,
            'Chave utilizada em outra operação.',
          );
          return { id: replay.id, status: replay.status, replayed: true };
        }
        const now = new Date();
        ensure(
          e.status === 'open' &&
            e.registration_opens_at <= now &&
            e.registration_closes_at > now &&
            e.starts_at > now,
          409,
          'O período de inscrições não está aberto.',
          'REGISTRATIONS_CLOSED',
        );
        ensure(
          !(
            await client.query(
              "SELECT r.id FROM registrations r JOIN participants t ON t.id=r.participant_id WHERE r.event_id=$1 AND t.person_id=$2 AND r.status='confirmed'",
              [id, v.personId],
            )
          ).rows[0],
          409,
          'Você já tem inscrição confirmada neste evento.',
          'DUPLICATE_REGISTRATION',
        );
        const profile = (
          await client.query(
            'SELECT p.* FROM professional_profiles p JOIN organizations o ON o.id=p.organization_id JOIN sectors s ON s.id=p.sector_id WHERE p.person_id=$1 AND o.active AND s.active FOR SHARE OF o,s,p',
            [v.personId],
          )
        ).rows[0];
        ensure(
          profile,
          400,
          'Complete seu cadastro profissional antes de se inscrever.',
          'PROFILE_REQUIRED',
        );
        let participant = (
          await client.query(
            'SELECT * FROM participants WHERE person_id=$1 AND organization_id=$2 AND sector_id=$3 AND active ORDER BY affiliation_verified DESC,id LIMIT 1 FOR SHARE',
            [v.personId, profile.organization_id, profile.sector_id],
          )
        ).rows[0];
        if (!publicOnly) assertScope(ctx!, profile.organization_id, profile.sector_id);
        if (!publicOnly || e.organization_quota_enabled) {
          await lockParticipantAccess(client, v.personId);
          ensure(
            await candidateEligible(client, id, {
              person_id: v.personId,
              organization_id: profile.organization_id,
              sector_id: profile.sector_id,
              job_title: participant?.job_title || '',
              affiliation_verified: participant?.affiliation_verified || false,
            }),
            403,
            'Seu perfil, órgão, setor ou cargo não pertence ao público deste evento.',
            'EVENT_AUDIENCE_DENIED',
          );
        }
        const count = Number(
          (
            await client.query(
              "SELECT count(*) FROM registrations WHERE event_id=$1 AND status='confirmed'",
              [id],
            )
          ).rows[0].count,
        );
        ensure(e.capacity === null || count < e.capacity, 409, 'Todas as vagas foram preenchidas.', 'EVENT_FULL');
        let quotaSectorId: string | null = null;
        if (e.organization_quota_enabled) {
          const release = (await client.query(
            'SELECT mode FROM event_organization_releases WHERE event_id=$1 AND organization_id=$2',
            [id,profile.organization_id],
          )).rows[0];
          ensure(release,403,'A distribuição do órgão ainda não foi concluída.','DISTRIBUTION_PENDING');
          const quota = (await client.query(
            'SELECT capacity FROM event_organization_quotas WHERE event_id=$1 AND organization_id=$2',
            [id,profile.organization_id],
          )).rows[0];
          ensure(quota,403,'Seu órgão não recebeu vagas neste evento.','ORGANIZATION_NOT_ALLOCATED');
          const used = Number((await client.query(
            "SELECT count(*) FROM registrations WHERE event_id=$1 AND organization_id=$2 AND status='confirmed'",
            [id,profile.organization_id],
          )).rows[0].count);
          ensure(used < quota.capacity,409,'As vagas do órgão foram preenchidas.','ORGANIZATION_QUOTA_FULL');
          if (release.mode === 'sector') {
            const reserved = (await client.query(
              'SELECT capacity FROM event_sector_reservations WHERE event_id=$1 AND organization_id=$2 AND sector_id=$3',
              [id,profile.organization_id,profile.sector_id],
            )).rows[0];
            const sectorUsed = Number((await client.query(
              "SELECT count(*) FROM registrations WHERE event_id=$1 AND registration_quota_sector_id=$2 AND status='confirmed'",
              [id,profile.sector_id],
            )).rows[0].count);
            ensure(reserved && sectorUsed < reserved.capacity,409,
              'As vagas deste setor foram preenchidas.','SECTOR_RESERVATION_FULL');
            quotaSectorId = profile.sector_id;
          }
        }
        if (!participant) {
          ensure(
            !(
              await client.query(
                'SELECT id FROM participants WHERE organization_id=$1 AND active AND lower(work_email)=lower($2)',
                [profile.organization_id, profile.work_email],
              )
            ).rows[0],
            409,
            'Já existe um colaborador com este e-mail no órgão. Solicite a conferência da associação; sua conta continua liberada.',
            'PARTICIPANT_REVIEW_REQUIRED',
          );
          participant = { id: randomUUID() };
          await client.query(
            'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email,phone,registration_number,job_title,affiliation_verified)VALUES($1,$2,$3,$4,$5,$6,$7,$8,false)',
            [
              participant.id,
              v.personId,
              profile.organization_id,
              profile.sector_id,
              profile.work_email,
              profile.phone,
              profile.registration_number,
              profile.job_title ?? '',
            ],
          );
        }
        const registrationId = randomUUID();
        await client.query(
          "INSERT INTO registrations(id,event_id,participant_id,organization_id,sector_id,created_by,membership_id,request_key,source,registration_quota_sector_id)VALUES($1,$2,$3,$4,$5,$6,NULL,$7,'self',$8)",
          [
            registrationId,
            id,
            participant.id,
            profile.organization_id,
            profile.sector_id,
            v.personId,
            b.requestKey,
            quotaSectorId,
          ],
        );
        await audit(
          client,
          {
            personId: v.personId,
            membershipId: ctx?.membershipId ?? null,
            organizationId: profile.organization_id,
          },
          'registration.self_confirmed',
          'registration',
          registrationId,
          { eventId: id, participantId: participant.id, organizationId: profile.organization_id },
        );
        if (receiptEmailEnabled) await enqueueReceipt(client, registrationId);
        return { id: registrationId, status: 'confirmed', replayed: false };
      });
    });
  app.post('/api/minhas-inscricoes/:id/cancelar', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    return transaction(db, async (client) => {
      const v = await signedIn(client, req.cookies[SESSION_COOKIE], true);
      const ref = (
        await client.query(
          "SELECT r.event_id FROM registrations r JOIN participants t ON t.id=r.participant_id JOIN events e ON e.id=r.event_id WHERE r.id=$1 AND t.person_id=$2 AND e.status<>'draft'",
          [id, v.personId],
        )
      ).rows[0];
      ensure(ref, 404, 'Inscrição não encontrada.');
      const event = (
        await client.query('SELECT id,status FROM events WHERE id=$1 FOR UPDATE', [ref.event_id])
      ).rows[0];
      ensure(event && event.status !== 'draft', 404, 'Inscrição não encontrada.');
      const r = (
        await client.query(
          'SELECT r.* FROM registrations r JOIN participants t ON t.id=r.participant_id WHERE r.id=$1 AND t.person_id=$2 FOR UPDATE OF r',
          [id, v.personId],
        )
      ).rows[0];
      ensure(r, 404, 'Inscrição não encontrada.');
      if (r.status === 'cancelled') return { ok: true, replayed: true };
      await assertAttendanceCancellation(client, id);
      await client.query(
        "UPDATE registrations SET status='cancelled',cancelled_at=now(),cancelled_by=$2 WHERE id=$1",
        [id, v.personId],
      );
      await audit(
        client,
        { personId: v.personId, membershipId: null, organizationId: r.organization_id },
        'registration.self_cancelled',
        'registration',
        id,
        { eventId: r.event_id },
      );
      return { ok: true, replayed: false };
    });
  });
}
