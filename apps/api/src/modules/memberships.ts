import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { changeAccess } from '../auth/administration.js';
import { ensure } from '../shared/errors.js';
import { audit } from '../shared/audit.js';
import { current, pagination, page } from './catalogs.js';

const effectiveStatuses = [
  'active',
  'pending',
  'scheduled',
  'expired',
  'revoked',
  'account_blocked',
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
      WHEN a.status='blocked' THEN 'account_blocked'
      WHEN NOT p.active THEN 'person_inactive'
      WHEN NOT EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active) THEN 'identity_inactive'
      WHEN NOT o.active THEN 'organization_inactive'
      WHEN m.sector_id IS NOT NULL AND NOT s.active THEN 'sector_inactive'
      WHEN m.valid_from>now() THEN 'scheduled'
      WHEN m.valid_until IS NOT NULL AND m.valid_until<=now() THEN 'expired'
      ELSE 'active'
    END AS effective_status
  FROM memberships m JOIN people p ON p.id=m.person_id JOIN access_accounts a ON a.person_id=p.id
  JOIN organizations o ON o.id=m.organization_id LEFT JOIN sectors s ON s.id=m.sector_id
  LEFT JOIN people approver ON approver.id=m.approved_by
)`;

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
        `SELECT p.id,p.full_name FROM people p JOIN access_accounts a ON a.person_id=p.id WHERE p.active AND a.status='active'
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
    return changeAccess(db, req, async (client, ctx) => {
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

  app.post('/api/vinculos/:id/renovar', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const body = z
      .object({
        expectedValidUntil: z.string().datetime(),
        validUntil: z.string().datetime(),
        reason: z.string().trim().min(3).max(300),
      })
      .strict()
      .parse(req.body);
    return changeAccess(db, req, async (client, ctx) => {
      const m = (await client.query('SELECT * FROM memberships WHERE id=$1 FOR UPDATE', [id]))
        .rows[0];
      ensure(m, 404, 'Vínculo não encontrado.');
      ensure(
        m.person_id !== ctx.personId,
        409,
        'Outro administrador deve renovar seus vínculos.',
        'SELF_APPROVAL_DENIED',
      );
      ensure(
        m.role !== 'admin' && m.valid_until,
        409,
        'A renovação é para vínculos com vencimento. Administradores permanecem sem vencimento.',
        'RENEWAL_NOT_ALLOWED',
      );
      ensure(
        m.status === 'active' && m.approved_by && new Date(m.valid_from) <= new Date(),
        409,
        'Somente vínculos aprovados, iniciados e não revogados podem ser renovados.',
        'RENEWAL_NOT_ALLOWED',
      );
      ensure(
        new Date(m.valid_until).getTime() === new Date(body.expectedValidUntil).getTime(),
        409,
        'A validade mudou. Recarregue o vínculo e revise novamente.',
        'STALE_MEMBERSHIP',
      );
      ensure(
        new Date(body.validUntil) > new Date() &&
          new Date(body.validUntil) > new Date(m.valid_until),
        400,
        'A nova validade deve ser futura e posterior à validade anterior.',
      );
      ensure(
        (
          await client.query(
            `SELECT p.id FROM people p JOIN access_accounts a ON a.person_id=p.id
        JOIN organizations o ON o.id=$2 LEFT JOIN sectors s ON s.id=$3
        WHERE p.id=$1 AND p.active AND a.status='active' AND o.active AND(s.id IS NULL OR s.active)
        AND EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active)`,
            [m.person_id, m.organization_id, m.sector_id],
          )
        ).rows[0],
        409,
        'Confira a conta, identidade, órgão e setor antes de renovar.',
      );
      const duplicate = await client.query(
        `SELECT id FROM memberships WHERE id<>$1 AND person_id=$2 AND role=$3
        AND($3<>'manager' OR(organization_id=$4 AND sector_id IS NOT DISTINCT FROM $5::uuid))
        AND status='active' AND approved_by IS NOT NULL AND(valid_until IS NULL OR valid_until>now())
        AND valid_from<$6::timestamptz LIMIT 1`,
        [id, m.person_id, m.role, m.organization_id, m.sector_id, body.validUntil],
      );
      ensure(
        !duplicate.rows[0],
        409,
        'Outro vínculo já cobre este perfil e abrangência no período.',
        'MEMBERSHIP_DUPLICATE',
      );
      const newId = randomUUID();
      await client.query("UPDATE memberships SET status='revoked' WHERE id=$1", [id]);
      await client.query(
        `INSERT INTO memberships(id,person_id,organization_id,sector_id,role,status,approved_by,valid_until)
        VALUES($1,$2,$3,$4,$5,'active',$6,$7)`,
        [newId, m.person_id, m.organization_id, m.sector_id, m.role, ctx.personId, body.validUntil],
      );
      await audit(client, ctx, 'membership.renewed', 'membership', newId, {
        personId: m.person_id,
        role: m.role,
        organizationId: m.organization_id,
        sectorId: m.sector_id,
        previousMembershipId: id,
        previousValidUntil: new Date(m.valid_until).toISOString(),
        validUntil: body.validUntil,
        reason: body.reason,
      });
      return { id: newId, previousMembershipId: id };
    });
  });

  app.post('/api/vinculos/:id/revogar', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    return changeAccess(db, req, async (client, ctx) => {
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
