import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { staffContext } from '../auth/administration.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { catalogWrite } from './catalog-write.js';
import { dateInRecife, scheduledDays, type EventScheduleRecord } from './event-schedule.js';

const activitySchema = z.strictObject({
  id: z.uuid(),
  title: z.string().trim().min(1).max(160),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  speakers: z.string().trim().max(240),
  room: z.string().trim().max(120),
  visible: z.boolean(),
});
const activityList = z.array(activitySchema).max(120);
const updateProgram = z.strictObject({
  expectedRevision: z.number().int().nonnegative(),
  activities: activityList,
});
export type Activity = z.infer<typeof activitySchema>;

export function ensureProgramFits(activities: Activity[], event: EventScheduleRecord) {
  const windows = new Map(scheduledDays(event).map((day) => [dateInRecife(day.startsAt), day]));
  for (const activity of activities) {
    const day = windows.get(dateInRecife(activity.startsAt));
    const start = Date.parse(activity.startsAt);
    const end = Date.parse(activity.endsAt);
    const limit = day?.endsAt ?? (day && dateInRecife(day.startsAt) + 'T23:59:59.999-03:00');
    ensure(
      day && limit && start < end && start >= Date.parse(day.startsAt) && end <= Date.parse(limit),
      400,
      `Confira o dia e o horário de “${activity.title}” na programação. A atividade precisa caber no horário do evento.`,
      'PROGRAM_OUTSIDE_EVENT',
    );
  }
}

export async function programFor(db: Pool | PoolClient, eventId: string) {
  const {
    rows: [program],
  } = await db.query<{ revision: number; activities: Activity[] }>(
    'SELECT revision,activities FROM event_programs WHERE event_id=$1',
    [eventId],
  );
  return program ?? { revision: 0, activities: [] };
}

export async function eventProgramRoutes(app: FastifyInstance, db: Pool) {
  app.get<{ Params: { id: string } }>('/api/eventos/:id/programacao', async (req) => {
    await staffContext(db, req);
    const id = z.uuid().parse(req.params.id);
    const {
      rows: [event],
    } = await db.query<EventScheduleRecord>(
      'SELECT starts_at,ends_at,additional_days,day_schedule FROM events WHERE id=$1',
      [id],
    );
    ensure(event, 404, 'Evento não encontrado.');
    return { ...(await programFor(db, id)), days: scheduledDays(event) };
  });

  app.post<{ Params: { id: string } }>(
    '/api/eventos/:id/programacao',
    { bodyLimit: 262144 },
    async (req) => {
      const id = z.uuid().parse(req.params.id);
      const { expectedRevision, activities } = updateProgram.parse(req.body);
      ensure(
        new Set(activities.map((activity) => activity.id)).size === activities.length,
        400,
        'Há atividades repetidas.',
      );
      const ordered = activities.toSorted(
        (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
      );
      return catalogWrite(
        db,
        req,
        async (client, ctx) => {
          const {
            rows: [event],
          } = await client.query<EventScheduleRecord>(
            'SELECT starts_at,ends_at,additional_days,day_schedule FROM events WHERE id=$1',
            [id],
          );
          ensure(event, 404, 'Evento não encontrado.');
          const program = await programFor(client, id);
          ensure(
            program.revision === expectedRevision,
            409,
            'A programação mudou. Reabra esta seção antes de editar.',
            'PROGRAM_CHANGED',
          );
          ensureProgramFits(ordered, event);
          const revision = program.revision + 1;
          await client.query(
            `INSERT INTO event_programs(event_id,activities,revision) VALUES($1,$2,$3)
         ON CONFLICT(event_id) DO UPDATE SET activities=EXCLUDED.activities,revision=EXCLUDED.revision`,
            [id, JSON.stringify(ordered), revision],
          );
          await audit(client, ctx, 'event.program_updated', 'event', id, {
            revision,
            activities: ordered.length,
            visible: ordered.filter((activity) => activity.visible).length,
          });
          return { revision, activities: ordered, days: scheduledDays(event) };
        },
        (client) => client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [id]),
      );
    },
  );
}
