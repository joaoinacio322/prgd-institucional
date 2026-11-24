import type { PoolClient } from 'pg';
import { z } from 'zod';
import { ensure } from '../shared/errors.js';

export const loginEmail = z
  .string()
  .trim()
  .max(254)
  .email()
  .transform((value) => value.toLowerCase());

export async function lockLoginEmail(client: PoolClient, email: string) {
  await client.query('SELECT pg_advisory_xact_lock(1347569479,hashtext($1))', [email]);
}

export async function institutionalEmailExists(client: PoolClient, email: string) {
  return (
    (
      await client.query(
        `SELECT 1 FROM google_profiles WHERE lower(verified_email)=$1
       UNION ALL SELECT 1 FROM identities WHERE institutional_email=$1 LIMIT 1`,
        [email],
      )
    ).rows.length > 0
  );
}

/** Called with the email lock, and only when the provider has authenticated a new subject. */
export async function matchingPasswordPerson(
  client: PoolClient,
  email: string,
  authoritative: boolean,
) {
  const match = (
    await client.query(
      `SELECT w.person_id,a.status,p.active AS person_active,i.active AS password_active,
         EXISTS(SELECT 1 FROM identities other
                WHERE other.person_id=w.person_id AND other.issuer<>'urn:prgd:password') AS linked
       FROM password_accounts w JOIN people p ON p.id=w.person_id
       JOIN access_accounts a ON a.person_id=p.id JOIN identities i ON i.id=w.identity_id
       WHERE w.email=$1`,
      [email],
    )
  ).rows[0];
  if (!match) return undefined;
  ensure(
    authoritative && !match.linked && !(await institutionalEmailExists(client, email)),
    403,
    'Este e-mail já está vinculado a uma conta. Entre com o acesso existente ou procure a GRGD.',
    'ACCOUNT_LINK_REVIEW',
  );
  ensure(
    match.status === 'active' && match.person_active && match.password_active,
    403,
    'Conta bloqueada ou inativa.',
    'ACCOUNT_BLOCKED',
  );
  return match.person_id as string;
}
