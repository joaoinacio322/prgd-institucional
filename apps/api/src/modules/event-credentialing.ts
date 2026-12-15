import { randomBytes, randomInt, randomUUID, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import QRCode from 'qrcode';
import { z } from 'zod';
import { contextFor, isGrgd, viewerFor, type AccessContext } from '../auth/access.js';
import { effectivePermissionsFor } from '../auth/permissions.js';
import { staffContext } from '../auth/administration.js';
import { SESSION_COOKIE } from '../auth/session.js';
import type { Config } from '../config.js';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { smtpTransport } from '../shared/smtp.js';
import {
  effectiveAttendedAtSql,
  effectiveAttendedBoolSql,
  manualCheckinJoinSql,
} from './attendance-rules.js';
import { catalogWrite } from './catalog-write.js';
import { scheduledDays, type EventScheduleRecord } from './event-schedule.js';
import { eventUpcomingSql } from './event-visibility.js';
import {
  readValidatorOperator,
  signValidatorOperatorCookie,
  VALIDATOR_OP_COOKIE,
  VALIDATOR_OP_TTL_SECONDS,
  validatorSecretSeed,
  verifyOperatorAccessCode,
  type ValidatorOperatorSession,
} from './validator-operator-auth.js';

const derive = promisify(scrypt);
const ticketPrefix = 'PRGD1:';
export const ticketCode = (credential: string) => ticketPrefix + credential;
const formatProtocol = (createdAt: Date | string, registrationId: string) =>
  `PRGD-${new Date(createdAt).getUTCFullYear()}-${registrationId.slice(0, 6).toUpperCase()}`;

const validatorScanSchema = z
  .strictObject({
    code: z.string().trim().min(1).max(120).optional(),
    registrationId: z.uuid().optional(),
  })
  .refine((v) => Boolean(v.code || v.registrationId), {
    message: 'Informe o código da credencial ou selecione o participante.',
  });

const operatorLoginSchema = z.strictObject({
  email: z.email().max(254),
  accessCode: z.string().trim().min(4).max(80),
});

type ValidatorActor =
  | { kind: 'staff'; ctx: AccessContext; delegated?: true }
  | { kind: 'operator'; op: ValidatorOperatorSession };

async function resolveValidatorActor(
  db: Pool | PoolClient,
  req: FastifyRequest,
  eventId: string,
  config?: Config,
  lockStaff = false,
): Promise<ValidatorActor> {
  if (req.cookies[SESSION_COOKIE]) {
    const viewer = await viewerFor(db, req.cookies[SESSION_COOKIE]);
    if (viewer) {
      const ctx = viewer.membershipId ? await contextFor(db, viewer, lockStaff) : null;
      const permissions = await effectivePermissionsFor(db, viewer.personId, ctx?.role);
      if (permissions.checkin.edit && permissions.scope === 'global') {
        if (ctx && isGrgd(ctx)) return { kind: 'staff', ctx };
        const enabled = (await db.query(
          "SELECT id FROM events WHERE id=$1 AND status='open' AND ticket_check_in_enabled",
          [eventId],
        )).rows[0];
        if (enabled) {
          return {
            kind: 'staff',
            delegated: true,
            ctx: {
              personId: viewer.personId,
              name: viewer.name,
              membershipId: '',
              organizationId: '',
              organizationName: '',
              sectorId: null,
              role: 'manager',
              tokenHash: viewer.tokenHash,
              authenticatedAt: viewer.authenticatedAt,
            },
          };
        }
      }
    }
  }
  const op = await readValidatorOperator(
    db,
    req.cookies[VALIDATOR_OP_COOKIE],
    eventId,
    validatorSecretSeed(config),
  );
  if (op) return { kind: 'operator', op };
  // Se houver sessão comum (não-GRGD) sem operador exclusivo, retornar 403 claro; senão 401
  if (req.cookies[SESSION_COOKIE]) {
    const viewer = await viewerFor(db, req.cookies[SESSION_COOKIE]);
    ensure(!viewer, 403, 'Acesso restrito à equipe de credenciamento deste evento.');
  }
  ensure(false, 401, 'Autenticação necessária para operar o validador.', 'AUTH_REQUIRED');
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const protocolPattern = /^PRGD-\d{4}-([0-9A-F]{6})$/i;

async function countEventPresent(client: Pool | PoolClient, eventId: string) {
  const {
    rows: [row],
  } = await client.query<{ count: string }>(
    `SELECT count(*) FROM registrations r
     LEFT JOIN event_attendances a ON a.registration_id=r.id
     ${manualCheckinJoinSql}
     WHERE r.event_id=$1 AND r.status='confirmed' AND ${effectiveAttendedBoolSql}`,
    [eventId],
  );
  return Number(row?.count ?? 0);
}

const validation = z.strictObject({
  code: z
    .string()
    .trim()
    .max(42)
    .transform((code) => (code.startsWith(ticketPrefix) ? code.slice(ticketPrefix.length) : code))
    .pipe(z.uuid()),
});

const createOperatorSchema = z.strictObject({
  station: z.string().trim().min(2).max(120),
  operatorName: z.string().trim().min(2).max(150),
  email: z.email().max(254),
  notifyEmail: z.boolean().default(true),
});

function buildEventAccessCode(fullName: string) {
  const parts = fullName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  let initials = 'XX';
  if (parts.length >= 2) {
    initials = (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  } else if (parts.length === 1 && parts[0].length >= 2) {
    initials = parts[0].slice(0, 2).toUpperCase();
  } else if (parts.length === 1) {
    initials = (parts[0][0] + 'X').toUpperCase();
  }
  const suffix = String(randomInt(100, 1000));
  return `PRGD_${initials}${suffix}@ati`;
}

async function hashAccessCode(code: string) {
  const salt = randomBytes(16).toString('hex');
  const derived = (await derive(code, salt, 64)) as Buffer;
  return `${salt}:${derived.toString('hex')}`;
}

export async function eventCredentialingRoutes(
  app: FastifyInstance,
  db: Pool,
  config?: Config,
) {
  app.post<{ Params: { id: string } }>(
    '/api/eventos/:id/credenciamento/verificar',
    { bodyLimit: 1024 },
    async (req, reply) => {
      await staffContext(db, req);
      const id = z.uuid().parse(req.params.id);
      const { code } = validation.parse(req.body);
      const {
        rows: [result],
      } = await db.query<{
        status: string;
        title: string;
        upcoming: boolean;
        ticket_check_in_enabled: boolean;
        registration_id: string | null;
        full_name: string | null;
      }>(
        `SELECT e.title,e.status,${eventUpcomingSql} AS upcoming,e.ticket_check_in_enabled,
        r.id AS registration_id,p.full_name
       FROM events e
       LEFT JOIN registrations r ON r.event_id=e.id AND r.ticket_credential=$2 AND r.status='confirmed'
       LEFT JOIN participants t ON t.id=r.participant_id
       LEFT JOIN people p ON p.id=t.person_id AND p.active
       WHERE e.id=$1`,
        [id, code],
      );
      ensure(result, 404, 'Evento não encontrado.');
      ensure(
        result.ticket_check_in_enabled && result.status === 'open' && result.upcoming,
        409,
        'O credenciamento individual está indisponível para este evento.',
        'TICKET_CHECK_IN_UNAVAILABLE',
      );
      ensure(
        result.registration_id && result.full_name,
        404,
        'Ingresso inválido ou sem inscrição confirmada para este evento.',
        'TICKET_NOT_CONFIRMED',
      );
      reply.header('Cache-Control', 'private, no-store');
      return {
        status: 'confirmed',
        participant: result.full_name,
        registrationId: result.registration_id,
        eventTitle: result.title,
      };
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/eventos/:id/credenciamento/operadores',
    async (req, reply) => {
      await staffContext(db, req);
      const eventId = z.uuid().parse(req.params.id);
      const {
        rows: [event],
      } = await db.query<{ id: string }>('SELECT id FROM events WHERE id=$1', [eventId]);
      ensure(event, 404, 'Evento não encontrado.');
      const { rows } = await db.query<{
        id: string;
        station: string;
        operator_name: string;
        email: string;
        display_code: string;
        notify_email: boolean;
        email_status: string;
        created_at: string;
      }>(
        `SELECT id,station,operator_name,email,display_code,notify_email,email_status,created_at
         FROM event_credentialing_operators
         WHERE event_id=$1 AND active
         ORDER BY created_at DESC`,
        [eventId],
      );
      reply.header('Cache-Control', 'private, no-store');
      return { items: rows };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/eventos/:id/credenciamento/operadores',
    async (req, reply) => {
      const eventId = z.uuid().parse(req.params.id);
      const body = createOperatorSchema.parse(req.body);
      const code = buildEventAccessCode(body.operatorName);
      const codeHash = await hashAccessCode(code);

      const created = await catalogWrite(
        db,
        req,
        async (client, ctx) => {
          const {
            rows: [event],
          } = await client.query<{ id: string; title: string }>(
            'SELECT id,title FROM events WHERE id=$1 FOR SHARE',
            [eventId],
          );
          ensure(event, 404, 'Evento não encontrado.');
          const opId = randomUUID();
          const initialEmailStatus = !body.notifyEmail
            ? 'skipped'
            : config?.SMTP_HOST && config?.SMTP_FROM
              ? 'pending'
              : 'not_configured';
          const {
            rows: [inserted],
          } = await client.query<{
            id: string;
            station: string;
            operator_name: string;
            email: string;
            display_code: string;
            notify_email: boolean;
            email_status: string;
            created_at: string;
          }>(
            `INSERT INTO event_credentialing_operators(
               id,event_id,station,operator_name,email,access_code_hash,display_code,notify_email,email_status,created_by
             ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
             RETURNING id,station,operator_name,email,display_code,notify_email,email_status,created_at`,
            [
              opId,
              eventId,
              body.station,
              body.operatorName,
              body.email.toLowerCase(),
              codeHash,
              code,
              body.notifyEmail,
              initialEmailStatus,
              ctx.personId,
            ],
          );
          await audit(client, ctx, 'event.credentialing_operator.created', 'event', eventId, {
            operatorId: opId,
            station: body.station,
            operatorName: body.operatorName,
            email: body.email.toLowerCase(),
            notifyEmail: body.notifyEmail,
          });
          return { operator: inserted, eventTitle: event.title };
        },
        (client) => client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [eventId]),
      );

      let finalStatus = created.operator.email_status;
      if (body.notifyEmail && config?.SMTP_HOST && config?.SMTP_FROM) {
        try {
          const transport = smtpTransport(config);
          const validatorUrl = `${config.APP_ORIGIN}/validador/${eventId}`;
          await transport.sendMail({
            from: config.SMTP_FROM,
            to: created.operator.email,
            subject: `Acesso ao credenciamento — ${created.eventTitle} (PRGD)`,
            text: [
              `Olá, ${created.operator.operator_name},`,
              '',
              `Você recebeu acesso exclusivo ao credenciamento do evento "${created.eventTitle}" (${created.operator.station}).`,
              `Link do validador: ${validatorUrl}`,
              `Senha do evento: ${created.operator.display_code}`,
              '',
              'Este acesso é válido apenas para o credenciamento deste evento.',
            ].join('\n'),
          });
          finalStatus = 'sent';
        } catch {
          finalStatus = 'failed';
        }
        await db.query(
          'UPDATE event_credentialing_operators SET email_status=$2 WHERE id=$1',
          [created.operator.id, finalStatus],
        );
      }

      reply.header('Cache-Control', 'private, no-store');
      return { ...created.operator, email_status: finalStatus };
    },
  );

  app.post<{ Params: { id: string; operatorId: string } }>(
    '/api/eventos/:id/credenciamento/operadores/:operatorId/revogar',
    async (req) => {
      const eventId = z.uuid().parse(req.params.id);
      const operatorId = z.uuid().parse(req.params.operatorId);
      return catalogWrite(
        db,
        req,
        async (client, ctx) => {
          const {
            rows: [row],
          } = await client.query<{ id: string; station: string; operator_name: string }>(
            `UPDATE event_credentialing_operators
             SET active=false, revoked_at=now()
             WHERE id=$1 AND event_id=$2 AND active
             RETURNING id,station,operator_name`,
            [operatorId, eventId],
          );
          ensure(row, 404, 'Perfil de credenciamento não encontrado ou já revogado.');
          await audit(client, ctx, 'event.credentialing_operator.revoked', 'event', eventId, {
            operatorId,
            station: row.station,
            operatorName: row.operator_name,
          });
          return { revoked: true };
        },
        (client) => client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [eventId]),
      );
    },
  );

  // Informações públicas mínimas do evento para a tela de acesso exclusivo ao validador
  app.get<{ Params: { id: string } }>(
    '/api/eventos/:id/validador/info',
    async (req, reply) => {
      const eventId = z.uuid().parse(req.params.id);
      const {
        rows: [event],
      } = await db.query<
        EventScheduleRecord & {
          id: string;
          title: string;
          location: string;
          venue_address: string | null;
          status: string;
          slug: string | null;
        }
      >(
        `SELECT e.id,e.title,e.location,e.venue_address,e.status,e.starts_at,e.ends_at,
                e.additional_days,e.day_schedule,
                CASE WHEN sc.published IS NOT NULL THEN sc.slug ELSE NULL END AS slug
         FROM events e
         LEFT JOIN event_showcases sc ON sc.event_id=e.id
         WHERE e.id=$1 AND e.status NOT IN ('draft','cancelled')`,
        [eventId],
      );
      ensure(event, 404, 'Evento não encontrado ou indisponível para credenciamento.');
      reply.header('Cache-Control', 'private, no-store');
      return {
        id: event.id,
        title: event.title,
        location: event.location,
        venueAddress: event.venue_address,
        status: event.status,
        slug: event.slug,
        days: scheduledDays(event),
      };
    },
  );

  // Autenticação isolada de operador exclusivo para o link do validador
  app.post<{ Params: { id: string } }>(
    '/api/eventos/:id/validador/entrar',
    { bodyLimit: 1024 },
    async (req, reply) => {
      const eventId = z.uuid().parse(req.params.id);
      const body = operatorLoginSchema.parse(req.body);

      const {
        rows: [event],
      } = await db.query<{ id: string; status: string }>(
        'SELECT id,status FROM events WHERE id=$1',
        [eventId],
      );
      ensure(event && !['draft', 'cancelled'].includes(event.status), 404, 'Evento não encontrado ou indisponível.');

      const {
        rows: [op],
      } = await db.query<{
        id: string;
        event_id: string;
        station: string;
        operator_name: string;
        email: string;
        access_code_hash: string;
        created_by: string;
      }>(
        `SELECT id,event_id,station,operator_name,email,access_code_hash,created_by
         FROM event_credentialing_operators
         WHERE event_id=$1 AND lower(email)=lower($2) AND active AND revoked_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1`,
        [eventId, body.email.trim()],
      );

      const validPassword = op ? await verifyOperatorAccessCode(body.accessCode, op.access_code_hash) : false;
      ensure(
        op && validPassword,
        401,
        'E-mail ou senha do evento inválidos, ou acesso revogado.',
        'INVALID_OPERATOR_CREDENTIALS',
      );

      const csrfToken = randomBytes(24).toString('base64url');
      const cookieVal = signValidatorOperatorCookie(
        op,
        csrfToken,
        validatorSecretSeed(config),
        VALIDATOR_OP_TTL_SECONDS,
      );

      await db.query(
        `INSERT INTO audit_events(id,actor_id,action,resource_type,resource_id,details)
         VALUES($1,$2,'event.credentialing_operator.login','event',$3,$4)`,
        [
          randomUUID(),
          op.created_by,
          eventId,
          JSON.stringify({ operatorId: op.id, station: op.station, operatorName: op.operator_name }),
        ],
      );

      reply.setCookie(VALIDATOR_OP_COOKIE, cookieVal, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: config?.NODE_ENV === 'production',
        maxAge: VALIDATOR_OP_TTL_SECONDS,
      });
      reply.header('Cache-Control', 'private, no-store');
      return {
        authenticated: true,
        csrfToken,
        operator: {
          id: op.id,
          station: op.station,
          operatorName: op.operator_name,
          email: op.email,
        },
      };
    },
  );

  // Encerrar sessão exclusiva do operador do validador
  app.post<{ Params: { id: string } }>(
    '/api/eventos/:id/validador/sair',
    async (_req, reply) => {
      reply.clearCookie(VALIDATOR_OP_COOKIE, { path: '/' });
      reply.header('Cache-Control', 'private, no-store');
      return { ok: true };
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/eventos/:id/validador/resumo',
    async (req, reply) => {
      const eventId = z.uuid().parse(req.params.id);
      const actor = await resolveValidatorActor(db, req, eventId, config);
      const {
        rows: [event],
      } = await db.query<
        EventScheduleRecord & {
          id: string;
          title: string;
          location: string;
          venue_address: string | null;
          status: string;
          ticket_check_in_enabled: boolean;
          attendance_finalized: boolean;
          slug: string | null;
        }
      >(
        `SELECT e.id,e.title,e.location,e.venue_address,e.status,e.starts_at,e.ends_at,
                e.additional_days,e.day_schedule,e.ticket_check_in_enabled,
                (ats.finalized_at IS NOT NULL) IS TRUE AS attendance_finalized,
                CASE WHEN sc.published IS NOT NULL THEN sc.slug ELSE NULL END AS slug
         FROM events e
         LEFT JOIN event_attendance_settings ats ON ats.event_id=e.id
         LEFT JOIN event_showcases sc ON sc.event_id=e.id
         WHERE e.id=$1`,
        [eventId],
      );
      ensure(event, 404, 'Evento não encontrado.');

      const {
        rows: [countsRow],
      } = await db.query<{ confirmed: string }>(
        `SELECT count(*) AS confirmed FROM registrations WHERE event_id=$1 AND status='confirmed'`,
        [eventId],
      );
      const present = await countEventPresent(db, eventId);

      const { rows: recentRows } = await db.query<{
        registration_id: string;
        registration_created_at: Date;
        ticket_credential: string;
        full_name: string;
        organization_name: string;
        organization_code: string;
        job_title: string | null;
        attended_at: Date;
        source: string;
      }>(
        `SELECT r.id AS registration_id,r.created_at AS registration_created_at,r.ticket_credential,
                p.full_name,o.name AS organization_name,o.code AS organization_code,
                COALESCE(NULLIF(pp.job_title,''), NULLIF(t.job_title,'')) AS job_title,
                ${effectiveAttendedAtSql} AS attended_at,
                CASE WHEN a.confirmed_at IS NOT NULL THEN 'autocheckin' ELSE 'validador' END AS source
         FROM registrations r
         JOIN participants t ON t.id=r.participant_id
         JOIN people p ON p.id=t.person_id
         JOIN organizations o ON o.id=r.organization_id
         LEFT JOIN professional_profiles pp ON pp.person_id=t.person_id
         LEFT JOIN event_attendances a ON a.registration_id=r.id
         ${manualCheckinJoinSql}
         WHERE r.event_id=$1 AND r.status='confirmed' AND ${effectiveAttendedBoolSql}
         ORDER BY ${effectiveAttendedAtSql} DESC
         LIMIT 20`,
        [eventId],
      );

      const recent = await Promise.all(
        recentRows.map(async (row, index) => {
          const credCode = ticketCode(row.ticket_credential);
          return {
            registrationId: row.registration_id,
            participantName: row.full_name,
            organizationName: row.organization_name,
            organizationCode: row.organization_code,
            jobTitle: row.job_title || '',
            protocol: formatProtocol(row.registration_created_at, row.registration_id),
            credentialCode: credCode,
            qr: index === 0 ? await QRCode.toDataURL(credCode, { width: 256, margin: 2 }) : null,
            attendedAt: row.attended_at,
            source: row.source,
          };
        }),
      );

      reply.header('Cache-Control', 'private, no-store');
      return {
        operatorSession:
          actor.kind === 'operator'
            ? {
                mode: 'operator' as const,
                station: actor.op.station,
                operatorName: actor.op.operatorName,
                email: actor.op.email,
                csrfToken: actor.op.csrfToken,
              }
            : { mode: actor.delegated ? 'delegated' as const : 'staff' as const },
        event: {
          id: event.id,
          title: event.title,
          location: event.location,
          venueAddress: event.venue_address,
          status: event.status,
          ticketCheckInEnabled: event.ticket_check_in_enabled,
          attendanceFinalized: event.attendance_finalized,
          slug: event.slug,
          days: scheduledDays(event),
        },
        counts: {
          confirmed: Number(countsRow?.confirmed ?? 0),
          present,
        },
        recent,
      };
    },
  );

  app.get<{ Params: { id: string }; Querystring: { q?: string } }>(
    '/api/eventos/:id/validador/buscar',
    async (req, reply) => {
      const eventId = z.uuid().parse(req.params.id);
      await resolveValidatorActor(db, req, eventId, config);
      const q = z.string().trim().max(120).default('').parse(req.query?.q ?? '');
      const {
        rows: [event],
      } = await db.query<{ id: string }>('SELECT id FROM events WHERE id=$1', [eventId]);
      ensure(event, 404, 'Evento não encontrado.');

      const pattern = `%${q}%`;
      const { rows } = await db.query<{
        registration_id: string;
        registration_created_at: Date;
        ticket_credential: string;
        full_name: string;
        work_email: string | null;
        registration_number: string | null;
        organization_name: string;
        organization_code: string;
        job_title: string | null;
        attended_at: Date | null;
      }>(
        `SELECT r.id AS registration_id,r.created_at AS registration_created_at,r.ticket_credential,
                p.full_name,
                COALESCE(NULLIF(pp.work_email,''), NULLIF(t.work_email,'')) AS work_email,
                COALESCE(NULLIF(pp.registration_number,''), NULLIF(t.registration_number,'')) AS registration_number,
                o.name AS organization_name,o.code AS organization_code,
                COALESCE(NULLIF(pp.job_title,''), NULLIF(t.job_title,'')) AS job_title,
                ${effectiveAttendedAtSql} AS attended_at
         FROM registrations r
         JOIN participants t ON t.id=r.participant_id
         JOIN people p ON p.id=t.person_id AND p.active
         JOIN organizations o ON o.id=r.organization_id
         LEFT JOIN professional_profiles pp ON pp.person_id=t.person_id
         LEFT JOIN event_attendances a ON a.registration_id=r.id
         ${manualCheckinJoinSql}
         WHERE r.event_id=$1 AND r.status='confirmed'
           AND ($2 = '' OR p.full_name ILIKE $3 OR COALESCE(pp.work_email,'') ILIKE $3
                OR COALESCE(t.work_email,'') ILIKE $3 OR COALESCE(pp.registration_number,'') ILIKE $3
                OR COALESCE(t.registration_number,'') ILIKE $3 OR o.name ILIKE $3 OR o.code ILIKE $3
                OR r.ticket_credential::text ILIKE $3 OR r.id::text ILIKE $3)
         ORDER BY p.full_name ASC
         LIMIT 12`,
        [eventId, q, pattern],
      );

      reply.header('Cache-Control', 'private, no-store');
      return {
        items: rows.map((row) => ({
          registrationId: row.registration_id,
          participantName: row.full_name,
          workEmail: row.work_email || '',
          registrationNumber: row.registration_number || '',
          organizationName: row.organization_name,
          organizationCode: row.organization_code,
          jobTitle: row.job_title || '',
          protocol: formatProtocol(row.registration_created_at, row.registration_id),
          credentialCode: ticketCode(row.ticket_credential),
          checkedIn: Boolean(row.attended_at),
          attendedAt: row.attended_at,
        })),
      };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/eventos/:id/validador/validar',
    { bodyLimit: 2048 },
    async (req, reply) => {
      const eventId = z.uuid().parse(req.params.id);
      const body = validatorScanSchema.parse(req.body);

      const outcome = await transaction(db, async (client) => {
        await client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [eventId]);
        const actor = await resolveValidatorActor(client, req, eventId, config, true);

        const {
          rows: [event],
        } = await client.query<{
          id: string;
          title: string;
          status: string;
          attendance_finalized: boolean;
        }>(
          `SELECT e.id,e.title,e.status,(ats.finalized_at IS NOT NULL) IS TRUE AS attendance_finalized
           FROM events e
           LEFT JOIN event_attendance_settings ats ON ats.event_id=e.id
           WHERE e.id=$1`,
          [eventId],
        );
        ensure(event, 404, 'Evento não encontrado.');
        ensure(
          !['draft', 'cancelled'].includes(event.status),
          409,
          'O validador não está disponível para eventos em rascunho ou cancelados.',
        );
        ensure(
          !event.attendance_finalized,
          409,
          'A presença deste evento já foi encerrada definitivamente.',
          'ATTENDANCE_FINALIZED',
        );

        type RegRow = {
          registration_id: string;
          registration_created_at: Date;
          ticket_credential: string;
          full_name: string;
          organization_name: string;
          organization_code: string;
          job_title: string | null;
          code_confirmed_at: Date | null;
          manual_action: string | null;
          manual_at: Date | null;
        };

        const baseSelect = `
          SELECT r.id AS registration_id,r.created_at AS registration_created_at,r.ticket_credential,
                 p.full_name,o.name AS organization_name,o.code AS organization_code,
                 COALESCE(NULLIF(pp.job_title,''), NULLIF(t.job_title,'')) AS job_title,
                 a.confirmed_at AS code_confirmed_at,mc.action AS manual_action,mc.created_at AS manual_at
          FROM registrations r
          JOIN participants t ON t.id=r.participant_id
          JOIN people p ON p.id=t.person_id AND p.active
          JOIN organizations o ON o.id=r.organization_id
          LEFT JOIN professional_profiles pp ON pp.person_id=t.person_id
          LEFT JOIN event_attendances a ON a.registration_id=r.id
          ${manualCheckinJoinSql}
        `;

        let reg: RegRow | undefined;
        if (body.registrationId) {
          reg = (
            await client.query<RegRow>(
              `${baseSelect} WHERE r.event_id=$1 AND r.id=$2 AND r.status='confirmed' FOR UPDATE OF r`,
              [eventId, body.registrationId],
            )
          ).rows[0];
        } else if (body.code) {
          const raw = body.code.trim();
          const stripped = raw.toUpperCase().startsWith(ticketPrefix)
            ? raw.slice(ticketPrefix.length).trim()
            : raw;
          if (uuidPattern.test(stripped)) {
            reg = (
              await client.query<RegRow>(
                `${baseSelect} WHERE r.event_id=$1 AND (r.ticket_credential=$2 OR r.id=$2) AND r.status='confirmed' FOR UPDATE OF r`,
                [eventId, stripped.toLowerCase()],
              )
            ).rows[0];
          } else {
            const protoMatch = protocolPattern.exec(raw);
            if (protoMatch) {
              reg = (
                await client.query<RegRow>(
                  `${baseSelect} WHERE r.event_id=$1 AND UPPER(LEFT(r.id::text, 6))=$2 AND r.status='confirmed' ORDER BY r.created_at DESC LIMIT 1 FOR UPDATE OF r`,
                  [eventId, protoMatch[1].toUpperCase()],
                )
              ).rows[0];
            }
          }
        }

        if (!reg) {
          const presentCount = await countEventPresent(client, eventId);
          const displayInput = body.code || body.registrationId || '';
          return {
            outcome: 'not_found' as const,
            inputCode: displayInput,
            message: `O código ${displayInput} não possui inscrição ativa neste evento ou pertence a outro evento.`,
            presentCount,
          };
        }

        const credCode = ticketCode(reg.ticket_credential);
        const protocol = formatProtocol(reg.registration_created_at, reg.registration_id);
        const existingAt =
          reg.code_confirmed_at ?? (reg.manual_action === 'checkin' ? reg.manual_at : null);

        if (existingAt) {
          const presentCount = await countEventPresent(client, eventId);
          return {
            outcome: 'already' as const,
            registrationId: reg.registration_id,
            participantName: reg.full_name,
            organizationName: reg.organization_name,
            organizationCode: reg.organization_code,
            jobTitle: reg.job_title || '',
            protocol,
            credentialCode: credCode,
            qr: await QRCode.toDataURL(credCode, { width: 256, margin: 2 }),
            attendedAt: existingAt,
            presentCount,
          };
        }

        const actorPersonId = actor.kind === 'staff' ? actor.ctx.personId : actor.op.createdBy;
        const {
          rows: [inserted],
        } = await client.query<{ created_at: Date }>(
          `INSERT INTO event_checkin_events(id,registration_id,event_id,action,actor_id)
           VALUES($1,$2,$3,'checkin',$4) RETURNING created_at`,
          [randomUUID(), reg.registration_id, eventId, actorPersonId],
        );

        const auditDetails = {
          eventId,
          via: body.registrationId ? 'manual_search' : 'qr_code',
          ...(actor.kind === 'operator'
            ? {
                operatorId: actor.op.opId,
                station: actor.op.station,
                operatorName: actor.op.operatorName,
              }
            : {}),
        };
        if (actor.kind === 'staff') {
          await audit(client, {
            personId: actor.ctx.personId,
            membershipId: actor.ctx.membershipId || null,
            organizationId: actor.ctx.organizationId || null,
          }, 'attendance.validator_confirmed', 'registration', reg.registration_id, auditDetails);
        } else {
          await client.query(
            `INSERT INTO audit_events(id,actor_id,action,resource_type,resource_id,details)
             VALUES($1,$2,'attendance.validator_confirmed','registration',$3,$4)`,
            [randomUUID(), actor.op.createdBy, reg.registration_id, JSON.stringify(auditDetails)],
          );
        }

        const presentCount = await countEventPresent(client, eventId);
        return {
          outcome: 'valid' as const,
          registrationId: reg.registration_id,
          participantName: reg.full_name,
          organizationName: reg.organization_name,
          organizationCode: reg.organization_code,
          jobTitle: reg.job_title || '',
          protocol,
          credentialCode: credCode,
          qr: await QRCode.toDataURL(credCode, { width: 256, margin: 2 }),
          attendedAt: inserted.created_at,
          presentCount,
        };
      });

      reply.header('Cache-Control', 'private, no-store');
      return outcome;
    },
  );
}
