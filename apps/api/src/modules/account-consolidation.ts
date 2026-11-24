import type { Pool, PoolClient } from 'pg';
import { lockLoginEmail } from '../auth/login-email.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import type { AccessContext } from '../auth/access.js';

const candidates = `WITH institutional_logins AS (
  SELECT i.id,i.person_id,lower(g.verified_email) AS email
  FROM google_profiles g JOIN identities i ON i.id=g.identity_id
  WHERE i.active AND i.issuer='https://accounts.google.com'
  UNION SELECT id,person_id,institutional_email FROM identities
  WHERE active AND institutional_email IS NOT NULL
)
SELECT DISTINCT w.person_id AS "sourceId", src.full_name AS "sourceName",
  i.person_id AS "targetId", dst.full_name AS "targetName", w.email
FROM institutional_logins i JOIN password_accounts w ON w.email=i.email
JOIN people src ON src.id=w.person_id JOIN people dst ON dst.id=i.person_id
WHERE i.person_id<>w.person_id AND ($1=w.person_id OR $1=i.person_id)
ORDER BY w.email,w.person_id,i.person_id LIMIT 2`;

export async function accountConsolidation(db: Pool | PoolClient, id: string) {
  const { rows } = await db.query<{
    sourceId: string;
    targetId: string;
    sourceName: string;
    targetName: string;
    email: string;
  }>(candidates, [id]);
  return { duplicate: rows.length > 0, pair: rows.length === 1 ? rows[0] : null };
}

export async function consolidateAccount(
  client: PoolClient,
  ctx: AccessContext,
  sourceId: string,
  targetId: string,
  reason: string,
) {
  ensure(
    sourceId !== ctx.personId && targetId !== ctx.personId,
    409,
    'Outro administrador deve revisar sua conta.',
  );
  const password = (
    await client.query('SELECT email,identity_id FROM password_accounts WHERE person_id=$1', [
      sourceId,
    ])
  ).rows[0];
  ensure(password, 409, 'A conta por senha mudou. Atualize os detalhes.');
  await lockLoginEmail(client, password.email);
  const { pair } = await accountConsolidation(client, sourceId);
  const target = await accountConsolidation(client, targetId);
  ensure(
    pair?.targetId === targetId && target.pair?.sourceId === sourceId,
    409,
    'As contas precisam ter o mesmo e-mail e formar um único par. Atualize os detalhes.',
  );
  await client.query('SELECT 1 FROM password_accounts WHERE person_id=$1 FOR UPDATE', [sourceId]);
  const ids = [sourceId, targetId];
  const accounts = await client.query(
    `SELECT a.person_id,a.status,p.active FROM access_accounts a
     JOIN people p ON p.id=a.person_id WHERE a.person_id=ANY($1::uuid[])
     ORDER BY a.person_id FOR UPDATE OF a,p`,
    [ids],
  );
  ensure(
    accounts.rows.length === 2 && accounts.rows.every((a) => a.status === 'active' && a.active),
    409,
    'Só é possível unificar duas contas liberadas e ativas.',
  );
  const eligible = (
    await client.query(
      `SELECT
        EXISTS(SELECT 1 FROM identities WHERE id=$3 AND person_id=$1 AND active AND issuer='urn:prgd:password')
        AND NOT EXISTS(SELECT 1 FROM identities WHERE person_id=$1 AND id<>$3)
        AND NOT EXISTS(SELECT 1 FROM password_accounts WHERE person_id=$2)
        AND NOT EXISTS(SELECT 1 FROM memberships WHERE person_id IN ($1,$2))
        AND NOT EXISTS(SELECT 1 FROM access_change_requests WHERE person_id IN ($1,$2))
        AND NOT EXISTS(SELECT 1 FROM stakeholders WHERE person_id=$1)
        AND NOT EXISTS(SELECT 1 FROM participants WHERE person_id=$1)
        AND NOT EXISTS(SELECT 1 FROM professional_profiles WHERE person_id=$1)
        AND NOT EXISTS(SELECT 1 FROM registration_requests WHERE person_id=$1)
        AND NOT EXISTS(SELECT 1 FROM registrations WHERE created_by=$1 OR cancelled_by=$1)
        AS allowed`,
      [sourceId, targetId, password.identity_id],
    )
  ).rows[0].allowed;
  ensure(
    eligible,
    409,
    'As contas têm vínculos, solicitações ou cadastros que exigem revisão específica.',
  );
  await client.query(
    `UPDATE access_accounts SET status='blocked',consolidated_into=$2,
       status_changed_by=$3,status_changed_at=clock_timestamp(),change_reason=$4,
       login_not_before=clock_timestamp() WHERE person_id=$1`,
    [sourceId, targetId, ctx.personId, reason],
  );
  await client.query('SELECT prgd_move_password_login($1,$2)', ids);
  await client.query(
    'UPDATE access_accounts SET login_not_before=clock_timestamp() WHERE person_id=$1',
    [targetId],
  );
  await client.query('DELETE FROM sessions WHERE person_id=ANY($1::uuid[])', [ids]);
  await client.query('DELETE FROM login_flows WHERE target_person_id=ANY($1::uuid[])', [ids]);
  await audit(client, ctx, 'account.consolidated', 'account', targetId, { sourceId, reason });
  return { personId: targetId };
}
