import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';

export const institutionalSubject = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[\x21-\x7e]+$/);

export async function lockInstitutionalIdentity(db: PoolClient, issuer: string, subject: string) {
  await db.query('SELECT pg_advisory_xact_lock(1347569478,hashtext($1))', [
    JSON.stringify([issuer, subject]),
  ]);
}

/** Accepts only claims from the already verified institutional OIDC flow. */
export async function institutionalAccount(
  db: Pool,
  issuer: string,
  claims: Record<string, unknown>,
  mayRegister: boolean,
) {
  const profile = z
    .object({
      iss: z.literal(issuer),
      sub: institutionalSubject,
      name: z.string().trim().min(1).max(150).optional().catch(undefined),
      preferred_username: z.string().trim().min(1).max(150).optional().catch(undefined),
    })
    .parse(claims);
  return transaction(db, async (client) => {
    await lockInstitutionalIdentity(client, issuer, profile.sub);
    const existing = (
      await client.query(
        `SELECT i.id,i.person_id,i.active,p.active AS person_active,a.status
      FROM identities i JOIN people p ON p.id=i.person_id
      LEFT JOIN access_accounts a ON a.person_id=p.id WHERE i.issuer=$1 AND i.subject=$2`,
        [issuer, profile.sub],
      )
    ).rows[0];
    if (existing) {
      ensure(
        existing.active && existing.person_active && existing.status === 'active',
        403,
        'Conta bloqueada ou inativa.',
        'ACCOUNT_BLOCKED',
      );
      return { id: existing.id as string, person_id: existing.person_id as string };
    }
    ensure(
      mayRegister,
      403,
      'Sua identidade ainda não foi vinculada ao PRGD.',
      'IDENTITY_NOT_LINKED',
    );
    const personId = randomUUID(),
      identityId = randomUUID();
    await client.query('INSERT INTO people(id,full_name) VALUES($1,$2)', [
      personId,
      profile.name ?? profile.preferred_username ?? 'Usuário institucional',
    ]);
    await client.query('INSERT INTO access_accounts(person_id) VALUES($1)', [personId]);
    await client.query('INSERT INTO identities(id,person_id,issuer,subject) VALUES($1,$2,$3,$4)', [
      identityId,
      personId,
      issuer,
      profile.sub,
    ]);
    await audit(
      client,
      { personId, membershipId: null, organizationId: null },
      'account.institutional_registered',
      'account',
      personId,
      { identityId },
    );
    return { id: identityId, person_id: personId };
  });
}
