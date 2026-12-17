import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import type { FastifyReply } from 'fastify';
import type { Config } from '../config.js';
import { hashToken, membershipsFor } from './access.js';
import { transaction } from '../db/database.js';
import { ensure } from '../shared/errors.js';
export const SESSION_COOKIE = 'prgd_session';
export async function createSession(
  db: Pool,
  reply: FastifyReply,
  config: Config,
  personId: string,
  identityId: string,
  authTime: Date | null,
  previousToken?: string,
  loginStartedAt = new Date(),
  assurance: 'development' | 'pwd_otp' | 'google' | 'local_password' | 'ldap' = 'development',
  reauthentication = false,
) {
  ensure(
    (config.PASSWORD_LOGIN && assurance === 'local_password') ||
      (config.LDAP_ENABLED && assurance === 'ldap') ||
      config.AUTH_MODE !== 'oidc' ||
      assurance === 'pwd_otp',
    403,
    'A sessão institucional exige os dois fatores.',
    'MFA_REQUIRED',
  );
  ensure(
    (config.PASSWORD_LOGIN && assurance === 'local_password') ||
      (config.LDAP_ENABLED && assurance === 'ldap') ||
      config.AUTH_MODE !== 'google' ||
      assurance === 'google',
    403,
    'A sessão exige uma identidade confirmada pelo Google.',
  );
  ensure(
    (config.PASSWORD_LOGIN && assurance === 'local_password') ||
      config.AUTH_MODE !== 'ldap' ||
      assurance === 'ldap',
    403,
    'A sessão exige autenticação via LDAP da ATI.',
    'LDAP_REQUIRED',
  );
  const token = randomBytes(32).toString('base64url'),
    csrf = randomBytes(24).toString('base64url');
  await transaction(db, async (client) => {
    // Compartilha a trava da conta até inserir a sessão. Um bloqueio concorrente
    // aguarda e remove a sessão, ou é visto aqui antes de criá-la.
    const account = (
      await client.query(
        'SELECT status,login_not_before FROM access_accounts WHERE person_id=$1 FOR SHARE',
        [personId],
      )
    ).rows[0];
    ensure(
      account?.status === 'active',
      403,
      'Conta bloqueada ou não cadastrada.',
      'ACCOUNT_BLOCKED',
    );
    ensure(
      !account.login_not_before || loginStartedAt > new Date(account.login_not_before),
      403,
      'Inicie uma nova entrada após a alteração da conta.',
      'LOGIN_RESTART_REQUIRED',
    );
    ensure(
      (
        await client.query(
          'SELECT i.id FROM identities i JOIN people p ON p.id=i.person_id WHERE i.id=$1 AND i.person_id=$2 AND i.active AND p.active FOR SHARE OF p',
          [identityId, personId],
        )
      ).rows[0],
      403,
      'Identidade de acesso inativa.',
    );
    if (reauthentication) {
      // A sessão ainda deve existir dentro da mesma transação que a substitui.
      // O bloqueio da linha serializa revogação/logout concorrentes com a reconfirmação.
      ensure(previousToken, 403, 'Inicie novamente a confirmação.', 'REAUTH_SESSION_ENDED');
      const existing = await client.query(
        'SELECT token_hash FROM sessions WHERE token_hash=$1 AND person_id=$2 AND identity_id=$3 AND expires_at>now() AND auth_assurance=$4 FOR UPDATE',
        [hashToken(previousToken), personId, identityId, assurance],
      );
      ensure(
        existing.rows[0],
        403,
        'A sessão original foi encerrada. Entre novamente.',
        'REAUTH_SESSION_ENDED',
      );
    }
    const memberships = await membershipsFor(client, personId);
    if (previousToken)
      await client.query('DELETE FROM sessions WHERE token_hash=$1', [hashToken(previousToken)]);
    await client.query(
      'INSERT INTO sessions(token_hash,person_id,identity_id,active_membership_id,csrf_token,authenticated_at,expires_at,auth_assurance)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [
        hashToken(token),
        personId,
        identityId,
        memberships.length === 1 ? memberships[0].id : null,
        csrf,
        authTime,
        new Date(Date.now() + config.SESSION_TTL_MINUTES * 60000),
        assurance,
      ],
    );
  });
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.NODE_ENV === 'production',
    maxAge: config.SESSION_TTL_MINUTES * 60,
  });
  return { csrfToken: csrf };
}
