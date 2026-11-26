import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type { AccessContext } from '../auth/access.js';
import { changeProfileAccess, staffContext } from '../auth/administration.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { page, pagination } from './catalogs.js';
import { approveMembership } from './membership-grants.js';
import { accessProfiles, personAccessCtes } from './person-access.js';

const reason = z.string().trim().min(3).max(300);
const proposalSchema = z
  .object({
    profile: z.enum(accessProfiles),
    organizationId: z.string().uuid().nullable().default(null),
    sectorId: z.string().uuid().nullable().default(null),
    validUntil: z.string().datetime().nullable().default(null),
    designation: z.enum(['titular', 'substituto']).nullable().default(null),
  })
  .strict()
  .superRefine((p, ctx) => {
    function invalid(message: string) {
      ctx.addIssue({ code: 'custom', message });
    }
    if (p.profile === 'common') {
      if (p.organizationId || p.sectorId || p.validUntil || p.designation)
        invalid('Usuário padrão não recebe vínculo de gestão, órgão, setor ou validade.');
      return;
    }
    if (!p.organizationId) invalid('Selecione o órgão autorizado.');
    if (p.profile === 'sector_manager' || p.sectorId)
      invalid(
        'A gestão de setor foi descontinuada. Selecione o perfil Gestor de TIC para um órgão.',
      );
    if (p.profile === 'nsi_manager' ? !p.designation : !!p.designation)
      invalid('Informe titular ou substituto somente para Gestor de TIC.');
    if (p.profile === 'admin' && p.validUntil)
      invalid('O perfil administrador não possui vencimento.');
  });
type Proposal = z.infer<typeof proposalSchema>;
const idOf = (req: { params: unknown }) =>
  z
    .string()
    .uuid()
    .parse((req.params as { id: string }).id);
const roleFor = (p: Proposal) =>
  p.profile === 'admin' || p.profile === 'grgd' ? p.profile : 'manager';

async function stateFor(db: Pool | PoolClient, id: string) {
  const account = (
    await db.query(
      `WITH ${personAccessCtes}
    SELECT a.person_id,a.status,a.status_changed_at,a.login_not_before,p.full_name,p.active AS person_active,pa.access_status,pa.access_profiles
    FROM access_accounts a JOIN people p ON p.id=a.person_id JOIN person_access pa ON pa.person_id=p.id
    WHERE p.id=$1`,
      [id],
    )
  ).rows[0];
  ensure(account, 404, 'Conta não encontrada.');
  const identities = (
    await db.query('SELECT id,active FROM identities WHERE person_id=$1 ORDER BY id', [id])
  ).rows;
  const memberships = (
    await db.query(
      `SELECT m.id,m.role,m.organization_id,m.sector_id,m.status,m.approved_by,
    m.valid_from,m.valid_until,m.manager_designation,o.name AS organization_name,o.active AS organization_active,
    s.name AS sector_name,s.active AS sector_active
    FROM memberships m JOIN organizations o ON o.id=m.organization_id LEFT JOIN sectors s ON s.id=m.sector_id
    WHERE m.person_id=$1 ORDER BY m.id`,
      [id],
    )
  ).rows;
  const security = {
    status: account.status,
    statusChangedAt: account.status_changed_at,
    loginNotBefore: account.login_not_before,
    personActive: account.person_active,
    identities,
    memberships: memberships.map(({ organization_name, sector_name, ...m }) => m),
  };
  const version = createHash('sha256').update(JSON.stringify(security)).digest('hex');
  return { account, memberships, version };
}
function versionCheck(state: Awaited<ReturnType<typeof stateFor>>, expected: string) {
  ensure(
    state.version === expected,
    409,
    'As permissões, a conta ou a abrangência mudaram. Recarregue e revise a alteração.',
    'ACCESS_CHANGED',
  );
}
async function validateProposal(
  client: PoolClient,
  ctx: AccessContext,
  state: Awaited<ReturnType<typeof stateFor>>,
  p: Proposal,
) {
  ensure(
    state.account.person_id !== ctx.personId,
    409,
    'Outro administrador deve revisar seu próprio perfil.',
    'SELF_PROFILE_CHANGE_DENIED',
  );
  if (p.profile === 'common') return;
  ensure(
    state.account.access_status === 'enabled',
    409,
    'Para conceder gestão, a conta, a pessoa e uma identidade precisam estar ativas.',
  );
  ensure(
    !p.validUntil || new Date(p.validUntil) > new Date(),
    400,
    'A validade deve estar no futuro.',
  );
  ensure(
    (await client.query('SELECT id FROM organizations WHERE id=$1 AND active', [p.organizationId]))
      .rows[0],
    400,
    'Órgão inexistente ou inativo.',
  );
  if (p.sectorId)
    ensure(
      (
        await client.query('SELECT id FROM sectors WHERE id=$1 AND organization_id=$2 AND active', [
          p.sectorId,
          p.organizationId,
        ])
      ).rows[0],
      400,
      'Setor inválido para o órgão.',
    );
}
async function applyProfile(
  client: PoolClient,
  ctx: AccessContext,
  state: Awaited<ReturnType<typeof stateFor>>,
  p: Proposal,
  why: string,
  requestId?: string,
) {
  ensure(ctx.role === 'admin', 403, 'Somente o administrador PRGD pode aplicar a troca de perfil.');
  await validateProposal(client, ctx, state, p);
  const personId = state.account.person_id;
  if (
    state.memberships.some((m) => m.role === 'admin' && m.status === 'active') &&
    p.profile !== 'admin'
  ) {
    ensure(
      (
        await client.query(
          `SELECT m.id FROM memberships m JOIN access_accounts a ON a.person_id=m.person_id
      JOIN people p ON p.id=m.person_id JOIN organizations o ON o.id=m.organization_id
      LEFT JOIN sectors s ON s.id=m.sector_id WHERE m.person_id<>$1 AND m.role='admin' AND m.status='active'
      AND m.approved_by IS NOT NULL AND m.valid_from<=now() AND(m.valid_until IS NULL OR m.valid_until>now())
      AND a.status='active' AND p.active AND o.active AND(s.id IS NULL OR s.active)
      AND EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active) LIMIT 1`,
          [personId],
        )
      ).rows[0],
      409,
      'Mantenha outro administrador com acesso válido.',
      'LAST_ADMIN_REQUIRED',
    );
  }
  const revoked = (
    await client.query(
      `UPDATE memberships SET status='revoked' WHERE person_id=$1
    AND status IN('active','pending') AND(valid_until IS NULL OR valid_until>now()) RETURNING id`,
      [personId],
    )
  ).rows;
  let membershipId: string | null = null;
  if (p.profile !== 'common') {
    const grant = await approveMembership(client, ctx, {
      personId,
      organizationId: p.organizationId!,
      sectorId: p.sectorId,
      role: roleFor(p),
      validUntil: p.validUntil,
      ...(p.profile === 'nsi_manager' ? { managerDesignation: p.designation! } : {}),
    });
    membershipId = grant.id;
  }
  // A sessão continua autenticada, mas precisa escolher o novo vínculo (se houver).
  await client.query('UPDATE sessions SET active_membership_id=NULL WHERE person_id=$1', [
    personId,
  ]);
  await audit(client, ctx, 'account.profile_changed', 'account', personId, {
    reason: why,
    before: state.memberships,
    after: p,
    revokedMembershipIds: revoked.map((m) => m.id),
    membershipId,
    ...(requestId ? { requestId } : {}),
  });
  return { status: 'applied', membershipId };
}
const selection = `SELECT r.*,p.full_name,author.full_name AS requester_name,reviewer.full_name AS reviewer_name,
  po.name AS proposal_organization_name,ps.name AS proposal_sector_name,
  ao.name AS applied_organization_name,ase.name AS applied_sector_name
  FROM access_change_requests r JOIN people p ON p.id=r.person_id JOIN people author ON author.id=r.requested_by
  LEFT JOIN people reviewer ON reviewer.id=r.reviewed_by
  LEFT JOIN organizations po ON po.id=(r.proposed_data->>'organizationId')::uuid
  LEFT JOIN sectors ps ON ps.id=(r.proposed_data->>'sectorId')::uuid
  LEFT JOIN organizations ao ON ao.id=(r.applied_data->>'organizationId')::uuid
  LEFT JOIN sectors ase ON ase.id=(r.applied_data->>'sectorId')::uuid`;

export async function accessChangeRoutes(app: FastifyInstance, db: Pool) {
  app.get('/api/contas/:id/permissoes', async (req) => {
    await staffContext(db, req);
    return stateFor(db, idOf(req));
  });
  app.post('/api/contas/:id/perfil', async (req) => {
    const id = idOf(req);
    const body = z
      .object({
        expectedVersion: z.string().regex(/^[a-f0-9]{64}$/),
        reason,
        proposal: proposalSchema,
      })
      .strict()
      .parse(req.body);
    return changeProfileAccess(
      db,
      req,
      async (client, ctx) => {
        const state = await stateFor(client, id);
        versionCheck(state, body.expectedVersion);
        await validateProposal(client, ctx, state, body.proposal);
        if (ctx.role === 'admin')
          return applyProfile(client, ctx, state, body.proposal, body.reason);
        ensure(
          !(
            await client.query(
              "SELECT id FROM access_change_requests WHERE person_id=$1 AND status='pending'",
              [id],
            )
          ).rows[0],
          409,
          'Já existe uma revisão de acesso pendente para esta pessoa.',
          'ACCESS_PENDING',
        );
        const requestId = randomUUID();
        await client.query(
          `INSERT INTO access_change_requests(id,person_id,expected_version,before_data,proposed_data,reason,requested_by,requested_membership_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            requestId,
            id,
            state.version,
            JSON.stringify(state),
            JSON.stringify(body.proposal),
            body.reason,
            ctx.personId,
            ctx.membershipId,
          ],
        );
        await audit(client, ctx, 'access_change.submitted', 'access_change', requestId, {
          personId: id,
          proposal: body.proposal,
          reason: body.reason,
        });
        return { id: requestId, status: 'pending' };
      },
      { requireRecent: false },
    );
  });
  app.get('/api/revisoes-acesso', async (req) => {
    const ctx = await staffContext(db, req);
    const f = pagination
      .extend({
        status: z.enum(['pending', 'approved', 'rejected', 'cancelled', 'all']).default('pending'),
      })
      .parse(req.query);
    const rows = (
      await db.query(
        selection +
          ` WHERE ($1::boolean OR r.requested_by=$2) AND($3='all' OR r.status=$3)
      AND(p.full_name ILIKE $4 OR author.full_name ILIKE $4) ORDER BY r.created_at DESC,r.id DESC LIMIT $5 OFFSET $6`,
        [
          ctx.role === 'admin',
          ctx.personId,
          f.status,
          '%' + f.q.trim() + '%',
          f.limit + 1,
          f.offset,
        ],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.get('/api/revisoes-acesso/:id', async (req) => {
    const ctx = await staffContext(db, req);
    const request = (
      await db.query(selection + ' WHERE r.id=$1 AND($2::boolean OR r.requested_by=$3)', [
        idOf(req),
        ctx.role === 'admin',
        ctx.personId,
      ])
    ).rows[0];
    ensure(request, 404, 'Revisão de acesso não encontrada.');
    const current = await stateFor(db, request.person_id);
    return {
      request,
      current,
      stale: current.version !== request.expected_version,
      self: request.person_id === ctx.personId,
    };
  });
  app.post('/api/revisoes-acesso/:id/decisao', async (req) => {
    const id = idOf(req);
    const body = z
      .object({
        decision: z.enum(['approve', 'reject']),
        reason,
        proposal: proposalSchema.optional(),
      })
      .strict()
      .parse(req.body);
    ensure(body.decision === 'approve' || !body.proposal, 400, 'Reprovação não altera a proposta.');
    return changeProfileAccess(
      db,
      req,
      async (client, ctx) => {
        ensure(
          ctx.role === 'admin',
          403,
          'Somente o administrador PRGD aprova ou reprova acessos.',
        );
        const r = (
          await client.query('SELECT * FROM access_change_requests WHERE id=$1 FOR UPDATE', [id])
        ).rows[0];
        ensure(r, 404, 'Revisão de acesso não encontrada.');
        const status = body.decision === 'approve' ? 'approved' : 'rejected';
        const finalProposal =
          body.decision === 'approve'
            ? proposalSchema.parse(body.proposal ?? r.proposed_data)
            : null;
        if (
          r.status === status &&
          r.reviewed_by === ctx.personId &&
          r.review_reason === body.reason &&
          isDeepStrictEqual(finalProposal, r.applied_data)
        )
          return { ok: true, replayed: true };
        ensure(r.status === 'pending', 409, 'Esta revisão já foi decidida ou cancelada.');
        if (finalProposal) {
          const current = await stateFor(client, r.person_id);
          versionCheck(current, r.expected_version);
          await applyProfile(client, ctx, current, finalProposal, body.reason, r.id);
        }
        await client.query(
          'UPDATE access_change_requests SET status=$1,reviewed_by=$2,review_reason=$3,reviewed_at=now(),applied_data=$4 WHERE id=$5',
          [
            status,
            ctx.personId,
            body.reason,
            finalProposal ? JSON.stringify(finalProposal) : null,
            id,
          ],
        );
        await audit(client, ctx, 'access_change.' + status, 'access_change', id, {
          personId: r.person_id,
          reason: body.reason,
          ...(finalProposal
            ? {
                applied: finalProposal,
                adjusted: !isDeepStrictEqual(finalProposal, r.proposed_data),
              }
            : {}),
        });
        return { ok: true, replayed: false };
      },
      { requireRecent: body.decision !== 'approve' },
    );
  });
  app.post('/api/revisoes-acesso/:id/cancelar', async (req) => {
    const id = idOf(req);
    z.object({}).strict().parse(req.body);
    return changeProfileAccess(db, req, async (client, ctx) => {
      const r = (
        await client.query('SELECT * FROM access_change_requests WHERE id=$1 FOR UPDATE', [id])
      ).rows[0];
      ensure(
        r && ctx.role === 'grgd' && r.requested_by === ctx.personId,
        403,
        'Somente o solicitante pode cancelar a pendência.',
      );
      ensure(r.status === 'pending', 409, 'Esta revisão já foi decidida ou cancelada.');
      await client.query(
        "UPDATE access_change_requests SET status='cancelled',reviewed_by=$1,review_reason='Cancelada pelo solicitante',reviewed_at=now() WHERE id=$2",
        [ctx.personId, id],
      );
      await audit(client, ctx, 'access_change.cancelled', 'access_change', id, {
        personId: r.person_id,
      });
      return { ok: true };
    });
  });
}
