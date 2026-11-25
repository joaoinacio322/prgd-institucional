import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { ensure } from '../shared/errors.js';

export const doeStakeholdersPath = '/api/integracao/doe/stakeholders';

export async function doeStakeholderRoutes(app: FastifyInstance, db: Pool) {
  app.get<{ Querystring: Record<string, unknown> }>(
    doeStakeholdersPath,
    { exposeHeadRoute: false },
    async (req, reply) => {
      ensure(
        Object.keys(req.query).length === 0,
        400,
        'A consulta não aceita parâmetros.',
        'INVALID_INPUT',
      );
      // EXISTS mantém uma linha por pessoa, mesmo com vários órgãos elegíveis.
      const { rows } = await db.query<{ id: string; nomeCompleto: string }>(
        `SELECT p.id, p.full_name AS "nomeCompleto"
           FROM people p
          WHERE p.active AND EXISTS (
            SELECT 1 FROM stakeholders s
              JOIN organizations o ON o.id=s.organization_id AND o.active
             WHERE s.person_id=p.id
          )
          ORDER BY p.id`,
      );
      return reply.header('X-Stakeholder-Count', rows.length).send(rows);
    },
  );
}
