import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { staffContext } from '../auth/administration.js';
import { ensure } from '../shared/errors.js';
import { eventEndSql } from './event-visibility.js';
import { effectiveAttendedBoolSql, manualCheckinJoinSql } from './attendance-rules.js';

/** Acompanhamento por evento com o registro de presença atualmente consolidado. */
export async function eventOrganizerReportRoutes(app: FastifyInstance, db: Pool) {
  app.get<{ Params: { id: string } }>('/api/eventos/:id/relatorios', async (req, reply) => {
    await staffContext(db, req);
    const id = z.uuid().parse(req.params.id);
    const {
      rows: [event],
    } = await db.query(
      `SELECT e.id,e.title,e.status,${eventEndSql} AS effective_ends_at,
        ats.finalized_at AS attendance_finalized_at,ats.closes_at AS attendance_closes_at
       FROM events e LEFT JOIN event_attendance_settings ats ON ats.event_id=e.id WHERE e.id=$1`,
      [id],
    );
    ensure(event, 404, 'Evento não encontrado.');
    const { rows } = await db.query<{
      organization_id: string;
      organization_name: string;
      registered: number;
      cancelled: number;
      present: number;
    }>(
      `SELECT o.id AS organization_id,o.name AS organization_name,
        count(*) FILTER (WHERE r.status='confirmed')::int AS registered,
        count(*) FILTER (WHERE r.status='cancelled')::int AS cancelled,
        count(*) FILTER (WHERE r.status='confirmed' AND ${effectiveAttendedBoolSql})::int AS present
       FROM registrations r JOIN organizations o ON o.id=r.organization_id
       LEFT JOIN event_attendances a ON a.registration_id=r.id
       ${manualCheckinJoinSql}
       WHERE r.event_id=$1 GROUP BY o.id,o.name ORDER BY o.name`,
      [id],
    );
    const registered = rows.reduce((sum, row) => sum + row.registered, 0);
    const present = rows.reduce((sum, row) => sum + row.present, 0);
    const closed =
      event.status === 'closed' ||
      Boolean(event.attendance_finalized_at) ||
      (event.attendance_closes_at &&
        new Date(event.attendance_closes_at).getTime() <= Date.now()) ||
      new Date(event.effective_ends_at).getTime() <= Date.now();
    reply.header('Cache-Control', 'private, no-store');
    return {
      event: { id: event.id, title: event.title },
      totals: {
        registered,
        present,
        absent: closed ? registered - present : null,
        cancelled: rows.reduce((sum, row) => sum + row.cancelled, 0),
      },
      organizations: rows.map((row) => ({
        id: row.organization_id,
        name: row.organization_name,
        registered: row.registered,
        present: row.present,
        absent: closed ? row.registered - row.present : null,
        cancelled: row.cancelled,
      })),
    };
  });
}
