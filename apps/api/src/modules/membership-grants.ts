import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { AccessContext } from '../auth/access.js';
import { ensure } from '../shared/errors.js';
import { audit } from '../shared/audit.js';
export type GrantInput = {
  personId: string;
  organizationId: string;
  sectorId: string | null;
  role: 'admin' | 'grgd' | 'manager';
  validUntil: string | null;
  managerDesignation?: 'titular' | 'substituto';
};
/** Reutilizado pelas concessões diretas e pela aprovação de cadastro, na mesma transação. */
export async function approveMembership(client: PoolClient, ctx: AccessContext, body: GrantInput) {
  ensure(
    body.personId !== ctx.personId,
    409,
    'Outro administrador deve aprovar seus vínculos.',
    'SELF_APPROVAL_DENIED',
  );
  ensure(
    body.role === 'manager' || !body.sectorId,
    400,
    'Vínculos GRGD e administrativos não podem ser limitados a um setor.',
  );
  ensure(
    !body.validUntil || new Date(body.validUntil) > new Date(),
    400,
    'A validade deve estar no futuro.',
  );
  ensure(
    body.role !== 'admin' || !body.validUntil,
    400,
    'No piloto, administradores precisam de vínculo sem vencimento para preservar a administração.',
    'ADMIN_EXPIRATION_DENIED',
  );
  ensure(
    (
      await client.query(
        "SELECT p.id FROM people p JOIN access_accounts a ON a.person_id=p.id WHERE p.id=$1 AND p.active AND a.status='active' AND EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active)",
        [body.personId],
      )
    ).rows[0],
    400,
    'A pessoa precisa de uma conta liberada e identidade de acesso ativa.',
  );
  ensure(
    (
      await client.query('SELECT id FROM organizations WHERE id=$1 AND active', [
        body.organizationId,
      ])
    ).rows[0],
    400,
    'Órgão inexistente ou inativo.',
  );
  if (body.sectorId)
    ensure(
      (
        await client.query('SELECT id FROM sectors WHERE id=$1 AND organization_id=$2 AND active', [
          body.sectorId,
          body.organizationId,
        ])
      ).rows[0],
      400,
      'Setor inválido para o órgão.',
    );
  const duplicate = await client.query(
    `SELECT id FROM memberships WHERE person_id=$1 AND role=$2
         AND($2<>'manager' OR(organization_id=$3 AND sector_id IS NOT DISTINCT FROM $4::uuid))
         AND status='active' AND approved_by IS NOT NULL
         AND(valid_until IS NULL OR valid_until>now())
         AND($5::timestamptz IS NULL OR valid_from<$5::timestamptz) LIMIT 1`,
    [body.personId, body.role, body.organizationId, body.sectorId, body.validUntil],
  );
  ensure(
    !duplicate.rows[0],
    409,
    'Já existe um vínculo aprovado para essa pessoa com o mesmo perfil e abrangência neste período. Consulte o vínculo existente.',
    'MEMBERSHIP_DUPLICATE',
  );
  const id = randomUUID();
  await client.query(
    "INSERT INTO memberships(id,person_id,organization_id,sector_id,role,status,approved_by,valid_until,manager_designation)VALUES($1,$2,$3,$4,$5,'active',$6,$7,$8)",
    [
      id,
      body.personId,
      body.organizationId,
      body.sectorId,
      body.role,
      ctx.personId,
      body.validUntil,
      body.managerDesignation ?? null,
    ],
  );
  await audit(client, ctx, 'membership.approved', 'membership', id, {
    personId: body.personId,
    role: body.role,
    organizationId: body.organizationId,
    sectorId: body.sectorId,
    validUntil: body.validUntil,
  });
  return { id };
}
