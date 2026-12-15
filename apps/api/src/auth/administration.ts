import type { FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { assertRecent, contextFor, viewerFor, type AccessContext } from './access.js';
import { requireModulePermission } from './permissions.js';
import { SESSION_COOKIE } from './session.js';
import { transaction } from '../db/database.js';
import { ensure } from '../shared/errors.js';

export async function adminContext(db: Pool | PoolClient, req: FastifyRequest, lock = false) {
  const ctx = await contextFor(db, await viewerFor(db, req.cookies[SESSION_COOKIE]), lock);
  ensure(ctx.role === 'admin', 403, 'Operação restrita à administração PRGD.');
  await requireModulePermission(db, ctx, 'acessos', lock ? 'edit' : 'view');
  return ctx;
}

/** Toda mudança de conta ou vínculo usa a mesma trava antes de conferir o autor. */
export async function changeAccess<T>(
  db: Pool,
  req: FastifyRequest,
  work: (client: PoolClient, ctx: AccessContext) => Promise<T>,
  { requireRecent = true } = {},
) {
  return transaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(1347569476, 1)');
    const ctx = await adminContext(client, req, true);
    if (requireRecent) assertRecent(ctx);
    return work(client, ctx);
  });
}

export async function staffContext(db: Pool | PoolClient, req: FastifyRequest, lock = false) {
  const ctx = await contextFor(db, await viewerFor(db, req.cookies[SESSION_COOKIE]), lock);
  ensure(
    ctx.role === 'admin' || ctx.role === 'grgd',
    403,
    'Operação restrita à administração PRGD e equipe GRGD.',
  );
  return ctx;
}

/** Serializa mudanças administrativas e verifica a sessão da equipe autorizada. */
export async function changeProfileAccess<T>(
  db: Pool,
  req: FastifyRequest,
  work: (client: PoolClient, ctx: AccessContext) => Promise<T>,
  { requireRecent = true } = {},
) {
  return transaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(1347569476, 1)');
    const ctx = await staffContext(client, req, true);
    if (requireRecent) assertRecent(ctx);
    return work(client, ctx);
  });
}
