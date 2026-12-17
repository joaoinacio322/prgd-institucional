import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { assertScope, isGrgd, type AccessContext } from '../auth/access.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { current, page, pagination } from './catalogs.js';
import { organizationData, sectorData } from './catalog-validation.js';
import { catalogWrite } from './catalog-write.js';

type Kind = 'organization' | 'sector';
const reason = z.string().trim().min(3).max(300);
const base = z.object({ expectedVersion: z.number().int().positive(), reason }).strict();
const keys = {
  organization: [
    'name',
    'code',
    'cnpj',
    'phone',
    'address',
    'latitude',
    'longitude',
    'legal_nature',
    'email',
    'website',
    'siafe_code',
    'cep',
    'street',
    'address_number',
    'address_complement',
    'neighborhood',
    'city',
    'state',
    'reference_point',
    'contacts',
    'logo_image',
  ],
  sector: ['name', 'code', 'phone', 'email', 'type'],
} as const;
function snapshot(record: Record<string, unknown>, kind: Kind) {
  return Object.fromEntries(keys[kind].map((key) => [key, record[key]]));
}
async function recordFor(db: Pool | PoolClient, kind: Kind, id: string, lock = false) {
  if (kind === 'organization')
    return (
      await db.query('SELECT * FROM organizations WHERE id=$1' + (lock ? ' FOR UPDATE' : ''), [id])
    ).rows[0];
  const record = (
    await db.query('SELECT * FROM sectors WHERE id=$1' + (lock ? ' FOR UPDATE' : ''), [id])
  ).rows[0];
  if (!record) return null;
  const org = (
    await db.query(
      'SELECT name,active FROM organizations WHERE id=$1' + (lock ? ' FOR SHARE' : ''),
      [record.organization_id],
    )
  ).rows[0];
  return { ...record, organization_name: org.name, organization_active: org.active };
}
function active(record: any, kind: Kind) {
  return record?.active && (kind === 'organization' || record.organization_active);
}
async function impactFor(db: Pool | PoolClient, kind: Kind, record: any) {
  const orgId = kind === 'organization' ? record.id : record.organization_id;
  const sectorId = kind === 'sector' ? record.id : null;
  return (
    await db.query(
      `SELECT
    (SELECT count(*)::int FROM sectors WHERE organization_id=$1 AND active AND $2::uuid IS NULL) AS sectors,
    (SELECT count(*)::int FROM memberships WHERE organization_id=$1 AND ($2::uuid IS NULL OR sector_id=$2) AND status='active' AND approved_by IS NOT NULL AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now())) AS memberships,
    (SELECT count(*)::int FROM participants WHERE organization_id=$1 AND ($2::uuid IS NULL OR sector_id=$2) AND active) AS participants,
    (SELECT count(*)::int FROM registrations WHERE organization_id=$1 AND ($2::uuid IS NULL OR sector_id=$2)) AS registrations`,
      [orgId, sectorId],
    )
  ).rows[0];
}
function versionCheck(record: any, version: number) {
  ensure(
    record.version === version,
    409,
    'O cadastro mudou desde que a ficha foi aberta. Atualize os dados antes de continuar.',
    'CATALOG_CHANGED',
  );
}
async function uniqueFields(client: PoolClient, kind: Kind, record: any, data: any) {
  if (kind === 'organization')
    ensure(
      !(
        await client.query('SELECT id FROM organizations WHERE lower(code)=lower($1) AND id<>$2', [
          data.code,
          record.id,
        ])
      ).rows[0],
      409,
      'A sigla já está reservada para outro órgão.',
    );
  else {
    ensure(
      !(
        await client.query(
          "SELECT id FROM sectors WHERE organization_id=$1 AND id<>$2 AND lower(regexp_replace(trim(name),'[[:space:]]+',' ','g'))=lower($3)",
          [record.organization_id, record.id, data.name],
        )
      ).rows[0],
      409,
      'Já existe outro setor com esse nome no órgão.',
    );
    if (data.code)
      ensure(
        !(
          await client.query(
            'SELECT id FROM sectors WHERE organization_id=$1 AND id<>$2 AND lower(code)=lower($3)',
            [record.organization_id, record.id, data.code],
          )
        ).rows[0],
        409,
        'Já existe outro setor com essa sigla no órgão.',
      );
  }
}
async function apply(
  client: PoolClient,
  ctx: AccessContext,
  kind: Kind,
  record: any,
  operation: string,
  data: any,
  why: string,
  requestId?: string,
) {
  ensure(
    ctx.role === 'admin',
    403,
    'Somente o administrador PRGD pode efetivar edições e exclusões.',
  );
  ensure(active(record, kind), 409, 'O cadastro ou seu órgão está inativo.');
  const before = snapshot(record, kind);
  if (operation === 'edit') {
    await uniqueFields(client, kind, record, data);
    if (kind === 'organization')
      await client.query(
        'UPDATE organizations SET name=$1,code=$2,cnpj=$3,phone=$4,address=$5,latitude=$6,longitude=$7,legal_nature=$8,email=$9,website=$10,siafe_code=$11,cep=$12,street=$13,address_number=$14,address_complement=$15,neighborhood=$16,city=$17,state=$18,reference_point=$19,contacts=$20,logo_image=$21,updated_at=now(),version=version+1 WHERE id=$22',
        [
          data.name,
          data.code,
          data.cnpj,
          data.phone,
          data.address,
          data.latitude,
          data.longitude,
          data.legal_nature,
          data.email,
          data.website,
          data.siafe_code,
          data.cep,
          data.street,
          data.address_number,
          data.address_complement,
          data.neighborhood,
          data.city,
          data.state,
          data.reference_point,
          JSON.stringify(data.contacts ?? []),
          data.logo_image,
          record.id,
        ],
      );
    else
      await client.query(
        'UPDATE sectors SET name=$1,code=$2,phone=$3,email=$4,type=$5,version=version+1 WHERE id=$6',
        [data.name, data.code, data.phone, data.email, data.type, record.id],
      );
  } else {
    ensure(
      kind !== 'organization' || record.id !== ctx.organizationId,
      409,
      'Não é possível excluir o órgão do vínculo administrativo em uso. Reatribua o acesso antes de excluí-lo.',
      'CURRENT_ORGANIZATION',
    );
    await client.query(
      `UPDATE ${kind === 'organization' ? 'organizations' : 'sectors'} SET active=false,version=version+1 WHERE id=$1`,
      [record.id],
    );
  }
  await audit(
    client,
    ctx,
    kind + (operation === 'edit' ? '.updated' : '.deleted'),
    kind,
    record.id,
    {
      reason: why,
      before: { ...before, active: record.active, version: record.version },
      after:
        operation === 'edit'
          ? { ...data, active: true, version: record.version + 1 }
          : { ...before, active: false, version: record.version + 1 },
      ...(requestId ? { requestId } : {}),
    },
  );
}
async function propose(
  client: PoolClient,
  ctx: AccessContext,
  kind: Kind,
  record: any,
  operation: string,
  data: any,
  why: string,
) {
  ensure(ctx.role === 'grgd', 403, 'Solicitação restrita à equipe GRGD.');
  const duplicate = (
    await client.query(
      "SELECT id FROM catalog_change_requests WHERE resource_type=$1 AND resource_id=$2 AND status='pending'",
      [kind, record.id],
    )
  ).rows[0];
  ensure(
    !duplicate,
    409,
    'Já existe uma revisão pendente para este cadastro. Aguarde a decisão ou cancele sua solicitação.',
    'CATALOG_PENDING',
  );
  const id = randomUUID();
  await client.query(
    'INSERT INTO catalog_change_requests(id,resource_type,resource_id,organization_id,operation,expected_version,before_data,proposed_data,reason,requested_by,requested_membership_id)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [
      id,
      kind,
      record.id,
      kind === 'organization' ? record.id : record.organization_id,
      operation,
      record.version,
      JSON.stringify(snapshot(record, kind)),
      JSON.stringify(data),
      why,
      ctx.personId,
      ctx.membershipId,
    ],
  );
  await audit(client, ctx, 'catalog_change.submitted', 'catalog_change', id, {
    resourceType: kind,
    resourceId: record.id,
    operation,
    reason: why,
  });
  return { id, status: 'pending' };
}
const selection = `SELECT r.*,p.full_name AS requester_name,reviewer.full_name AS reviewer_name,o.name AS organization_name,
  CASE WHEN r.resource_type='organization' THEN coalesce(target_org.version<>r.expected_version OR NOT target_org.active,true)
  ELSE coalesce(target_sector.version<>r.expected_version OR NOT target_sector.active OR NOT o.active,true) END AS stale
 FROM catalog_change_requests r JOIN people p ON p.id=r.requested_by
 JOIN organizations o ON o.id=r.organization_id LEFT JOIN people reviewer ON reviewer.id=r.reviewed_by
 LEFT JOIN organizations target_org ON r.resource_type='organization' AND target_org.id=r.resource_id
 LEFT JOIN sectors target_sector ON r.resource_type='sector' AND target_sector.id=r.resource_id`;
export async function catalogChangeRoutes(app: FastifyInstance, db: Pool) {
  for (const [path, kind] of [
    ['orgaos', 'organization'],
    ['setores', 'sector'],
  ] as const) {
    app.get('/api/' + path + '/:id', async (req) => {
      const ctx = await current(db, req),
        id = z
          .string()
          .uuid()
          .parse((req.params as { id: string }).id);
      const record = await recordFor(db, kind, id);
      ensure(record, 404, 'Cadastro não encontrado.');
      if (!isGrgd(ctx)) {
        assertScope(
          ctx,
          kind === 'organization' ? record.id : record.organization_id,
          kind === 'sector' ? record.id : ctx.sectorId,
        );
        ensure(active(record, kind), 404, 'Cadastro não encontrado.');
      }
      return { record, impact: isGrgd(ctx) ? await impactFor(db, kind, record) : null };
    });
    for (const operation of ['edit', 'delete'] as const) {
      app.post(
        '/api/' + path + '/:id/' + (operation === 'edit' ? 'editar' : 'excluir'),
        { bodyLimit: 196608 },
        async (req) => {
          const id = z
            .string()
            .uuid()
            .parse((req.params as { id: string }).id);
          const body: { expectedVersion: number; reason: string; data?: Record<string, unknown> } =
            operation === 'edit'
              ? base
                  .extend({ data: kind === 'organization' ? organizationData : sectorData })
                  .strict()
                  .parse(req.body)
              : base.parse(req.body);
          return catalogWrite(
            db,
            req,
            async (client, ctx) => {
              const record = await recordFor(client, kind, id, true);
              ensure(record, 404, 'Cadastro não encontrado.');
              ensure(active(record, kind), 409, 'O cadastro ou seu órgão está inativo.');
              versionCheck(record, body.expectedVersion);
              const data = operation === 'edit' ? body.data! : { active: false };
              if (operation === 'edit') {
                ensure(
                  !isDeepStrictEqual(snapshot(record, kind), data),
                  400,
                  'Não há alterações para salvar.',
                );
                await uniqueFields(client, kind, record, data);
              }
              if (ctx.role === 'grgd')
                return propose(client, ctx, kind, record, operation, data, body.reason);
              await apply(client, ctx, kind, record, operation, data, body.reason);
              return { id, status: 'applied' };
            },
            (client) => recordFor(client, kind, id, true),
          );
        },
      );
    }
  }
  app.get('/api/revisoes-cadastrais', async (req) => {
    const ctx = await current(db, req);
    ensure(isGrgd(ctx), 403, 'Revisões restritas à administração e GRGD.');
    const f = pagination
      .extend({
        status: z.enum(['pending', 'approved', 'rejected', 'cancelled', 'all']).default('pending'),
      })
      .parse(req.query);
    const rows = (
      await db.query(
        selection +
          ` WHERE ($1::boolean OR r.requested_by=$2) AND ($3='all' OR r.status=$3)
      AND (r.before_data->>'name' ILIKE $4 OR o.name ILIKE $4 OR p.full_name ILIKE $4)
      ORDER BY r.created_at DESC,r.id DESC LIMIT $5 OFFSET $6`,
        [ctx.role === 'admin', ctx.personId, f.status, '%' + f.q + '%', f.limit + 1, f.offset],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.get('/api/revisoes-cadastrais/:id', async (req) => {
    const ctx = await current(db, req);
    ensure(isGrgd(ctx), 403, 'Revisões restritas à administração e GRGD.');
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const r = (
      await db.query(selection + ' WHERE r.id=$1 AND ($2::boolean OR r.requested_by=$3)', [
        id,
        ctx.role === 'admin',
        ctx.personId,
      ])
    ).rows[0];
    ensure(r, 404, 'Revisão não encontrada.');
    const record = await recordFor(db, r.resource_type, r.resource_id);
    return {
      request: r,
      current: record,
      impact: record ? await impactFor(db, r.resource_type, record) : null,
      stale:
        !record ||
        !active(record, r.resource_type) ||
        record.version !== r.expected_version ||
        !isDeepStrictEqual(snapshot(record, r.resource_type), r.before_data),
      blocked:
        ctx.role === 'admin' &&
        r.operation === 'delete' &&
        r.resource_type === 'organization' &&
        r.resource_id === ctx.organizationId,
    };
  });
  app.post('/api/revisoes-cadastrais/:id/decisao', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const body = z
      .object({ decision: z.enum(['approve', 'reject']), reason })
      .strict()
      .parse(req.body);
    return catalogWrite(
      db,
      req,
      async (client, ctx) => {
        ensure(ctx.role === 'admin', 403, 'Somente o administrador PRGD pode aprovar ou reprovar.');
        const r = (
          await client.query('SELECT * FROM catalog_change_requests WHERE id=$1 FOR UPDATE', [id])
        ).rows[0];
        ensure(r, 404, 'Revisão não encontrada.');
        const status = body.decision === 'approve' ? 'approved' : 'rejected';
        if (
          r.status === status &&
          r.reviewed_by === ctx.personId &&
          r.review_reason === body.reason
        )
          return { ok: true, replayed: true };
        ensure(r.status === 'pending', 409, 'Esta revisão já foi decidida ou cancelada.');
        if (body.decision === 'approve') {
          const record = await recordFor(client, r.resource_type, r.resource_id, true);
          ensure(
            record && active(record, r.resource_type),
            409,
            'O cadastro foi excluído ou está inativo. Reprove a solicitação.',
            'CATALOG_CHANGED',
          );
          versionCheck(record, r.expected_version);
          ensure(
            isDeepStrictEqual(snapshot(record, r.resource_type), r.before_data),
            409,
            'O cadastro mudou desde a solicitação. Reprove e solicite uma nova proposta.',
            'CATALOG_CHANGED',
          );
          const data =
            r.operation === 'edit'
              ? (r.resource_type === 'organization' ? organizationData : sectorData).parse(
                  r.proposed_data,
                )
              : { active: false };
          await apply(client, ctx, r.resource_type, record, r.operation, data, body.reason, r.id);
        }
        await client.query(
          'UPDATE catalog_change_requests SET status=$1,reviewed_by=$2,review_reason=$3,reviewed_at=now() WHERE id=$4',
          [status, ctx.personId, body.reason, id],
        );
        await audit(client, ctx, 'catalog_change.' + status, 'catalog_change', id, {
          resourceType: r.resource_type,
          resourceId: r.resource_id,
          reason: body.reason,
        });
        return { ok: true, replayed: false };
      },
      async (client) => {
        if (body.decision !== 'approve') return;
        const target = (
          await client.query(
            'SELECT resource_type,resource_id FROM catalog_change_requests WHERE id=$1',
            [id],
          )
        ).rows[0];
        if (target) await recordFor(client, target.resource_type, target.resource_id, true);
      },
    );
  });
  app.post('/api/revisoes-cadastrais/:id/cancelar', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    z.object({}).strict().parse(req.body);
    return catalogWrite(db, req, async (client, ctx) => {
      const r = (
        await client.query('SELECT * FROM catalog_change_requests WHERE id=$1 FOR UPDATE', [id])
      ).rows[0];
      ensure(
        r && ctx.role === 'grgd' && r.requested_by === ctx.personId,
        403,
        'Somente o solicitante pode cancelar sua revisão.',
      );
      ensure(r.status === 'pending', 409, 'A revisão já foi decidida ou cancelada.');
      await client.query(
        "UPDATE catalog_change_requests SET status='cancelled',reviewed_by=$1,review_reason='Cancelada pelo solicitante',reviewed_at=now() WHERE id=$2",
        [ctx.personId, id],
      );
      await audit(client, ctx, 'catalog_change.cancelled', 'catalog_change', id, {
        resourceType: r.resource_type,
        resourceId: r.resource_id,
      });
      return { ok: true };
    });
  });
}
