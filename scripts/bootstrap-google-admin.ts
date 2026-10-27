/** Concessão única de primeiro administrador em homologação.
 * Nunca associa identidades por nome: usa a identidade Google previamente
 * autenticada e o e-mail verificado persistido pelo próprio fluxo OIDC.
 * Não cria pessoas, identidades nem organizações.
 */
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';

export type BootstrapResult = 'created' | 'already';

export async function bootstrapGoogleAdmin(
  db: Pool,
  email: string,
  organizationCode: string,
): Promise<BootstrapResult> {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedCode = organizationCode.trim().toUpperCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254)
    throw Error('O e-mail autorizado para o primeiro administrador é inválido.');
  if (!/^[A-Z0-9_-]{2,30}$/.test(normalizedCode))
    throw Error('O código exato do órgão de referência é inválido.');

  const client = await db.connect();
  let transactionOpen = false;
  try {
    await client.query('BEGIN');
    transactionOpen = true;
    // Mesma trava do provisionamento inicial já documentado no projeto.
    await client.query('SELECT pg_advisory_xact_lock(1347569476, 1)');

    // Registro permanente: mesmo que o vínculo seja revogado, um reinício nunca o recria.
    const previousBootstrap = await client.query(
      "SELECT 1 FROM audit_events WHERE action='bootstrap.admin' LIMIT 1",
    );
    if (previousBootstrap.rows.length) {
      await client.query('COMMIT');
      transactionOpen = false;
      return 'already';
    }

    const existingAdmins = await client.query(
      "SELECT 1 FROM memberships WHERE role='admin' AND status='active' LIMIT 1",
    );
    if (existingAdmins.rows.length)
      throw Error('Já existe um administrador ativo; não executar o bootstrap inicial.');

    const identities = await client.query(
      `SELECT i.id AS identity_id, i.person_id
         FROM google_profiles g
         JOIN identities i ON i.id=g.identity_id
         JOIN people p ON p.id=i.person_id
         JOIN access_accounts a ON a.person_id=p.id
        WHERE lower(g.verified_email)=$1
          AND i.issuer='https://accounts.google.com'
          AND i.active AND p.active AND a.status='active'
        FOR SHARE OF g,i,p,a`,
      [normalizedEmail],
    );
    if (identities.rows.length !== 1)
      throw Error(
        'Não foi encontrada exatamente uma identidade Google ativa com o e-mail verificado informado. Entre com a conta correta antes de provisionar.',
      );

    const organizations = await client.query(
      'SELECT id FROM organizations WHERE upper(code)=$1 AND active FOR SHARE',
      [normalizedCode],
    );
    if (organizations.rows.length !== 1)
      throw Error(
        'Órgão de referência não identificado de forma única e ativa pelo código informado.',
      );

    const personId = identities.rows[0].person_id as string;
    const organizationId = organizations.rows[0].id as string;
    const membershipId = randomUUID();

    await client.query(
      `INSERT INTO memberships
       (id,person_id,organization_id,role,status,approved_by)
       VALUES ($1,$2,$3,'admin','active',$2)`,
      [membershipId, personId, organizationId],
    );
    await client.query(
      `INSERT INTO audit_events
       (id,actor_id,membership_id,organization_id,action,resource_type,resource_id,details)
       VALUES ($1,$2,$3,$4,'bootstrap.admin','membership',$3,$5::jsonb)`,
      [
        randomUUID(),
        personId,
        membershipId,
        organizationId,
        JSON.stringify({ method: 'operator-one-time', identityId: identities.rows[0].identity_id }),
      ],
    );

    await client.query('COMMIT');
    transactionOpen = false;
    return 'created';
  } catch (error) {
    if (transactionOpen) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
