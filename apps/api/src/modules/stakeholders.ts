import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { changeAccess, changeProfileAccess, staffContext } from '../auth/administration.js';
import { institutionalSubject, lockInstitutionalIdentity } from '../auth/institutional-account.js';
import type { Config } from '../config.js';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { page, pagination } from './catalogs.js';
import { approveMembership } from './membership-grants.js';

export const STAKEHOLDER_ROLE_LEVELS = [
  'Diretor',
  'Gerente',
  'Coordenador',
  'Analista',
  'Comissionado',
  'Terceirizado',
] as const;

const uuid = z.string().uuid();
const stakeholderDetails = {
  sectorId: uuid.nullable().optional(),
  catalogSectorId: uuid.nullable().optional(),
  roleLevel: z.union([z.literal(''), z.enum(STAKEHOLDER_ROLE_LEVELS)]).optional(),
  jobTitle: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(30).optional(),
  email: z
    .union([z.literal(''), z.string().trim().email('Informe um e-mail válido.').max(200)])
    .optional(),
  doeMonitored: z.boolean().optional(),
};
const newStakeholder = z.discriminatedUnion('personMode', [
  z
    .object({
      organizationId: uuid,
      personMode: z.literal('new'),
      name: z.string().trim().min(3).max(150),
      ...stakeholderDetails,
    })
    .strict(),
  z
    .object({
      organizationId: uuid,
      personMode: z.literal('existing'),
      personId: uuid,
      ...stakeholderDetails,
    })
    .strict(),
]);
const catalog = `FROM stakeholders s JOIN people p ON p.id=s.person_id
  JOIN organizations o ON o.id=s.organization_id LEFT JOIN access_accounts a ON a.person_id=p.id
  LEFT JOIN professional_profiles pp ON pp.person_id=p.id`;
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
    const p = pagination
      .extend({
        organizationId: uuid.optional(),
        doeFilter: z.enum(['all', 'monitored', 'inactive']).optional(),
      })
      .parse(req.query);
    const doeFilter = p.doeFilter ?? 'all';
    const rows = (
      await db.query(
        `SELECT s.id,s.person_id,p.full_name,o.name AS organization_name,o.code AS organization_code,
        ${manager} AS tic_manager,
        s.doe_monitored,
        s.sector_id,
        COALESCE(
          COALESCE(NULLIF(ssec.code, ''), ssec.name),
          (SELECT COALESCE(NULLIF(sec.code, ''), sec.name) FROM memberships m JOIN sectors sec ON sec.id=m.sector_id
           WHERE m.person_id=s.person_id AND m.organization_id=s.organization_id AND m.status='active'
           ORDER BY m.created_at DESC LIMIT 1),
          (SELECT COALESCE(NULLIF(sec.code, ''), sec.name) FROM participants pt JOIN sectors sec ON sec.id=pt.sector_id
           WHERE pt.person_id=s.person_id AND pt.organization_id=s.organization_id AND pt.active
           ORDER BY pt.created_at DESC LIMIT 1)
        ) AS sector_code,
        ssec.name AS sector_name,
        NULLIF(s.role_level, '') AS role_level,
        COALESCE(
          NULLIF(s.job_title, ''),
          NULLIF(s.role_level, ''),
          NULLIF(pp.job_title, ''),
          CASE WHEN ${manager} THEN 'Gestor de TIC' ELSE NULL END
        ) AS job_title,
        COALESCE(NULLIF(s.email, ''), contact.email) AS email,
        COALESCE(
          NULLIF(s.phone, ''),
          (SELECT NULLIF(w.phone, '') FROM password_accounts w WHERE w.person_id=p.id AND w.phone IS NOT NULL AND w.phone <> '' LIMIT 1),
          NULLIF(pp.phone, '')
        ) AS phone,
        (SELECT count(*)::int FROM doe_occurrences d
         WHERE lower(trim(d.search_data->>'pessoa')) = lower(trim(p.full_name))) AS doe_mentions_count,
        (SELECT max(d.search_data->>'dataPublicacao') FROM doe_occurrences d
         WHERE lower(trim(d.search_data->>'pessoa')) = lower(trim(p.full_name))) AS doe_last_mention,
        CASE WHEN a.status='blocked' THEN 'blocked'
          WHEN EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.issuer=$4
            AND i.active) THEN 'institutional'
          WHEN EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active) THEN 'other'
          ELSE 'unlinked' END AS login_status
       ${catalog}
       LEFT JOIN sectors ssec ON ssec.id = s.sector_id AND ssec.active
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
         ) e ORDER BY e.priority,e.email LIMIT 1
       ) contact ON true
       WHERE p.active AND o.active
        AND(p.full_name ILIKE $1 OR o.name ILIKE $1 OR o.code ILIKE $1 OR COALESCE(ssec.code, '') ILIKE $1 OR COALESCE(ssec.name, '') ILIKE $1 OR s.role_level ILIKE $1)
        AND($5::uuid IS NULL OR o.id=$5)
        AND($6 = 'all' OR ($6 = 'monitored' AND s.doe_monitored) OR ($6 = 'inactive' AND NOT s.doe_monitored))
       ORDER BY p.full_name,o.name,s.id LIMIT $2 OFFSET $3`,
        ['%' + p.q.trim() + '%', p.limit + 1, p.offset, issuer, p.organizationId ?? null, doeFilter],
      )
    ).rows;
    return page(rows, p.limit, p.offset);
  });

  app.patch('/api/stakeholders/:id/monitoramento-doe', async (req) => {
    const ctx = await staffContext(db, req);
    const { id } = z.object({ id: uuid }).parse(req.params);
    const body = z.object({ doeMonitored: z.boolean() }).strict().parse(req.body);
    return transaction(db, async (client) => {
      const row = (
        await client.query(
          `UPDATE stakeholders s SET doe_monitored = $2
           FROM people p, organizations o
           WHERE s.id = $1 AND p.id = s.person_id AND o.id = s.organization_id AND p.active AND o.active
           RETURNING s.id, s.doe_monitored`,
          [id, body.doeMonitored],
        )
      ).rows[0];
      ensure(row, 404, 'Stakeholder inexistente ou vinculado a cadastro inativo.');
      await audit(client, ctx, 'stakeholder.doe_monitoring_updated', 'stakeholder', id, {
        doeMonitored: body.doeMonitored,
      });
      return { id: row.id as string, doeMonitored: Boolean(row.doe_monitored) };
    });
  });

  app.get('/api/stakeholders/pessoas', async (req) => {
    await staffContext(db, req);
    const f = pagination.parse(req.query);
    const rows = (
      await db.query(
        `SELECT p.id,
                p.full_name,
                contact.email AS login_email,
                COALESCE(
                  NULLIF(reg.work_email, ''),
                  NULLIF(pp.work_email, ''),
                  NULLIF(lp.work_email, ''),
                  contact.email,
                  NULLIF(st_info.email, '')
                ) AS email,
                COALESCE(
                  NULLIF(reg.phone, ''),
                  NULLIF(pp.phone, ''),
                  NULLIF(lp.phone, ''),
                  (SELECT NULLIF(w.phone, '') FROM password_accounts w WHERE w.person_id = p.id AND w.phone IS NOT NULL AND w.phone <> '' LIMIT 1),
                  NULLIF(st_info.phone, '')
                ) AS phone,
                COALESCE(
                  NULLIF(reg.job_title, ''),
                  NULLIF(pp.job_title, ''),
                  NULLIF(lp.job_title, ''),
                  NULLIF(st_info.job_title, '')
                ) AS job_title,
                NULLIF(st_info.role_level, '') AS role_level,
                o_res.id AS organization_id,
                o_res.code AS organization_code,
                o_res.name AS organization_name,
                s_res.id AS sector_id,
                s_res.catalog_id AS sector_catalog_id,
                s_res.code AS sector_code,
                s_res.name AS sector_name,
                COALESCE(
                  (SELECT string_agg(DISTINCT o.name, ', ' ORDER BY o.name)
                   FROM participants t
                   JOIN organizations o ON o.id = t.organization_id
                   WHERE t.person_id = p.id AND t.active AND o.active),
                  o_res.name
                ) AS organization_names,
                (SELECT count(DISTINCT r2.event_id)::int
                 FROM registrations r2
                 JOIN participants pt2 ON pt2.id = r2.participant_id
                 WHERE pt2.person_id = p.id AND r2.status = 'confirmed') AS events_count,
                reg.event_title AS last_event_title
         FROM people p
         LEFT JOIN professional_profiles pp ON pp.person_id = p.id
         LEFT JOIN LATERAL (
           SELECT r.organization_id,
                  r.sector_id,
                  pt.work_email,
                  pt.phone,
                  pt.job_title,
                  ev.title AS event_title
           FROM registrations r
           JOIN participants pt ON pt.id = r.participant_id
           JOIN events ev ON ev.id = r.event_id
           WHERE pt.person_id = p.id
           ORDER BY (r.status = 'confirmed') DESC, r.created_at DESC
           LIMIT 1
         ) reg ON true
         LEFT JOIN LATERAL (
           SELECT pt.organization_id,
                  pt.sector_id,
                  pt.work_email,
                  pt.phone,
                  pt.job_title
           FROM participants pt
           WHERE pt.person_id = p.id AND pt.active
           ORDER BY pt.created_at DESC
           LIMIT 1
         ) lp ON true
         LEFT JOIN LATERAL (
           SELECT st.organization_id,
                  st.sector_id,
                  st.role_level,
                  st.job_title,
                  st.phone,
                  st.email
           FROM stakeholders st
           WHERE st.person_id = p.id
           ORDER BY st.created_at DESC
           LIMIT 1
         ) st_info ON true
         LEFT JOIN LATERAL (
           SELECT m.organization_id,
                  m.sector_id
           FROM memberships m
           WHERE m.person_id = p.id AND m.status = 'active'
           ORDER BY m.created_at DESC
           LIMIT 1
         ) mem ON true
         LEFT JOIN organizations o_res
           ON o_res.id = COALESCE(reg.organization_id, pp.organization_id, lp.organization_id, mem.organization_id, st_info.organization_id)
          AND o_res.active
         LEFT JOIN sectors s_res
           ON s_res.id = COALESCE(reg.sector_id, pp.sector_id, lp.sector_id, mem.sector_id, st_info.sector_id)
          AND s_res.active
          AND (o_res.id IS NULL OR s_res.organization_id = o_res.id)
         LEFT JOIN LATERAL (
           SELECT e.email FROM (
             SELECT w.email, 1 AS priority FROM password_accounts w
             JOIN identities i ON i.id = w.identity_id AND i.active WHERE w.person_id = p.id
             UNION ALL
             SELECT g.verified_email, 2 FROM google_profiles g
             JOIN identities i ON i.id = g.identity_id AND i.active WHERE i.person_id = p.id
             UNION ALL
             SELECT i.institutional_email, 3 FROM identities i WHERE i.person_id = p.id AND i.active
               AND i.institutional_email IS NOT NULL
           ) e ORDER BY (e.email ILIKE $1) DESC, e.priority, e.email LIMIT 1
         ) contact ON true
         WHERE ${activeCandidate}
           AND (
             p.full_name ILIKE $1
             OR COALESCE(contact.email, '') ILIKE $1
             OR COALESCE(reg.work_email, '') ILIKE $1
             OR COALESCE(pp.work_email, '') ILIKE $1
             OR COALESCE(lp.work_email, '') ILIKE $1
             OR COALESCE(st_info.email, '') ILIKE $1
             OR COALESCE(o_res.name, '') ILIKE $1
             OR COALESCE(o_res.code, '') ILIKE $1
             OR COALESCE(reg.job_title, pp.job_title, lp.job_title, st_info.job_title, '') ILIKE $1
           )
         ORDER BY p.full_name, p.id LIMIT $2 OFFSET $3`,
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
      let resolvedSectorId: string | null = null;
      if (body.sectorId) {
        const sec = (
          await client.query<{ id: string }>(
            'SELECT id FROM sectors WHERE id=$1 AND organization_id=$2 AND active FOR SHARE',
            [body.sectorId, body.organizationId],
          )
        ).rows[0];
        ensure(sec, 400, 'Setor inexistente, inativo ou não vinculado ao órgão informado.');
        resolvedSectorId = sec.id;
      } else if (body.catalogSectorId) {
        const def = (
          await client.query<{ id: string; code: string; name: string }>(
            'SELECT id, code, name FROM sector_catalog_definitions WHERE id=$1 AND active',
            [body.catalogSectorId],
          )
        ).rows[0];
        ensure(def, 400, 'Setor do catálogo inexistente ou inativo.');
        const existingSec = (
          await client.query<{ id: string }>(
            `SELECT id FROM sectors
             WHERE organization_id = $1
               AND (
                 catalog_id = $2
                 OR lower(code) = lower($3)
                 OR lower(regexp_replace(trim(name), '[[:space:]]+', ' ', 'g')) = lower($4)
               )
             ORDER BY active DESC, id ASC
             LIMIT 1`,
            [body.organizationId, def.id, def.code, def.name],
          )
        ).rows[0];
        if (existingSec) {
          await client.query(
            'UPDATE sectors SET catalog_id=$2, code=$3, name=$4, active=true WHERE id=$1',
            [existingSec.id, def.id, def.code, def.name],
          );
          resolvedSectorId = existingSec.id;
        } else {
          const newSecId = randomUUID();
          await client.query(
            `INSERT INTO sectors (
               id, organization_id, catalog_id, name, code, phone, email, active,
               responsible_name, responsible_role, responsible_phone, responsible_email,
               employment_type, origin_org
             )
             VALUES ($1, $2, $3, $4, $5, '', '', true, '', '', '', '', 'proprio', '')`,
            [newSecId, body.organizationId, def.id, def.name, def.code],
          );
          resolvedSectorId = newSecId;
        }
      }

      const roleLevel = body.roleLevel?.trim() || '';
      const jobTitle = body.jobTitle?.trim() || '';
      const phone = body.phone?.trim() || '';
      const email = body.email?.trim().toLowerCase() || '';

      const result = await client.query(
        `INSERT INTO stakeholders(
           id, person_id, organization_id, doe_monitored, sector_id, role_level, job_title, phone, email
         )
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT(person_id,organization_id) DO NOTHING RETURNING id`,
        [
          randomUUID(),
          personId,
          body.organizationId,
          body.doeMonitored ?? true,
          resolvedSectorId,
          roleLevel,
          jobTitle,
          phone,
          email,
        ],
      );
      const created = result.rows[0]?.id as string | undefined;
      ensure(
        created,
        409,
        'Esta pessoa já está no cadastro de stakeholders do órgão.',
        'STAKEHOLDER_EXISTS',
      );
      const effectiveTitle = jobTitle || roleLevel;
      if (effectiveTitle || phone || email || resolvedSectorId) {
        const up = await client.query(
          `UPDATE professional_profiles
           SET job_title = COALESCE(NULLIF($2, ''), job_title),
               phone = COALESCE(NULLIF($3, ''), phone),
               work_email = COALESCE(NULLIF($4, ''), work_email),
               sector_id = COALESCE($5::uuid, sector_id),
               updated_at = clock_timestamp()
           WHERE person_id = $1`,
          [personId, effectiveTitle, phone, email, resolvedSectorId],
        );
        if (up.rowCount === 0) {
          let profileSectorId = resolvedSectorId;
          if (!profileSectorId) {
            const {
              rows: [firstSector],
            } = await client.query<{ id: string }>(
              `SELECT id FROM sectors WHERE organization_id = $1 AND active ORDER BY name ASC LIMIT 1`,
              [body.organizationId],
            );
            profileSectorId = firstSector?.id ?? null;
          }
          if (profileSectorId) {
            const {
              rows: [personRow],
            } = await client.query<{ full_name: string; email: string }>(
              `SELECT p.full_name,
                COALESCE(
                  NULLIF($2, ''),
                  (SELECT w.email FROM password_accounts w WHERE w.person_id = p.id LIMIT 1),
                  (SELECT i.institutional_email FROM identities i WHERE i.person_id = p.id AND i.active AND i.institutional_email IS NOT NULL LIMIT 1),
                  ''
                ) AS email
               FROM people p WHERE p.id = $1`,
              [personId, email],
            );
            await client.query(
              `INSERT INTO professional_profiles (
                 person_id, full_name, phone, work_email, registration_number,
                 organization_id, sector_id, job_title, updated_at
               )
               VALUES ($1, $2, $3, $4, '', $5, $6, $7, now())
               ON CONFLICT (person_id) DO NOTHING`,
              [
                personId,
                personRow?.full_name ?? '',
                phone,
                personRow?.email ?? '',
                body.organizationId,
                profileSectorId,
                effectiveTitle,
              ],
            );
          }
        }
      }
      await audit(client, ctx, 'stakeholder.created', 'stakeholder', created, {
        personId,
        organizationId: body.organizationId,
        sectorId: resolvedSectorId,
        roleLevel,
        doeMonitored: body.doeMonitored ?? true,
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
