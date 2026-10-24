import type { Pool, PoolClient } from 'pg';
import { viewerFor } from './access.js';
import { ensure } from '../shared/errors.js';
export async function signedIn(db: Pool | PoolClient, token?: string, lock = false) {
  const v = await viewerFor(db, token);
  ensure(v, 401, 'Entre no sistema para continuar.', 'AUTH_REQUIRED');
  if (lock)
    ensure(
      (
        await db.query(
          "SELECT a.person_id FROM access_accounts a JOIN people p ON p.id=a.person_id WHERE a.person_id=$1 AND a.status='active' AND p.active FOR SHARE OF a,p",
          [v.personId],
        )
      ).rows[0],
      403,
      'Conta bloqueada ou inativa.',
    );
  return v;
}
