import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { changeAccess, changeProfileAccess, staffContext } from '../auth/administration.js';
import { institutionalSubject, lockInstitutionalIdentity } from '../auth/institutional-account.js';
import type { Config } from '../config.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { page, pagination } from './catalogs.js';
import { approveMembership } from './membership-grants.js';

const uuid = z.string().uuid();
const newStakeholder = z.discriminatedUnion('personMode', [
  z
    .object({
      organizationId: uuid,
      personMode: z.literal('new'),
      name: z.string().trim().min(3).max(150),
    })
    .strict(),
  z.object({ organizationId: uuid, personMode: z.literal('existing'), personId: uuid }).strict(),
]);
const catalog = `FROM stakeholders s JOIN people p ON p.id=s.person_id
  JOIN organizations o ON o.id=s.organization_id LEFT JOIN access_accounts a ON a.person_id=p.id`;
const activeCandidate = `p.active AND NOT EXISTS (
  SELECT 1 FROM access_accounts archived WHERE archived.person_id=p.id
  AND archived.consolidated_into IS NOT NULL)`;
const manager = `EXISTS(SELECT 1 FROM memberships m
  WHERE m.person_id=s.person_id AND m.organization_id=s.organization_id AND m.role='manager'
    AND m.sector_id IS NULL AND m.approved_by IS NOT NULL AND m.status='active'
    AND m.valid_from<=now() AND (m.valid_until IS NULL OR m.valid_until>now()))`;

async function findStakeholder(client: PoolClient, id: string) {
  const row = (
    await client.query(
      `SELECT s.person_id,s.organization_id,a.status AS account_status ${catalog}
     WHERE s.id=$1 AND p.active AND o.active FOR SHARE OF p,o`,
      [id],
    )
  ).rows[0];
  ensure(row, 404, 'Stakeholder inexistente ou vinculado a cadastro inativo.');
  return row as { person_id: string; organization_id: string; account_status: string | null };
}

export async function stakeholderRoutes(app: FastifyInstance, db: Pool, config: Config) {
  const issuer = config.AUTH_MODE === 'oidc' ? config.OIDC_ISSUER! : null;

  app.get('/api/stakeholders', async (req) => {
    await staffContext(db, req);
    const p = pagination.extend({ organizationId: uuid.optional() }).parse(req.query);
    const rows = (
      await db.query(
        `SELECT s.id,s.person_id,p.full_name,o.name AS organization_name,${manager} AS tic_manager,
        CASE WHEN a.status='blocked' THEN 'blocked'
          WHEN EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.issuer=$4
            AND i.active) THEN 'institutional'
          WHEN EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active) THEN 'other'
          ELSE 'unlinked' END AS login_status
       ${catalog} WHERE p.active AND o.active
        AND(p.full_name ILIKE $1 OR o.name ILIKE $1) AND($5::uuid IS NULL OR o.id=$5)
       ORDER BY p.full_name,o.name,s.id LIMIT $2 OFFSET $3`,
        ['%' + p.q.trim() + '%', p.limit + 1, p.offset, issuer, p.organizationId ?? null],
      )
    ).rows;
    return page(rows, p.limit, p.offset);
  });

  app.get('/api/stakeholders/pessoas', async (req) => {
    await staffContext(db, req);
    const f = pagination.parse(req.query);
    const rows = (
      await db.query(
        `SELECT p.id,p.full_name,contact.email AS login_email,
       (SELECT string_agg(DISTINCT o.name,', ' ORDER BY o.name) FROM participants t
        JOIN organizations o ON o.id=t.organization_id WHERE t.person_id=p.id AND t.active AND o.active) AS organization_names
       FROM people p
       LEFT JOIN LATERAL (
         SELECT e.email FROM (
           SELECT w.email,1 AS priority FROM password_accounts w
           JOIN identities i ON i.id=w.identity_id AND i.active WHERE w.person_id=p.id
           UNION ALL
           SELECT g.verified_email,2 FROM google_profiles g
           JOIN identities i ON i.id=g.identity_id AND i.active WHERE i.person_id=p.id
           UNION ALL
           SELECT i.institutional_email,3 FROM identities i WHERE i.person_id=p.id AND i.active
             AND i.institutional_email IS NOT NULL
         ) e ORDER BY (e.email ILIKE $1) DESC,e.priority,e.email LIMIT 1
       ) contact ON true
       WHERE ${activeCandidate} AND (p.full_name ILIKE $1 OR contact.email ILIKE $1)
       ORDER BY p.full_name,p.id LIMIT $2 OFFSET $3`,
        ['%' + f.q.trim() + '%', f.limit + 1, f.offset],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });

  app.post('/api/stakeholders', async (req, reply) => {
    const body = newStakeholder.parse(req.body);
    const id = await changeProfileAccess(db, req, async (client, ctx) => {
      ensure(
        (
          await client.query('SELECT 1 FROM organizations WHERE id=$1 AND active FOR SHARE', [
            body.organizationId,
          ])
        ).rows[0],
        400,
        'Órgão inexistente ou inativo.',
      );
      const personId = body.personMode === 'existing' ? body.personId : randomUUID();
      if (body.personMode === 'new') {
        await client.query('INSERT INTO people(id,full_name) VALUES($1,$2)', [personId, body.name]);
      } else {
        ensure(
          (
            await client.query(
              `SELECT 1 FROM people p WHERE p.id=$1 AND ${activeCandidate} FOR SHARE OF p`,
              [personId],
            )
          ).rows[0],
          400,
          'Pessoa inexistente, inativa ou unificada. Busque o cadastro atual.',
        );
      }
      const result = await client.query(
        `INSERT INTO stakeholders(id,person_id,organization_id) VALUES($1,$2,$3)
         ON CONFLICT(person_id,organization_id) DO NOTHING RETURNING id`,
        [randomUUID(), personId, body.organizationId],
      );
      const created = result.rows[0]?.id as string | undefined;
      ensure(
        created,
        409,
        'Esta pessoa já está no cadastro de stakeholders do órgão.',
        'STAKEHOLDER_EXISTS',
      );
      await audit(client, ctx, 'stakeholder.created', 'stakeholder', created, {
        personId,
        organizationId: body.organizationId,
      });
      return created;
    });
    return reply.code(201).send({ id });
  });

  app.post('/api/stakeholders/:id/gestao', async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    z.object({}).strict().parse(req.body);
    return changeProfileAccess(
      db,
      req,
      async (client, ctx) => {
        const row = await findStakeholder(client, id);
        ensure(
          row.account_status !== 'blocked',
          409,
          'A conta está bloqueada. Consulte a administração.',
        );
        if (ctx.role === 'grgd') {
          const targetIsStaff = await client.query(
            `SELECT 1 FROM memberships WHERE person_id=$1 AND role IN('admin','grgd')
           AND status='active' AND approved_by IS NOT NULL AND(valid_until IS NULL OR valid_until>now())`,
            [row.person_id],
          );
          ensure(
            !targetIsStaff.rows[0],
            403,
            'A administração revisa contas da equipe GRGD e de administradores.',
          );
        }
        await client.query(
          'INSERT INTO access_accounts(person_id) VALUES($1) ON CONFLICT DO NOTHING',
          [row.person_id],
        );
        return approveMembership(
          client,
          ctx,
          {
            personId: row.person_id,
            role: 'manager',
            organizationId: row.organization_id,
            sectorId: null,
            validUntil: null,
            managerDesignation: 'titular',
          },
          true,
        );
      },
      { requireRecent: false },
    );
  });

  app.post('/api/stakeholders/:id/identidade', async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const { subject } = z.object({ subject: institutionalSubject }).strict().parse(req.body);
    return changeAccess(db, req, async (client, ctx) => {
      ensure(
        issuer,
        503,
        'O provedor institucional precisa estar configurado para vincular o login.',
      );
      const row = await findStakeholder(client, id);
      ensure(row.person_id !== ctx.personId, 409, 'Outro administrador deve revisar sua conta.');
      ensure(
        row.account_status !== 'blocked',
        409,
        'A conta está bloqueada. Consulte a administração.',
      );
      await lockInstitutionalIdentity(client, issuer, subject);
      ensure(
        !(
          await client.query(
            'SELECT 1 FROM identities WHERE (issuer=$1 AND subject=$2) OR (issuer=$1 AND person_id=$3)',
            [issuer, subject, row.person_id],
          )
        ).rows[0],
        409,
        'A identidade ou o cadastro já possui um vínculo institucional. Revise a conta antes de continuar.',
        'IDENTITY_ALREADY_REGISTERED',
      );
      const result = await client.query(
        `INSERT INTO identities(id,person_id,issuer,subject) VALUES($1,$2,$3,$4)
         ON CONFLICT(issuer,subject) DO NOTHING RETURNING id`,
        [randomUUID(), row.person_id, issuer, subject],
      );
      ensure(
        result.rows[0],
        409,
        'Esta identidade já está vinculada. Revise a conta.',
        'IDENTITY_ALREADY_REGISTERED',
      );
      await client.query(
        'INSERT INTO access_accounts(person_id) VALUES($1) ON CONFLICT DO NOTHING',
        [row.person_id],
      );
      await audit(client, ctx, 'stakeholder.identity_linked', 'stakeholder', id, {
        personId: row.person_id,
      });
      return { id };
    });
  });
}
