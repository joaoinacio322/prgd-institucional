import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { lockLoginEmail, loginEmail, matchingPasswordPerson } from './login-email.js';

export const GOOGLE_ISSUER = 'https://accounts.google.com';

/** Somente claims de ID token já validado: assinatura, emissor, aud, exp, nonce e PKCE. */
export async function googleAccount(
  db: Pool,
  claims: Record<string, unknown>,
  existingOnly = false,
) {
  const profile = z
    .object({
      iss: z.literal(GOOGLE_ISSUER),
      sub: z.string().min(1).max(255),
      email: loginEmail,
      hd: z.string().optional(),
      email_verified: z.literal(true),
      name: z.string().trim().min(1).max(150).optional(),
    })
    .parse(claims);
  return transaction(db, async (client) => {
    // Serializa primeiro acesso simultâneo. A chave é o subject, nunca o e-mail.
    await client.query('SELECT pg_advisory_xact_lock(1347569477,hashtext($1))', [profile.sub]);
    await lockLoginEmail(client, profile.email);
    let identity = (
      await client.query(
        'SELECT i.id,i.person_id,i.active,p.active AS person_active,a.status FROM identities i JOIN people p ON p.id=i.person_id LEFT JOIN access_accounts a ON a.person_id=p.id WHERE i.issuer=$1 AND i.subject=$2',
        [GOOGLE_ISSUER, profile.sub],
      )
    ).rows[0];
    if (!identity) {
      ensure(!existingOnly, 403, 'Confirme com a mesma conta Google.');
      // Google comprova posse atual para Gmail e para contas Workspace gerenciadas.
      const domain = profile.email.split('@').at(-1);
      const linkedPerson = await matchingPasswordPerson(
        client,
        profile.email,
        domain === 'gmail.com' || profile.hd?.toLowerCase() === domain,
      );
      const personId = linkedPerson ?? randomUUID();
      const identityId = randomUUID();
      if (!linkedPerson) {
        await client.query('INSERT INTO people(id,full_name)VALUES($1,$2)', [
          personId,
          profile.name || profile.email.slice(0, 150),
        ]);
        await client.query('INSERT INTO access_accounts(person_id)VALUES($1)', [personId]);
      }
      await client.query('INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,$3,$4)', [
        identityId,
        personId,
        GOOGLE_ISSUER,
        profile.sub,
      ]);
      await audit(
        client,
        { personId, membershipId: null, organizationId: null },
        linkedPerson ? 'account.google_linked' : 'account.google_registered',
        'account',
        personId,
        { identityId, provider: 'google' },
      );
      identity = {
        id: identityId,
        person_id: personId,
        active: true,
        person_active: true,
        status: 'active',
      };
    }
    ensure(
      identity.active && identity.person_active && identity.status === 'active',
      403,
      'Conta bloqueada ou inativa.',
      'ACCOUNT_BLOCKED',
    );
    await client.query(
      'INSERT INTO google_profiles(identity_id,verified_email)VALUES($1,$2) ON CONFLICT(identity_id) DO UPDATE SET verified_email=EXCLUDED.verified_email,last_login_at=clock_timestamp()',
      [identity.id, profile.email],
    );
    return { id: identity.id as string, person_id: identity.person_id as string };
  });
}
