import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { contextFor, viewerFor, assertRecent, type AccessContext } from '../auth/access.js';
import { SESSION_COOKIE } from '../auth/session.js';
import { transaction } from '../db/database.js';
import { ensure } from '../shared/errors.js';
import { audit } from '../shared/audit.js';
import { current, pagination, page } from './catalogs.js';

const effectiveStatuses = [
  'active',
  'pending',
  'scheduled',
  'expired',
  'revoked',
  'person_inactive',
  'identity_inactive',
  'organization_inactive',
  'sector_inactive',
] as const;
const filters = pagination.extend({
  role: z.enum(['admin', 'grgd', 'manager']).optional(),
  organizationId: z.string().uuid().optional(),
  sectorId: z.string().uuid().optional(),
  effectiveStatus: z.enum(effectiveStatuses).optional(),
});

// O estado gravado permanece no histórico; a situação efetiva explica se o acesso funciona agora.
const grantsQuery = `WITH grants AS (
  SELECT m.*,p.full_name,o.name AS organization_name,s.name AS sector_name,
    approver.full_name AS approver_name,p.active AS person_active,
    EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active) AS identity_active,
    CASE
      WHEN m.status='revoked' THEN 'revoked'
      WHEN m.status='pending' OR m.approved_by IS NULL THEN 'pending'
      WHEN NOT p.active THEN 'person_inactive'
      WHEN NOT EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active) THEN 'identity_inactive'
      WHEN NOT o.active THEN 'organization_inactive'
      WHEN m.sector_id IS NOT NULL AND NOT s.active THEN 'sector_inactive'
      WHEN m.valid_from>now() THEN 'scheduled'
      WHEN m.valid_until IS NOT NULL AND m.valid_until<=now() THEN 'expired'
      ELSE 'active'
    END AS effective_status
  FROM memberships m JOIN people p ON p.id=m.person_id
  JOIN organizations o ON o.id=m.organization_id LEFT JOIN sectors s ON s.id=m.sector_id
  LEFT JOIN people approver ON approver.id=m.approved_by
)`;

async function changeMembership<T>(
  db: Pool,
  req: FastifyRequest,
  work: (client: PoolClient, ctx: AccessContext) => Promise<T>,
) {
  return transaction(db, async (client) => {
    // Mesma ordem para concessões e revogações. Revalida o administrador DEPOIS
    // da espera: duas revogações cruzadas não podem retirar ambos os acessos.
    await client.query('SELECT pg_advisory_xact_lock(1347569476, 1)');
    const ctx = await contextFor(
      client,
      await viewerFor(client, req.cookies[SESSION_COOKIE]),
      true,
    );
    ensure(ctx.role === 'admin', 403, 'Somente administradores podem alterar vínculos.');
    assertRecent(ctx);
    return work(client, ctx);
  });
}

export async function membershipRoutes(app: FastifyInstance, db: Pool) {
  app.get('/api/vinculos', async (req) => {
    const ctx = await current(db, req);
    ensure(ctx.role === 'admin', 403, 'Consulta restrita à administração.');
    const p = filters.parse(req.query);
    const rows = (
      await db.query(
        `${grantsQuery} SELECT * FROM grants
       WHERE(full_name ILIKE $1 OR organization_name ILIKE $1 OR sector_name ILIKE $1)
       AND($2::text IS NULL OR role=$2) AND($3::uuid IS NULL OR organization_id=$3)
       AND($4::uuid IS NULL OR sector_id=$4) AND($5::text IS NULL OR effective_status=$5)
       ORDER BY created_at DESC,id DESC LIMIT $6 OFFSET $7`,
        [
          '%' + p.q.trim() + '%',
          p.role ?? null,
          p.organizationId ?? null,
          p.sectorId ?? null,
          p.effectiveStatus ?? null,
          p.limit + 1,
          p.offset,
        ],
      )
    ).rows;
    return page(rows, p.limit, p.offset);
  });

  app.get('/api/pessoas-acesso', async (req) => {
    const ctx = await current(db, req);
    ensure(ctx.role === 'admin', 403, 'Consulta restrita à administração.');
    const p = pagination
      .extend({ excludeSelf: z.enum(['true', 'false']).default('false') })
      .parse(req.query);
    const rows = (
      await db.query(
        `SELECT p.id,p.full_name FROM people p WHERE p.active
       AND EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active)
       AND p.full_name ILIKE $1 AND($2::uuid IS NULL OR p.id<>$2)
       ORDER BY p.full_name,p.id LIMIT $3 OFFSET $4`,
        [
          '%' + p.q.trim() + '%',
          p.excludeSelf === 'true' ? ctx.personId : null,
          p.limit + 1,
          p.offset,
        ],
      )
    ).rows;
    return page(rows, p.limit, p.offset);
  });

  app.post('/api/vinculos', async (req) => {
    const body = z
      .object({
        personId: z.string().uuid(),
        organizationId: z.string().uuid(),
        sectorId: z.string().uuid().nullable().default(null),
        role: z.enum(['admin', 'grgd', 'manager']),
        validUntil: z.string().datetime().nullable().default(null),
      })
      .strict()
      .parse(req.body);
    return changeMembership(db, req, async (client, ctx) => {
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
            'SELECT p.id FROM people p WHERE p.id=$1 AND p.active AND EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active)',
            [body.personId],
          )
        ).rows[0],
        400,
        'A pessoa precisa de identidade de acesso provisionada.',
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
            await client.query(
              'SELECT id FROM sectors WHERE id=$1 AND organization_id=$2 AND active',
              [body.sectorId, body.organizationId],
            )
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
        "INSERT INTO memberships(id,person_id,organization_id,sector_id,role,status,approved_by,valid_until)VALUES($1,$2,$3,$4,$5,'active',$6,$7)",
        [
          id,
          body.personId,
          body.organizationId,
          body.sectorId,
          body.role,
          ctx.personId,
          body.validUntil,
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
    });
  });

  app.post('/api/vinculos/:id/revogar', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    return changeMembership(db, req, async (client, ctx) => {
      const m = (await client.query('SELECT * FROM memberships WHERE id=$1 FOR UPDATE', [id]))
        .rows[0];
      ensure(m, 404, 'Vínculo não encontrado.');
      ensure(
        m.person_id !== ctx.personId,
        409,
        'Outro administrador deve revisar seus próprios vínculos.',
        'SELF_REVOCATION_DENIED',
      );
      if (m.status === 'revoked') return { ok: true };
      await client.query("UPDATE memberships SET status='revoked' WHERE id=$1", [id]);
      await audit(client, ctx, 'membership.revoked', 'membership', id, {
        personId: m.person_id,
        role: m.role,
        organizationId: m.organization_id,
        sectorId: m.sector_id,
      });
      return { ok: true };
    });
  });
}
