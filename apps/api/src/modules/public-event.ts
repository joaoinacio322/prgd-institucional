import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { ensure } from '../shared/errors.js';
import { eventUpcomingSql } from './event-visibility.js';

/** Projeção de divulgação: nunca reutilizar a resposta autenticada ou SELECT *. */
export async function publicEventRoutes(app: FastifyInstance, db: Pool) {
  app.get('/api/public/eventos/:id', async (req) => {
    const parsed = z
      .string()
      .uuid()
      .safeParse((req.params as { id: string }).id);
    ensure(parsed.success, 404, 'Evento indisponível.', 'EVENT_UNAVAILABLE');
    const event = (
      await db.query(
        `SELECT e.id,e.title,e.description,e.starts_at,e.ends_at,e.location,
        e.registration_opens_at,e.registration_closes_at,
        CASE WHEN e.status='open' AND e.registration_opens_at<=now() AND e.registration_closes_at>now()
          AND e.starts_at>now() THEN 'open'
          WHEN e.status='open' AND now()<e.registration_opens_at AND e.starts_at>now() THEN 'upcoming'
          ELSE 'closed' END AS registration_state
       FROM events e WHERE e.id=$1 AND e.audience='all'
         AND e.status IN ('open','closed') AND ${eventUpcomingSql}`,
        [parsed.data],
      )
    ).rows[0];
    ensure(event, 404, 'Evento indisponível.', 'EVENT_UNAVAILABLE');
    return { event };
  });
}
