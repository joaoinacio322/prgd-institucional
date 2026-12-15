import { createHmac, randomBytes, randomInt, randomUUID, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { changeAccess, staffContext } from '../auth/administration.js';
import { LDAP_ISSUER } from '../auth/ldap.js';
import { lockLoginEmail } from '../auth/login-email.js';
import type { SendInvitation } from '../auth/password-routes.js';
import type { Config } from '../config.js';
import { requireModulePermission } from '../auth/permissions.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { smtpTransport } from '../shared/smtp.js';

const derive = promisify(scrypt);
const PASSWORD_ISSUER = 'urn:prgd:password';

async function hashSecret(secret: string, pepper: string, salt = randomBytes(16).toString('hex')) {
  const input = createHmac('sha256', pepper).update(secret).digest();
  return salt + ':' + ((await derive(input, salt, 64)) as Buffer).toString('hex');
}

function generateProvisionalCode(): string {
  return randomInt(100_000_000).toString().padStart(8, '0');
}

const permTuple = z.tuple([z.boolean(), z.boolean(), z.boolean(), z.boolean()]);

const matrixSchema = z
  .object({
    eventos: permTuple,
    checkin: permTuple,
    orgaos: permTuple,
    doe: permTuple,
    acessos: permTuple,
  })
  .strict();

const upsertProfileSchema = z
  .object({
    name: z.string().trim().min(3, 'Informe o nome do perfil.').max(120),
    scopeLabel: z
      .enum([
        'Global (Todos os órgãos)',
        'Somente órgão do usuário',
        'Somente setor do usuário',
        'Público / Autoatendimento',
      ])
      .default('Somente órgão do usuário'),
    description: z.string().trim().min(5, 'Informe a descrição do papel.').max(300),
    baseRole: z.enum(['admin', 'grgd', 'manager', 'operator', 'none']).optional(),
    matrix: matrixSchema,
  })
  .strict();

const grantAccountSchema = z
  .object({
    authMode: z.enum(['ldap', 'padrao']),
    fullName: z.string().trim().min(3, 'Informe o nome completo.').max(150),
    email: z.string().trim().email('Informe um e-mail institucional válido.').max(200),
    organizationId: z.string().uuid('Selecione um órgão de lotação.'),
    phone: z.string().trim().max(30).default(''),
    profileId: z.string().uuid(),
    scope: z.enum(['global', 'organization', 'sector']).default('global'),
    sectorId: z.string().uuid().optional(),
    modules: z
      .object({
        eventos: z.boolean(),
        checkin: z.boolean(),
        orgaos: z.boolean(),
        doe: z.boolean(),
        acessos: z.boolean(),
        stakeholder: z.boolean(),
      })
      .strict(),
    sendEmail: z.boolean().default(true),
  })
  .strict();

function slugify(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${base || 'perfil'}-${randomBytes(3).toString('hex')}`;
}

function inferBaseRole(
  matrix: z.infer<typeof matrixSchema>,
  scopeLabel: string,
): 'admin' | 'grgd' | 'manager' | 'operator' | 'none' {
  if (matrix.acessos[1] || matrix.acessos[2]) return 'admin';
  if (matrix.eventos[1] || matrix.eventos[2] || matrix.doe[1]) return 'grgd';
  if (matrix.orgaos[1] && scopeLabel === 'Somente órgão do usuário') return 'manager';
  if (matrix.checkin[1]) return 'operator';
  return 'none';
}

type GrantedModules = z.infer<typeof grantAccountSchema>['modules'];

// Vínculos legados ainda autorizam rotas antigas por papel. Só os criamos quando
// a concessão cobre integralmente o papel; uma seleção parcial fica na matriz V4.
function legacyMembershipRole(
  profile: { slug: string; base_role: string },
  scope: string,
  modules: GrantedModules,
): 'admin' | 'grgd' | 'manager' | null {
  if (profile.slug === 'admin' && profile.base_role === 'admin' && scope === 'global' &&
      modules.eventos && modules.checkin && modules.orgaos && modules.doe && modules.acessos)
    return 'admin';
  if (profile.slug === 'gestor' && profile.base_role === 'grgd' && scope === 'global' &&
      modules.eventos && modules.checkin && modules.orgaos)
    return 'grgd';
  if (profile.base_role === 'manager' && ['pontofocal', 'gestor-de-setor'].includes(profile.slug) && (scope === 'sector' || scope === 'organization') && modules.eventos && modules.orgaos)
    return 'manager';
  return null;
}

export async function accessRoleProfileRoutes(
  app: FastifyInstance,
  db: Pool,
  config: Config,
  sendInvitation?: SendInvitation,
) {
  app.get('/api/perfis-acesso', async (req, reply) => {
    const ctx = await staffContext(db, req);
    await requireModulePermission(db, ctx, 'acessos', 'view');

    const { rows } = await db.query<{
      id: string;
      slug: string;
      name: string;
      scope_label: string;
      description: string;
      base_role: 'admin' | 'grgd' | 'manager' | 'operator' | 'none';
      is_system: boolean;
      permissions: z.infer<typeof matrixSchema>;
      updated_at: Date;
    }>(
      `SELECT id, slug, name, scope_label, description, base_role, is_system, permissions, updated_at
       FROM access_role_profiles
       ORDER BY is_system DESC, created_at ASC, name ASC`,
    );

    // Contagens reais de usuários vinculados por perfil no PostgreSQL
    const { rows: customCounts } = await db.query<{ custom_profile_id: string; total: number }>(
      `SELECT custom_profile_id, count(*)::int AS total
       FROM access_accounts
       WHERE consolidated_into IS NULL AND custom_profile_id IS NOT NULL
       GROUP BY custom_profile_id`,
    );
    const customCountMap = new Map(customCounts.map((r) => [r.custom_profile_id, r.total]));

    const { rows: roleCounts } = await db.query<{ role: string; total: number }>(
      `SELECT m.role, count(DISTINCT m.person_id)::int AS total
       FROM memberships m
       JOIN access_accounts a ON a.person_id = m.person_id AND a.consolidated_into IS NULL
       WHERE a.custom_profile_id IS NULL
         AND m.status = 'active'
         AND m.approved_by IS NOT NULL
         AND m.valid_from <= now()
         AND (m.valid_until IS NULL OR m.valid_until > now())
       GROUP BY m.role`,
    );
    const roleCountMap = new Map(roleCounts.map((r) => [r.role, r.total]));

    const {
      rows: [ldapOnly],
    } = await db.query<{ total: number }>(
      `SELECT count(DISTINCT a.person_id)::int AS total
       FROM access_accounts a
       JOIN identities i ON i.person_id = a.person_id AND i.active AND i.issuer = $1
       WHERE a.consolidated_into IS NULL
         AND a.custom_profile_id IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM memberships m
           WHERE m.person_id = a.person_id AND m.status = 'active' AND m.approved_by IS NOT NULL
             AND m.valid_from <= now() AND (m.valid_until IS NULL OR m.valid_until > now())
         )`,
      [LDAP_ISSUER],
    );

    const {
      rows: [padraoOnly],
    } = await db.query<{ total: number }>(
      `SELECT count(DISTINCT a.person_id)::int AS total
       FROM access_accounts a
       JOIN identities i ON i.person_id = a.person_id AND i.active AND i.issuer = $1
       WHERE a.consolidated_into IS NULL
         AND a.custom_profile_id IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM memberships m
           WHERE m.person_id = a.person_id AND m.status = 'active' AND m.approved_by IS NOT NULL
             AND m.valid_from <= now() AND (m.valid_until IS NULL OR m.valid_until > now())
         )`,
      [PASSWORD_ISSUER],
    );

    const profiles = rows.map((r) => {
      let usersCount = customCountMap.get(r.id) ?? 0;
      if (r.slug === 'admin') usersCount += roleCountMap.get('admin') ?? 0;
      else if (r.slug === 'gestor') usersCount += roleCountMap.get('grgd') ?? 0;
      else if (r.slug === 'pontofocal') usersCount += roleCountMap.get('manager') ?? 0;
      else if (r.slug === 'ldap') usersCount += ldapOnly?.total ?? 0;
      else if (r.slug === 'padrao') usersCount += padraoOnly?.total ?? 0;

      return {
        id: r.id,
        slug: r.slug,
        name: r.name,
        scopeLabel: r.scope_label,
        description: r.description,
        baseRole: r.base_role,
        isSystem: r.is_system,
        matrix: r.permissions,
        usersCount,
        updatedAt: r.updated_at,
      };
    });

    reply.header('Cache-Control', 'private, no-store');
    return {
      canManage: ctx.role === 'admin',
      profiles,
    };
  });

  app.post('/api/perfis-acesso', async (req, reply) => {
    const body = upsertProfileSchema.parse(req.body);
    const created = await changeAccess(db, req, async (client, ctx) => {
      const id = randomUUID();
      const slug = slugify(body.name);
      const baseRole = body.baseRole ?? inferBaseRole(body.matrix, body.scopeLabel);
      const {
        rows: [row],
      } = await client.query<{
        id: string;
        slug: string;
        name: string;
        scope_label: string;
        description: string;
        base_role: 'admin' | 'grgd' | 'manager' | 'operator' | 'none';
        is_system: boolean;
        permissions: z.infer<typeof matrixSchema>;
        updated_at: Date;
      }>(
        `INSERT INTO access_role_profiles (id, slug, name, scope_label, description, base_role, is_system, permissions)
         VALUES ($1, $2, $3, $4, $5, $6, false, $7::jsonb)
         RETURNING id, slug, name, scope_label, description, base_role, is_system, permissions, updated_at`,
        [id, slug, body.name, body.scopeLabel, body.description, baseRole, JSON.stringify(body.matrix)],
      );

      await audit(client, ctx, 'access_profile.created', 'access_role_profiles', id, {
        name: body.name,
        scopeLabel: body.scopeLabel,
        baseRole,
      });

      return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        scopeLabel: row.scope_label,
        description: row.description,
        baseRole: row.base_role,
        isSystem: row.is_system,
        matrix: row.permissions,
        usersCount: 0,
        updatedAt: row.updated_at,
      };
    });

    return reply.code(201).send(created);
  });

  app.put<{ Params: { id: string } }>('/api/perfis-acesso/:id', async (req, reply) => {
    const id = z.string().uuid().parse(req.params.id);
    const body = upsertProfileSchema.parse(req.body);

    const updated = await changeAccess(db, req, async (client, ctx) => {
      const {
        rows: [existing],
      } = await client.query<{ id: string; base_role: string; is_system: boolean }>(
        `SELECT id, base_role, is_system FROM access_role_profiles WHERE id = $1 FOR UPDATE`,
        [id],
      );
      ensure(existing, 404, 'Perfil de acesso não encontrado.');

      const baseRole = existing.is_system
        ? existing.base_role
        : (body.baseRole ?? inferBaseRole(body.matrix, body.scopeLabel));

      const {
        rows: [row],
      } = await client.query<{
        id: string;
        slug: string;
        name: string;
        scope_label: string;
        description: string;
        base_role: 'admin' | 'grgd' | 'manager' | 'operator' | 'none';
        is_system: boolean;
        permissions: z.infer<typeof matrixSchema>;
        updated_at: Date;
      }>(
        `UPDATE access_role_profiles
         SET name = $2,
             scope_label = $3,
             description = $4,
             base_role = $5,
             permissions = $6::jsonb,
             updated_at = now()
         WHERE id = $1
         RETURNING id, slug, name, scope_label, description, base_role, is_system, permissions, updated_at`,
        [id, body.name, body.scopeLabel, body.description, baseRole, JSON.stringify(body.matrix)],
      );

      await audit(client, ctx, 'access_profile.updated', 'access_role_profiles', id, {
        name: body.name,
        scopeLabel: body.scopeLabel,
      });

      return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        scopeLabel: row.scope_label,
        description: row.description,
        baseRole: row.base_role,
        isSystem: row.is_system,
        matrix: row.permissions,
        updatedAt: row.updated_at,
      };
    });

    reply.header('Cache-Control', 'private, no-store');
    return updated;
  });

  app.post('/api/contas/conceder', async (req, reply) => {
    const body = grantAccountSchema.parse(req.body);
    const normalizedEmail = body.email.toLowerCase();

    const result = await changeAccess(db, req, async (client, ctx) => {
      const {
        rows: [org],
      } = await client.query<{ id: string; code: string; name: string }>(
        `SELECT id, code, name FROM organizations WHERE id = $1 AND active FOR SHARE`,
        [body.organizationId],
      );
      ensure(org, 400, 'Órgão de lotação inexistente ou inativo.');
      if (body.scope === 'sector') {
        ensure(body.sectorId, 400, 'Selecione o setor de lotação.');
        const sector = (await client.query(
          'SELECT id FROM sectors WHERE id=$1 AND organization_id=$2 AND active',
          [body.sectorId, org.id],
        )).rows[0];
        ensure(sector, 400, 'O setor selecionado não pertence ao órgão de lotação.');
      }

      const {
        rows: [profile],
      } = await client.query<{
        id: string;
        slug: string;
        name: string;
        base_role: 'admin' | 'grgd' | 'manager' | 'operator' | 'none';
      }>(
        `SELECT id, slug, name, base_role FROM access_role_profiles WHERE id = $1 FOR SHARE`,
        [body.profileId],
      );
      ensure(profile, 400, 'Perfil de acesso selecionado não foi encontrado.');
      ensure(
        body.authMode === 'ldap'
          ? !['ldap', 'padrao', 'usuario-padrao'].includes(profile.slug)
          : !['ldap', 'padrao'].includes(profile.slug),
        400,
        'O perfil escolhido não é compatível com a origem de autenticação.',
      );

      await lockLoginEmail(client, normalizedEmail);

      // Evita duplicidade de e-mail em identidades ou password_accounts
      const { rows: dupEmail } = await client.query(
        `SELECT 1 FROM identities WHERE active AND institutional_email = $1
         UNION ALL
         SELECT 1 FROM password_accounts WHERE email = $1
         LIMIT 1`,
        [normalizedEmail],
      );
      ensure(dupEmail.length === 0, 409, 'Já existe uma conta cadastrada com este e-mail.');

      const personId = randomUUID();
      await client.query(`INSERT INTO people (id, full_name) VALUES ($1, $2)`, [
        personId,
        body.fullName,
      ]);

      await client.query(
        `INSERT INTO access_accounts (person_id, status, custom_profile_id, module_overrides)
         VALUES ($1, 'active', $2, $3::jsonb)`,
        [
          personId,
          profile.id,
          JSON.stringify({ scope: body.scope, ...body.modules }),
        ],
      );

      let provisionalCode: string | undefined;
      let emailSent = false;

      if (body.authMode === 'ldap') {
        const ldapSubject = `predelegacao:${normalizedEmail}`;
        await client.query(
          `INSERT INTO identities (id, person_id, issuer, subject, institutional_email, active)
           VALUES ($1, $2, $3, $4, $5, true)`,
          [randomUUID(), personId, LDAP_ISSUER, ldapSubject, normalizedEmail],
        );
      } else {
        provisionalCode = generateProvisionalCode();
        const pepper = config.PASSWORD_PEPPER || 'prgd-dev-pepper-local-only';
        const credentialHash = await hashSecret(provisionalCode, pepper);
        const identityId = randomUUID();
        await client.query(
          `INSERT INTO identities (id, person_id, issuer, subject, institutional_email, active)
           VALUES ($1, $2, $3, $4, $5, true)`,
          [identityId, personId, PASSWORD_ISSUER, normalizedEmail, normalizedEmail],
        );
        await client.query(
          `INSERT INTO password_accounts (
             person_id, identity_id, email, credential_hash, invitation_expires_at, phone
           )
           VALUES ($1, $2, $3, $4, now() + interval '24 hours', $5)`,
          [personId, identityId, normalizedEmail, credentialHash, body.phone],
        );
      }

      // Cria vínculo administrativo (membership) coerente com o perfil/permissões
      const membershipRole = legacyMembershipRole(profile, body.scope, body.modules);

      if (membershipRole) {
        await client.query(
          `INSERT INTO memberships (
             id, person_id, organization_id, sector_id, role, status,
             approved_by, valid_from
           )
           VALUES ($1, $2, $3, $4, $5, 'active', $6, now())`,
          [randomUUID(), personId, org.id, body.scope === 'sector' ? body.sectorId : null, membershipRole, ctx.personId],
        );
      }

      // Cria perfil profissional se o órgão possuir setor ativo
      const {
        rows: [firstSector],
      } = await client.query<{ id: string }>(
        `SELECT id FROM sectors WHERE organization_id = $1 AND active ORDER BY name ASC LIMIT 1`,
        [org.id],
      );
      if (firstSector || body.sectorId) {
        await client.query(
          `INSERT INTO professional_profiles (
             person_id, full_name, phone, work_email, registration_number,
             organization_id, sector_id, job_title, updated_at
           )
           VALUES ($1, $2, $3, $4, '', $5, $6, $7, now())
           ON CONFLICT (person_id) DO NOTHING`,
          [personId, body.fullName, body.phone, normalizedEmail, org.id, body.sectorId ?? firstSector?.id, profile.name],
        );
      }

      if (body.modules.stakeholder) {
        await client.query(
          `INSERT INTO stakeholders (id, person_id, organization_id)
           VALUES ($1, $2, $3)
           ON CONFLICT DO NOTHING`,
          [randomUUID(), personId, org.id],
        );
      }

      await audit(client, ctx, 'account.granted', 'access_accounts', personId, {
        authMode: body.authMode,
        email: normalizedEmail,
        organizationCode: org.code,
        profileSlug: profile.slug,
        profileName: profile.name,
        membershipRole,
        scope: body.scope,
        stakeholder: body.modules.stakeholder,
      });

      // Envio opcional de e-mail se SMTP/callback estiver configurado
      if (body.authMode === 'padrao' && body.sendEmail && provisionalCode) {
        try {
          if (sendInvitation) {
            await sendInvitation(normalizedEmail, provisionalCode);
            emailSent = true;
          } else if (config.SMTP_HOST && config.SMTP_FROM) {
            const smtp = smtpTransport(config);
            await smtp.sendMail({
              from: config.SMTP_FROM,
              to: normalizedEmail,
              subject: 'Convite para o primeiro acesso ao PRGD',
              text: [
                `Olá, ${body.fullName}!`,
                '',
                'Sua conta no PRGD foi criada.',
                `Código provisório (válido por 24h): ${provisionalCode}`,
                `Acesse: ${config.APP_ORIGIN}`,
              ].join('\n'),
            });
            emailSent = true;
          }
        } catch {
          emailSent = false;
        }
      }

      return {
        personId,
        fullName: body.fullName,
        email: normalizedEmail,
        authMode: body.authMode,
        organizationCode: org.code,
        profileName: profile.name,
        membershipRole,
        emailSent,
        ...(provisionalCode && !emailSent ? { provisionalCode } : {}),
      };
    });

    return reply.code(201).send(result);
  });

  // ---------------------------------------------------------------------------
  // PUT /api/contas/:id/permissoes-v4 — salva perfil, módulos e monitoramento
  // diretamente do inspetor da tela Acessos e Segurança (Stitch V4)
  // ---------------------------------------------------------------------------
  const updatePermissionsV4Schema = z
    .object({
      profileId: z.string().uuid(),
      fullName: z.string().trim().min(3).max(150).optional(),
      modules: z
        .object({
          eventos: z.boolean(),
          checkin: z.boolean(),
          orgaos: z.boolean(),
          doe: z.boolean(),
          acessos: z.boolean(),
          stakeholder: z.boolean(),
        })
        .strict(),
    })
    .strict();

  app.put('/api/contas/:id/permissoes-v4', async (req) => {
    const targetPersonId = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const body = updatePermissionsV4Schema.parse(req.body);
    return changeAccess(db, req, async (client, ctx) => {
      const acc = (await client.query<{
        custom_profile_id: string | null;
        module_overrides: Record<string, boolean | string> | null;
      }>(
        'SELECT custom_profile_id, module_overrides FROM access_accounts WHERE person_id = $1 FOR UPDATE',
        [targetPersonId],
      )).rows[0];
      ensure(acc, 404, 'Conta não encontrada.');
      const profile = (await client.query<{
        id: string; name: string; slug: string; base_role: string; scope_label: string;
      }>(
        'SELECT id, name, slug, base_role, scope_label FROM access_role_profiles WHERE id = $1 FOR SHARE',
        [body.profileId],
      )).rows[0];
      ensure(profile, 404, 'Perfil de acesso não encontrado.');
      const passwordAccount = (await client.query(
        'SELECT 1 FROM password_accounts WHERE person_id=$1', [targetPersonId],
      )).rows.length > 0;
      ensure(
        passwordAccount ? !['ldap', 'padrao'].includes(profile.slug)
          : !['padrao', 'usuario-padrao'].includes(profile.slug),
        400,
        'O perfil escolhido não é compatível com a origem de autenticação.',
      );

      if (body.fullName) {
        await client.query('UPDATE people SET full_name=$2 WHERE id=$1', [targetPersonId, body.fullName]);
        await client.query('UPDATE professional_profiles SET full_name=$2 WHERE person_id=$1', [
          targetPersonId, body.fullName,
        ]);
      }

      const scope = acc.custom_profile_id === profile.id ? acc.module_overrides?.scope : undefined;
      const profileScope = profile.scope_label === 'Global (Todos os órgãos)' ? 'global'
        : profile.scope_label === 'Somente setor do usuário' ? 'sector'
          : profile.scope_label === 'Somente órgão do usuário' ? 'organization' : 'public';
      const effectiveScope = scope === 'global' || scope === 'organization' || scope === 'sector'
        ? scope : profileScope;
      const desiredRole = legacyMembershipRole(profile, effectiveScope, body.modules);
      ensure(targetPersonId !== ctx.personId || desiredRole === 'admin', 409,
        'Peça a outro administrador para reduzir as permissões da sua própria conta.');
      await client.query(
        `UPDATE access_accounts
         SET custom_profile_id = $1,
             module_overrides = $2::jsonb
         WHERE person_id = $3`,
        [profile.id, JSON.stringify({ ...body.modules, scope: effectiveScope }), targetPersonId],
      );

      const activeMemberships = (await client.query<{
        id: string; role: string; organization_id: string; sector_id: string | null;
      }>(
        "SELECT id, role, organization_id, sector_id FROM memberships WHERE person_id=$1 AND status='active' FOR UPDATE",
        [targetPersonId],
      )).rows;
      const matching = activeMemberships.find((m) => m.role === desiredRole &&
        (effectiveScope === 'sector' ? m.sector_id !== null : m.sector_id === null));
      const stale = activeMemberships.filter((m) => m.id !== matching?.id);
      for (const membership of stale) {
        await client.query("UPDATE memberships SET status='revoked' WHERE id=$1", [membership.id]);
      }
      if (stale.length) {
        await client.query(
          'UPDATE sessions SET active_membership_id=NULL WHERE person_id=$1 AND active_membership_id=ANY($2::uuid[])',
          [targetPersonId, stale.map((m) => m.id)],
        );
      }
      if (desiredRole && !matching) {
        const organizationId = activeMemberships[0]?.organization_id ??
          (await client.query<{ organization_id: string }>(
            'SELECT organization_id FROM professional_profiles WHERE person_id=$1',
            [targetPersonId],
          )).rows[0]?.organization_id;
        ensure(organizationId, 400, 'Defina uma lotação antes de conceder este perfil.');
        const sectorId = effectiveScope === 'sector'
          ? activeMemberships[0]?.sector_id ?? (await client.query<{ sector_id: string }>(
            'SELECT sector_id FROM professional_profiles WHERE person_id=$1', [targetPersonId],
          )).rows[0]?.sector_id
          : null;
        ensure(effectiveScope !== 'sector' || sectorId, 400, 'Defina o setor de lotação antes de conceder este perfil.');
        await client.query(
          `INSERT INTO memberships (id,person_id,organization_id,sector_id,role,status,approved_by,valid_from)
           VALUES ($1,$2,$3,$4,$5,'active',$6,now())`,
          [randomUUID(), targetPersonId, organizationId, sectorId, desiredRole, ctx.personId],
        );
      }

      if (body.modules.stakeholder) {
        const existingSt = (
          await client.query('SELECT id FROM stakeholders WHERE person_id = $1 LIMIT 1', [
            targetPersonId,
          ])
        ).rows[0] as { id: string } | undefined;
        if (!existingSt) {
          const orgRow = (
            await client.query(
              `SELECT COALESCE(
                 (SELECT organization_id FROM memberships WHERE person_id = $1 AND status = 'active' ORDER BY valid_from DESC LIMIT 1),
                 (SELECT organization_id FROM professional_profiles WHERE person_id = $1 LIMIT 1),
                 $2::uuid
               ) AS org_id`,
              [targetPersonId, ctx.organizationId],
            )
          ).rows[0] as { org_id: string };
          await client.query(
            `INSERT INTO stakeholders (id, person_id, organization_id)
             VALUES ($1, $2, $3)`,
            [randomUUID(), targetPersonId, orgRow.org_id],
          );
        }
      } else if (acc.module_overrides?.stakeholder === true) {
        await client.query('DELETE FROM stakeholders WHERE person_id = $1', [targetPersonId]);
      }

      await audit(client, ctx, 'account.profile_changed', 'access_account', targetPersonId, {
        customProfileId: profile.id,
        customProfileName: profile.name,
        modules: body.modules,
        nameUpdated: Boolean(body.fullName),
      });
      return {
        ok: true,
        personId: targetPersonId,
        profileId: profile.id,
        profileName: profile.name,
        modules: body.modules,
      };
    });
  });
}
