import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { staffContext } from '../auth/administration.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { catalogWrite } from './catalog-write.js';
import { eventImage } from './event-image.js';
import { eventUpcomingSql } from './event-visibility.js';

const settings = z
  .object({
    visible: z.boolean(),
    description: z.string().trim().max(3000),
    location: z.string().trim().max(600),
    organizer: z.string().trim().max(180),
    contact: z.email().max(254).nullable(),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    coverImage: eventImage.nullable(),
    logoImage: eventImage.nullable(),
    useCardCover: z.boolean(),
  })
  .strict();
const input = settings.extend({ revision: z.number().int().nonnegative() });
const idParams = z.object({ id: z.uuid() });
const slugParams = z.object({
  slug: z
    .string()
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});

const allowed =
  "(e.audience='all' AND NOT e.organization_quota_enabled AND e.status IN ('open','closed') AND " +
  eventUpcomingSql +
  ')';
const eventFields = `e.id,e.title,e.starts_at,e.additional_days,e.day_schedule,e.cover_image,
  e.status, ${allowed} AS eligible,
  (SELECT count(*)::int FROM registrations r WHERE r.event_id=e.id AND r.status='confirmed') AS confirmed,
  e.capacity, CASE
    WHEN e.status<>'open' OR e.registration_closes_at<=now() OR e.starts_at<=now() THEN 'closed'
    WHEN e.registration_opens_at>now() THEN 'upcoming'
    WHEN e.capacity IS NOT NULL AND (SELECT count(*) FROM registrations r
      WHERE r.event_id=e.id AND r.status='confirmed')>=e.capacity THEN 'full'
    ELSE 'open' END AS registration_state`;

function slugFor(title: string, id: string) {
  const name = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 54)
    .replace(/^-|-$/g, '');
  return (name || 'evento') + '-' + id;
}
async function readEvent(db: Pool | PoolClient, id: string) {
  const result = await db.query(
    `SELECT ${eventFields},e.description,e.location,e.venue_address,e.audience
    FROM events e WHERE e.id=$1`,
    [id],
  );
  const event = result.rows[0];
  ensure(event, 404, 'Evento não encontrado.');
  return event;
}

export async function eventPublicPageRoutes(app: FastifyInstance, db: Pool) {
  app.get('/api/divulgacao/eventos/:slug', async (req) => {
    const parsed = slugParams.safeParse(req.params);
    const result = parsed.success
      ? await db.query(
          `SELECT ${eventFields},p.description,p.location,p.organizer,
      p.contact,p.accent,p.logo_image,p.cover_image AS custom_cover,p.use_card_cover
      FROM event_public_pages p JOIN events e ON e.id=p.event_id
      WHERE p.slug=$1 AND p.visible AND ${allowed}`,
          [parsed.data.slug],
        )
      : null;
    const e = result?.rows[0];
    ensure(e, 404, 'Página do evento indisponível.');
    return {
      id: e.id,
      title: e.title,
      starts_at: e.starts_at,
      additional_days: e.additional_days,
      day_schedule: e.day_schedule,
      description: e.description,
      location: e.location,
      organizer: e.organizer,
      contact: e.contact,
      accent: e.accent,
      logoImage: e.logo_image,
      coverImage: e.custom_cover ?? (e.use_card_cover ? e.cover_image : null),
      registrationState: e.registration_state,
    };
  });

  app.get('/api/eventos/:id/pagina', async (req) => {
    await staffContext(db, req);
    const { id } = idParams.parse(req.params);
    const event = await readEvent(db, id);
    const page =
      (
        await db.query(
          `SELECT slug, revision,visible,description,location,organizer,contact,accent,
      logo_image AS "logoImage",cover_image AS "coverImage",use_card_cover AS "useCardCover"
      FROM event_public_pages WHERE event_id=$1`,
          [id],
        )
      ).rows[0] ?? null;
    return { event, page };
  });

  app.post('/api/eventos/:id/pagina', { bodyLimit: 262144 }, async (req) => {
    const { id } = idParams.parse(req.params);
    const data = input.parse(req.body);
    return catalogWrite(
      db,
      req,
      async (client, ctx) => {
        const event = await readEvent(client, id);
        const before = (
          await client.query(
            'SELECT visible,revision,slug FROM event_public_pages WHERE event_id=$1',
            [id],
          )
        ).rows[0];
        ensure(
          (before?.revision ?? 0) === data.revision,
          409,
          'A página mudou. Reabra o gerenciamento para editar.',
        );
        ensure(
          !data.visible || event.eligible,
          409,
          'Publique um evento público vigente para disponibilizar a página.',
        );
        const slug = before?.slug ?? slugFor(event.title, id);
        const revision = data.revision + 1;
        await client.query(
          `INSERT INTO event_public_pages(event_id,slug,visible,description,location,organizer,
        contact,accent,cover_image,logo_image,use_card_cover,revision)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        ON CONFLICT(event_id) DO UPDATE SET visible=excluded.visible,description=excluded.description,
        location=excluded.location,organizer=excluded.organizer,contact=excluded.contact,accent=excluded.accent,
        cover_image=excluded.cover_image,logo_image=excluded.logo_image,use_card_cover=excluded.use_card_cover,
        revision=excluded.revision`,
          [
            id,
            slug,
            data.visible,
            data.description,
            data.location,
            data.organizer,
            data.contact,
            data.accent,
            data.coverImage,
            data.logoImage,
            data.useCardCover,
            revision,
          ],
        );
        await audit(client, ctx, 'event.public_page.saved', 'event', id, {
          slug,
          previousVisibility: before?.visible ?? false,
          visible: data.visible,
          revision,
        });
        return { slug, revision };
      },
      (client) => client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [id]),
    );
  });
}
