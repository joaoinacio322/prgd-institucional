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

const draftSchema = z
  .object({
    description: z.string().trim().max(3000),
    location: z.string().trim().max(300),
    contact: z.union([z.literal(''), z.email().max(254)]),
    accent: z.string().regex(/^#[0-9a-f]{6}$/i),
    cover: eventImage.nullable(),
    logo: eventImage.nullable(),
    useCardCover: z.boolean(),
  })
  .strict()
  .refine((value) => !(value.useCardCover && value.cover));
type Draft = z.infer<typeof draftSchema>;
const emptyDraft: Draft = {
  description: '',
  location: '',
  contact: '',
  accent: '#2563eb',
  cover: null,
  logo: null,
  useCardCover: false,
};
type Published = Omit<Draft, 'useCardCover'>;
type PageRow = {
  id: string;
  title: string;
  cover_image: string | null;
  can_publish: boolean;
  slug: string | null;
  draft: Draft | null;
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
    `SELECT e.id,e.title,e.cover_image,(${publiclyEligible}) AS can_publish,s.slug,s.draft,s.published,s.revision
     FROM events e LEFT JOIN event_showcases s ON s.event_id=e.id WHERE e.id=$1`,
    [id],
  );
  ensure(row, 404, 'Evento não encontrado.');
  return row;
}

function editorResponse(row: PageRow) {
  return {
    slug: row.slug ?? suggestSlug(row.title, row.id),
    draft: row.draft ?? emptyDraft,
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
    draft: draftSchema,
  }),
  z.strictObject({ action: z.literal('withdraw'), expectedRevision: revision }),
]);

export async function eventShowcaseRoutes(app: FastifyInstance, db: Pool) {
  app.get<{ Params: { id: string } }>('/api/eventos/:id/divulgacao', async (req) => {
    await staffContext(db, req);
    return editorResponse(await pageFor(db, z.uuid().parse(req.params.id)));
  });
  app.post<{ Params: { id: string } }>(
    '/api/eventos/:id/divulgacao',
    { bodyLimit: 262144 },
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
            const publishing = edit.action === 'publish';
            ensure(
              !publishing || row.can_publish,
              409,
              'A divulgação exige um evento público, publicado e em andamento ou futuro.',
              'SHOWCASE_NOT_AVAILABLE',
            );
            const { useCardCover, ...fields } = edit.draft;
            ensure(
              !publishing || !useCardCover || row.cover_image,
              409,
              'Adicione uma imagem ao cartão do evento ou escolha outra capa.',
              'SHOWCASE_NO_CARD',
            );
            const published = publishing
              ? { ...fields, cover: useCardCover ? row.cover_image : fields.cover }
              : row.published;
            const slug = row.slug ?? suggestSlug(row.title, id);
            await client.query(
              `INSERT INTO event_showcases(event_id,slug,draft,published) VALUES($1,$2,$3,$4)
           ON CONFLICT (event_id) DO UPDATE
           SET draft=EXCLUDED.draft,published=EXCLUDED.published,revision=event_showcases.revision+1`,
              [id, slug, JSON.stringify(edit.draft), published ? JSON.stringify(published) : null],
            );
            await audit(
              client,
              ctx,
              publishing ? 'event.showcase.published' : 'event.showcase.saved',
              'event',
              id,
              { slug },
            );
          }
          return editorResponse(await pageFor(client, id));
        },
        (client) => client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [id]),
      );
    },
  );

  app.get<{ Params: { slug: string } }>('/api/divulgacao/eventos/:slug', async (req) => {
    const slug = req.params.slug;
    const unavailable = 'Página do evento indisponível.';
    ensure(/^[a-z0-9][a-z0-9-]{0,71}$/.test(slug), 404, unavailable);
    const {
      rows: [row],
    } = await db.query(
      `SELECT e.id,e.title,e.starts_at,e.additional_days,e.day_schedule,e.event_format,s.published,
        CASE WHEN e.registration_opens_at>now() THEN 'upcoming'
          WHEN e.registration_closes_at<=now() THEN 'closed'
          WHEN e.capacity IS NOT NULL AND e.capacity <= (
            SELECT count(*) FROM registrations r WHERE r.event_id=e.id AND r.status='confirmed'
          ) THEN 'full' ELSE 'open' END AS registration_state,
        e.registration_opens_at
       FROM event_showcases s JOIN events e ON e.id=s.event_id
       WHERE s.slug=$1 AND s.published IS NOT NULL AND ${publiclyEligible}`,
      [slug],
    );
    ensure(row, 404, unavailable);
    const { description, location, contact, accent, cover, logo } = row.published as Published;
    return {
      id: row.id,
      title: row.title,
      starts_at: row.starts_at,
      additional_days: row.additional_days,
      day_schedule: row.day_schedule,
      event_format: row.event_format,
      registration_state: row.registration_state,
      registration_opens_at: row.registration_opens_at,
      description,
      location,
      contact,
      accent,
      cover,
      logo,
    };
  });
}
