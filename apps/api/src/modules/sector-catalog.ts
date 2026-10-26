import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { isGrgd, type AccessContext } from '../auth/access.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { sectorData } from './catalog-validation.js';

export const sectorBody = z.union([
  sectorData.extend({ organizationId: z.string().uuid() }).strict(),
  sectorData.extend({ allOrganizations: z.literal(true) }).strict(),
]);

export async function saveSector(
  client: PoolClient,
  ctx: AccessContext,
  body: z.infer<typeof sectorBody>,
) {
  ensure(isGrgd(ctx), 403, 'Cadastro de setores restrito à administração e GRGD.');
  // Os dois modos usam o mesmo bloqueio. Repetições e concorrência na API
  // preservam um setor já existente, inclusive com diferenças de caixa/espaços.
  await client.query('SELECT pg_advisory_xact_lock(73002110)');
  const all = 'allOrganizations' in body;
  const organizations = (
    await client.query<{ id: string }>(
      'SELECT id FROM organizations WHERE active AND ($1::uuid IS NULL OR id=$1) ORDER BY id FOR SHARE',
      [all ? null : body.organizationId],
    )
  ).rows;
  ensure(organizations.length, 400, 'Órgão inexistente ou inativo.');
  const existing = (
    await client.query<{ id: string; organization_id: string; active: boolean }>(
      `SELECT id,organization_id,active FROM sectors WHERE organization_id=ANY($1::uuid[])
       AND lower(regexp_replace(trim(name),'[[:space:]]+',' ','g'))=lower($2)
       ORDER BY active DESC,id FOR SHARE`,
      [organizations.map((org) => org.id), body.name],
    )
  ).rows;
  const byOrganization = new Map<string, (typeof existing)[number]>();
  for (const sector of existing)
    if (!byOrganization.has(sector.organization_id))
      byOrganization.set(sector.organization_id, sector);

  const batchId = all ? randomUUID() : null;
  let createdCount = 0,
    existingCount = 0,
    inactiveCount = 0,
    singleId = '';
  for (const org of organizations) {
    const previous = byOrganization.get(org.id);
    if (previous) {
      singleId = previous.id;
      existingCount++;
      if (!previous.active) inactiveCount++;
      continue;
    }
    if (body.code)
      ensure(
        !(
          await client.query(
            'SELECT id FROM sectors WHERE organization_id=$1 AND lower(code)=lower($2)',
            [org.id, body.code],
          )
        ).rows[0],
        409,
        'Já existe outro setor com esta sigla no órgão.',
      );
    const id = randomUUID();
    await client.query(
      'INSERT INTO sectors(id,organization_id,name,code,phone,email,type)VALUES($1,$2,$3,$4,$5,$6,$7)',
      [id, org.id, body.name, body.code, body.phone, body.email, body.type],
    );
    await audit(client, ctx, 'sector.created', 'sector', id, {
      organizationId: org.id,
      ...(batchId ? { batchId } : {}),
    });
    singleId = id;
    createdCount++;
  }
  if (batchId)
    await audit(client, ctx, 'sectors.created_all', 'sector_batch', batchId, {
      name: body.name,
      totalOrganizations: organizations.length,
      createdCount,
      existingCount,
      inactiveCount,
    });
  return {
    ...(batchId ? { batchId } : { id: singleId }),
    totalOrganizations: organizations.length,
    createdCount,
    existingCount,
    inactiveCount,
  };
}
