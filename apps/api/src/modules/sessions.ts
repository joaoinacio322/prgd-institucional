import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { viewerFor, assertRecent, type Viewer } from '../auth/access.js';
import { adminContext, changeAccess } from '../auth/administration.js';
import { SESSION_COOKIE } from '../auth/session.js';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { pagination, page } from './catalogs.js';

async function signedIn(db: Pool | PoolClient, req: FastifyRequest) {
  const v = await viewerFor(db, req.cookies[SESSION_COOKIE]);
  ensure(v, 401, 'Entre novamente para consultar suas sessões.', 'AUTH_REQUIRED');
  return v;
}
async function ownChange<T>(
  db: Pool,
  req: FastifyRequest,
  work: (c: PoolClient, v: Viewer) => Promise<T>,
) {
  return transaction(db, async (c) => {
    // Mesma ordem das alterações administrativas, inclusive bloqueio de conta.
    await c.query('SELECT pg_advisory_xact_lock(1347569476, 1)');
    const v = await signedIn(c, req);
    return work(c, v);
  });
}
async function actor(c: PoolClient, v: Viewer) {
  const m = (
    await c.query('SELECT id,organization_id FROM memberships WHERE id=$1 AND person_id=$2', [
      v.membershipId,
      v.personId,
    ])
  ).rows[0];
  return {
    personId: v.personId,
    membershipId: m?.id ?? null,
    organizationId: m?.organization_id ?? null,
  };
}
const sessionSelect = `SELECT se.id,se.created_at,se.expires_at,se.authenticated_at,
  o.name AS organization_name,m.role,(se.token_hash=$2) AS is_current
  FROM sessions se LEFT JOIN memberships m ON m.id=se.active_membership_id
  LEFT JOIN organizations o ON o.id=m.organization_id
  WHERE se.person_id=$1 AND se.expires_at>now() ORDER BY se.created_at DESC,se.id DESC LIMIT $3 OFFSET $4`;

export async function sessionRoutes(app: FastifyInstance, db: Pool) {
  app.get('/api/sessoes', async (req) => {
    const v = await signedIn(db, req),
      f = pagination.parse(req.query);
    return page(
      (await db.query(sessionSelect, [v.personId, v.tokenHash, f.limit + 1, f.offset])).rows,
      f.limit,
      f.offset,
    );
  });
  app.post('/api/sessoes/outras/encerrar', async (req) => {
    z.object({}).strict().parse(req.body);
    return ownChange(db, req, async (c, v) => {
      assertRecent(v);
      // Invalida também autenticações iniciadas antes desta ação; a sessão atual permanece.
      await c.query(
        'UPDATE access_accounts SET login_not_before=clock_timestamp() WHERE person_id=$1',
        [v.personId],
      );
      const ended = await c.query(
        'DELETE FROM sessions WHERE person_id=$1 AND token_hash<>$2 RETURNING id',
        [v.personId, v.tokenHash],
      );
      await c.query('DELETE FROM login_flows WHERE target_person_id=$1', [v.personId]);
      await audit(c, await actor(c, v), 'sessions.others_ended', 'account', v.personId, {
        personId: v.personId,
        closedSessions: ended.rows.length,
      });
      return { closedSessions: ended.rows.length };
    });
  });
  app.post('/api/sessoes/:id/encerrar', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    z.object({}).strict().parse(req.body);
    return ownChange(db, req, async (c, v) => {
      const target = (
        await c.query(
          'SELECT token_hash FROM sessions WHERE id=$1 AND person_id=$2 AND expires_at>now() FOR UPDATE',
          [id, v.personId],
        )
      ).rows[0];
      ensure(target, 404, 'Sessão não encontrada.');
      const current = target.token_hash === v.tokenHash;
      if (!current) assertRecent(v);
      await c.query('DELETE FROM sessions WHERE id=$1 AND person_id=$2', [id, v.personId]);
      await audit(c, await actor(c, v), 'session.ended', 'session', id, {
        personId: v.personId,
        currentSession: current,
      });
      return { ok: true, currentSession: current };
    });
  });
  app.get('/api/contas/:id/sessoes', async (req) => {
    const ctx = await adminContext(db, req),
      id = z
        .string()
        .uuid()
        .parse((req.params as { id: string }).id),
      f = pagination.parse(req.query);
    ensure(
      (await db.query('SELECT person_id FROM access_accounts WHERE person_id=$1', [id])).rows[0],
      404,
      'Conta não encontrada.',
    );
    return page(
      (await db.query(sessionSelect, [id, ctx.tokenHash, f.limit + 1, f.offset])).rows,
      f.limit,
      f.offset,
    );
  });
  app.post('/api/contas/:id/sessoes/encerrar', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const body = z
      .object({ reason: z.string().trim().min(3).max(300) })
      .strict()
      .parse(req.body);
    return changeAccess(db, req, async (c, ctx) => {
      ensure(
        id !== ctx.personId,
        409,
        'Use Minhas sessões para revisar a própria conta.',
        'SELF_ACCOUNT_CHANGE_DENIED',
      );
      ensure(
        (
          await c.query(
            'UPDATE access_accounts SET login_not_before=clock_timestamp() WHERE person_id=$1 RETURNING person_id',
            [id],
          )
        ).rows[0],
        404,
        'Conta não encontrada.',
      );
      const ended = await c.query('DELETE FROM sessions WHERE person_id=$1 RETURNING id', [id]);
      await c.query('DELETE FROM login_flows WHERE target_person_id=$1', [id]);
      await audit(c, ctx, 'account.sessions_ended', 'account', id, {
        personId: id,
        closedSessions: ended.rows.length,
        reason: body.reason,
      });
      return { closedSessions: ended.rows.length };
    });
  });
}
