import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { staffContext } from '../auth/administration.js';
import type { AccessContext } from '../auth/access.js';
import { ensure } from '../shared/errors.js';
import { audit } from '../shared/audit.js';
import { catalogWrite } from './catalog-write.js';
import { eventImage } from './event-image.js';
import { eventUpcomingSql } from './event-visibility.js';
import { eventPinSchema, resolveEventMap } from './event-map-geocoding.js';
import type { Activity } from './event-program.js';

const editorMapSchema = z.strictObject({
  location: z.string().trim().min(1).max(200),
  address: z.string().trim().min(1).max(800),
});

const showcaseContactSchema = z
  .object({
    name: z.string().trim().max(150).default(''),
    phone: z.string().trim().max(40).default(''),
    email: z.union([z.literal(''), z.email().max(254)]).default(''),
  })
  .strict();

export const showcaseDraftSchema = z
  .object({
    description: z.string().trim().max(3000),
    location: z.string().trim().max(300).optional(),
    organizer: z.string().trim().max(180).default(''),
    map: eventPinSchema.nullable().default(null),
    contact: z.union([z.literal(''), z.email().max(254)]),
    accent: z.string().regex(/^#[0-9a-f]{6}$/i),
    backgroundColor: z.union([z.literal(''), z.string().regex(/^#[0-9a-f]{6}$/i)]).default(''),
    backgroundImage: eventImage.nullable().default(null),
    cover: eventImage.nullable(),
    logo: eventImage.nullable(),
    useCardCover: z.boolean(),
    contactWhatsapp: z.string().trim().max(40).optional(),
    contacts: z.array(showcaseContactSchema).max(20).optional(),
    streamUrl: z.union([z.literal(''), z.url().max(500)]).optional(),
  })
  .strict()
  .refine((value) => !(value.useCardCover && value.cover));
type Draft = z.infer<typeof showcaseDraftSchema>;
type StoredDraft = Draft & { mapLocation?: string };
const emptyDraft: Draft = {
  description: '',
  organizer: '',
  map: null,
  contact: '',
  accent: '#2563eb',
  backgroundColor: '',
  backgroundImage: null,
  cover: null,
  logo: null,
  useCardCover: false,
};
type Published = Omit<Draft, 'useCardCover'> & { location: string; address?: string | null };
type PageRow = {
  id: string;
  title: string;
  cover_image: string | null;
  location: string;
  venue_address: string | null;
  event_format: string | null;
  version: number;
  can_publish: boolean;
  slug: string | null;
  draft: StoredDraft | null;
  published: Published | null;
  revision: number | null;
};
const publiclyEligible = `e.status='open' AND e.audience='all' AND NOT e.organization_quota_enabled AND ${eventUpcomingSql}`;

function suggestSlug(title: string, id: string) {
  const words = title
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 45)
    .replace(/-$/, '');
  const suffix = BigInt('0x' + id.replaceAll('-', '')).toString(36);
  return (words || 'evento') + '-' + suffix;
}

async function pageFor(db: Pool | PoolClient, id: string) {
  const {
    rows: [row],
  } = await db.query<PageRow>(
    `SELECT e.id,e.title,e.cover_image,e.location,e.venue_address,e.event_format,e.version,(${publiclyEligible}) AS can_publish,s.slug,s.draft,s.published,s.revision
     FROM events e LEFT JOIN event_showcases s ON s.event_id=e.id WHERE e.id=$1`,
    [id],
  );
  ensure(row, 404, 'Evento não encontrado.');
  return row;
}

function mapLocation(row: PageRow) {
  return JSON.stringify([row.event_format, row.location, row.venue_address]);
}

function editorResponse(row: PageRow) {
  const {
    mapLocation: storedLocation,
    location: _legacy,
    ...draft
  } = row.draft ?? (emptyDraft as StoredDraft);
  const map =
    storedLocation === mapLocation(row) && row.event_format !== 'online' ? draft.map : null;
  return {
    slug: row.slug ?? suggestSlug(row.title, row.id),
    draft: { ...emptyDraft, ...draft, map },
    eventVersion: row.version,
    revision: row.revision ?? 0,
    published: row.can_publish && row.published !== null,
    canPublish: row.can_publish,
  };
}

export async function withdrawEventShowcase(client: PoolClient, ctx: AccessContext, id: string) {
  const {
    rows: [row],
  } = await client.query<{ slug: string }>(
    `UPDATE event_showcases SET published=NULL,revision=revision+1
     WHERE event_id=$1 AND published IS NOT NULL RETURNING slug`,
    [id],
  );
  if (row) await audit(client, ctx, 'event.showcase.withdrawn', 'event', id, { slug: row.slug });
}

const revision = z.number().int().nonnegative();
const editSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.enum(['save', 'publish']),
    expectedRevision: revision,
    expectedEventVersion: revision.optional(),
    draft: showcaseDraftSchema,
  }),
  z.strictObject({ action: z.literal('withdraw'), expectedRevision: revision }),
]);

async function storePage(
  client: PoolClient,
  ctx: AccessContext,
  row: PageRow,
  draft: Draft,
  publishing: boolean,
) {
  ensure(
    !publishing || row.can_publish,
    409,
    'A divulgação exige um evento público, publicado e em andamento ou futuro.',
    'SHOWCASE_NOT_AVAILABLE',
  );
  const { useCardCover, location: _legacy, ...fields } = draft;
  ensure(
    !publishing || !useCardCover || row.cover_image,
    409,
    'Adicione uma imagem ao cartão do evento ou escolha outra capa.',
    'SHOWCASE_NO_CARD',
  );
  const map = row.event_format === 'online' ? null : fields.map;
  const stored: StoredDraft = {
    ...fields,
    map,
    useCardCover,
    ...(map ? { mapLocation: mapLocation(row) } : {}),
  };
  const published = publishing
    ? {
        ...fields,
        map,
        location: row.location,
        address: row.venue_address,
        cover: useCardCover ? row.cover_image : fields.cover,
      }
    : row.published;
  const slug = row.slug ?? suggestSlug(row.title, row.id);
  await client.query(
    `INSERT INTO event_showcases(event_id,slug,draft,published) VALUES($1,$2,$3,$4)
     ON CONFLICT (event_id) DO UPDATE
     SET draft=EXCLUDED.draft,published=EXCLUDED.published,revision=event_showcases.revision+1`,
    [row.id, slug, JSON.stringify(stored), published ? JSON.stringify(published) : null],
  );
  await audit(
    client,
    ctx,
    publishing ? 'event.showcase.published' : 'event.showcase.saved',
    'event',
    row.id,
    { slug },
  );
  return slug;
}

export async function saveInitialShowcase(
  client: PoolClient,
  ctx: AccessContext,
  id: string,
  draft: Draft,
  publishing: boolean,
) {
  return storePage(client, ctx, await pageFor(client, id), draft, publishing);
}

export async function eventShowcaseRoutes(app: FastifyInstance, db: Pool, geocoder: string) {
  app.post('/api/eventos/mapa/posicao', async (req) => {
    await staffContext(db, req);
    const { location, address } = editorMapSchema.parse(req.body);
    return resolveEventMap(db, geocoder, location, address, 'editor');
  });

  app.get<{ Params: { id: string } }>('/api/eventos/:id/divulgacao', async (req) => {
    await staffContext(db, req);
    return editorResponse(await pageFor(db, z.uuid().parse(req.params.id)));
  });
  app.post<{ Params: { id: string } }>(
    '/api/eventos/:id/divulgacao',
    { bodyLimit: 393216 },
    async (req) => {
      const id = z.uuid().parse(req.params.id);
      const edit = editSchema.parse(req.body);
      return catalogWrite(
        db,
        req,
        async (client, ctx) => {
          const row = await pageFor(client, id);
          ensure(
            (row.revision ?? 0) === edit.expectedRevision,
            409,
            'A página mudou. Recarregue os dados antes de prosseguir.',
            'SHOWCASE_CHANGED',
          );
          if (edit.action === 'withdraw') {
            await withdrawEventShowcase(client, ctx, id);
          } else {
            ensure(
              edit.expectedEventVersion === undefined || edit.expectedEventVersion === row.version,
              409,
              'O evento mudou. Recarregue a página antes de salvar.',
              'SHOWCASE_CHANGED',
            );
            await storePage(client, ctx, row, edit.draft, edit.action === 'publish');
          }
          return editorResponse(await pageFor(client, id));
        },
        (client) => client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [id]),
      );
    },
  );

  app.get<{ Params: { slug: string } }>('/api/divulgacao/eventos/:slug/mapa', async (req) => {
    const slug = req.params.slug;
    const unavailable = 'Página do evento indisponível.';
    ensure(/^[a-z0-9][a-z0-9-]{0,71}$/.test(slug), 404, unavailable);
    const {
      rows: [row],
    } = await db.query<{
      event_format: string | null;
      published: Published;
    }>(
      `SELECT e.event_format,s.published FROM event_showcases s JOIN events e ON e.id=s.event_id
       WHERE s.slug=$1 AND s.published IS NOT NULL AND ${publiclyEligible}`,
      [slug],
    );
    ensure(row, 404, unavailable);
    if (row.event_format === 'online') return { status: 'not_found' };
    const { map, location, address } = row.published;
    return map
      ? { status: 'ready', pin: map }
      : resolveEventMap(db, geocoder, location, address ?? null, 'published');
  });

  app.get<{ Params: { slug: string } }>('/api/divulgacao/eventos/:slug', async (req) => {
    const slug = req.params.slug;
    const unavailable = 'Página do evento indisponível.';
    ensure(/^[a-z0-9][a-z0-9-]{0,71}$/.test(slug), 404, unavailable);
    const {
      rows: [row],
    } = await db.query(
      `SELECT e.id,e.title,e.starts_at,e.additional_days,e.day_schedule,e.event_format,s.published,p.activities,
        CASE WHEN e.registration_opens_at>now() THEN 'upcoming'
          WHEN e.registration_closes_at<=now() THEN 'closed'
          WHEN e.capacity IS NOT NULL AND e.capacity <= (
            SELECT count(*) FROM registrations r WHERE r.event_id=e.id AND r.status='confirmed'
          ) THEN 'full' ELSE 'open' END AS registration_state,
        e.registration_opens_at
       FROM event_showcases s JOIN events e ON e.id=s.event_id
       LEFT JOIN event_programs p ON p.event_id=e.id
       WHERE s.slug=$1 AND s.published IS NOT NULL AND ${publiclyEligible}`,
      [slug],
    );
    ensure(row, 404, unavailable);
    const {
      description,
      location,
      address = null,
      contact,
      accent,
      backgroundColor = '',
      backgroundImage = null,
      cover,
      logo,
      organizer = '',
      map = null,
      contactWhatsapp,
      contacts,
      streamUrl,
    } = row.published as Published;
    return {
      id: row.id,
      title: row.title,
      starts_at: row.starts_at,
      additional_days: row.additional_days,
      day_schedule: row.day_schedule,
      event_format: row.event_format,
      registration_state: row.registration_state,
      registration_opens_at: row.registration_opens_at,
      program: ((row.activities ?? []) as Activity[]).flatMap(
        ({ id, title, startsAt, endsAt, speakers, room, visible }) =>
          visible ? [{ id, title, startsAt, endsAt, speakers, room }] : [],
      ),
      description,
      location,
      address,
      organizer,
      map,
      contact,
      ...(contactWhatsapp ? { contactWhatsapp } : {}),
      ...(contacts && contacts.length > 0 ? { contacts } : {}),
      ...(streamUrl ? { streamUrl } : {}),
      accent,
      backgroundColor,
      backgroundImage,
      cover,
      logo,
    };
  });

  app.get('/api/divulgacao/orgaos', async () => {
    const rows = (
      await db.query(
        'SELECT id,code,name FROM organizations WHERE active ORDER BY name,id LIMIT 200',
      )
    ).rows;
    return { items: rows };
  });

  app.get('/api/divulgacao/setores', async (req) => {
    const { organizationId } = z.object({ organizationId: z.string().uuid() }).parse(req.query);
    const rows = (
      await db.query(
        `SELECT s.id,s.name,s.organization_id
         FROM sectors s
         JOIN organizations o ON o.id=s.organization_id
         WHERE s.organization_id=$1 AND s.active AND o.active
         ORDER BY s.name,s.id
         LIMIT 200`,
        [organizationId],
      )
    ).rows;
    return { items: rows };
  });
}
