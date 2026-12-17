import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { ensure } from '../shared/errors.js';
export type Viewer = {
  tokenHash: string;
  personId: string;
  identityId: string;
  issuer: string;
  assurance: 'legacy' | 'development' | 'pwd_otp' | 'google' | 'local_password' | 'ldap';
  name: string;
  membershipId: string | null;
  csrfToken: string;
  authenticatedAt: Date | null;
  expiresAt: Date;
};
export type AccessContext = {
  personId: string;
  name: string;
  membershipId: string;
  organizationId: string;
  organizationName: string;
  sectorId: string | null;
  role: 'admin' | 'grgd' | 'manager';
  tokenHash: string;
  authenticatedAt: Date | null;
};
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export async function viewerFor(db: Pool | PoolClient, token?: string): Promise<Viewer | null> {
  if (!token) return null;
  const result = await db.query(
    `SELECT s.token_hash,s.person_id,s.identity_id,i.issuer,s.auth_assurance,p.full_name,s.active_membership_id,s.csrf_token,s.authenticated_at,s.expires_at
 FROM sessions s JOIN people p ON p.id=s.person_id JOIN identities i ON i.id=s.identity_id AND i.person_id=p.id
 JOIN access_accounts a ON a.person_id=p.id
 WHERE s.token_hash=$1 AND s.expires_at>now() AND p.active AND i.active AND a.status='active'
 AND(i.issuer='urn:prgd:development' OR s.auth_assurance='pwd_otp'
 OR (i.issuer='urn:prgd:password' AND s.auth_assurance='local_password')
 OR (i.issuer='urn:prgd:ldap' AND s.auth_assurance='ldap')
 OR (i.issuer='https://accounts.google.com' AND s.auth_assurance='google'))`,
    [hashToken(token)],
  );
  const row = result.rows[0];
  return row
    ? {
        tokenHash: row.token_hash,
        personId: row.person_id,
        identityId: row.identity_id,
        issuer: row.issuer,
        assurance: row.auth_assurance,
        name: row.full_name,
        membershipId: row.active_membership_id,
        csrfToken: row.csrf_token,
        authenticatedAt: row.authenticated_at,
        expiresAt: row.expires_at,
      }
    : null;
}
export async function membershipsFor(db: Pool | PoolClient, personId: string) {
  return (
    await db.query(
      `SELECT m.id,m.organization_id,m.sector_id,m.role,o.name AS organization_name,s.name AS sector_name,m.valid_until
 FROM memberships m JOIN organizations o ON o.id=m.organization_id LEFT JOIN sectors s ON s.id=m.sector_id
 JOIN people p ON p.id=m.person_id JOIN access_accounts a ON a.person_id=p.id
 WHERE m.person_id=$1 AND p.active AND a.status='active' AND m.status='active' AND m.approved_by IS NOT NULL AND m.valid_from<=now()
 AND(m.valid_until IS NULL OR m.valid_until>now())AND o.active AND(s.id IS NULL OR s.active)
 ORDER BY o.name,m.role`,
      [personId],
    )
  ).rows;
}
/** Revalida o vínculo no banco em cada operação; não usa órgão enviado pelo navegador. */
export async function contextFor(
  db: Pool | PoolClient,
  viewer: Viewer | null,
  lock = false,
): Promise<AccessContext> {
  ensure(viewer, 401, 'Entre no sistema para continuar.', 'AUTH_REQUIRED');
  ensure(viewer.membershipId, 403, 'Selecione um vínculo aprovado.', 'MEMBERSHIP_REQUIRED');
  const result = await db.query(
    `SELECT m.id,m.organization_id,m.sector_id,m.role,o.name AS organization_name,p.full_name
 FROM memberships m JOIN organizations o ON o.id=m.organization_id JOIN people p ON p.id=m.person_id
 JOIN access_accounts a ON a.person_id=p.id
 LEFT JOIN sectors s ON s.id=m.sector_id
 WHERE m.id=$1 AND m.person_id=$2 AND p.active AND a.status='active' AND o.active AND(s.id IS NULL OR s.active)
 AND m.status='active' AND m.approved_by IS NOT NULL AND m.valid_from<=now() AND(m.valid_until IS NULL OR m.valid_until>now())
 ${lock ? 'FOR SHARE OF a,m,p,o' : ''}`,
    [viewer.membershipId, viewer.personId],
  );
  const m = result.rows[0];
  ensure(
    m,
    403,
    'Seu vínculo não está ativo. Solicite revisão à administração.',
    'MEMBERSHIP_INACTIVE',
  );
  return {
    personId: viewer.personId,
    name: m.full_name,
    membershipId: m.id,
    organizationId: m.organization_id,
    organizationName: m.organization_name,
    sectorId: m.sector_id,
    role: m.role,
    tokenHash: viewer.tokenHash,
    authenticatedAt: viewer.authenticatedAt,
  };
}
export function isGrgd(ctx: AccessContext) {
  return ctx.role === 'admin' || ctx.role === 'grgd';
}
export function assertScope(ctx: AccessContext, organizationId: string, sectorId?: string | null) {
  ensure(
    isGrgd(ctx) ||
      (ctx.organizationId === organizationId && (!ctx.sectorId || ctx.sectorId === sectorId)),
    403,
    'Registro fora do seu escopo autorizado.',
    'SCOPE_DENIED',
  );
}
export function assertRecent(ctx: Pick<AccessContext, 'authenticatedAt'>) {
  ensure(
    ctx.authenticatedAt &&
      Date.now() - ctx.authenticatedAt.getTime() < 300000 &&
      ctx.authenticatedAt.getTime() <= Date.now() + 60000,
    428,
    'Confirme novamente sua identidade para esta ação.',
    'REAUTHENTICATION_REQUIRED',
  );
}
