import { eventEndSql } from './event-visibility.js';
import type { PoolClient } from 'pg';
import { ensure } from '../shared/errors.js';
/** Chamado sob bloqueio do evento, compartilhado com confirmar/encerrar presença. */
export async function assertAttendanceCancellation(client: PoolClient, registrationId: string) {
  const r = (
    await client.query(
      `SELECT a.registration_id AS attended,
    (s.finalized_at IS NOT NULL OR s.closes_at<=now() OR ${eventEndSql}<=now()) IS TRUE AS consolidated
    FROM registrations r JOIN events e ON e.id=r.event_id LEFT JOIN event_attendances a ON a.registration_id=r.id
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
