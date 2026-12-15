import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { Config } from '../config.js';
import { adminContext, changeAccess, staffContext } from '../auth/administration.js';
import { institutionalSubject, lockInstitutionalIdentity } from '../auth/institutional-account.js';
import { ensure } from '../shared/errors.js';
import { requireModulePermission } from '../auth/permissions.js';
import { audit } from '../shared/audit.js';
import { accountConsolidation, consolidateAccount } from './account-consolidation.js';
import { page, pagination } from './catalogs.js';
import { accessProfiles, personAccessCtes } from './person-access.js';

const newAccount = z.discriminatedUnion('personMode', [
  z
    .object({
      personMode: z.literal('new'),
      name: z.string().trim().min(3).max(150),
      subject: institutionalSubject.optional(),
    })
    .strict(),
  z
    .object({
      personMode: z.literal('existing'),
      personId: z.string().uuid(),
      subject: institutionalSubject.optional(),
    })
    .strict(),
]);
const accountsQuery = `WITH ${personAccessCtes}, accounts AS (
  SELECT a.*,p.full_name,p.active AS person_active,pa.access_status,pa.access_profiles,
    changer.full_name AS changed_by_name,
    w.email AS password_email, (w.invitation_expires_at IS NOT NULL) AS invitation_pending,
    (SELECT min(i.institutional_email) FROM identities i
      WHERE i.person_id=p.id AND i.active) AS institutional_email,
    (SELECT g.verified_email FROM google_profiles g JOIN identities i ON i.id=g.identity_id
      WHERE i.person_id=p.id ORDER BY g.last_login_at DESC LIMIT 1) AS google_email,
    (SELECT max(g.last_login_at) FROM google_profiles g JOIN identities i ON i.id=g.identity_id
      WHERE i.person_id=p.id) AS google_last_login_at,
    EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active) AS identity_active,
    ARRAY(SELECT DISTINCT CASE
        WHEN i.issuer='https://accounts.google.com' THEN 'google'
        WHEN i.issuer='urn:prgd:password' THEN 'password'
        WHEN i.issuer='urn:prgd:development' THEN 'development'
        ELSE 'institutional' END
      FROM identities i WHERE i.person_id=p.id AND i.active ORDER BY 1) AS login_methods,
    (SELECT count(*)::integer FROM memberships m JOIN organizations o ON o.id=m.organization_id
      LEFT JOIN sectors s ON s.id=m.sector_id
      WHERE m.person_id=p.id AND m.status='active' AND m.approved_by IS NOT NULL
      AND m.valid_from<=now() AND(m.valid_until IS NULL OR m.valid_until>now())
      AND o.active AND(s.id IS NULL OR s.active)) AS valid_memberships,
    (SELECT count(*)::integer FROM sessions se WHERE se.person_id=p.id AND se.expires_at>now()) AS active_sessions,
    GREATEST(
      (SELECT max(g.last_login_at) FROM google_profiles g JOIN identities i ON i.id=g.identity_id WHERE i.person_id=p.id),
      (SELECT max(se.created_at) FROM sessions se WHERE se.person_id=p.id)
    ) AS last_login_at,
    arp.name AS custom_profile_name,
    COALESCE(org_m.code, org_p.code) AS organization_code,
    COALESCE(org_m.name, org_p.name) AS organization_name,
    EXISTS(SELECT 1 FROM stakeholders st WHERE st.person_id=p.id) AS stakeholder_monitored
  FROM access_accounts a JOIN people p ON p.id=a.person_id JOIN person_access pa ON pa.person_id=p.id
  LEFT JOIN password_accounts w ON w.person_id=p.id
  LEFT JOIN people changer ON changer.id=a.status_changed_by
  LEFT JOIN access_role_profiles arp ON arp.id=a.custom_profile_id
  LEFT JOIN LATERAL (
    SELECT o.code, o.name FROM memberships m JOIN organizations o ON o.id=m.organization_id
    WHERE m.person_id=p.id AND m.status='active' AND o.active
    ORDER BY m.valid_from DESC LIMIT 1
  ) org_m ON true
  LEFT JOIN LATERAL (
    SELECT o.code, o.name FROM professional_profiles pp JOIN organizations o ON o.id=pp.organization_id
    WHERE pp.person_id=p.id AND o.active LIMIT 1
  ) org_p ON true
)`;

export async function accountRoutes(app: FastifyInstance, db: Pool, config: Config) {
  app.get('/api/contas/configuracao', async (req) => {
    await adminContext(db, req);
    return {
      authMode: config.AUTH_MODE,
      issuer: config.AUTH_MODE === 'development' ? 'urn:prgd:development' : config.OIDC_ISSUER,
    };
  });
  app.get('/api/contas', async (req) => {
    const ctx = await staffContext(db, req);
    await requireModulePermission(db, ctx, 'acessos', 'view');
    const f = pagination
      .extend({
        status: z.enum(['active', 'blocked']).optional(),
        hasMembership: z.enum(['true', 'false']).optional(),
        accessProfile: z.enum(accessProfiles).optional(),
        loginMethod: z.enum(['institutional', 'password']).optional(),
      })
      .parse(req.query);
    const rows = (
      await db.query(
        `${accountsQuery} SELECT * FROM accounts WHERE consolidated_into IS NULL AND (full_name ILIKE $1 OR google_email ILIKE $1 OR institutional_email ILIKE $1 OR password_email ILIKE $1 OR COALESCE(organization_code,'') ILIKE $1 OR COALESCE(organization_name,'') ILIKE $1)
       AND($2::text IS NULL OR status=$2)
       AND($3::boolean IS NULL OR (valid_memberships>0)=$3)
       AND($6::text IS NULL OR $6=ANY(access_profiles))
       AND($7::text IS NULL OR $7=ANY(login_methods)
          OR ($7='institutional' AND 'google'=ANY(login_methods)))
       ORDER BY created_at DESC,person_id DESC LIMIT $4 OFFSET $5`,
        [
          '%' + f.q.trim() + '%',
          f.status ?? null,
          f.hasMembership ?? null,
          f.limit + 1,
          f.offset,
          f.accessProfile ?? null,
          f.loginMethod ?? null,
        ],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.get('/api/contas/:id', async (req) => {
    const ctx = await staffContext(db, req);
    await requireModulePermission(db, ctx, 'acessos', 'view');
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const account = (
      await db.query(`${accountsQuery} SELECT * FROM accounts WHERE person_id=$1`, [id])
    ).rows[0];
    ensure(account, 404, 'Conta não encontrada.');
    const [duplicate, identities] = await Promise.all([
      accountConsolidation(db, id, ctx.role === 'admin'),
      ctx.role === 'admin'
        ? db.query(
            'SELECT id,issuer,subject,active FROM identities WHERE person_id=$1 ORDER BY issuer,subject',
            [id],
          )
        : undefined,
    ]);
    return {
      ...account,
      duplicate_login_email: duplicate.duplicate,
      consolidation: ctx.role === 'admin' ? duplicate.pair : undefined,
      identities: identities?.rows,
    };
  });
  app.post('/api/contas/:id/unificar', async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const body = z
      .object({
        targetId: z.uuid(),
        keepId: z.uuid(),
        reason: z.string().trim().min(5).max(300),
        confirmed: z.literal(true),
      })
      .strict()
      .parse(req.body);
    return changeAccess(db, req, (client, ctx) =>
      consolidateAccount(client, ctx, id, body.targetId, body.keepId, body.reason),
    );
  });
  app.get('/api/pessoas-sem-conta', async (req) => {
    await adminContext(db, req);
    const f = pagination.parse(req.query);
    // Associação explícita apenas antes de existir conta, identidade ou permissão.
    // Não transformar associação em recuperação de conta nem herdar privilégios antigos.
    const rows = (
      await db.query(
        `SELECT p.id,p.full_name,
        (SELECT string_agg(DISTINCT o.name,', ' ORDER BY o.name) FROM participants t
         JOIN organizations o ON o.id=t.organization_id WHERE t.person_id=p.id AND t.active) AS organization_names
       FROM people p WHERE p.active AND p.full_name ILIKE $1
       AND NOT EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id)
       AND NOT EXISTS(SELECT 1 FROM access_accounts a WHERE a.person_id=p.id)
       AND NOT EXISTS(SELECT 1 FROM memberships m WHERE m.person_id=p.id)
       ORDER BY p.full_name,p.id LIMIT $2 OFFSET $3`,
        ['%' + f.q.trim() + '%', f.limit + 1, f.offset],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.post('/api/contas', async (req) => {
    const body = newAccount.parse(req.body);
    return changeAccess(db, req, async (client, ctx) => {
      const development = config.AUTH_MODE === 'development';
      ensure(
        development || config.AUTH_MODE === 'oidc',
        503,
        'No modo Google, peça à pessoa para entrar com Google. A conta será criada sem permissões.',
      );
      ensure(
        !development || !body.subject,
        400,
        'O identificador de teste é gerado pelo servidor.',
      );
      ensure(
        development || !!body.subject,
        400,
        'Informe o identificador estável da conta no provedor.',
        'SUBJECT_REQUIRED',
      );
      const issuer = development ? 'urn:prgd:development' : config.OIDC_ISSUER!;
      const loginSubject = development ? 'local-' + randomUUID() : body.subject!;
      await lockInstitutionalIdentity(client, issuer, loginSubject);
      ensure(
        !(
          await client.query('SELECT id FROM identities WHERE issuer=$1 AND subject=$2', [
            issuer,
            loginSubject,
          ])
        ).rows[0],
        409,
        'Essa identidade já está cadastrada no PRGD. Consulte a conta existente.',
        'IDENTITY_ALREADY_REGISTERED',
      );
      const personId = body.personMode === 'new' ? randomUUID() : body.personId;
      ensure(
        personId !== ctx.personId,
        409,
        'Outro administrador deve revisar sua conta.',
        'SELF_ACCOUNT_CHANGE_DENIED',
      );
      if (body.personMode === 'new') {
        await client.query('INSERT INTO people(id,full_name)VALUES($1,$2)', [personId, body.name]);
      } else {
        const person = (
          await client.query('SELECT id FROM people WHERE id=$1 AND active FOR UPDATE', [personId])
        ).rows[0];
        ensure(person, 400, 'Pessoa inexistente ou inativa.');
        ensure(
          !(
            await client.query(
              'SELECT 1 WHERE EXISTS(SELECT 1 FROM identities WHERE person_id=$1) OR EXISTS(SELECT 1 FROM access_accounts WHERE person_id=$1) OR EXISTS(SELECT 1 FROM memberships WHERE person_id=$1)',
              [personId],
            )
          ).rows[0],
          409,
          'Esta pessoa já possui conta, identidade ou histórico de permissão. A associação foi recusada.',
          'PERSON_ALREADY_REGISTERED',
        );
      }
      await client.query('INSERT INTO access_accounts(person_id,status_changed_by)VALUES($1,$2)', [
        personId,
        ctx.personId,
      ]);
      const identityId = randomUUID();
      await client.query('INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,$3,$4)', [
        identityId,
        personId,
        issuer,
        loginSubject,
      ]);
      await audit(client, ctx, 'account.created', 'account', personId, {
        identityId,
        personMode: body.personMode,
        development,
      });
      return { personId, identityId };
    });
  });

  for (const [path, status, action] of [
    ['bloquear', 'blocked', 'account.blocked'],
    ['reativar', 'active', 'account.reactivated'],
  ] as const) {
    app.post('/api/contas/:id/' + path, async (req) => {
      const id = z
        .string()
        .uuid()
        .parse((req.params as { id: string }).id);
      const body = z
        .object({ reason: z.string().trim().min(3).max(300) })
        .strict()
        .parse(req.body);
      return changeAccess(db, req, async (client, ctx) => {
        ensure(
          id !== ctx.personId,
          409,
          'Outro administrador deve revisar sua conta. Você não pode bloquear ou reativar a própria conta.',
          'SELF_ACCOUNT_CHANGE_DENIED',
        );
        const account = (
          await client.query(
            'SELECT a.status,p.active AS person_active FROM access_accounts a JOIN people p ON p.id=a.person_id WHERE a.person_id=$1 FOR UPDATE OF a',
            [id],
          )
        ).rows[0];
        ensure(account, 404, 'Conta não encontrada.');
        if (status === 'active') {
          ensure(
            account.person_active &&
              (
                await client.query(
                  'SELECT id FROM identities WHERE person_id=$1 AND active LIMIT 1',
                  [id],
                )
              ).rows[0],
            409,
            'A pessoa e pelo menos uma identidade precisam estar ativas antes de liberar a conta.',
            'IDENTITY_INACTIVE',
          );
        }
        if (account.status === status) return { ok: true, unchanged: true };
        if (status === 'blocked') {
          const remaining = await client.query(
            `SELECT m.id FROM memberships m JOIN access_accounts a ON a.person_id=m.person_id
             JOIN people p ON p.id=m.person_id JOIN organizations o ON o.id=m.organization_id
             WHERE m.person_id<>$1 AND m.role='admin' AND m.status='active' AND m.approved_by IS NOT NULL
             AND a.status='active' AND p.active AND o.active AND m.valid_from<=now()
             AND(m.valid_until IS NULL OR m.valid_until>now())
             AND EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active) LIMIT 1`,
            [id],
          );
          ensure(
            remaining.rows[0],
            409,
            'Mantenha outro administrador com acesso válido.',
            'LAST_ADMIN_REQUIRED',
          );
        }
        await client.query(
          'UPDATE access_accounts SET status=$2,status_changed_at=clock_timestamp(),status_changed_by=$3,change_reason=$4,login_not_before=clock_timestamp() WHERE person_id=$1',
          [id, status, ctx.personId, body.reason],
        );
        await client.query('DELETE FROM sessions WHERE person_id=$1', [id]);
        await client.query('DELETE FROM login_flows WHERE target_person_id=$1', [id]);
        await audit(client, ctx, action, 'account', id, { reason: body.reason });
        return { ok: true, unchanged: false };
      });
    });
  }
}
