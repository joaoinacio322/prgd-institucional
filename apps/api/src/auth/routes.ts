import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { Config } from '../config.js';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import * as oidc from 'openid-client';
import { hashToken, membershipsFor, viewerFor } from './access.js';
import { createSession, SESSION_COOKIE } from './session.js';
import { effectivePermissionsFor } from './permissions.js';
import { verifiedMfa } from './mfa.js';
import { institutionalAccount } from './institutional-account.js';
import { googleAccount } from './google.js';
import {
  createLdapAuthenticator,
  ldapAccount,
  type LdapAuthenticator,
} from './ldap.js';
import { ensure, AppError } from '../shared/errors.js';
export async function authRoutes(
  app: FastifyInstance,
  db: Pool,
  config: Config,
  ldapAuth?: LdapAuthenticator,
) {
  let oidcConfig: Promise<oidc.Configuration> | undefined;
  const provider = () =>
    (oidcConfig ??= oidc
      .discovery(
        new URL(config.OIDC_ISSUER!),
        config.OIDC_CLIENT_ID!,
        config.OIDC_CLIENT_SECRET!,
        undefined,
        {
          execute: [
            oidc.enableNonRepudiationChecks,
            ...(config.OIDC_LOCAL_PILOT ? [oidc.allowInsecureRequests] : []),
          ],
        },
      )
      .catch((error) => {
        oidcConfig = undefined;
        throw error;
      }));
  app.get('/api/session', async (req) => {
    const viewer = await viewerFor(db, req.cookies[SESSION_COOKIE]);
    const memberships = viewer ? await membershipsFor(db, viewer.personId) : [];
    const developmentUsers =
      config.AUTH_MODE === 'development'
        ? (
            await db.query(
              "SELECT DISTINCT p.id,p.full_name FROM people p JOIN identities i ON i.person_id=p.id JOIN access_accounts a ON a.person_id=p.id WHERE p.active AND a.status='active' AND i.active AND i.issuer='urn:prgd:development' ORDER BY p.full_name,p.id",
            )
          ).rows
        : [];
    const registrationStatus = viewer
      ? ((
          await db.query(
            'SELECT status,approved_kind FROM registration_requests WHERE person_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',
            [viewer.personId],
          )
        ).rows[0] ?? null)
      : null;
    const activeMembership = memberships.find((m) => m.id === viewer?.membershipId);
    const permissions = viewer
      ? await effectivePermissionsFor(db, viewer.personId, activeMembership?.role ?? null)
      : null;
    return {
      registrationStatus,
      authenticated: !!viewer,
      mfaVerified: viewer?.assurance === 'pwd_otp',
      identityPilot: config.OIDC_LOCAL_PILOT,
      expiresInSeconds: viewer
        ? Math.max(0, Math.ceil((new Date(viewer.expiresAt).getTime() - Date.now()) / 1000))
        : null,
      authMode: config.AUTH_MODE,
      passwordLogin: config.PASSWORD_LOGIN,
      ldapEnabled: config.LDAP_ENABLED,
      emailConfigured: Boolean(config.SMTP_HOST && config.SMTP_FROM),
      person: viewer ? { id: viewer.personId, name: viewer.name } : null,
      csrfToken: viewer?.csrfToken,
      memberships,
      activeMembershipId: viewer?.membershipId,
      permissions,
      developmentUsers,
    };
  });
  app.post('/auth/development', async (req, reply) => {
    const loginStartedAt = new Date();
    ensure(config.AUTH_MODE === 'development', 404, 'Rota não disponível.');
    const body = z.object({ personId: z.string().uuid() }).strict().parse(req.body);
    const result = await db.query(
      "SELECT i.id,i.person_id FROM identities i JOIN people p ON p.id=i.person_id JOIN access_accounts a ON a.person_id=p.id WHERE i.person_id=$1 AND a.status='active' AND i.issuer='urn:prgd:development' AND i.active AND p.active",
      [body.personId],
    );
    ensure(result.rows[0], 403, 'Conta de teste não cadastrada.');
    await createSession(
      db,
      reply,
      config,
      body.personId,
      result.rows[0].id,
      new Date(),
      req.cookies[SESSION_COOKIE],
      loginStartedAt,
    );
    return { ok: true };
  });
  app.post('/auth/logout', async (req, reply) => {
    if (req.cookies[SESSION_COOKIE])
      await db.query('DELETE FROM sessions WHERE token_hash=$1', [
        hashToken(req.cookies[SESSION_COOKIE]),
      ]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });
  app.post('/api/context', async (req) => {
    const viewer = await viewerFor(db, req.cookies[SESSION_COOKIE]);
    ensure(viewer, 401, 'Entre no sistema.');
    const body = z.object({ membershipId: z.string().uuid() }).strict().parse(req.body);
    ensure(
      (await membershipsFor(db, viewer.personId)).some((m) => m.id === body.membershipId),
      403,
      'Vínculo não autorizado.',
    );
    await db.query('UPDATE sessions SET active_membership_id=$1 WHERE token_hash=$2', [
      body.membershipId,
      viewer.tokenHash,
    ]);
    return { ok: true };
  });
  const identifySchema = z.object({ identifier: z.string().trim().min(2).max(200) }).strict();
  app.post(
    '/auth/identificar',
    { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } },
    async (req) => {
      const { identifier } = identifySchema.parse(req.body);
      const raw = identifier.trim().toLowerCase();
      const ldapMatch = (
        await db.query(
          `SELECT 1 FROM identities i
           JOIN people p ON p.id=i.person_id
           JOIN access_accounts a ON a.person_id=p.id
           WHERE i.issuer='urn:prgd:ldap' AND i.active AND p.active AND a.status='active'
             AND (lower(i.subject)=$1 OR lower(i.institutional_email)=$1)
           LIMIT 1`,
          [raw],
        )
      ).rows[0];
      if (ldapMatch || !raw.includes('@')) {
        return {
          mode: 'ldap' as const,
          ldapEnabled: config.LDAP_ENABLED,
          passwordLogin: config.PASSWORD_LOGIN,
        };
      }
      const passwordMatch = (
        await db.query(
          `SELECT 1 FROM password_accounts w
           JOIN people p ON p.id=w.person_id
           JOIN access_accounts a ON a.person_id=p.id
           JOIN identities i ON i.id=w.identity_id
           WHERE w.email=$1 AND w.invitation_expires_at IS NULL
             AND p.active AND a.status='active' AND i.active
           LIMIT 1`,
          [raw],
        )
      ).rows[0];
      return {
        mode: passwordMatch ? ('password' as const) : ('signup' as const),
        ldapEnabled: config.LDAP_ENABLED,
        passwordLogin: config.PASSWORD_LOGIN,
      };
    },
  );
  const ldapLoginSchema = z
    .object({
      username: z.string().trim().min(1).max(254),
      password: z.string().min(1).max(128),
      reauth: z.boolean().optional(),
    })
    .strict();
  const authenticateLdap = ldapAuth ?? createLdapAuthenticator(config);
  app.post(
    '/auth/ldap',
    { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const started = new Date();
      ensure(
        config.LDAP_ENABLED,
        503,
        'A autenticação LDAP da ATI ainda não foi configurada. Utilize a Conta Padrão ou procure a administração.',
        'LDAP_NOT_CONFIGURED',
      );
      const input = ldapLoginSchema.parse(req.body);
      const current = input.reauth ? await viewerFor(db, req.cookies[SESSION_COOKIE]) : null;
      if (input.reauth)
        ensure(current?.assurance === 'ldap', 401, 'Entre novamente para continuar.');
      const profile = await authenticateLdap(input.username, input.password);
      ensure(profile, 401, 'E-mail, login LDAP ou senha inválidos.');
      const identity = await ldapAccount(db, profile, config.LDAP_AUTO_REGISTER && !input.reauth);
      if (input.reauth) {
        ensure(
          identity.id === current?.identityId && identity.person_id === current?.personId,
          403,
          'Confirme com a mesma conta LDAP que iniciou a operação.',
          'REAUTH_ACCOUNT_MISMATCH',
        );
      }
      await createSession(
        db,
        reply,
        config,
        identity.person_id,
        identity.id,
        new Date(),
        req.cookies[SESSION_COOKIE],
        started,
        'ldap',
        Boolean(input.reauth),
      );
      return { ok: true };
    },
  );
  app.get('/auth/login', async (req, reply) => {
    const reauth = (req.query as { reauth?: string }).reauth === '1';
    const viewer = await viewerFor(db, req.cookies[SESSION_COOKIE]);
    if (reauth && viewer?.assurance === 'local_password') return reply.redirect('/?reconfirmar=1');
    if (reauth && viewer?.assurance === 'ldap') return reply.redirect('/?reconfirmar=ldap');
    ensure(
      ['oidc', 'google'].includes(config.AUTH_MODE),
      503,
      'O login ainda não foi configurado.',
    );
    if (reauth) ensure(viewer, 401, 'Entre antes de confirmar novamente a identidade.');
    let p: oidc.Configuration;
    try {
      p = await provider();
    } catch {
      throw new AppError(
        503,
        'O serviço de identidade está indisponível. Tente novamente em instantes.',
        'IDENTITY_UNAVAILABLE',
      );
    }
    const verifier = oidc.randomPKCECodeVerifier(),
      state = oidc.randomState(),
      nonce = oidc.randomNonce(),
      token = randomBytes(32).toString('base64url');
    await db.query(
      'INSERT INTO login_flows(token_hash,state,nonce,code_verifier,target_person_id,expires_at,target_identity_id,target_session_hash)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [
        hashToken(token),
        state,
        nonce,
        verifier,
        reauth ? viewer!.personId : null,
        new Date(Date.now() + 300000),
        reauth ? viewer!.identityId : null,
        reauth ? viewer!.tokenHash : null,
      ],
    );
    reply.setCookie('prgd_login', token, {
      path: '/auth',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.NODE_ENV === 'production',
      maxAge: 300,
    });
    const url = oidc.buildAuthorizationUrl(p, {
      redirect_uri: config.APP_ORIGIN + '/auth/callback',
      scope: 'openid profile email',
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
      ...(config.AUTH_MODE === 'google'
        ? { prompt: 'select_account' }
        : {
            prompt: 'login',
            max_age: '0',
            claims: JSON.stringify({
              id_token: { amr: { essential: true }, auth_time: { essential: true } },
            }),
          }),
    });
    return reply.redirect(url.href);
  });
  app.get('/auth/callback', async (req, reply) => {
    ensure(['oidc', 'google'].includes(config.AUTH_MODE), 404, 'Rota não disponível.');
    const token = req.cookies.prgd_login;
    reply.clearCookie('prgd_login', { path: '/auth' });
    ensure(token, 400, 'Solicitação de login ausente ou expirada.');
    const flow = (
      await db.query(
        'DELETE FROM login_flows WHERE token_hash=$1 AND expires_at>now() RETURNING *',
        [hashToken(token)],
      )
    ).rows[0];
    ensure(flow, 400, 'Solicitação de login expirada ou já utilizada.');
    try {
      const p = await provider();
      const tokens = await oidc.authorizationCodeGrant(p, new URL(req.url, config.APP_ORIGIN), {
        pkceCodeVerifier: flow.code_verifier,
        expectedState: flow.state,
        expectedNonce: flow.nonce,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      ensure(claims?.sub, 403, 'Identidade não confirmada.');
      const google = config.AUTH_MODE === 'google';
      const authTime = google
        ? new Date()
        : verifiedMfa(claims as Record<string, unknown>, new Date(flow.created_at));
      const identity = google
        ? await googleAccount(db, claims as Record<string, unknown>, Boolean(flow.target_person_id))
        : await institutionalAccount(
            db,
            config.OIDC_ISSUER!,
            claims as Record<string, unknown>,
            config.OIDC_LDAP_AUTO_REGISTER && !flow.target_person_id,
          );
      if (flow.target_person_id) {
        const current = await viewerFor(db, req.cookies[SESSION_COOKIE]);
        ensure(
          current &&
            flow.target_identity_id &&
            flow.target_session_hash &&
            current.tokenHash === flow.target_session_hash &&
            current.identityId === flow.target_identity_id &&
            identity.id === flow.target_identity_id &&
            identity.person_id === flow.target_person_id,
          403,
          'Confirme com a mesma conta e sessão que iniciou a operação.',
          'REAUTH_ACCOUNT_MISMATCH',
        );
      }
      await createSession(
        db,
        reply,
        config,
        identity.person_id,
        identity.id,
        authTime,
        req.cookies[SESSION_COOKIE],
        flow.created_at,
        google ? 'google' : 'pwd_otp',
        Boolean(flow.target_person_id),
      );
      return reply.redirect('/');
    } catch (error) {
      const code = error instanceof AppError ? error.code : 'OIDC_RESPONSE_REJECTED';
      req.log.warn({ code, requestId: req.id }, 'Entrada institucional recusada');
      return reply.redirect(code === 'MFA_REQUIRED' ? '/?loginError=mfa' : '/?loginError=1');
    }
  });
}
