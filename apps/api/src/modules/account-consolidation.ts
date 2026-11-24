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

async function findPair(db: Pool | PoolClient, id: string) {
  const { rows } = await db.query<{
    sourceId: string;
    targetId: string;
    sourceName: string;
    targetName: string;
    email: string;
  }>(candidates, [id]);
  return { duplicate: rows.length > 0, pair: rows.length === 1 ? rows[0] : null };
}

const dataLabels = {
  memberships: 'histórico de vínculos de gestão',
  reviews: 'revisões de acesso',
  stakeholder: 'cadastro de stakeholder',
  participants: 'cadastro de participante',
  professional: 'cadastro profissional',
  requests: 'solicitações de cadastro',
  registrations: 'histórico de inscrições',
};

async function reviewPair(db: Pool | PoolClient, [source, target]: [string, string]) {
  const { rows } = await db.query(
    `SELECT p.id,p.active,a.status,
      (SELECT count(*)::int FROM identities i WHERE i.person_id=p.id) AS identities,
      EXISTS(SELECT 1 FROM password_accounts w JOIN identities i ON i.id=w.identity_id
        WHERE w.person_id=p.id AND i.person_id=p.id AND i.active AND i.issuer='urn:prgd:password') AS password,
      EXISTS(SELECT 1 FROM memberships m WHERE m.person_id=p.id AND m.status<>'revoked'
        AND (m.valid_until IS NULL OR m.valid_until>now())) AS open_management,
      EXISTS(SELECT 1 FROM access_change_requests r WHERE r.person_id=p.id AND r.status='pending') AS open_review,
      EXISTS(SELECT 1 FROM memberships m WHERE m.person_id=p.id) AS memberships,
      EXISTS(SELECT 1 FROM access_change_requests r WHERE r.person_id=p.id) AS reviews,
      EXISTS(SELECT 1 FROM stakeholders s WHERE s.person_id=p.id) AS stakeholder,
      EXISTS(SELECT 1 FROM participants t WHERE t.person_id=p.id) AS participants,
      EXISTS(SELECT 1 FROM professional_profiles f WHERE f.person_id=p.id) AS professional,
      EXISTS(SELECT 1 FROM registration_requests r WHERE r.person_id=p.id) AS requests,
      EXISTS(SELECT 1 FROM registrations r WHERE r.created_by=p.id OR r.cancelled_by=p.id) AS registrations
     FROM people p JOIN access_accounts a ON a.person_id=p.id WHERE p.id IN ($1,$2)`,
    [source, target],
  );
  const password = rows.find((row) => row.id === source);
  const institutional = rows.find((row) => row.id === target);
  const labels = (row: Record<string, unknown> | undefined) =>
    Object.entries(dataLabels)
      .filter(([key]) => row?.[key])
      .map(([, label]) => label);
  const sourceData = labels(password);
  const targetData = labels(institutional);
  let blocked: string | null = null;
  if (rows.length !== 2 || rows.some((row) => !row.active || row.status !== 'active')) {
    blocked = 'As duas contas precisam estar liberadas e ativas.';
  } else if (
    !password?.password ||
    rows.some((row) => row.identities !== 1) ||
    (await db.query('SELECT 1 FROM password_accounts WHERE person_id=$1', [target])).rowCount
  ) {
    blocked = 'Existe outra identidade de acesso em uma das contas. Confira as formas de entrada.';
  } else if (rows.some((row) => row.open_management || row.open_review)) {
    blocked = 'Existe vínculo de gestão em vigor ou programado, ou revisão de acesso pendente.';
  } else if (sourceData.length && targetData.length) {
    blocked =
      'As duas contas têm dados próprios. A unificação precisa de revisão para preservar ambos os cadastros.';
  }
  return {
    keepId: blocked ? null : sourceData.length ? source : target,
    sourceData,
    targetData,
    blocked,
  };
}

export async function accountConsolidation(db: Pool | PoolClient, id: string, preview: boolean) {
  const { duplicate, pair } = await findPair(db, id);
  if (!pair || !preview) return { duplicate, pair: null };
  const reverse = await findPair(db, id === pair.sourceId ? pair.targetId : pair.sourceId);
  if (!reverse.pair) return { duplicate, pair: null };
  return {
    duplicate,
    pair: { ...pair, ...(await reviewPair(db, [pair.sourceId, pair.targetId])) },
  };
}

export async function consolidateAccount(
  client: PoolClient,
  ctx: AccessContext,
  sourceId: string,
  targetId: string,
  expectedKeepId: string,
  reason: string,
) {
  ensure(
    sourceId !== ctx.personId && targetId !== ctx.personId,
    409,
    'Outro administrador deve revisar sua conta.',
  );
  const password = (
    await client.query('SELECT email FROM password_accounts WHERE person_id=$1', [sourceId])
  ).rows[0];
  ensure(password, 409, 'A conta por senha mudou. Atualize os detalhes.');
  await lockLoginEmail(client, password.email);
  const [{ pair }, target] = [await findPair(client, sourceId), await findPair(client, targetId)];
  ensure(
    pair?.targetId === targetId && target.pair?.sourceId === sourceId,
    409,
    'As contas precisam ter o mesmo e-mail e formar um único par. Atualize os detalhes.',
  );
  await client.query('SELECT 1 FROM password_accounts WHERE person_id=$1 FOR UPDATE', [sourceId]);
  const ids: [string, string] = [sourceId, targetId];
  await client.query(
    `SELECT a.person_id FROM access_accounts a JOIN people p ON p.id=a.person_id
     WHERE a.person_id=ANY($1::uuid[]) ORDER BY a.person_id FOR UPDATE OF a,p`,
    [ids],
  );
  const { keepId, blocked } = await reviewPair(client, ids);
  ensure(keepId, 409, blocked ?? 'Atualize os detalhes das contas.');
  ensure(
    keepId === expectedKeepId,
    409,
    'A conta a preservar mudou. Reabra os detalhes e confira.',
  );
  const archivedId = keepId === sourceId ? targetId : sourceId;
  await client.query(
    `UPDATE access_accounts SET status='blocked',consolidated_into=$2,
       status_changed_by=$3,status_changed_at=clock_timestamp(),change_reason=$4,
       login_not_before=clock_timestamp() WHERE person_id=$1`,
    [archivedId, keepId, ctx.personId, reason],
  );
  if (keepId === targetId) {
    await client.query('SELECT prgd_move_password_login($1,$2)', [archivedId, keepId]);
  } else {
    await client.query('SELECT prgd_move_institutional_login($1,$2)', [archivedId, keepId]);
  }
  await client.query(
    'UPDATE access_accounts SET login_not_before=clock_timestamp() WHERE person_id=$1',
    [keepId],
  );
  await client.query('DELETE FROM sessions WHERE person_id=ANY($1::uuid[])', [ids]);
  await client.query('DELETE FROM login_flows WHERE target_person_id=ANY($1::uuid[])', [ids]);
  await audit(client, ctx, 'account.consolidated', 'account', keepId, {
    sourceId: archivedId,
    reason,
  });
  return { personId: keepId };
}
