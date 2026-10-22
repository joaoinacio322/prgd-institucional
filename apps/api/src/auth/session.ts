import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import type { FastifyReply } from 'fastify';
import type { Config } from '../config.js';
import { hashToken, membershipsFor } from './access.js';
export const SESSION_COOKIE = 'prgd_session';
export async function createSession(
  db: Pool,
  reply: FastifyReply,
  config: Config,
  personId: string,
  identityId: string,
  authTime: Date | null,
  previousToken?: string,
) {
  const token = randomBytes(32).toString('base64url'),
    csrf = randomBytes(24).toString('base64url');
  const memberships = await membershipsFor(db, personId);
  if (previousToken)
    await db.query('DELETE FROM sessions WHERE token_hash=$1', [hashToken(previousToken)]);
  await db.query(
    'INSERT INTO sessions(token_hash,person_id,identity_id,active_membership_id,csrf_token,authenticated_at,expires_at)VALUES($1,$2,$3,$4,$5,$6,$7)',
    [
      hashToken(token),
      personId,
      identityId,
      memberships.length === 1 ? memberships[0].id : null,
      csrf,
      authTime,
      new Date(Date.now() + config.SESSION_TTL_MINUTES * 60000),
    ],
  );
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.NODE_ENV === 'production',
    maxAge: config.SESSION_TTL_MINUTES * 60,
  });
}
