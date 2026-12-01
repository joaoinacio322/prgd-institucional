import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { staffContext } from '../auth/administration.js';
import { ensure } from '../shared/errors.js';
import { eventUpcomingSql } from './event-visibility.js';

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

export async function eventCredentialingRoutes(app: FastifyInstance, db: Pool) {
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
}
