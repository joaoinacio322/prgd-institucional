import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { requireModulePermission } from '../auth/permissions.js';
import { staffContext } from '../auth/administration.js';
import type { AccessContext } from '../auth/access.js';
import { ensure } from '../shared/errors.js';
import { audit } from '../shared/audit.js';
import { catalogWrite } from './catalog-write.js';
import { eventProfiles } from './event-audience.js';
import { dayScheduleSchema, eventSchedule } from './event-schedule.js';
import { eventEndSql } from './event-visibility.js';
import { eventLifecycle } from './event-lifecycle.js';
import { eventImage } from './event-image.js';
import { ensureProgramFits, programFor } from './event-program.js';
import { saveInitialShowcase, showcaseDraftSchema, withdrawEventShowcase } from './event-showcase.js';
const eventData = z
  .object({
    title: z.string().trim().min(1).max(180),
    description: z.string().trim().min(1).max(3000),
    startsAt: z.string().datetime(),
    additionalDays: z.array(z.iso.date()).max(30).optional(),
    daySchedule: dayScheduleSchema.optional(),
    venueId: z.uuid().nullable().optional(),
    refreshVenueAddress: z.boolean().optional(),
    eventFormat: z.enum(['presencial', 'online', 'hibrido']).optional(),
    ticketCheckInEnabled: z.boolean().optional(),
    rotatingAttendanceEnabled: z.boolean().optional(),
    coverImage: eventImage.nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
    registrationOpensAt: z.string().datetime(),
    registrationClosesAt: z.string().datetime(),
    location: z.string().trim().max(200).default(''),
    venueAddress: z.string().trim().max(1100).nullable().optional(),
    streamUrl: z.union([z.literal(''), z.url().max(500)]).nullable().optional(),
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
const initialShowcase = z.strictObject({ draft: showcaseDraftSchema, publish: z.boolean().default(false) }).optional();
const eventCreationLimit = 393216;
async function recordFor(db: Pool | PoolClient, id: string) {
  return (
    await db.query(
      `SELECT e.*, ${eventEndSql} AS effective_ends_at,
    (SELECT full_name FROM people WHERE id=e.responsible_id) AS responsible_name,
    ARRAY(SELECT o.code FROM event_organizations a JOIN organizations o ON o.id=a.organization_id WHERE a.event_id=e.id ORDER BY o.code) AS audience_organizations,
    ARRAY(SELECT s.name FROM event_sectors a JOIN sectors s ON s.id=a.sector_id WHERE a.event_id=e.id ORDER BY s.name) AS audience_sectors,
    ARRAY(SELECT organization_id FROM event_organizations WHERE event_id=e.id ORDER BY organization_id) AS organization_ids,
    COALESCE((SELECT json_agg(json_build_object('organizationId',q.organization_id,'organizationName',o.name,'capacity',q.capacity,
      'occupied',(SELECT count(*)::int FROM registrations r WHERE r.event_id=e.id AND r.organization_id=q.organization_id AND r.status='confirmed')) ORDER BY o.name)
      FROM event_organization_quotas q JOIN organizations o ON o.id=q.organization_id WHERE q.event_id=e.id),'[]'::json) AS organization_quotas,
    ARRAY(SELECT sector_id FROM event_sectors WHERE event_id=e.id ORDER BY sector_id) AS sector_ids,
    ARRAY(SELECT job_title FROM event_job_titles WHERE event_id=e.id ORDER BY job_title) AS job_titles,
    ARRAY(SELECT job_title FROM event_job_titles WHERE event_id=e.id ORDER BY job_title) AS audience_job_titles,
    ARRAY(SELECT profile FROM event_profiles WHERE event_id=e.id ORDER BY profile) AS eligible_profiles,
    (SELECT count(*)::int FROM registrations r WHERE r.event_id=e.id AND r.status='confirmed') AS occupied,
    (SELECT s.slug FROM event_showcases s WHERE s.event_id=e.id AND s.published IS NOT NULL AND e.status<>'draft') AS public_slug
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
    'Um evento publicado não pode voltar a não publicado.',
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
  ensure(
    !data.eligibleProfiles.includes('sector_manager') ||
      before?.eligible_profiles.includes('sector_manager'),
    400,
    'Escolha um perfil ativo para o público do evento.',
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
  const { days, endsAt, schedule, changed } = eventSchedule(data, before);
  if (before && (changed || Date.parse(data.startsAt) !== new Date(before.starts_at).getTime())) {
    const program = await programFor(client, id);
    ensureProgramFits(program.activities, {
      starts_at: data.startsAt,
      ends_at: endsAt,
      additional_days: days,
      day_schedule: schedule,
    });
  }

  const eventFormat = data.eventFormat ?? before?.event_format ?? null;
  const ticketCheckInEnabled = data.ticketCheckInEnabled ?? before?.ticket_check_in_enabled ?? false;
  const rotatingAttendanceEnabled = data.rotatingAttendanceEnabled ?? before?.rotating_attendance_enabled ?? true;
  const venueId = eventFormat === 'online' ? null :
    data.venueId === undefined ? (before?.venue_id ?? null) : data.venueId;
  let location = eventFormat === 'online' ? 'Evento online' : data.location;
  let venueAddress: string | null = eventFormat === 'online'
    ? null : data.venueAddress === undefined && !before?.venue_id
      ? before?.venue_address ?? null : data.venueAddress || null;
  if (venueId) {
    if (venueId === before?.venue_id && !data.refreshVenueAddress) {
      location = before.location;
      venueAddress = before.venue_address;
    } else {
      const venue = (await client.query(
        "SELECT name, space, address, address_number, address_reference, neighborhood, municipality, state, postal_code FROM event_venues WHERE id=$1 AND status='ativo' FOR SHARE",
        [venueId],
      )).rows[0];
      ensure(venue, 400, 'Escolha um local ativo do catálogo.');
      location = [venue.name, venue.space === venue.name ? '' : venue.space].filter(Boolean).join(' — ').slice(0, 200).trim();
      venueAddress = [
        [venue.address, venue.address_number].filter(Boolean).join(', '),
        venue.neighborhood, [venue.municipality, venue.state].filter(Boolean).join(' - '),
        venue.postal_code?.replace(/^(\d{5})(\d{3})$/, '$1-$2'), venue.address_reference,
      ].filter(Boolean).join(' · ') || null;
    }
  }
  ensure(venueId || location.length >= 3, 400, 'Selecione um local ou informe o local ou modalidade.');
  const coverImage = data.coverImage === undefined ? (before?.cover_image ?? null) : data.coverImage;
  const streamUrl =
    eventFormat === 'presencial'
      ? null
      : data.streamUrl === undefined
        ? (before?.stream_url ?? null)
        : data.streamUrl?.trim() || null;
  ensure(
    !endsAt || new Date(endsAt) > new Date(data.startsAt),
    400,
    'O término precisa ser posterior ao início do evento.',
  );
  if (before && changed) {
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
        location,
        data.capacity,
        data.status,
        data.audience,
        data.responsibleId,
        id,
        endsAt,
        data.organizationQuotaEnabled,
      ],
    );
    if (
      data.status !== 'open' || data.audience !== 'all' || data.organizationQuotaEnabled ||
      new Date(before.effective_ends_at) <= new Date()
    )
      await withdrawEventShowcase(client, ctx, id);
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
        location,
        data.capacity,
        data.status,
        data.audience,
        data.responsibleId,
        ctx.personId,
        data.organizationQuotaEnabled,
      ],
    );
  }
  await client.query(
    `UPDATE events SET ends_at=$2,additional_days=$3,venue_id=$4,venue_address=$5,cover_image=$6,
      day_schedule=$7,event_format=$8,ticket_check_in_enabled=$9,rotating_attendance_enabled=$10,stream_url=$11 WHERE id=$1`,
    [id, endsAt, days, venueId, venueAddress, coverImage, schedule && JSON.stringify(schedule),
      eventFormat, ticketCheckInEnabled, rotatingAttendanceEnabled, streamUrl],
  );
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
  const auditRecord = (record: Record<string, unknown>) => {
    const { cover_image, ...snapshot } = record;
    return { ...snapshot, has_cover: Boolean(cover_image) };
  };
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
      ...(before ? { reason: why, before: auditRecord(before), after: auditRecord(await recordFor(client, id)) } : {}),
      audience: data.audience,
      capacity: data.capacity,
      ticketCheckInEnabled,
      rotatingAttendanceEnabled,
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
  async function create(client: PoolClient, ctx: AccessContext, data: Data, showcase?: z.infer<typeof initialShowcase>) {
    await requireModulePermission(client, ctx, 'eventos', data.status === 'open' ? 'approve' : 'edit');
    ensure(!showcase || data.audience === 'all', 400, 'A página de divulgação está disponível para eventos públicos.');
    ensure(!showcase?.publish || data.status === 'open', 400, 'Publique o evento para divulgar a página.');
    const event = await save(client, ctx, data, randomUUID());
    const slug = showcase
      ? await saveInitialShowcase(client, ctx, event.id, showcase.draft, showcase.publish)
      : undefined;
    return slug ? { ...event, slug } : event;
  }
  app.post('/api/eventos', { bodyLimit: eventCreationLimit }, async (req) => {
    const { showcase, ...data } = eventData.extend({
      status: z.literal('draft').default('draft'), showcase: initialShowcase,
    }).parse(req.body);
    return catalogWrite(db, req, (client, ctx) => create(client, ctx, data, showcase));
  });
  app.post('/api/eventos/publicar', { bodyLimit: eventCreationLimit }, async (req) => {
    const { showcase, ...data } = publicationData.extend({ showcase: initialShowcase }).parse(req.body);
    return catalogWrite(db, req, (client, ctx) => create(client, ctx, { ...data, status: 'open' }, showcase));
  });
  app.get('/api/eventos/:id/edicao', async (req) => {
    const ctx = await staffContext(db, req);
    await requireModulePermission(db, ctx, 'eventos', 'edit');
    const id = z
        .string()
        .uuid()
        .parse((req.params as { id: string }).id),
      record = await recordFor(db, id);
    ensure(record, 404, 'Evento não encontrado.');
    return { ...record, lifecycle: eventLifecycle({ ...record, ends_at: record.effective_ends_at }) };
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
        await requireModulePermission(client, ctx, 'eventos', 'edit');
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
        await requireModulePermission(client, ctx, 'eventos', 'approve');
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
