import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { staffContext } from '../auth/administration.js';
import type { AccessContext } from '../auth/access.js';
import { ensure } from '../shared/errors.js';
import { audit } from '../shared/audit.js';
import { catalogWrite } from './catalog-write.js';
import { eventProfiles } from './event-audience.js';
import { pagination, page } from './catalogs.js';
const draftData = z
  .object({
    title: z.string().trim().max(180),
    description: z.string().trim().max(3000),
    startsAt: z.string().max(32),
    endsAt: z.string().max(32),
    registrationOpensAt: z.string().max(32),
    registrationClosesAt: z.string().max(32),
    location: z.string().trim().max(200),
    capacity: z.string().regex(/^(?:|[1-9]\d{0,4})$/),
    audience: z.enum(['all', 'restricted']),
    organizationIds: z.array(z.string().uuid()).max(1000),
    organizationQuotaEnabled: z.boolean().default(false),
    organizationQuotas: z
      .array(
        z
          .object({
            organizationId: z.string().uuid(),
            capacity: z.string().regex(/^(?:|[1-9]\d{0,4})$/),
          })
          .strict(),
      )
      .max(1000)
      .default([]),
    sectorIds: z.array(z.string().uuid()).max(5000),
    jobTitles: z.string().max(6050),
    eligibleProfiles: z.array(z.enum(eventProfiles)).max(4),
    responsibleId: z.string().uuid(),
  })
  .strict();
const eventData = z
  .object({
    title: z.string().trim().min(1).max(180),
    description: z.string().trim().min(1).max(3000),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime().nullable().optional(),
    registrationOpensAt: z.string().datetime(),
    registrationClosesAt: z.string().datetime(),
    location: z.string().trim().min(3).max(200),
    capacity: z.number().int().min(1).max(10000).nullable(),
    audience: z.enum(['all', 'restricted']),
    organizationIds: z.array(z.string().uuid()).max(1000).default([]),
    organizationQuotaEnabled: z.boolean().default(false),
    organizationQuotas: z
      .array(
        z
          .object({
            organizationId: z.string().uuid(),
            capacity: z.number().int().min(1).max(10000),
          })
          .strict(),
      )
      .max(1000)
      .default([]),
    sectorIds: z.array(z.string().uuid()).max(5000).default([]),
    jobTitles: z.array(z.string().trim().min(2).max(120)).max(50).default([]),
    eligibleProfiles: z.array(z.enum(eventProfiles)).max(4).default([]),
    responsibleId: z.string().uuid(),
    status: z.enum(['open', 'draft', 'closed', 'cancelled']).default('open'),
  })
  .strict();
type Data = z.infer<typeof eventData>;
const publicationData = eventData.omit({ status: true }).strict();
async function recordFor(db: Pool | PoolClient, id: string) {
  return (
    await db.query(
      `SELECT e.*,
    ARRAY(SELECT organization_id FROM event_organizations WHERE event_id=e.id ORDER BY organization_id) AS organization_ids,
    COALESCE((SELECT json_agg(json_build_object('organizationId',organization_id,'capacity',capacity) ORDER BY organization_id) FROM event_organization_quotas WHERE event_id=e.id),'[]'::json) AS organization_quotas,
    ARRAY(SELECT sector_id FROM event_sectors WHERE event_id=e.id ORDER BY sector_id) AS sector_ids,
    ARRAY(SELECT job_title FROM event_job_titles WHERE event_id=e.id ORDER BY job_title) AS job_titles,
    ARRAY(SELECT profile FROM event_profiles WHERE event_id=e.id ORDER BY profile) AS eligible_profiles,
    (SELECT count(*)::int FROM registrations r WHERE r.event_id=e.id AND r.status='confirmed') AS occupied
    FROM events e WHERE e.id=$1`,
      [id],
    )
  ).rows[0];
}
async function save(
  client: PoolClient,
  ctx: AccessContext,
  data: Data,
  id: string,
  before?: any,
  why?: string,
) {
  ensure(
    new Date(data.registrationOpensAt) < new Date(data.registrationClosesAt) &&
      new Date(data.registrationClosesAt) <= new Date(data.startsAt) &&
      (!['open', 'draft'].includes(data.status) ||
        (before && new Date(data.startsAt).getTime() === new Date(before.starts_at).getTime()) ||
        new Date(data.startsAt) > new Date()),
    400,
    'Confira as datas de abertura, encerramento e início do evento.',
  );
  ensure(
    data.audience === 'all' || data.organizationIds.length > 0,
    400,
    'Selecione os órgãos do público restrito.',
  );
  ensure(
    !data.organizationQuotaEnabled || data.audience === 'restricted',
    400,
    'As vagas por órgão exigem um evento restrito.',
  );
  const organizations = [...new Set(data.organizationIds)],
    quotas = new Map(data.organizationQuotas.map((q) => [q.organizationId, q.capacity]));
  ensure(
    data.organizationQuotaEnabled
      ? data.organizationQuotas.length === organizations.length &&
          quotas.size === organizations.length &&
          organizations.every((org) => quotas.has(org)) &&
          (data.capacity === null || [...quotas.values()].reduce((sum, n) => sum + n, 0) <= data.capacity)
      : data.organizationQuotas.length === 0,
    400,
    'Informe uma cota positiva para cada órgão, sem ultrapassar a capacidade total.',
    'INVALID_ORGANIZATION_QUOTAS',
  );
  ensure(
    data.audience === 'restricted' ||
      (!data.organizationIds.length &&
        !data.sectorIds.length &&
        !data.jobTitles.length &&
        !data.eligibleProfiles.length),
    400,
    'Eventos públicos não recebem filtros de público.',
  );
  ensure(
    !before || data.capacity === null || data.capacity >= before.occupied,
    409,
    'A capacidade não pode ficar abaixo das inscrições confirmadas.',
    'CAPACITY_BELOW_OCCUPIED',
  );
  ensure(
    !before || before.status === 'draft' || data.status !== 'draft',
    409,
    'Um evento publicado não pode voltar a rascunho.',
    'PUBLISHED_EVENT',
  );
  ensure(
    (
      await client.query(
        `SELECT p.id FROM people p JOIN access_accounts a ON a.person_id=p.id
    JOIN memberships m ON m.person_id=p.id JOIN organizations o ON o.id=m.organization_id
    WHERE p.id=$1 AND p.active AND a.status='active' AND o.active AND m.role IN('admin','grgd')
    AND m.status='active' AND m.approved_by IS NOT NULL AND m.valid_from<=now() AND(m.valid_until IS NULL OR m.valid_until>now())
    AND EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active)`,
        [data.responsibleId],
      )
    ).rows[0],
    400,
    'O responsável precisa de um vínculo GRGD ativo.',
  );
  const sectors = [...new Set(data.sectorIds)],
    jobs = [
      ...new Map(data.jobTitles.map((title) => [title.toLocaleLowerCase('pt-BR'), title])).values(),
    ],
    profiles = [...new Set(data.eligibleProfiles)];
  if (before && data.organizationQuotaEnabled && sectors.length) {
    const reservedSectors = (await client.query(
      'SELECT sector_id FROM event_sector_reservations WHERE event_id=$1 AND capacity>0',
      [id],
    )).rows;
    ensure(reservedSectors.every((r) => sectors.includes(r.sector_id)),409,
      'Libere as reservas dos setores que serão retirados do público antes de editar o evento.',
      'SECTOR_RESERVATIONS_OUTSIDE_AUDIENCE');
  }
  if (before && data.organizationQuotaEnabled) {
    const occupied = (
      await client.query(
        "SELECT organization_id,count(*)::int AS total FROM registrations WHERE event_id=$1 AND status='confirmed' GROUP BY organization_id",
        [id],
      )
    ).rows;
    ensure(
      occupied.every((row) => (quotas.get(row.organization_id) ?? 0) >= row.total),
      409,
      'A cota de cada órgão deve comportar as inscrições já confirmadas.',
      'ORGANIZATION_QUOTA_OCCUPIED',
    );
  }
  if (before && before.organization_quota_enabled) {
    const reservations = (await client.query(
      'SELECT organization_id,sum(capacity)::int AS reserved FROM event_sector_reservations WHERE event_id=$1 GROUP BY organization_id',
      [id],
    )).rows;
    const direct = (await client.query(
      "SELECT organization_id,count(*)::int AS occupied FROM registrations WHERE event_id=$1 AND status='confirmed' AND registration_quota_sector_id IS NULL GROUP BY organization_id",
      [id],
    )).rows;
    const sectorConfirmed = (await client.query(
      "SELECT count(*)::int AS total FROM registrations WHERE event_id=$1 AND status='confirmed' AND registration_quota_sector_id IS NOT NULL",
      [id],
    )).rows[0].total as number;
    ensure(data.organizationQuotaEnabled ||
      (reservations.every((r) => r.reserved === 0) && sectorConfirmed === 0),409,
      'Remova as reservas setoriais antes de desativar as cotas por órgão.',
      'SECTOR_RESERVATIONS_EXIST');
    if (data.organizationQuotaEnabled) ensure(
      reservations.every((r) => (quotas.get(r.organization_id) ?? 0) >=
        r.reserved + (direct.find((d) => d.organization_id === r.organization_id)?.occupied ?? 0)),
      409,
      'A nova cota do órgão não comporta as reservas setoriais e as inscrições diretas.',
      'SECTOR_RESERVATIONS_EXCEED_QUOTA');
  }
  if (organizations.length)
    ensure(
      (
        await client.query(
          'SELECT id FROM organizations WHERE id=ANY($1::uuid[]) AND active FOR SHARE',
          [organizations],
        )
      ).rows.length === organizations.length,
      400,
      'Há órgãos inválidos na seleção.',
    );
  if (sectors.length)
    ensure(
      (
        await client.query(
          'SELECT s.id FROM sectors s JOIN organizations o ON o.id=s.organization_id WHERE s.id=ANY($1::uuid[]) AND s.organization_id=ANY($2::uuid[]) AND s.active AND o.active FOR SHARE OF s,o',
          [sectors, organizations],
        )
      ).rows.length === sectors.length,
      400,
      'Os setores precisam estar ativos e pertencer aos órgãos selecionados.',
    );
  const endsAt = data.endsAt === undefined ? (before?.ends_at ?? null) : data.endsAt;
  ensure(
    !endsAt || new Date(endsAt) > new Date(data.startsAt),
    400,
    'O término precisa ser posterior ao início do evento.',
  );
  if (
    before &&
    (endsAt ? new Date(endsAt).getTime() : null) !==
      (before.ends_at ? new Date(before.ends_at).getTime() : null)
  ) {
    const locked = (
      await client.query(
        `SELECT 1 FROM event_attendance_settings WHERE event_id=$1 AND (finalized_at IS NOT NULL OR closes_at<=now())`,
        [id],
      )
    ).rows[0];
    ensure(
      !before.ends_at || new Date(before.ends_at) > new Date(),
      409,
      'O evento finalizado não pode ser reaberto pela alteração do término.',
    );
    ensure(!locked, 409, 'O término não pode ser alterado após a consolidação da presença.');
  }
  if (before) {
    // Alterações no público invalidam a liberação anterior; o gestor precisa concluir novamente.
    const audienceChanged =
      before.audience !== data.audience ||
      before.organization_quota_enabled !== data.organizationQuotaEnabled ||
      JSON.stringify([...before.organization_ids].sort()) !== JSON.stringify([...organizations].sort()) ||
      JSON.stringify([...before.sector_ids].sort()) !== JSON.stringify([...sectors].sort()) ||
      JSON.stringify([...before.job_titles].sort()) !== JSON.stringify([...jobs].sort()) ||
      JSON.stringify([...before.eligible_profiles].sort()) !== JSON.stringify([...profiles].sort());
    if (audienceChanged) {
      await client.query('DELETE FROM event_organization_releases WHERE event_id=$1', [id]);
    }
    if (new Date(data.startsAt).getTime() !== new Date(before.starts_at).getTime()) {
      const attendance = (
        await client.query(
          `SELECT ats.closes_at,ats.finalized_at,
        EXISTS(SELECT 1 FROM event_attendances a WHERE a.event_id=ats.event_id) AS has_presence
        FROM event_attendance_settings ats WHERE ats.event_id=$1`,
          [id],
        )
      ).rows[0];
      ensure(
        !attendance ||
          (!attendance.has_presence &&
            !attendance.finalized_at &&
            attendance.closes_at > new Date() &&
            attendance.closes_at > new Date(data.startsAt)),
        409,
        'O início do evento não pode ser alterado com presenças registradas ou relatório consolidado. Confira também o período de presença configurado.',
      );
    }
    await client.query(
      `UPDATE events SET title=$1,description=$2,starts_at=$3,registration_opens_at=$4,registration_closes_at=$5,
      location=$6,capacity=$7,status=$8,audience=$9,responsible_id=$10,version=version+1,ends_at=$12,organization_quota_enabled=$13 WHERE id=$11`,
      [
        data.title,
        data.description,
        data.startsAt,
        data.registrationOpensAt,
        data.registrationClosesAt,
        data.location,
        data.capacity,
        data.status,
        data.audience,
        data.responsibleId,
        id,
        endsAt,
        data.organizationQuotaEnabled,
      ],
    );
    for (const table of [
      'event_sectors',
      'event_organization_quotas',
      'event_organizations',
      'event_job_titles',
      'event_profiles',
    ])
      await client.query('DELETE FROM ' + table + ' WHERE event_id=$1', [id]);
  } else {
    await client.query(
      'INSERT INTO events(id,title,description,starts_at,registration_opens_at,registration_closes_at,location,capacity,status,audience,responsible_id,created_by,organization_quota_enabled)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
      [
        id,
        data.title,
        data.description,
        data.startsAt,
        data.registrationOpensAt,
        data.registrationClosesAt,
        data.location,
        data.capacity,
        data.status,
        data.audience,
        data.responsibleId,
        ctx.personId,
        data.organizationQuotaEnabled,
      ],
    );
  }
  await client.query('UPDATE events SET ends_at=$2 WHERE id=$1', [id, endsAt]);
  for (const org of organizations)
    await client.query('INSERT INTO event_organizations(event_id,organization_id)VALUES($1,$2)', [
      id,
      org,
    ]);
  for (const [org, capacity] of quotas)
    await client.query(
      'INSERT INTO event_organization_quotas(event_id,organization_id,capacity)VALUES($1,$2,$3)',
      [id, org, capacity],
    );
  for (const sector of sectors)
    await client.query(
      'INSERT INTO event_sectors(event_id,organization_id,sector_id)SELECT $1,organization_id,id FROM sectors WHERE id=$2',
      [id, sector],
    );
  for (const job of jobs)
    await client.query('INSERT INTO event_job_titles(event_id,job_title)VALUES($1,$2)', [id, job]);
  for (const profile of profiles)
    await client.query('INSERT INTO event_profiles(event_id,profile)VALUES($1,$2)', [id, profile]);
  await audit(
    client,
    ctx,
    before?.status === 'draft' && data.status === 'open'
      ? 'event.published'
      : before
        ? 'event.updated'
        : data.status === 'open'
          ? 'event.published'
          : 'event.created',
    'event',
    id,
    {
      ...(before ? { reason: why, before, after: await recordFor(client, id) } : {}),
      audience: data.audience,
      capacity: data.capacity,
      organizationQuotas: data.organizationQuotas,
      organizationIds: organizations,
      sectorIds: sectors,
      jobTitles: jobs,
      eligibleProfiles: profiles,
      responsibleId: data.responsibleId,
    },
  );
  return { id };
}
export async function eventEditorRoutes(app: FastifyInstance, db: Pool) {
  app.get('/api/eventos/rascunhos', async (req) => {
    await staffContext(db, req);
    const f = pagination.parse(req.query);
    const rows = (
      await db.query(
        `SELECT id,version,data->>'title' AS title,updated_at FROM event_drafts
         WHERE data->>'title' ILIKE $1 ORDER BY updated_at DESC,id DESC LIMIT $2 OFFSET $3`,
        ['%' + f.q.trim() + '%', f.limit + 1, f.offset],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.post('/api/eventos/rascunhos', async (req) => {
    const data = draftData.parse(req.body);
    return catalogWrite(db, req, async (client, ctx) => {
      const id = randomUUID();
      await client.query(
        'INSERT INTO event_drafts(id,data,created_by,updated_by)VALUES($1,$2,$3,$3)',
        [id, JSON.stringify(data), ctx.personId],
      );
      await audit(client, ctx, 'event_draft.created', 'event_draft', id);
      return { id, version: 1 };
    });
  });
  app.get('/api/eventos/rascunhos/:id', async (req) => {
    await staffContext(db, req);
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const draft = (
      await db.query('SELECT id,data,version,updated_at FROM event_drafts WHERE id=$1', [id])
    ).rows[0];
    ensure(draft, 404, 'Rascunho não encontrado.');
    return draft;
  });
  app.post('/api/eventos/rascunhos/:id', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const body = z
      .object({ expectedVersion: z.number().int().positive(), data: draftData })
      .strict()
      .parse(req.body);
    return catalogWrite(db, req, async (client, ctx) => {
      const updated = await client.query(
        `UPDATE event_drafts SET data=$3,version=version+1,updated_by=$4,updated_at=clock_timestamp()
         WHERE id=$1 AND version=$2 RETURNING version`,
        [id, body.expectedVersion, JSON.stringify(body.data), ctx.personId],
      );
      ensure(
        updated.rows[0],
        409,
        'O rascunho mudou. Reabra para editar a versão mais recente.',
        'DRAFT_CHANGED',
      );
      await audit(client, ctx, 'event_draft.updated', 'event_draft', id, {
        version: updated.rows[0].version,
      });
      return { id, version: updated.rows[0].version };
    });
  });
  app.post('/api/eventos/rascunhos/:id/excluir', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const { expectedVersion } = z
      .object({ expectedVersion: z.number().int().positive() })
      .strict()
      .parse(req.body);
    return catalogWrite(db, req, async (client, ctx) => {
      const deleted = await client.query(
        'DELETE FROM event_drafts WHERE id=$1 AND version=$2 RETURNING id',
        [id, expectedVersion],
      );
      ensure(
        deleted.rows[0],
        409,
        'O rascunho mudou ou já foi excluído. Atualize a lista.',
        'DRAFT_CHANGED',
      );
      await audit(client, ctx, 'event_draft.deleted', 'event_draft', id);
      return { ok: true };
    });
  });
  app.post('/api/eventos/rascunhos/:id/publicar', { bodyLimit: 262144 }, async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const body = z
      .object({ expectedVersion: z.number().int().positive(), data: publicationData })
      .strict()
      .parse(req.body);
    return catalogWrite(db, req, async (client, ctx) => {
      const draft = (
        await client.query('SELECT version FROM event_drafts WHERE id=$1 FOR UPDATE', [id])
      ).rows[0];
      ensure(
        draft?.version === body.expectedVersion,
        409,
        'O rascunho mudou. Reabra a versão mais recente.',
        'DRAFT_CHANGED',
      );
      const result = await save(client, ctx, { ...body.data, status: 'open' }, id);
      await client.query('DELETE FROM event_drafts WHERE id=$1', [id]);
      return result;
    });
  });
  app.post('/api/eventos/rascunhos/:id/criar', { bodyLimit: 262144 }, async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const body = z
      .object({ expectedVersion: z.number().int().positive(), data: publicationData })
      .strict()
      .parse(req.body);
    return catalogWrite(db, req, async (client, ctx) => {
      const draft = (
        await client.query('SELECT version FROM event_drafts WHERE id=$1 FOR UPDATE', [id])
      ).rows[0];
      ensure(
        draft?.version === body.expectedVersion,
        409,
        'O rascunho mudou. Reabra a versão mais recente.',
        'DRAFT_CHANGED',
      );
      const result = await save(client, ctx, { ...body.data, status: 'draft' }, id);
      await client.query('DELETE FROM event_drafts WHERE id=$1', [id]);
      return result;
    });
  });
  app.post('/api/eventos', { bodyLimit: 262144 }, async (req) => {
    const data = eventData.extend({ status: z.literal('draft').default('draft') }).parse(req.body);
    return catalogWrite(db, req, (client, ctx) => save(client, ctx, data, randomUUID()));
  });
  app.post('/api/eventos/publicar', { bodyLimit: 262144 }, async (req) => {
    const data = publicationData.parse(req.body);
    return catalogWrite(db, req, (client, ctx) =>
      save(client, ctx, { ...data, status: 'open' }, randomUUID()),
    );
  });
  app.get('/api/eventos/:id/edicao', async (req) => {
    await staffContext(db, req);
    const id = z
        .string()
        .uuid()
        .parse((req.params as { id: string }).id),
      record = await recordFor(db, id);
    ensure(record, 404, 'Evento não encontrado.');
    return record;
  });
  app.post('/api/eventos/:id/editar', { bodyLimit: 262144 }, async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const body = z
      .object({
        expectedVersion: z.number().int().positive(),
        reason: z.string().trim().min(3).max(300),
        data: eventData,
      })
      .strict()
      .parse(req.body);
    return catalogWrite(
      db,
      req,
      async (client, ctx) => {
        const before = await recordFor(client, id);
        ensure(before, 404, 'Evento não encontrado.');
        ensure(
          before.version === body.expectedVersion,
          409,
          'O evento mudou. Recarregue os dados antes de editar.',
          'EVENT_CHANGED',
        );
        ensure(
          before.status !== 'draft' || body.data.status === 'draft',
          409,
          'Use Publicar evento para disponibilizar o evento.',
          'PUBLISH_REQUIRED',
        );
        return save(client, ctx, body.data, id, before, body.reason);
      },
      (client) => client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [id]),
    );
  });
  app.post('/api/eventos/:id/publicar', { bodyLimit: 262144 }, async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const body = z
      .object({ expectedVersion: z.number().int().positive(), data: publicationData })
      .strict()
      .parse(req.body);
    return catalogWrite(
      db,
      req,
      async (client, ctx) => {
        const before = await recordFor(client, id);
        ensure(before, 404, 'Evento não encontrado.');
        ensure(
          before.status === 'draft',
          409,
          'Este evento já foi publicado.',
          'ALREADY_PUBLISHED',
        );
        ensure(
          before.version === body.expectedVersion,
          409,
          'O evento mudou. Recarregue antes de publicar.',
          'EVENT_CHANGED',
        );
        return save(
          client,
          ctx,
          { ...body.data, status: 'open' },
          id,
          before,
          'Publicação do evento',
        );
      },
      (client) => client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [id]),
    );
  });
}
