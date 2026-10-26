import type { FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { contextFor, viewerFor, isGrgd, type AccessContext } from '../auth/access.js';
import { SESSION_COOKIE } from '../auth/session.js';
import { transaction } from '../db/database.js';
import { ensure } from '../shared/errors.js';

/** Ordem única: governança de acessos, catálogo e só então os bloqueios de contexto.
 * Evita upgrade de SHARE em órgão enquanto outra escrita aguarda a trava do catálogo.
 */
export async function catalogWrite<T>(
  db: Pool,
  req: FastifyRequest,
  work: (client: PoolClient, ctx: AccessContext) => Promise<T>,
) {
  return transaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(1347569476, 1)');
    await client.query('SELECT pg_advisory_xact_lock(73002110)');
    const ctx = await contextFor(
      client,
      await viewerFor(client, req.cookies[SESSION_COOKIE]),
      true,
    );
    ensure(isGrgd(ctx), 403, 'Operação restrita à administração PRGD e equipe GRGD.');
    return work(client, ctx);
  });
}
