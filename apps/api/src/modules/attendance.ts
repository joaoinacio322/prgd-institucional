import { attendancePdf } from './attendance-pdf.js';
import { eventForAccess } from './event-presentation.js';
import { eventEndSql, eventUpcomingSql, historicalRows, ownEvent } from './event-visibility.js';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { contextFor, isGrgd, membershipsFor, type AccessContext } from '../auth/access.js';
import type { Config } from '../config.js';
import { rotatingAttendanceCode, ATTENDANCE_INTERVAL_MS } from './attendance-code.js';
import { signedIn } from '../auth/signed-in.js';
import { SESSION_COOKIE } from '../auth/session.js';
import { transaction } from '../db/database.js';
import { ensure } from '../shared/errors.js';
import { audit } from '../shared/audit.js';
import { catalogWrite } from './catalog-write.js';
import { current, mutate, pagination, page } from './catalogs.js';
import { eventLifecycle } from './event-lifecycle.js';
import { dateInRecife, scheduledDays } from './event-schedule.js';
import { csvCell } from './events.js';
import {
  effectiveAttendedAtSql,
  effectiveAttendedBoolSql,
  manualCheckinJoinSql,
} from './attendance-rules.js';
import { institutionalAttendanceReport, attendancePrintCss } from './attendance-report.js';

const idOf = (params: unknown) => z.object({ id: z.string().uuid() }).parse(params).id;
const codeInput = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{6,32}$/);
const digest = (salt: string, code: string) =>
  createHash('sha256')
    .update(salt + ':' + code)
    .digest('hex');
const settingsFields = 'event_id,version,opens_at,closes_at,finalized_at,updated_at,code_mode';
export const attendanceStatusSql = `CASE WHEN r.status='cancelled' THEN 'cancelled'
  WHEN ${effectiveAttendedBoolSql} THEN 'present'
  WHEN ats.finalized_at IS NOT NULL OR ats.closes_at<=now() OR ${eventEndSql}<=now() THEN 'absent'
  ELSE 'pending' END`;
const reportFilters = z.object({
  eventId: z.string().uuid().optional(),
  organizationId: z.string().uuid().optional(),
  sectorId: z.string().uuid().optional(),
  attendance: z.enum(['present', 'absent', 'pending', 'cancelled']).optional(),
  q: z.string().max(100).default(''),
});
const reportFrom = `FROM registrations r JOIN participants t ON t.id=r.participant_id
 JOIN people p ON p.id=t.person_id JOIN organizations o ON o.id=r.organization_id
 JOIN sectors s ON s.id=r.sector_id JOIN events e ON e.id=r.event_id
 LEFT JOIN event_attendances a ON a.registration_id=r.id
 ${manualCheckinJoinSql}
 LEFT JOIN event_attendance_settings ats ON ats.event_id=e.id`;
const reportWhere = `WHERE ($1::boolean OR(r.organization_id=$2 AND($3::uuid IS NULL OR r.sector_id=$3)))
 AND($4::uuid IS NULL OR r.event_id=$4) AND($5::uuid IS NULL OR r.organization_id=$5)
 AND($6::uuid IS NULL OR r.sector_id=$6)
 AND($7::text IS NULL OR (${attendanceStatusSql})=$7)
 AND ${historicalRows('$1', '$9')} AND(p.full_name ILIKE $8 OR t.work_email ILIKE $8 OR e.title ILIKE $8 OR t.job_title ILIKE $8)`;
function reportParams(ctx: AccessContext, f: z.infer<typeof reportFilters>) {
  return [
    isGrgd(ctx),
    ctx.organizationId,
    ctx.sectorId,
    f.eventId ?? null,
    f.organizationId ?? null,
    f.sectorId ?? null,
    f.attendance ?? null,
    '%' + f.q.trim() + '%',
    ctx.personId,
  ];
}
const reportSelect = `SELECT r.id,r.event_id,r.organization_id,r.sector_id,r.status,p.full_name AS participant_name,t.work_email,t.job_title,
 e.title AS event_title,o.name AS organization_name,s.name AS sector_name,
 ${effectiveAttendedAtSql} AS confirmed_at,${attendanceStatusSql} AS attendance_status,
 (ats.finalized_at IS NOT NULL OR ats.closes_at<=now() OR ${eventEndSql}<=now()) IS TRUE AS consolidated`;

/** Usa a inscrição histórica para identificar o titular; e-mail e órgão declarados não identificam login. */
async function ownRegistration(
  client: Pool | PoolClient,
  token: string | undefined,
  id: string,
  lock = false,
) {
  let viewer = await signedIn(client, token);
  const ref = (
    await client.query(
      'SELECT r.event_id FROM registrations r JOIN participants t ON t.id=r.participant_id WHERE r.id=$1 AND t.person_id=$2',
      [id, viewer.personId],
    )
  ).rows[0];
  ensure(ref, 404, 'Inscrição não encontrada.');
  if (lock) {
    await client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [ref.event_id]);
    viewer = await signedIn(client, token, true);
  }
  const r = (
    await client.query(
      `SELECT r.id,r.event_id,r.organization_id,r.sector_id,r.status,e.title,e.status AS event_status,
       ${eventEndSql} AS ends_at,e.starts_at,e.additional_days,e.day_schedule,e.audience,e.rotating_attendance_enabled,e.presence_button_enabled,a.confirmed_at
     FROM registrations r JOIN participants t ON t.id=r.participant_id JOIN events e ON e.id=r.event_id
     LEFT JOIN event_attendances a ON a.registration_id=r.id
     WHERE r.id=$1 AND t.person_id=$2 ${lock ? 'FOR UPDATE OF r' : ''}`,
      [id, viewer.personId],
    )
  ).rows[0];
  ensure(r && r.event_status !== 'draft', 404, 'Inscrição não encontrada.');
  if (lock && r.audience !== 'all') {
    // O acesso pelo QR pode começar sem contexto selecionado. Confere um vínculo
    // aprovado no escopo histórico, sem alterar o contexto de navegação da pessoa.
    const membership = (await membershipsFor(client, viewer.personId)).find(
      (m) =>
        ['admin', 'grgd'].includes(m.role) ||
        (m.organization_id === r.organization_id && (!m.sector_id || m.sector_id === r.sector_id)),
    );
    ensure(
      membership,
      403,
      'Esta inscrição restrita exige acesso institucional válido no seu órgão/setor.',
      'SCOPE_DENIED',
    );
    await contextFor(client, { ...viewer, membershipId: membership.id }, lock);
  }
  return { r, viewer };
}
function ownState(r: any, s: any, participant = true) {
  const now = Date.now();
  const eventDay =
    !participant ||
    scheduledDays(r).some((day) => dateInRecife(day.startsAt) === dateInRecife(new Date(now)));
  const state = r.confirmed_at
    ? 'present'
    : r.status !== 'confirmed' ||
        !r.rotating_attendance_enabled ||
        ['cancelled', 'draft'].includes(r.event_status)
      ? 'unavailable'
      : r.ends_at && new Date(r.ends_at).getTime() <= now
        ? 'closed'
        : !eventDay
          ? 'outside_day'
          : participant && !r.presence_button_enabled
            ? 'paused'
            : !s
              ? 'unconfigured'
              : s.finalized_at || new Date(s.closes_at).getTime() <= now
                ? 'closed'
                : new Date(s.opens_at).getTime() > now
                  ? 'waiting'
                  : 'available';
  return {
    state,
    confirmedAt: r.confirmed_at,
    opensAt: s?.opens_at ?? null,
    closesAt:
      s?.closes_at && r.ends_at
        ? new Date(
            Math.min(new Date(s.closes_at).getTime(), new Date(r.ends_at).getTime()),
          ).toISOString()
        : (s?.closes_at ?? null),
    codeMode: s?.code_mode ?? 'rotating',
  };
}

async function configureRotatingAttendance(
  client: PoolClient,
  ctx: AccessContext,
  id: string,
  version: number,
  opens: Date,
  closes: Date,
  reason: string,
) {
  const secret = randomBytes(32).toString('hex');
  const startedAt = new Date(Math.max(Date.now(), opens.getTime()));
  await client.query(
    `INSERT INTO event_attendance_settings(event_id,code_hash,code_salt,version,opens_at,closes_at,updated_by,code_mode,rotation_secret,rotation_started_at)
     VALUES($1,NULL,NULL,$2,$3,$4,$5,'rotating',$6,$7) ON CONFLICT(event_id) DO UPDATE SET
     code_hash=NULL,code_salt=NULL,code_mode='rotating',rotation_secret=excluded.rotation_secret,
     rotation_started_at=excluded.rotation_started_at,version=excluded.version,
     opens_at=excluded.opens_at,closes_at=excluded.closes_at,updated_by=excluded.updated_by,updated_at=now()`,
    [id, version, opens, closes, ctx.personId, secret, startedAt],
  );
  const settings = {
    version,
    codeMode: 'rotating',
    opensAt: opens.toISOString(),
    closesAt: closes.toISOString(),
  };
  await audit(client, ctx, 'attendance.configured', 'event', id, { ...settings, reason });
  return settings;
}

export async function attendanceRoutes(app: FastifyInstance, db: Pool, config: Config) {
  app.get('/api/eventos/:id/presenca', async (req) => {
    ensure(
      isGrgd(await current(db, req)),
      403,
      'Gestão da presença restrita à equipe GRGD e administração PRGD.',
    );
    const id = idOf(req.params);
    const event = (
      await db.query(
        'SELECT id,title,starts_at,ends_at,status,rotating_attendance_enabled,presence_button_enabled FROM events WHERE id=$1',
        [id],
      )
    ).rows[0];
    ensure(event, 404, 'Evento não encontrado.');
    const settings =
      (
        await db.query(
          `SELECT ${settingsFields} FROM event_attendance_settings WHERE event_id=$1`,
          [id],
        )
      ).rows[0] ?? null;
    const present = Number(
      (
        await db.query(
          `SELECT count(*) FROM registrations r LEFT JOIN event_attendances a ON a.registration_id=r.id ${manualCheckinJoinSql} WHERE r.event_id=$1 AND r.status='confirmed' AND ${effectiveAttendedBoolSql}`,
          [id],
        )
      ).rows[0].count,
    );
    return { event, settings, present };
  });
  app.post('/api/eventos/:id/presenca/botao', async (req) => {
    const id = idOf(req.params);
    const { enabled } = z.strictObject({ enabled: z.boolean() }).parse(req.body);
    return catalogWrite(
      db,
      req,
      async (client, ctx) => {
        const {
          rows: [event],
        } = await client.query<{ presence_button_enabled: boolean }>(
          'SELECT presence_button_enabled FROM events WHERE id=$1',
          [id],
        );
        ensure(event, 404, 'Evento não encontrado.');
        if (event.presence_button_enabled === enabled) return { enabled };
        await client.query('UPDATE events SET presence_button_enabled=$2 WHERE id=$1', [
          id,
          enabled,
        ]);
        await audit(client, ctx, 'attendance.button_changed', 'event', id, { enabled });
        return { enabled };
      },
      (client) => client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [id]),
    );
  });
  app.post('/api/eventos/:id/presenca/configurar', async (req) => {
    const id = idOf(req.params);
    const b = z
      .object({
        expectedVersion: z.number().int().min(0),
        opensAt: z.string().datetime(),
        closesAt: z.string().datetime(),
        reason: z.string().trim().min(5).max(500),
        releaseNow: z.boolean().default(false),
      })
      .strict()
      .parse(req.body);
    return catalogWrite(
      db,
      req,
      async (client, ctx) => {
        const e = (await client.query('SELECT * FROM events WHERE id=$1', [id])).rows[0];
        ensure(e, 404, 'Evento não encontrado.');
        ensure(
          e.rotating_attendance_enabled,
          409,
          'Ative a confirmação de presença na configuração do evento.',
          'ATTENDANCE_DISABLED',
        );
        ensure(
          !['draft', 'cancelled'].includes(e.status),
          409,
          'Publique um evento válido antes de configurar a presença.',
        );
        const previous = (
          await client.query('SELECT * FROM event_attendance_settings WHERE event_id=$1', [id])
        ).rows[0];
        ensure(
          !previous?.finalized_at,
          409,
          'A presença deste evento já foi encerrada definitivamente.',
        );
        ensure(
          (previous?.version ?? 0) === b.expectedVersion,
          409,
          'A configuração mudou. Reabra a gestão da presença.',
          'ATTENDANCE_CHANGED',
        );
        const opens = b.releaseNow ? new Date() : new Date(b.opensAt),
          closes = new Date(b.closesAt);
        ensure(
          opens < closes && closes > new Date() && closes > e.starts_at,
          400,
          'O encerramento deve ser posterior à abertura, ao início do evento e ao horário atual.',
        );
        ensure(
          !previous || previous.closes_at > new Date(),
          409,
          'O período de presença já terminou. O relatório está consolidado.',
        );
        ensure(!e.ends_at || e.ends_at > new Date(), 409, 'O evento já foi finalizado.');
        return configureRotatingAttendance(
          client,
          ctx,
          id,
          b.expectedVersion + 1,
          opens,
          closes,
          b.reason,
        );
      },
      (client) => client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [id]),
    );
  });
  app.post('/api/eventos/:id/presenca/iniciar-projecao', async (req) => {
    const id = idOf(req.params);
    z.strictObject({}).parse(req.body);
    return catalogWrite(
      db,
      req,
      async (client, ctx) => {
        const {
          rows: [event],
        } = await client.query<{
          status: string;
          ends_at: Date;
          rotating_attendance_enabled: boolean;
        }>(
          `SELECT e.status,${eventEndSql} AS ends_at,e.rotating_attendance_enabled FROM events e WHERE e.id=$1`,
          [id],
        );
        ensure(event, 404, 'Evento não encontrado.');
        ensure(
          event.rotating_attendance_enabled,
          409,
          'Ative a confirmação de presença na configuração do evento.',
          'ATTENDANCE_DISABLED',
        );
        ensure(
          event.status === 'open',
          409,
          'Publique um evento válido antes de gerar o QR de presença.',
        );
        const {
          rows: [previous],
        } = await client.query<{
          version: number;
          opens_at: Date;
          closes_at: Date;
          finalized_at: Date | null;
          code_mode: string;
        }>(
          'SELECT version,opens_at,closes_at,finalized_at,code_mode FROM event_attendance_settings WHERE event_id=$1',
          [id],
        );
        const now = new Date();
        const closes = new Date(
          Math.min(event.ends_at.getTime(), previous?.closes_at.getTime() ?? Infinity),
        );
        ensure(
          !previous?.finalized_at && closes > now,
          409,
          'A confirmação de presença está encerrada.',
        );
        if (previous?.code_mode === 'rotating' && previous.opens_at <= now) return { ready: true };
        await configureRotatingAttendance(
          client,
          ctx,
          id,
          (previous?.version ?? 0) + 1,
          now,
          closes,
          'Liberação do QR de presença pelo painel do evento',
        );
        return { ready: true };
      },
      (client) => client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [id]),
    );
  });
  app.get('/api/eventos/:id/presenca/projecao', async (req) => {
    ensure(
      isGrgd(await current(db, req)),
      403,
      'Projeção do código restrita à equipe GRGD e administração PRGD.',
    );
    const id = idOf(req.params);
    const e = (
      await db.query(
        `SELECT e.id,e.title,e.status,${eventEndSql} AS ends_at,e.rotating_attendance_enabled FROM events e WHERE e.id=$1`,
        [id],
      )
    ).rows[0];
    ensure(e, 404, 'Evento não encontrado.');
    const s = (await db.query('SELECT * FROM event_attendance_settings WHERE event_id=$1', [id]))
      .rows[0];
    const serverNow = Date.now();
    const state = ownState(
      {
        status: 'confirmed',
        event_status: e.status,
        ends_at: e.ends_at,
        rotating_attendance_enabled: e.rotating_attendance_enabled,
      },
      s,
      false,
    ).state;
    const active = state === 'available' && s?.code_mode === 'rotating';
    const code = active
      ? rotatingAttendanceCode(s.rotation_secret, s.rotation_started_at, serverNow)
      : null;
    return {
      eventId: id,
      title: e.title,
      state: state === 'available' && s?.code_mode === 'static' ? 'legacy' : state,
      serverNow,
      intervalMs: ATTENDANCE_INTERVAL_MS,
      code: code?.code ?? null,
      validFrom: code?.validFrom ?? null,
      expiresAt: code
        ? Math.min(
            code.expiresAt,
            new Date(s.closes_at).getTime(),
            e.ends_at ? new Date(e.ends_at).getTime() : Infinity,
          )
        : null,
      opensAt: s?.opens_at ?? null,
      closesAt:
        s?.closes_at && e.ends_at
          ? new Date(
              Math.min(new Date(s.closes_at).getTime(), new Date(e.ends_at).getTime()),
            ).toISOString()
          : (s?.closes_at ?? null),
      attendanceUrl: config.APP_ORIGIN + '/?presenca=' + id,
    };
  });
  app.get('/api/presenca/:id/minha-inscricao', async (req) => {
    const eventId = idOf(req.params),
      viewer = await signedIn(db, req.cookies[SESSION_COOKIE]);
    const row = (
      await db.query(
        `SELECT r.id FROM registrations r JOIN participants t ON t.id=r.participant_id
      WHERE r.event_id=$1 AND t.person_id=$2 ORDER BY (r.status='confirmed') DESC,r.created_at DESC,r.id DESC LIMIT 1`,
        [eventId, viewer.personId],
      )
    ).rows[0];
    ensure(
      row,
      404,
      'Você não possui inscrição neste evento. Confira a conta utilizada para entrar.',
    );
    const { r } = await ownRegistration(db, req.cookies[SESSION_COOKIE], row.id);
    ensure(
      r.rotating_attendance_enabled,
      409,
      'Este evento não usa confirmação de presença por código.',
      'ATTENDANCE_DISABLED',
    );
    return { registrationId: r.id, title: r.title, status: r.status };
  });
  app.post('/api/eventos/:id/presenca/encerrar', async (req) => {
    const id = idOf(req.params);
    const b = z
      .object({
        expectedVersion: z.number().int().positive(),
        reason: z.string().trim().min(5).max(500),
      })
      .strict()
      .parse(req.body);
    return catalogWrite(
      db,
      req,
      async (client, ctx) => {
        const s = (
          await client.query(
            'SELECT ats.*,e.starts_at FROM event_attendance_settings ats JOIN events e ON e.id=ats.event_id WHERE ats.event_id=$1',
            [id],
          )
        ).rows[0];
        ensure(s, 404, 'Configure a presença deste evento primeiro.');
        if (s.finalized_at) return { ok: true, replayed: true };
        ensure(
          s.version === b.expectedVersion,
          409,
          'A configuração mudou. Reabra a gestão da presença.',
          'ATTENDANCE_CHANGED',
        );
        ensure(
          s.starts_at <= new Date() && s.opens_at <= new Date(),
          409,
          'Aguarde o início do evento e da confirmação de presença para encerrar.',
        );
        await client.query(
          'UPDATE event_attendance_settings SET finalized_at=now(),finalized_by=$2,version=version+1,updated_at=now(),updated_by=$2 WHERE event_id=$1',
          [id, ctx.personId],
        );
        await audit(client, ctx, 'attendance.finalized', 'event', id, { reason: b.reason });
        return { ok: true, replayed: false };
      },
      (client) => client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [id]),
    );
  });
  app.get('/api/minhas-inscricoes/:id/presenca', async (req) => {
    const { r } = await ownRegistration(db, req.cookies[SESSION_COOKIE], idOf(req.params));
    const s = (
      await db.query(`SELECT ${settingsFields} FROM event_attendance_settings WHERE event_id=$1`, [
        r.event_id,
      ])
    ).rows[0];
    return ownState(r, s);
  });
  app.post('/api/minhas-inscricoes/:id/presenca', async (req) => {
    const id = idOf(req.params),
      b = z.object({ code: codeInput }).strict().parse(req.body);
    const result = await transaction(db, async (client) => {
      const { r, viewer } = await ownRegistration(client, req.cookies[SESSION_COOKIE], id, true);
      if (r.confirmed_at) return { confirmedAt: r.confirmed_at, replayed: true };
      const s = (
        await client.query('SELECT * FROM event_attendance_settings WHERE event_id=$1', [
          r.event_id,
        ])
      ).rows[0];
      ensure(
        ownState(r, s).state === 'available',
        409,
        'A confirmação de presença não está disponível para esta inscrição.',
        'ATTENDANCE_UNAVAILABLE',
      );
      const attempt = (
        await client.query(
          'SELECT * FROM event_attendance_attempts WHERE event_id=$1 AND person_id=$2',
          [r.event_id, viewer.personId],
        )
      ).rows[0];
      const fresh = attempt && new Date(attempt.window_started_at).getTime() > Date.now() - 600000;
      if (fresh && attempt.failures >= 5) return { denied: true, limited: true };
      const rotating =
        s.code_mode === 'rotating'
          ? rotatingAttendanceCode(s.rotation_secret, s.rotation_started_at)
          : null;
      const valid =
        s.code_mode === 'rotating'
          ? Boolean(
              rotating &&
                /^\d{6}$/.test(b.code) &&
                timingSafeEqual(Buffer.from(rotating.code), Buffer.from(b.code)),
            )
          : timingSafeEqual(
              Buffer.from(digest(s.code_salt, b.code), 'hex'),
              Buffer.from(s.code_hash, 'hex'),
            );
      if (!valid) {
        const failures = fresh ? attempt.failures + 1 : 1;
        await client.query(
          `INSERT INTO event_attendance_attempts(event_id,person_id,failures,window_started_at) VALUES($1,$2,$3,now())
          ON CONFLICT(event_id,person_id) DO UPDATE SET failures=$3,window_started_at=$4`,
          [r.event_id, viewer.personId, failures, fresh ? attempt.window_started_at : new Date()],
        );
        return { denied: true, limited: failures >= 5 };
      }
      const attendance = (
        await client.query(
          'INSERT INTO event_attendances(registration_id,event_id,confirmed_by,code_version)VALUES($1,$2,$3,$4) RETURNING confirmed_at',
          [id, r.event_id, viewer.personId, s.version],
        )
      ).rows[0];
      await audit(
        client,
        { personId: viewer.personId, membershipId: null, organizationId: r.organization_id },
        'attendance.confirmed',
        'registration',
        id,
        { eventId: r.event_id, codeVersion: s.version, codeMode: s.code_mode },
      );
      return { confirmedAt: attendance.confirmed_at, replayed: false };
    });
    // Falhas de código precisam ser confirmadas na transação para não zerar o limite de tentativas.
    ensure(
      !result.denied,
      result.limited ? 429 : 400,
      result.limited
        ? 'Limite de tentativas atingido. Aguarde 10 minutos antes de tentar novamente.'
        : 'Código de presença inválido ou expirado. Informe o código que está na tela do evento.',
      result.limited ? 'ATTENDANCE_RATE_LIMITED' : 'ATTENDANCE_CODE_INVALID',
    );
    return result;
  });
  app.get('/api/presencas/eventos', async (req) => {
    const ctx = await current(db, req),
      f = pagination.parse(req.query);
    const rows = (
      await db.query(
        `SELECT e.id,e.title,e.starts_at FROM events e WHERE e.title ILIKE $4
      AND($1::boolean OR EXISTS(SELECT 1 FROM registrations r WHERE r.event_id=e.id AND r.organization_id=$2 AND($3::uuid IS NULL OR r.sector_id=$3)))
      AND($1::boolean OR ${eventUpcomingSql} OR ${ownEvent('$7')}) ORDER BY e.starts_at DESC,e.id LIMIT $5 OFFSET $6`,
        [
          isGrgd(ctx),
          ctx.organizationId,
          ctx.sectorId,
          '%' + f.q + '%',
          f.limit + 1,
          f.offset,
          ctx.personId,
        ],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.get('/api/presencas/filtros', async (req) => {
    const ctx = await current(db, req);
    // Inclui órgãos/setores inativados que constam do histórico, sem ampliar o escopo.
    const organizations = (
      await db.query(
        `SELECT DISTINCT o.id,o.name FROM organizations o JOIN registrations r ON r.organization_id=o.id JOIN participants t ON t.id=r.participant_id JOIN events e ON e.id=r.event_id
      WHERE($1::boolean OR(r.organization_id=$2 AND($3::uuid IS NULL OR r.sector_id=$3))) AND ${historicalRows('$1', '$4')} ORDER BY o.name,o.id`,
        [isGrgd(ctx), ctx.organizationId, ctx.sectorId, ctx.personId],
      )
    ).rows;
    const sectors = (
      await db.query(
        `SELECT DISTINCT s.id,s.name,s.organization_id FROM sectors s JOIN registrations r ON r.sector_id=s.id JOIN participants t ON t.id=r.participant_id JOIN events e ON e.id=r.event_id
      WHERE($1::boolean OR(r.organization_id=$2 AND($3::uuid IS NULL OR r.sector_id=$3))) AND ${historicalRows('$1', '$4')} ORDER BY s.name,s.id`,
        [isGrgd(ctx), ctx.organizationId, ctx.sectorId, ctx.personId],
      )
    ).rows;
    return { organizations, sectors };
  });
  app.get('/api/presencas/impressao.css', async (req, reply) => {
    await current(db, req);
    return reply.type('text/css').send(attendancePrintCss);
  });
  app.get('/api/presencas/acompanhamento', async (req) => {
    const ctx = await current(db, req),
      f = z.object({ eventId: z.string().uuid() }).parse(req.query);
    const event = (
      await db.query(
        `SELECT e.id,e.title,e.starts_at,e.ends_at,${eventEndSql} AS effective_ends_at,e.status,ats.opens_at,ats.closes_at,ats.finalized_at
      FROM events e LEFT JOIN event_attendance_settings ats ON ats.event_id=e.id WHERE e.id=$1 AND ($2::boolean OR EXISTS(SELECT 1 FROM registrations r WHERE r.event_id=e.id AND r.organization_id=$3 AND ($4::uuid IS NULL OR r.sector_id=$4))) AND($2::boolean OR ${eventUpcomingSql} OR ${ownEvent('$5')})`,
        [f.eventId, isGrgd(ctx), ctx.organizationId, ctx.sectorId, ctx.personId],
      )
    ).rows[0];
    ensure(event, 404, 'Evento não encontrado no seu acesso.');
    const counts = (
      await db.query(
        `SELECT count(*) FILTER(WHERE r.status='confirmed')::int AS registered,count(*) FILTER(WHERE r.status='confirmed' AND ${effectiveAttendedBoolSql})::int AS present ${reportFrom} ${reportWhere}`,
        reportParams(ctx, { eventId: f.eventId, q: '' }),
      )
    ).rows[0];
    return {
      event: {
        ...event,
        lifecycle: eventLifecycle({ ...event, ends_at: event.effective_ends_at }),
      },
      ...counts,
      percentage: counts.registered
        ? Math.round((counts.present * 1000) / counts.registered) / 10
        : 0,
      presence: !event.opens_at
        ? 'unconfigured'
        : event.finalized_at ||
            new Date(event.closes_at).getTime() <= Date.now() ||
            eventLifecycle({ ...event, ends_at: event.effective_ends_at }) === 'finished'
          ? 'closed'
          : new Date(event.opens_at).getTime() > Date.now()
            ? 'waiting'
            : 'available',
    };
  });
  app.get('/api/presencas/relatorio', async (req) => {
    const ctx = await current(db, req),
      f = reportFilters.merge(pagination).parse(req.query);
    const params = reportParams(ctx, f);
    return transaction(db, async (client) => {
      // Linhas e totais usam a mesma fotografia do banco durante confirmações concorrentes.
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      const rows = (
        await client.query(
          `${reportSelect} ${reportFrom} ${reportWhere} ORDER BY e.starts_at DESC,p.full_name,r.id LIMIT $10 OFFSET $11`,
          [...params, f.limit + 1, f.offset],
        )
      ).rows;
      const totals = (
        await client.query(
          `SELECT count(*)::integer AS total,
        count(*) FILTER(WHERE r.status='confirmed')::integer AS registered,
        count(*) FILTER(WHERE (${attendanceStatusSql})='present')::integer AS present,
        count(*) FILTER(WHERE (${attendanceStatusSql})='absent')::integer AS absent,
        count(*) FILTER(WHERE (${attendanceStatusSql})='pending')::integer AS pending,
        count(*) FILTER(WHERE r.status='cancelled')::integer AS cancelled ${reportFrom} ${reportWhere}`,
          params,
        )
      ).rows[0];
      const groups = (
        await client.query(
          `SELECT
        CASE WHEN GROUPING(e.id)=0 THEN 'events' WHEN GROUPING(o.id)=0 THEN 'organizations' ELSE 'sectors' END AS dimension,
        CASE WHEN GROUPING(e.id)=0 THEN e.id WHEN GROUPING(o.id)=0 THEN o.id ELSE s.id END AS id,
        CASE WHEN GROUPING(e.id)=0 THEN e.title WHEN GROUPING(o.id)=0 THEN o.name ELSE s.name || ' · ' || o.name END AS label,
        count(*) FILTER(WHERE r.status='confirmed')::int AS registered,
        count(*) FILTER(WHERE (${attendanceStatusSql})='present')::int AS present,
        count(*) FILTER(WHERE (${attendanceStatusSql})='absent')::int AS absent,
        count(*) FILTER(WHERE (${attendanceStatusSql})='pending')::int AS pending,
        count(*) FILTER(WHERE r.status='cancelled')::int AS cancelled
        ${reportFrom} ${reportWhere}
        GROUP BY GROUPING SETS ((e.id,e.title),(o.id,o.name),(s.id,s.name,o.name))
        ORDER BY registered DESC,label,id`,
          params,
        )
      ).rows;
      return {
        ...page(rows, f.limit, f.offset),
        totals,
        charts: {
          events: groups.filter((g) => g.dimension === 'events'),
          organizations: groups.filter((g) => g.dimension === 'organizations'),
          sectors: groups.filter((g) => g.dimension === 'sectors'),
        },
      };
    });
  });
  for (const [path, print] of [
    ['/api/presencas/exportar', false],
    ['/api/presencas/imprimir', true],
    ['/api/presencas/pdf', true],
  ] as const)
    app.post(path, async (req, reply) => {
      const f = reportFilters.strict().parse(req.body);
      const csv = await mutate(db, req, async (client, ctx) => {
        const rows = (
          await client.query(
            `${reportSelect} ${reportFrom} ${reportWhere} ORDER BY e.title,p.full_name,r.id LIMIT 5001`,
            reportParams(ctx, f),
          )
        ).rows;
        ensure(rows.length <= 5000, 422, 'A exportação supera 5.000 registros. Refine os filtros.');
        const emissionId = randomUUID();
        await audit(
          client,
          ctx,
          path.endsWith('/pdf')
            ? 'attendance.pdf_exported'
            : print
              ? 'attendance.printed'
              : 'attendance.exported',
          'export',
          emissionId,
          {
            filters: f,
            rows: rows.length,
          },
        );
        const labels: Record<string, string> = {
          present: 'Presente',
          absent: 'Ausente',
          pending: 'Aguardando confirmação',
          cancelled: 'Inscrição cancelada',
        };
        if (print) {
          const metadata = f.eventId
            ? (
                await client.query(
                  `SELECT e.*,p.full_name AS responsible_name FROM events e
              JOIN people p ON p.id=e.responsible_id WHERE e.id=$1 AND ($2::boolean OR EXISTS(
                SELECT 1 FROM registrations r WHERE r.event_id=e.id AND r.organization_id=$3 AND ($4::uuid IS NULL OR r.sector_id=$4))) AND($2::boolean OR ${eventUpcomingSql} OR ${ownEvent('$5')})`,
                  [f.eventId, isGrgd(ctx), ctx.organizationId, ctx.sectorId, ctx.personId],
                )
              ).rows[0]
            : null;
          if (f.eventId) ensure(metadata, 404, 'Evento não encontrado no seu acesso.');
          const organization = f.organizationId
            ? (
                await client.query(
                  'SELECT name FROM organizations WHERE id=$1 AND ($2::boolean OR id=$3)',
                  [f.organizationId, isGrgd(ctx), ctx.organizationId],
                )
              ).rows[0]
            : null;
          const sector = f.sectorId
            ? (
                await client.query(
                  'SELECT name FROM sectors WHERE id=$1 AND ($2::boolean OR (organization_id=$3 AND ($4::uuid IS NULL OR id=$4)))',
                  [f.sectorId, isGrgd(ctx), ctx.organizationId, ctx.sectorId],
                )
              ).rows[0]
            : null;
          const report = {
            rows,
            metadata: metadata ? eventForAccess(metadata, isGrgd(ctx)) : null,
            emissionId,
            scope: isGrgd(ctx)
              ? 'Gestão PRGD/GRGD'
              : ctx.organizationName + (ctx.sectorId ? ' · Setor autorizado' : ''),
            filters: [
              f.eventId ? 'Evento: ' + metadata.title : 'Todos os eventos',
              f.organizationId
                ? 'Órgão: ' +
                  (organization?.name ?? f.organizationId + ' (sem registros no acesso)')
                : 'Todos os órgãos do acesso',
              f.sectorId
                ? 'Setor: ' + (sector?.name ?? f.sectorId + ' (sem registros no acesso)')
                : 'Todos os setores do acesso',
              f.attendance ? labels[f.attendance] : 'Todas as situações',
              f.q ? 'Busca: ' + f.q : '',
            ],
          };
          return path.endsWith('/pdf')
            ? attendancePdf({ ...report, emittedBy: ctx.name })
            : institutionalAttendanceReport(report);
        }
        return (
          '\ufeff' +
          [
            [
              'Evento',
              'Participante',
              'E-mail',
              'Órgão',
              'Setor',
              'Cargo',
              'Inscrição',
              'Presença',
              'Confirmada em (UTC)',
              'Relatório',
            ],
            ...rows.map((r) => [
              r.event_title,
              r.participant_name,
              r.work_email,
              r.organization_name,
              r.sector_name,
              r.job_title,
              r.status === 'confirmed' ? 'Confirmada' : 'Cancelada',
              labels[r.attendance_status],
              r.confirmed_at?.toISOString() ?? '',
              r.consolidated ? 'Consolidado' : 'Parcial',
            ]),
          ]
            .map((r) => r.map(csvCell).join(';'))
            .join('\r\n')
        );
      });
      if (path.endsWith('/pdf'))
        return reply
          .header('Content-Type', 'application/pdf')
          .header('Content-Disposition', 'attachment; filename="prgd-participacao.pdf"')
          .send(csv);
      if (print) return reply.header('Content-Type', 'text/html; charset=utf-8').send(csv);
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="prgd-presencas.csv"')
        .send(csv);
    });
}
