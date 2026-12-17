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
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part = '';
  for (let i = 0; i < 6; i++) {
    part += alphabet[randomInt(0, alphabet.length)];
  }
  return `PRGD-${part}`;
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
    scope: z.enum(['global', 'organization']).default('global'),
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

export async function accessRoleProfileRoutes(
  app: FastifyInstance,
  db: Pool,
  config: Config,
  sendInvitation?: SendInvitation,
) {
  app.get('/api/perfis-acesso', async (req, reply) => {
    const ctx = await staffContext(db, req);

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
        const baseUid = normalizedEmail.split('@')[0].slice(0, 60);
        const { rows: uidConflict } = await client.query(
          `SELECT 1 FROM identities WHERE issuer = $1 AND subject = $2 LIMIT 1`,
          [LDAP_ISSUER, baseUid],
        );
        const ldapSubject = uidConflict.length === 0 ? baseUid : normalizedEmail;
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
      let membershipRole: 'admin' | 'grgd' | 'manager' | null = null;
      if (profile.base_role === 'admin' || body.modules.acessos) {
        membershipRole = 'admin';
      } else if (profile.base_role === 'grgd' || (body.modules.eventos && body.scope === 'global')) {
        membershipRole = 'grgd';
      } else if (profile.base_role === 'manager' || body.modules.orgaos) {
        membershipRole = 'manager';
      }

      if (membershipRole) {
        await client.query(
          `INSERT INTO memberships (
             id, person_id, organization_id, sector_id, role, status,
             approved_by, valid_from
           )
           VALUES ($1, $2, $3, NULL, $4, 'active', $5, now())`,
          [randomUUID(), personId, org.id, membershipRole, ctx.personId],
        );
      }

      // Cria perfil profissional se o órgão possuir setor ativo
      const {
        rows: [firstSector],
      } = await client.query<{ id: string }>(
        `SELECT id FROM sectors WHERE organization_id = $1 AND active ORDER BY name ASC LIMIT 1`,
        [org.id],
      );
      if (firstSector) {
        await client.query(
          `INSERT INTO professional_profiles (
             person_id, full_name, phone, work_email, registration_number,
             organization_id, sector_id, job_title, updated_at
           )
           VALUES ($1, $2, $3, $4, '', $5, $6, $7, now())
           ON CONFLICT (person_id) DO NOTHING`,
          [personId, body.fullName, body.phone, normalizedEmail, org.id, firstSector.id, profile.name],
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
    const ctx = await staffContext(db, req);
    ensure(ctx.role === 'admin', 403, 'Apenas administradores podem alterar permissões de conta.');
    const targetPersonId = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const body = updatePermissionsV4Schema.parse(req.body);

    const acc = (
      await db.query('SELECT person_id FROM access_accounts WHERE person_id = $1', [targetPersonId])
    ).rows[0];
    ensure(acc, 404, 'Conta não encontrada.');

    const profile = (
      await db.query(
        'SELECT id, name, base_role FROM access_role_profiles WHERE id = $1',
        [body.profileId],
      )
    ).rows[0] as { id: string; name: string; base_role: string } | undefined;
    ensure(profile, 404, 'Perfil de acesso não encontrado.');

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE access_accounts
         SET custom_profile_id = $1,
             module_overrides = $2::jsonb
         WHERE person_id = $3`,
        [profile.id, JSON.stringify(body.modules), targetPersonId],
      );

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
      } else {
        await client.query('DELETE FROM stakeholders WHERE person_id = $1', [targetPersonId]);
      }

      await audit(client, ctx, 'account.profile_changed', 'access_account', targetPersonId, {
        customProfileId: profile.id,
        customProfileName: profile.name,
        modules: body.modules,
      });
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }

    return {
      ok: true,
      personId: targetPersonId,
      profileId: profile.id,
      profileName: profile.name,
      modules: body.modules,
    };
  });

  const editAccountV4Schema = z
    .object({
      fullName: z.string().trim().min(3).max(150),
      email: z.string().trim().min(3).max(254),
      profileId: z.string().uuid(),
      stakeholder: z.boolean(),
    })
    .strict();

  app.put('/api/contas/:id/editar-v4', async (req) => {
    const ctx = await staffContext(db, req);
    ensure(ctx.role === 'admin', 403, 'Apenas administradores podem editar contas de acesso.');
    const targetPersonId = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const body = editAccountV4Schema.parse(req.body);
    const cleanEmail = body.email.trim().toLowerCase();

    const acc = (
      await db.query(
        `SELECT a.person_id, a.custom_profile_id, a.module_overrides
         FROM access_accounts a
         JOIN people p ON p.id = a.person_id
         WHERE a.person_id = $1`,
        [targetPersonId],
      )
    ).rows[0] as
      | {
          person_id: string;
          custom_profile_id: string | null;
          module_overrides: Record<string, boolean> | null;
        }
      | undefined;
    ensure(acc, 404, 'Conta não encontrada.');

    const profile = (
      await db.query(
        'SELECT id, name, base_role, permissions FROM access_role_profiles WHERE id = $1',
        [body.profileId],
      )
    ).rows[0] as
      | {
          id: string;
          name: string;
          base_role: string;
          permissions: Record<string, [boolean, boolean, boolean, boolean]>;
        }
      | undefined;
    ensure(profile, 404, 'Perfil de acesso não encontrado.');

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE people SET full_name = $1 WHERE id = $2', [
        body.fullName,
        targetPersonId,
      ]);

      if (cleanEmail.includes('@')) {
        const hasPwd = (
          await client.query('SELECT 1 FROM password_accounts WHERE person_id = $1 LIMIT 1', [
            targetPersonId,
          ])
        ).rows[0];
        if (hasPwd) {
          const pwdConflict = (
            await client.query(
              'SELECT 1 FROM password_accounts WHERE lower(email) = $1 AND person_id <> $2 LIMIT 1',
              [cleanEmail, targetPersonId],
            )
          ).rows[0];
          ensure(!pwdConflict, 409, 'Este e-mail já está em uso em outra conta padrão.');
          const idConflict = (
            await client.query(
              'SELECT 1 FROM identities WHERE lower(institutional_email) = $1 AND person_id <> $2 LIMIT 1',
              [cleanEmail, targetPersonId],
            )
          ).rows[0];
          ensure(!idConflict, 409, 'Este e-mail já está vinculado a outra identidade institucional.');
          await client.query('UPDATE password_accounts SET email = $1 WHERE person_id = $2', [
            cleanEmail,
            targetPersonId,
          ]);
        }

        const hasLdap = (
          await client.query(
            "SELECT 1 FROM identities WHERE person_id = $1 AND issuer = 'urn:prgd:ldap' LIMIT 1",
            [targetPersonId],
          )
        ).rows[0];
        if (hasLdap) {
          const ldapConflict = (
            await client.query(
              'SELECT 1 FROM identities WHERE lower(institutional_email) = $1 AND person_id <> $2 LIMIT 1',
              [cleanEmail, targetPersonId],
            )
          ).rows[0];
          ensure(!ldapConflict, 409, 'Este e-mail institucional já está vinculado a outra conta.');
          await client.query(
            "UPDATE identities SET institutional_email = $1 WHERE person_id = $2 AND issuer = 'urn:prgd:ldap'",
            [cleanEmail, targetPersonId],
          );
        }

        await client.query(
          `UPDATE professional_profiles
           SET full_name = $1, work_email = $2, updated_at = clock_timestamp()
           WHERE person_id = $3`,
          [body.fullName, cleanEmail, targetPersonId],
        );
      } else {
        await client.query(
          `UPDATE professional_profiles
           SET full_name = $1, updated_at = clock_timestamp()
           WHERE person_id = $2`,
          [body.fullName, targetPersonId],
        );
      }

      const matrix = profile.permissions ?? {};
      const sameProfile = acc.custom_profile_id === profile.id && acc.module_overrides;
      const modules = sameProfile
        ? { ...acc.module_overrides, stakeholder: body.stakeholder }
        : {
            eventos: Array.isArray(matrix.eventos) ? matrix.eventos.some(Boolean) : true,
            checkin: Array.isArray(matrix.checkin) ? matrix.checkin.some(Boolean) : false,
            orgaos: Array.isArray(matrix.orgaos) ? matrix.orgaos.some(Boolean) : false,
            doe: Array.isArray(matrix.doe) ? matrix.doe.some(Boolean) : false,
            acessos: Array.isArray(matrix.acessos) ? matrix.acessos.some(Boolean) : false,
            stakeholder: body.stakeholder,
          };

      await client.query(
        `UPDATE access_accounts
         SET custom_profile_id = $1,
             module_overrides = $2::jsonb
         WHERE person_id = $3`,
        [profile.id, JSON.stringify(modules), targetPersonId],
      );

      if (body.stakeholder) {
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
      } else {
        await client.query('DELETE FROM stakeholders WHERE person_id = $1', [targetPersonId]);
      }

      await audit(client, ctx, 'account.updated', 'access_account', targetPersonId, {
        fullName: body.fullName,
        email: cleanEmail,
        profileId: profile.id,
        profileName: profile.name,
        stakeholder: body.stakeholder,
      });
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }

    return {
      ok: true,
      personId: targetPersonId,
      fullName: body.fullName,
      email: cleanEmail,
      profileId: profile.id,
      profileName: profile.name,
      stakeholder: body.stakeholder,
    };
  });
}
