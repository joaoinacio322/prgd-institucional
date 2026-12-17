import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { isGrgd, type AccessContext } from '../auth/access.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { current, mutate } from './catalogs.js';

const uuidSchema = z.string().uuid();

const linkItemSchema = z
  .object({
    organizationId: uuidSchema,
    responsibleName: z.string().trim().max(150).default(''),
    responsibleRole: z.string().trim().max(120).default(''),
    responsiblePhone: z.string().trim().max(30).default(''),
    responsibleEmail: z
      .string()
      .trim()
      .max(200)
      .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Informe um e-mail válido.')
      .default(''),
    employmentType: z.enum(['proprio', 'cedido']).default('proprio'),
    originOrg: z.string().trim().max(120).default(''),
  })
  .strict();

const createCatalogSectorSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2, 'Informe uma sigla com pelo menos 2 caracteres.')
      .max(16, 'A sigla deve ter no máximo 16 caracteres.')
      .transform((v) => v.toUpperCase()),
    name: z.string().trim().min(3, 'Informe o nome completo do setor.').max(120),
    area: z.string().trim().min(2).max(120).default('Governança Digital e TIC'),
    description: z.string().trim().min(5, 'Informe uma descrição resumida.').max(600),
    active: z.boolean().default(true),
    links: z.array(linkItemSchema).default([]),
  })
  .strict();

const updateCatalogSectorSchema = z
  .object({
    name: z.string().trim().min(3, 'Informe o nome do setor.').max(120),
    area: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().min(3, 'Informe uma descrição resumida.').max(600),
    active: z.boolean().optional(),
  })
  .strict();

const linkActionSchema = z.union([
  z.object({ linkAll: z.literal(true) }).strict(),
  linkItemSchema,
]);

async function upsertOrgSectorLink(
  client: PoolClient,
  catalog: { id: string; code: string; name: string },
  link: z.infer<typeof linkItemSchema>,
) {
  const {
    rows: [existing],
  } = await client.query<{ id: string }>(
    `SELECT id FROM sectors
     WHERE organization_id = $1
       AND (
         catalog_id = $2
         OR lower(code) = lower($3)
         OR lower(regexp_replace(trim(name), '[[:space:]]+', ' ', 'g')) = lower($4)
       )
     ORDER BY active DESC, id ASC
     LIMIT 1`,
    [link.organizationId, catalog.id, catalog.code, catalog.name],
  );

  const normalizedPhone = link.responsiblePhone.trim();
  const normalizedEmail = link.responsibleEmail.trim().toLowerCase();
  const originOrg = link.employmentType === 'cedido' ? link.originOrg.trim() : '';

  if (existing) {
    await client.query(
      `UPDATE sectors
       SET catalog_id = $2,
           code = $3,
           name = $4,
           active = true,
           responsible_name = $5,
           responsible_role = $6,
           responsible_phone = $7,
           responsible_email = $8,
           employment_type = $9,
           origin_org = $10
       WHERE id = $1`,
      [
        existing.id,
        catalog.id,
        catalog.code,
        catalog.name,
        link.responsibleName.trim(),
        link.responsibleRole.trim(),
        normalizedPhone,
        normalizedEmail,
        link.employmentType,
        originOrg,
      ],
    );
    return existing.id;
  }

  const newId = randomUUID();
  await client.query(
    `INSERT INTO sectors (
       id, organization_id, catalog_id, name, code, phone, email, active,
       responsible_name, responsible_role, responsible_phone, responsible_email,
       employment_type, origin_org
     )
     VALUES ($1, $2, $3, $4, $5, '', $9, true, $6, $7, $8, $9, $10, $11)`,
    [
      newId,
      link.organizationId,
      catalog.id,
      catalog.name,
      catalog.code,
      link.responsibleName.trim(),
      link.responsibleRole.trim(),
      normalizedPhone,
      normalizedEmail,
      link.employmentType,
      originOrg,
    ],
  );
  return newId;
}

async function loadSectorCatalog(db: Pool | PoolClient, ctx: AccessContext) {
  const admin = isGrgd(ctx);

  const { rows: orgs } = await db.query<{ id: string; code: string; name: string }>(
    `SELECT id, code, name
     FROM organizations
     WHERE active AND ($1::boolean OR id = $2)
     ORDER BY code ASC, name ASC`,
    [admin, ctx.organizationId],
  );

  const { rows: defs } = await db.query<{
    id: string;
    code: string;
    name: string;
    area: string;
    description: string;
    active: boolean;
    updated_at: Date;
  }>(
    `SELECT d.id, d.code, d.name, d.area, d.description, d.active, d.updated_at
     FROM sector_catalog_definitions d
     WHERE $1::boolean OR EXISTS (
       SELECT 1 FROM sectors s
       WHERE s.catalog_id = d.id AND s.active AND s.organization_id = $2
     )
     ORDER BY d.active DESC, d.code ASC, d.name ASC`,
    [admin, ctx.organizationId],
  );

  const { rows: linkRows } = await db.query<{
    sector_id: string;
    catalog_id: string;
    organization_id: string;
    organization_code: string;
    organization_name: string;
    responsible_name: string;
    responsible_role: string;
    responsible_phone: string;
    responsible_email: string;
    employment_type: 'proprio' | 'cedido';
    origin_org: string;
  }>(
    `SELECT s.id AS sector_id,
            s.catalog_id,
            s.organization_id,
            o.code AS organization_code,
            o.name AS organization_name,
            s.responsible_name,
            s.responsible_role,
            COALESCE(NULLIF(s.responsible_phone, ''), s.phone, '') AS responsible_phone,
            COALESCE(NULLIF(s.responsible_email, ''), s.email, '') AS responsible_email,
            s.employment_type,
            s.origin_org
     FROM sectors s
     JOIN organizations o ON o.id = s.organization_id AND o.active
     WHERE s.catalog_id IS NOT NULL
       AND s.active
       AND ($1::boolean OR s.organization_id = $2)
     ORDER BY o.code ASC, o.name ASC`,
    [admin, ctx.organizationId],
  );

  const linksByCatalog = new Map<string, Array<{
    sectorId: string;
    organizationId: string;
    organizationCode: string;
    organizationName: string;
    responsibleName: string;
    responsibleRole: string;
    responsiblePhone: string;
    responsibleEmail: string;
    employmentType: 'proprio' | 'cedido';
    originOrg: string;
  }>>();

  for (const r of linkRows) {
    const list = linksByCatalog.get(r.catalog_id) ?? [];
    list.push({
      sectorId: r.sector_id,
      organizationId: r.organization_id,
      organizationCode: r.organization_code,
      organizationName: r.organization_name,
      responsibleName: r.responsible_name,
      responsibleRole: r.responsible_role,
      responsiblePhone: r.responsible_phone,
      responsibleEmail: r.responsible_email,
      employmentType: r.employment_type,
      originOrg: r.origin_org,
    });
    linksByCatalog.set(r.catalog_id, list);
  }

  return {
    canManage: admin,
    organizations: orgs,
    sectors: defs.map((d) => ({
      id: d.id,
      code: d.code,
      name: d.name,
      area: d.area,
      description: d.description,
      active: d.active,
      updatedAt: d.updated_at,
      links: linksByCatalog.get(d.id) ?? [],
    })),
  };
}

export async function sectorCatalogV4Routes(app: FastifyInstance, db: Pool) {
  app.get('/api/setores-catalogo', async (req, reply) => {
    const ctx = await current(db, req);
    const payload = await loadSectorCatalog(db, ctx);
    reply.header('Cache-Control', 'private, no-store');
    return payload;
  });

  app.post('/api/setores-catalogo', async (req, reply) => {
    const body = createCatalogSectorSchema.parse(req.body);
    const created = await mutate(db, req, async (client, ctx) => {
      ensure(isGrgd(ctx), 403, 'Cadastro de setores restrito à administração e GRGD.');

      const { rows: dup } = await client.query(
        `SELECT id FROM sector_catalog_definitions WHERE upper(code) = upper($1) LIMIT 1`,
        [body.code],
      );
      ensure(dup.length === 0, 409, `O setor ${body.code} já está cadastrado no catálogo único.`);

      const catalogId = randomUUID();
      await client.query(
        `INSERT INTO sector_catalog_definitions (id, code, name, area, description, active)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [catalogId, body.code, body.name, body.area, body.description, body.active],
      );

      const seenOrgs = new Set<string>();
      for (const link of body.links) {
        if (seenOrgs.has(link.organizationId)) continue;
        seenOrgs.add(link.organizationId);
        const {
          rows: [org],
        } = await client.query(`SELECT id FROM organizations WHERE id = $1 AND active FOR SHARE`, [
          link.organizationId,
        ]);
        ensure(org, 400, 'Um dos órgãos selecionados é inexistente ou inativo.');
        await upsertOrgSectorLink(
          client,
          { id: catalogId, code: body.code, name: body.name },
          link,
        );
      }

      await audit(client, ctx, 'sector_catalog.created', 'sector_catalog_definitions', catalogId, {
        code: body.code,
        name: body.name,
        linkedOrgsCount: seenOrgs.size,
      });

      return { id: catalogId, code: body.code, name: body.name };
    });

    return reply.code(201).send(created);
  });

  app.put<{ Params: { catalogId: string } }>(
    '/api/setores-catalogo/:catalogId',
    async (req, reply) => {
      const catalogId = uuidSchema.parse(req.params.catalogId);
      const body = updateCatalogSectorSchema.parse(req.body);

      const updated = await mutate(db, req, async (client, ctx) => {
        ensure(isGrgd(ctx), 403, 'Edição de setores restrita à administração e GRGD.');

        const {
          rows: [existing],
        } = await client.query<{ id: string; code: string; area: string; active: boolean }>(
          `SELECT id, code, area, active FROM sector_catalog_definitions WHERE id = $1 FOR UPDATE`,
          [catalogId],
        );
        ensure(existing, 404, 'Setor não encontrado no catálogo.');

        const nextActive = body.active ?? existing.active;
        const nextArea = body.area ?? existing.area;

        await client.query(
          `UPDATE sector_catalog_definitions
           SET name = $2, area = $3, description = $4, active = $5, updated_at = now()
           WHERE id = $1`,
          [catalogId, body.name, nextArea, body.description, nextActive],
        );

        await client.query(
          `UPDATE sectors SET name = $2 WHERE catalog_id = $1`,
          [catalogId, body.name],
        );

        await audit(client, ctx, 'sector_catalog.updated', 'sector_catalog_definitions', catalogId, {
          code: existing.code,
          name: body.name,
          active: nextActive,
        });

        return loadSectorCatalog(client, ctx);
      });

      reply.header('Cache-Control', 'private, no-store');
      return updated;
    },
  );

  app.post<{ Params: { catalogId: string } }>(
    '/api/setores-catalogo/:catalogId/vinculos',
    async (req, reply) => {
      const catalogId = uuidSchema.parse(req.params.catalogId);
      const body = linkActionSchema.parse(req.body);

      const result = await mutate(db, req, async (client, ctx) => {
        ensure(isGrgd(ctx), 403, 'Vinculação de órgãos restrita à administração e GRGD.');

        const {
          rows: [catalog],
        } = await client.query<{ id: string; code: string; name: string }>(
          `SELECT id, code, name FROM sector_catalog_definitions WHERE id = $1 FOR SHARE`,
          [catalogId],
        );
        ensure(catalog, 404, 'Setor não encontrado no catálogo.');

        let addedCount = 0;
        if ('linkAll' in body) {
          const { rows: activeOrgs } = await client.query<{ id: string }>(
            `SELECT o.id FROM organizations o
             WHERE o.active
               AND NOT EXISTS (
                 SELECT 1 FROM sectors s
                 WHERE s.organization_id = o.id AND s.catalog_id = $1 AND s.active
               )
             ORDER BY o.code`,
            [catalogId],
          );
          for (const org of activeOrgs) {
            await upsertOrgSectorLink(client, catalog, {
              organizationId: org.id,
              responsibleName: '',
              responsibleRole: '',
              responsiblePhone: '',
              responsibleEmail: '',
              employmentType: 'proprio',
              originOrg: '',
            });
            addedCount++;
          }
          await audit(
            client,
            ctx,
            'sector_catalog.linked_all',
            'sector_catalog_definitions',
            catalogId,
            { code: catalog.code, addedCount },
          );
        } else {
          const {
            rows: [org],
          } = await client.query(`SELECT id FROM organizations WHERE id = $1 AND active FOR SHARE`, [
            body.organizationId,
          ]);
          ensure(org, 400, 'Órgão inexistente ou inativo.');
          await upsertOrgSectorLink(client, catalog, body);
          addedCount = 1;
          await audit(
            client,
            ctx,
            'sector_catalog.link_saved',
            'sector_catalog_definitions',
            catalogId,
            {
              code: catalog.code,
              organizationId: body.organizationId,
              responsibleName: body.responsibleName,
            },
          );
        }

        const payload = await loadSectorCatalog(client, ctx);
        return { ...payload, addedCount };
      });

      reply.header('Cache-Control', 'private, no-store');
      return result;
    },
  );

  app.delete<{ Params: { catalogId: string; sectorId: string } }>(
    '/api/setores-catalogo/:catalogId/vinculos/:sectorId',
    async (req, reply) => {
      const catalogId = uuidSchema.parse(req.params.catalogId);
      const sectorId = uuidSchema.parse(req.params.sectorId);

      const payload = await mutate(db, req, async (client, ctx) => {
        ensure(isGrgd(ctx), 403, 'Desvinculação de órgãos restrita à administração e GRGD.');

        const {
          rows: [existing],
        } = await client.query<{ id: string; organization_id: string }>(
          `SELECT id, organization_id FROM sectors
           WHERE id = $1 AND catalog_id = $2 AND active FOR UPDATE`,
          [sectorId, catalogId],
        );
        ensure(existing, 404, 'Vínculo de órgão não encontrado neste setor.');

        await client.query(`UPDATE sectors SET active = false WHERE id = $1`, [sectorId]);

        await audit(
          client,
          ctx,
          'sector_catalog.unlinked',
          'sector_catalog_definitions',
          catalogId,
          { sectorId, organizationId: existing.organization_id },
        );

        return loadSectorCatalog(client, ctx);
      });

      reply.header('Cache-Control', 'private, no-store');
      return payload;
    },
  );
}
