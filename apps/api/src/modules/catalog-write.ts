import type { FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { contextFor, viewerFor, isGrgd, type AccessContext } from '../auth/access.js';
import { SESSION_COOKIE } from '../auth/session.js';
import { transaction } from '../db/database.js';
import { ensure } from '../shared/errors.js';

/** Ordem única: governança, catálogo, registro de destino e contexto do autor.
 * O destino é bloqueado antes das linhas da pessoa para não disputar upgrades
 * com o cadastro profissional, que valida órgão/setor e depois atualiza a pessoa.
 */
export async function catalogWrite<T>(
  db: Pool,
  req: FastifyRequest,
  work: (client: PoolClient, ctx: AccessContext) => Promise<T>,
  lockTarget?: (client: PoolClient) => Promise<unknown>,
) {
  return transaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(1347569476, 1)');
    await client.query('SELECT pg_advisory_xact_lock(73002110)');
    const viewer = await viewerFor(client, req.cookies[SESSION_COOKIE]);
    const preliminary = await contextFor(client, viewer);
    ensure(isGrgd(preliminary), 403, 'Operação restrita à administração PRGD e equipe GRGD.');
    await lockTarget?.(client);
    const ctx = await contextFor(client, viewer, true);
    ensure(isGrgd(ctx), 403, 'Operação restrita à administração PRGD e equipe GRGD.');
    return work(client, ctx);
  });
}
