import { randomBytes, randomInt, randomUUID, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { staffContext } from '../auth/administration.js';
import type { Config } from '../config.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { smtpTransport } from '../shared/smtp.js';
import { catalogWrite } from './catalog-write.js';
import { eventUpcomingSql } from './event-visibility.js';

const derive = promisify(scrypt);
const ticketPrefix = 'PRGD1:';
export const ticketCode = (credential: string) => ticketPrefix + credential;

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
          const validatorUrl = `${config.APP_ORIGIN}/#eventos/${eventId}/credenciamento`;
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
}
