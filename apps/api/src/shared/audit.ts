import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { AccessContext } from '../auth/access.js';
export async function audit(
  client: PoolClient,
  ctx: Pick<AccessContext, 'personId'> & {
    membershipId: string | null;
    organizationId: string | null;
  },
  action: string,
  resource: string,
  id: string,
  details: Record<string, unknown> = {},
) {
  await client.query(
    'INSERT INTO audit_events(id,actor_id,membership_id,organization_id,action,resource_type,resource_id,details)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      randomUUID(),
      ctx.personId,
      ctx.membershipId,
      ctx.organizationId,
      action,
      resource,
      id,
      JSON.stringify(details),
    ],
  );
}
