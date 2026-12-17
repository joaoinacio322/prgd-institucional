import { eventEndSql } from './event-visibility.js';
import type { PoolClient } from 'pg';
import { ensure } from '../shared/errors.js';

export const manualCheckinJoinSql = `LEFT JOIN LATERAL (
  SELECT action, created_at
  FROM event_checkin_events
  WHERE registration_id = r.id
  ORDER BY created_at DESC, id DESC
  LIMIT 1
) mc ON true`;

export const effectiveAttendedBoolSql = `(a.registration_id IS NOT NULL OR COALESCE(mc.action = 'checkin', false))`;
export const effectiveAttendedAtSql = `COALESCE(a.confirmed_at, CASE WHEN mc.action = 'checkin' THEN mc.created_at END)`;

/** Chamado sob bloqueio do evento, compartilhado com confirmar/encerrar presença. */
export async function assertAttendanceCancellation(client: PoolClient, registrationId: string) {
  const r = (
    await client.query(
      `SELECT ${effectiveAttendedBoolSql} AS attended,
    (s.finalized_at IS NOT NULL OR s.closes_at<=now() OR ${eventEndSql}<=now()) IS TRUE AS consolidated
    FROM registrations r JOIN events e ON e.id=r.event_id
    LEFT JOIN event_attendances a ON a.registration_id=r.id
    ${manualCheckinJoinSql}
    LEFT JOIN event_attendance_settings s ON s.event_id=r.event_id WHERE r.id=$1`,
      [registrationId],
    )
  ).rows[0];
  ensure(
    !r?.attended,
    409,
    'A presença já foi confirmada. A inscrição deve permanecer no histórico.',
    'ATTENDANCE_ALREADY_CONFIRMED',
  );
  ensure(
    !r?.consolidated,
    409,
    'O período de presença já terminou. A inscrição deve permanecer no relatório consolidado.',
    'ATTENDANCE_FINALIZED',
  );
}
