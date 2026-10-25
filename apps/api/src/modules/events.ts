import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { isGrgd, assertScope } from '../auth/access.js';
import { ensure } from '../shared/errors.js';
import { audit } from '../shared/audit.js';
import { current, mutate, pagination, page } from './catalogs.js';
import { managerAudience, participantAudience } from './event-audience.js';
const eventBody = z
  .object({
    title: z.string().trim().min(5).max(180),
    description: z.string().trim().min(10).max(3000),
    startsAt: z.string().datetime(),
    registrationOpensAt: z.string().datetime(),
    registrationClosesAt: z.string().datetime(),
    location: z.string().trim().min(3).max(200),
    capacity: z.number().int().min(1).max(10000),
    audience: z.enum(['all', 'restricted']),
    organizationIds: z.array(z.string().uuid()).max(100).default([]),
    sectorIds: z.array(z.string().uuid()).max(500).default([]),
    jobTitles: z.array(z.string().trim().min(2).max(120)).max(50).default([]),
    responsibleId: z.string().uuid(),
    status: z.enum(['open', 'draft']).default('open'),
  })
  .strict();
async function eligible(client: PoolClient, eventId: string, participantId: string) {
  return Boolean(
    (
      await client.query(
        `SELECT e.id FROM events e JOIN participants t ON t.id=$2 WHERE e.id=$1 AND ${participantAudience}`,
        [eventId, participantId],
      )
    ).rows[0],
  );
}
const registrationBody = z
  .object({ participantId: z.string().uuid(), requestKey: z.string().uuid() })
  .strict();
export function csvCell(value: unknown) {
  const raw = String(value ?? '');
  const safe = /^[\s]*[=+\-@]/.test(raw) || /^[\t\r]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export async function eventRoutes(app: FastifyInstance, db: Pool) {
  app.get('/api/eventos', async (req) => {
    const ctx = await current(db, req),
      p = pagination.parse(req.query);
    const rows = (
      await db.query(
        `SELECT e.*,p.full_name AS responsible_name,ARRAY(SELECT o.code FROM event_organizations a JOIN organizations o ON o.id=a.organization_id WHERE a.event_id=e.id ORDER BY o.code) AS audience_organizations,ARRAY(SELECT s.name FROM event_sectors a JOIN sectors s ON s.id=a.sector_id WHERE a.event_id=e.id ORDER BY s.name) AS audience_sectors,ARRAY(SELECT j.job_title FROM event_job_titles j WHERE j.event_id=e.id ORDER BY j.job_title) AS audience_job_titles,(SELECT count(*)::integer FROM registrations r WHERE r.event_id=e.id AND r.status='confirmed') AS occupied
 FROM events e JOIN people p ON p.id=e.responsible_id WHERE($1::boolean OR ${managerAudience('$2', '$6')})AND e.title ILIKE $3 ORDER BY e.starts_at DESC LIMIT $4 OFFSET $5`,
        [isGrgd(ctx), ctx.organizationId, '%' + p.q + '%', p.limit + 1, p.offset, ctx.sectorId],
      )
    ).rows;
    return page(rows, p.limit, p.offset);
  });
  app.post('/api/eventos', async (req) => {
    const body = eventBody.parse(req.body);
    return mutate(db, req, async (client, ctx) => {
      ensure(isGrgd(ctx), 403, 'Somente a GRGD pode criar eventos.');
      ensure(
        new Date(body.registrationOpensAt) < new Date(body.registrationClosesAt) &&
          new Date(body.registrationClosesAt) <= new Date(body.startsAt) &&
          new Date(body.startsAt) > new Date(),
        400,
        'Confira as datas de abertura, encerramento e início do evento.',
      );
      ensure(
        body.audience === 'all' || body.organizationIds.length > 0,
        400,
        'Selecione os órgãos do público restrito.',
      );
      ensure(
        (
          await client.query(
            `SELECT p.id FROM people p JOIN memberships m ON m.person_id=p.id JOIN organizations o ON o.id=m.organization_id WHERE p.id=$1 AND p.active AND o.active AND m.role IN('admin','grgd')AND m.status='active'AND m.approved_by IS NOT NULL AND m.valid_from<=now()AND(m.valid_until IS NULL OR m.valid_until>now())`,
            [body.responsibleId],
          )
        ).rows[0],
        400,
        'O responsável precisa de um vínculo GRGD ativo.',
      );
      ensure(
        body.audience === 'restricted' ||
          (!body.organizationIds.length && !body.sectorIds.length && !body.jobTitles.length),
        400,
        'Eventos públicos não recebem filtros de público.',
      );
      const organizations = [...new Set(body.organizationIds)];
      const sectors = [...new Set(body.sectorIds)];
      const jobs = [
        ...new Map(
          body.jobTitles.map((title) => [title.toLocaleLowerCase('pt-BR'), title]),
        ).values(),
      ];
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
      if (body.audience === 'restricted')
        ensure(
          (
            await client.query('SELECT id FROM organizations WHERE id=ANY($1::uuid[])AND active', [
              organizations,
            ])
          ).rows.length === organizations.length,
          400,
          'Há órgãos inválidos na seleção.',
        );
      const id = randomUUID();
      await client.query(
        'INSERT INTO events(id,title,description,starts_at,registration_opens_at,registration_closes_at,location,capacity,status,audience,responsible_id,created_by)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
        [
          id,
          body.title,
          body.description,
          body.startsAt,
          body.registrationOpensAt,
          body.registrationClosesAt,
          body.location,
          body.capacity,
          body.status,
          body.audience,
          body.responsibleId,
          ctx.personId,
        ],
      );
      if (body.audience === 'restricted')
        for (const org of organizations)
          await client.query(
            'INSERT INTO event_organizations(event_id,organization_id)VALUES($1,$2)',
            [id, org],
          );
      for (const sector of sectors)
        await client.query(
          'INSERT INTO event_sectors(event_id,organization_id,sector_id)SELECT $1,organization_id,id FROM sectors WHERE id=$2',
          [id, sector],
        );
      for (const title of jobs)
        await client.query('INSERT INTO event_job_titles(event_id,job_title)VALUES($1,$2)', [
          id,
          title,
        ]);
      await audit(client, ctx, 'event.created', 'event', id, {
        audience: body.audience,
        capacity: body.capacity,
        organizationIds: organizations,
        sectorIds: sectors,
        jobTitles: jobs,
        responsibleId: body.responsibleId,
      });
      return { id };
    });
  });
  app.post('/api/eventos/:id/inscricoes', async (req) => {
    const eventId = z
        .string()
        .uuid()
        .parse((req.params as { id: string }).id),
      body = registrationBody.parse(req.body);
    return mutate(db, req, async (client, ctx) => {
      // Todas as operações de vaga bloqueiam primeiro o evento. Isso serializa a disputa pela última vaga.
      const event = (await client.query('SELECT * FROM events WHERE id=$1 FOR UPDATE', [eventId]))
        .rows[0];
      ensure(event, 404, 'Evento não encontrado.');
      ensure(isGrgd(ctx) || event.status !== 'draft', 403, 'Evento fora do público autorizado.');
      const participant = (
        await client.query(
          `SELECT t.* FROM participants t JOIN people p ON p.id=t.person_id JOIN sectors s ON s.id=t.sector_id JOIN organizations o ON o.id=t.organization_id WHERE t.id=$1 AND t.active AND p.active AND s.active AND o.active FOR SHARE OF t,p,s,o`,
          [body.participantId],
        )
      ).rows[0];
      ensure(participant, 404, 'Colaborador não encontrado ou inativo.');
      assertScope(ctx, participant.organization_id, participant.sector_id);
      ensure(
        await eligible(client, eventId, body.participantId),
        403,
        'O colaborador não pertence ao público deste evento.',
      );
      const replay = (
        await client.query(
          'SELECT id,event_id,participant_id,status FROM registrations WHERE created_by=$1 AND request_key=$2',
          [ctx.personId, body.requestKey],
        )
      ).rows[0];
      if (replay) {
        ensure(
          replay.event_id === eventId && replay.participant_id === body.participantId,
          409,
          'Esta chave de requisição já foi usada para outra inscrição.',
        );
        return { id: replay.id, status: replay.status, replayed: true };
      }
      const now = new Date();
      ensure(
        event.status === 'open' &&
          event.registration_opens_at <= now &&
          event.registration_closes_at > now &&
          event.starts_at > now,
        409,
        'O período de inscrições não está aberto.',
        'REGISTRATIONS_CLOSED',
      );
      const existing = (
        await client.query(
          "SELECT r.id FROM registrations r JOIN participants t ON t.id=r.participant_id WHERE r.event_id=$1 AND t.person_id=$2 AND r.status='confirmed'",
          [eventId, participant.person_id],
        )
      ).rows[0];
      ensure(
        !existing,
        409,
        'Este colaborador já tem inscrição confirmada.',
        'DUPLICATE_REGISTRATION',
      );
      const count = Number(
        (
          await client.query(
            "SELECT count(*) FROM registrations WHERE event_id=$1 AND status='confirmed'",
            [eventId],
          )
        ).rows[0].count,
      );
      ensure(count < event.capacity, 409, 'Todas as vagas foram preenchidas.', 'EVENT_FULL');
      const id = randomUUID();
      await client.query(
        'INSERT INTO registrations(id,event_id,participant_id,organization_id,sector_id,created_by,membership_id,request_key)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          id,
          eventId,
          body.participantId,
          participant.organization_id,
          participant.sector_id,
          ctx.personId,
          ctx.membershipId,
          body.requestKey,
        ],
      );
      await audit(client, ctx, 'registration.confirmed', 'registration', id, {
        eventId,
        participantId: body.participantId,
        organizationId: participant.organization_id,
      });
      return { id, status: 'confirmed', replayed: false };
    });
  });
  app.get('/api/inscricoes', async (req) => {
    const ctx = await current(db, req),
      p = pagination
        .extend({
          eventId: z.string().uuid().optional(),
          status: z.enum(['confirmed', 'cancelled']).optional(),
        })
        .parse(req.query);
    const rows = (
      await db.query(
        `SELECT r.id,r.event_id,r.participant_id,r.organization_id,r.sector_id,r.status,r.created_at,r.cancelled_at,p.full_name AS participant_name,t.work_email,o.name AS organization_name,s.name AS sector_name,e.title AS event_title,actor.full_name AS operator_name
 FROM registrations r JOIN participants t ON t.id=r.participant_id JOIN people p ON p.id=t.person_id JOIN organizations o ON o.id=r.organization_id JOIN sectors s ON s.id=r.sector_id JOIN events e ON e.id=r.event_id JOIN people actor ON actor.id=r.created_by
 WHERE($1::boolean OR(r.organization_id=$2 AND($3::uuid IS NULL OR r.sector_id=$3)))AND($4::uuid IS NULL OR r.event_id=$4)AND($5::text IS NULL OR r.status=$5)AND(p.full_name ILIKE $6 OR e.title ILIKE $6)ORDER BY r.created_at DESC,r.id DESC LIMIT $7 OFFSET $8`,
        [
          isGrgd(ctx),
          ctx.organizationId,
          ctx.sectorId,
          p.eventId ?? null,
          p.status ?? null,
          '%' + p.q + '%',
          p.limit + 1,
          p.offset,
        ],
      )
    ).rows;
    return page(rows, p.limit, p.offset);
  });
  app.post('/api/inscricoes/:id/cancelar', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    return mutate(db, req, async (client, ctx) => {
      const ref = (await client.query('SELECT event_id FROM registrations WHERE id=$1', [id]))
        .rows[0];
      ensure(ref, 404, 'Inscrição não encontrada.');
      await client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [ref.event_id]);
      const registration = (
        await client.query('SELECT * FROM registrations WHERE id=$1 FOR UPDATE', [id])
      ).rows[0];
      assertScope(ctx, registration.organization_id, registration.sector_id);
      if (registration.status === 'cancelled') return { ok: true, replayed: true };
      await client.query(
        "UPDATE registrations SET status='cancelled',cancelled_at=now(),cancelled_by=$1 WHERE id=$2",
        [ctx.personId, id],
      );
      await audit(client, ctx, 'registration.cancelled', 'registration', id, {
        eventId: registration.event_id,
      });
      return { ok: true };
    });
  });
  app.post('/api/inscricoes/exportar', async (req, reply) => {
    const body = z
      .object({
        eventId: z.string().uuid().optional(),
        status: z.enum(['confirmed', 'cancelled']).optional(),
      })
      .strict()
      .parse(req.body);
    const csv = await mutate(db, req, async (client, ctx) => {
      const rows = (
        await client.query(
          `SELECT e.title,p.full_name,t.work_email,o.name AS organization_name,s.name AS sector_name,r.status,actor.full_name AS operator_name,r.created_at
 FROM registrations r JOIN participants t ON t.id=r.participant_id JOIN people p ON p.id=t.person_id JOIN organizations o ON o.id=r.organization_id JOIN sectors s ON s.id=r.sector_id JOIN events e ON e.id=r.event_id JOIN people actor ON actor.id=r.created_by
 WHERE($1::boolean OR(r.organization_id=$2 AND($3::uuid IS NULL OR r.sector_id=$3)))AND($4::uuid IS NULL OR r.event_id=$4)AND($5::text IS NULL OR r.status=$5)ORDER BY e.title,p.full_name LIMIT 5001`,
          [
            isGrgd(ctx),
            ctx.organizationId,
            ctx.sectorId,
            body.eventId ?? null,
            body.status ?? null,
          ],
        )
      ).rows;
      ensure(rows.length <= 5000, 422, 'A exportação supera 5.000 registros. Selecione um evento.');
      await audit(client, ctx, 'registrations.exported', 'export', randomUUID(), {
        eventId: body.eventId ?? null,
        rows: rows.length,
      });
      return (
        '\ufeff' +
        [
          [
            'Evento',
            'Participante',
            'E-mail',
            'Órgão',
            'Setor',
            'Situação',
            'Inscrito por',
            'Data',
          ],
          ...rows.map((r) => [
            r.title,
            r.full_name,
            r.work_email,
            r.organization_name,
            r.sector_name,
            r.status === 'confirmed' ? 'Confirmada' : 'Cancelada',
            r.operator_name,
            r.created_at.toISOString(),
          ]),
        ]
          .map((r) => r.map(csvCell).join(';'))
          .join('\r\n')
      );
    });
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="prgd-inscricoes.csv"')
      .send(csv);
  });
}
