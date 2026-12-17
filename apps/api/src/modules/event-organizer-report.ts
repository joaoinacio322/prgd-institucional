import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { isGrgd, type AccessContext } from '../auth/access.js';
import { staffContext } from '../auth/administration.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { InstitutionalDocument, documentDate } from '../shared/institutional-document.js';
import {
  effectiveAttendedAtSql,
  effectiveAttendedBoolSql,
  manualCheckinJoinSql,
} from './attendance-rules.js';
import { current, mutate } from './catalogs.js';
import { scheduledDays, type EventScheduleRecord } from './event-schedule.js';
import { eventEndSql } from './event-visibility.js';

const pdfOptionsSchema = z.strictObject({
  includeHeader: z.boolean().default(true),
  includeKpis: z.boolean().default(true),
  includeOrgCoverage: z.boolean().default(true),
  includeOrgRanking: z.boolean().default(true),
  includeOrgTable: z.boolean().default(true),
  includeNominalList: z.boolean().default(false),
  includeFooter: z.boolean().default(true),
});

const formatLabel: Record<string, string> = {
  presencial: 'Presencial',
  hibrido: 'Híbrido',
  online: 'Online',
};

function recifeSlotLabel(date: Date): { key: string; label: string; sortKey: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Recife',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const bucketMin = m < 30 ? 0 : 30;
  const endH = bucketMin === 30 ? (h + 1) % 24 : h;
  const endM = bucketMin === 30 ? 0 : 30;
  const pad = (n: number) => String(n).padStart(2, '0');
  const startStr = `${pad(h)}h${pad(bucketMin)}`;
  const endStr = `${pad(endH)}h${pad(endM)}`;
  return {
    key: `${pad(h)}:${pad(bucketMin)}`,
    label: `${startStr}–${endStr}`,
    sortKey: h * 60 + bucketMin,
  };
}

function roundPct(num: number, den: number): number {
  if (!den) return 0;
  return Math.round((num * 1000) / den) / 10;
}

async function loadFullEventReport(db: Pool | PoolClient, ctx: AccessContext, id: string) {
  const admin = isGrgd(ctx);
  const {
    rows: [event],
  } = await db.query<
    EventScheduleRecord & {
      id: string;
      title: string;
      description: string | null;
      location: string;
      venue_address: string | null;
      capacity: number;
      status: string;
      audience: string;
      event_format: string | null;
      organizer_name: string | null;
      organizer_logo: string | null;
      effective_ends_at: Date;
      attendance_finalized_at: Date | null;
      attendance_closes_at: Date | null;
      created_at: Date;
    }
  >(
    `SELECT e.id,e.title,e.description,e.location,e.venue_address,e.capacity,e.status,e.audience,
            e.event_format,e.starts_at,e.ends_at,e.additional_days,e.day_schedule,e.created_at,
            ${eventEndSql} AS effective_ends_at,
            ats.finalized_at AS attendance_finalized_at,ats.closes_at AS attendance_closes_at,
            COALESCE(sc.published, sc.draft)->>'organizer' AS organizer_name,
            COALESCE(sc.published, sc.draft)->>'organizerLogo' AS organizer_logo
     FROM events e
     LEFT JOIN event_attendance_settings ats ON ats.event_id=e.id
     LEFT JOIN event_showcases sc ON sc.event_id=e.id
     WHERE e.id=$1
       AND ($2::boolean OR EXISTS(
         SELECT 1 FROM registrations r
         WHERE r.event_id=e.id AND r.organization_id=$3 AND ($4::uuid IS NULL OR r.sector_id=$4)
       ))`,
    [id, admin, ctx.organizationId, ctx.sectorId],
  );
  ensure(event, 404, 'Evento não encontrado.');

  const { rows: regRows } = await db.query<{
    registration_id: string;
    status: string;
    created_at: Date;
    organization_id: string;
    organization_name: string;
    organization_code: string;
    sector_name: string;
    full_name: string;
    work_email: string | null;
    job_title: string | null;
    attended_at: Date | null;
    same_day: boolean;
  }>(
    `SELECT r.id AS registration_id,r.status,r.created_at,
            o.id AS organization_id,o.name AS organization_name,o.code AS organization_code,
            s.name AS sector_name,p.full_name,
            COALESCE(NULLIF(pp.work_email,''), NULLIF(t.work_email,'')) AS work_email,
            COALESCE(NULLIF(pp.job_title,''), NULLIF(t.job_title,'')) AS job_title,
            ${effectiveAttendedAtSql} AS attended_at,
            ((r.created_at AT TIME ZONE 'America/Recife')::date >= (e.starts_at AT TIME ZONE 'America/Recife')::date) AS same_day
     FROM registrations r
     JOIN events e ON e.id=r.event_id
     JOIN participants t ON t.id=r.participant_id
     JOIN people p ON p.id=t.person_id
     JOIN organizations o ON o.id=r.organization_id
     JOIN sectors s ON s.id=r.sector_id
     LEFT JOIN professional_profiles pp ON pp.person_id=t.person_id
     LEFT JOIN event_attendances a ON a.registration_id=r.id
     ${manualCheckinJoinSql}
     WHERE r.event_id=$1
       AND ($2::boolean OR (r.organization_id=$3 AND ($4::uuid IS NULL OR r.sector_id=$4)))
     ORDER BY p.full_name ASC, r.id ASC`,
    [id, admin, ctx.organizationId, ctx.sectorId],
  );

  const orgMap = new Map<
    string,
    {
      id: string;
      name: string;
      code: string;
      registered: number;
      present: number;
      sameDay: number;
      cancelled: number;
    }
  >();

  let registered = 0;
  let present = 0;
  let cancelled = 0;
  let sameDay = 0;
  let sameDayPresent = 0;

  const slotMap = new Map<
    string,
    { key: string; label: string; sortKey: number; prior: number; sameDay: number }
  >();
  const jobMap = new Map<string, number>();
  const presentParticipants: Array<{
    registrationId: string;
    fullName: string;
    workEmail: string;
    organizationCode: string;
    organizationName: string;
    sectorName: string;
    jobTitle: string;
    attendedAt: string;
  }> = [];

  for (const row of regRows) {
    let org = orgMap.get(row.organization_id);
    if (!org) {
      org = {
        id: row.organization_id,
        name: row.organization_name,
        code: row.organization_code,
        registered: 0,
        present: 0,
        sameDay: 0,
        cancelled: 0,
      };
      orgMap.set(row.organization_id, org);
    }

    if (row.status === 'cancelled') {
      cancelled += 1;
      org.cancelled += 1;
      continue;
    }
    if (row.status !== 'confirmed') continue;

    registered += 1;
    org.registered += 1;
    if (row.same_day) {
      sameDay += 1;
      org.sameDay += 1;
    }

    if (row.attended_at) {
      present += 1;
      org.present += 1;
      if (row.same_day) sameDayPresent += 1;

      const slot = recifeSlotLabel(new Date(row.attended_at));
      const existingSlot = slotMap.get(slot.key) ?? {
        key: slot.key,
        label: slot.label,
        sortKey: slot.sortKey,
        prior: 0,
        sameDay: 0,
      };
      if (row.same_day) existingSlot.sameDay += 1;
      else existingSlot.prior += 1;
      slotMap.set(slot.key, existingSlot);

      const job = (row.job_title || '').trim() || 'Não informado';
      jobMap.set(job, (jobMap.get(job) ?? 0) + 1);

      presentParticipants.push({
        registrationId: row.registration_id,
        fullName: row.full_name,
        workEmail: row.work_email || '',
        organizationCode: row.organization_code,
        organizationName: row.organization_name,
        sectorName: row.sector_name,
        jobTitle: row.job_title || '',
        attendedAt: new Date(row.attended_at).toISOString(),
      });
    }
  }

  // Se ainda não há presentes, agrupamos perfis por inscritos confirmados (indicado explicitamente na resposta)
  const profileBasis: 'present' | 'registered' = present > 0 ? 'present' : 'registered';
  if (profileBasis === 'registered') {
    for (const row of regRows) {
      if (row.status !== 'confirmed') continue;
      const job = (row.job_title || '').trim() || 'Não informado';
      jobMap.set(job, (jobMap.get(job) ?? 0) + 1);
    }
  }

  const organizations = Array.from(orgMap.values())
    .filter((o) => o.registered > 0 || o.cancelled > 0)
    .sort((a, b) => b.present - a.present || b.registered - a.registered || a.name.localeCompare(b.name, 'pt-BR'))
    .map((o) => ({
      ...o,
      notPresent: Math.max(0, o.registered - o.present),
      attendanceRate: roundPct(o.present, o.registered),
    }));

  const organizationsRegistered = organizations.filter((o) => o.registered > 0).length;
  const organizationsPresent = organizations.filter((o) => o.present > 0).length;

  const checkinSlots = Array.from(slotMap.values()).sort((a, b) => a.sortKey - b.sortKey);
  let peakSlot: string | null = null;
  let peakMax = 0;
  for (const s of checkinSlots) {
    const tot = s.prior + s.sameDay;
    if (tot > peakMax) {
      peakMax = tot;
      peakSlot = s.label;
    }
  }

  const sortedJobs = Array.from(jobMap.entries()).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'),
  );
  const topJobs = sortedJobs.slice(0, 3).map(([label, count]) => ({ label, count }));
  const othersCount = sortedJobs.slice(3).reduce((acc, [, count]) => acc + count, 0);
  if (othersCount > 0) topJobs.push({ label: 'Outros cargos', count: othersCount });
  const profileTotal = profileBasis === 'present' ? present : registered;
  const jobProfiles = topJobs.map((j) => ({
    label: j.label,
    count: j.count,
    percentage: roundPct(j.count, profileTotal),
  }));

  const emissionYear = new Date(event.starts_at).getUTCFullYear();
  const emissionCode = `PRGD-REL-${emissionYear}-${event.id.slice(0, 6).toUpperCase()}`;

  return {
    emissionCode,
    emittedAt: new Date().toISOString(),
    event: {
      id: event.id,
      title: event.title,
      description: event.description || '',
      location: event.location,
      venueAddress: event.venue_address,
      capacity: event.capacity,
      status: event.status,
      audience: event.audience,
      eventFormat: event.event_format || 'presencial',
      organizerName: event.organizer_name || 'Agência Estadual de Tecnologia da Informação (ATI)',
      organizerLogo: event.organizer_logo,
      days: scheduledDays(event),
      startsAt: event.starts_at,
      endsAt: event.effective_ends_at,
    },
    totals: {
      registered,
      present,
      notPresent: Math.max(0, registered - present),
      cancelled,
      sameDay,
      sameDayPresent,
      organizationsRegistered,
      organizationsPresent,
      attendanceRate: roundPct(present, registered),
      occupancyRate: roundPct(registered, event.capacity),
      orgCoverageRate: roundPct(organizationsPresent, organizationsRegistered),
    },
    organizations,
    checkinSlots,
    peakSlot,
    profileBasis,
    jobProfiles,
    presentParticipants,
  };
}

/** Acompanhamento por evento com o registro de presença atualmente consolidado. */
export async function eventOrganizerReportRoutes(app: FastifyInstance, db: Pool) {
  // Painel consolidado de Relatórios V4 (respeita escopo RBAC do usuário)
  app.get<{ Querystring: { period?: string } }>('/api/relatorios/painel', async (req, reply) => {
    const ctx = await current(db, req);
    const admin = isGrgd(ctx);
    const rawPeriod = z.string().trim().max(16).default('all').parse(req.query?.period ?? 'all');

    let periodFilterSql = '';
    const extraParams: unknown[] = [];
    if (rawPeriod === '90d') {
      periodFilterSql = `AND e.starts_at >= now() - interval '90 days'`;
    } else if (/^\d{4}$/.test(rawPeriod)) {
      extraParams.push(Number(rawPeriod));
      periodFilterSql = `AND EXTRACT(YEAR FROM (e.starts_at AT TIME ZONE 'America/Recife')) = $4`;
    }

    const { rows: yearsRows } = await db.query<{ year: number }>(
      `SELECT DISTINCT EXTRACT(YEAR FROM (e.starts_at AT TIME ZONE 'America/Recife'))::int AS year
       FROM events e
       WHERE e.status NOT IN ('draft','cancelled')
         AND ($1::boolean OR EXISTS(
           SELECT 1 FROM registrations r
           WHERE r.event_id=e.id AND r.organization_id=$2 AND ($3::uuid IS NULL OR r.sector_id=$3)
         ))
       ORDER BY year DESC`,
      [admin, ctx.organizationId, ctx.sectorId],
    );

    const { rows } = await db.query<{
      id: string;
      title: string;
      event_format: string | null;
      starts_at: Date;
      location: string;
      capacity: number;
      status: string;
      registered: number;
      present: number;
      same_day: number;
      cancelled: number;
    }>(
      `SELECT e.id,e.title,e.event_format,e.starts_at,e.location,e.capacity,e.status,
              count(r.id) FILTER (WHERE r.status='confirmed')::int AS registered,
              count(r.id) FILTER (WHERE r.status='confirmed' AND ${effectiveAttendedBoolSql})::int AS present,
              count(r.id) FILTER (
                WHERE r.status='confirmed'
                  AND (r.created_at AT TIME ZONE 'America/Recife')::date >= (e.starts_at AT TIME ZONE 'America/Recife')::date
              )::int AS same_day,
              count(r.id) FILTER (WHERE r.status='cancelled')::int AS cancelled
       FROM events e
       LEFT JOIN registrations r ON r.event_id=e.id
         AND ($1::boolean OR (r.organization_id=$2 AND ($3::uuid IS NULL OR r.sector_id=$3)))
       LEFT JOIN event_attendances a ON a.registration_id=r.id
       ${manualCheckinJoinSql}
       WHERE e.status NOT IN ('draft','cancelled')
         AND ($1::boolean OR EXISTS(
           SELECT 1 FROM registrations r2
           WHERE r2.event_id=e.id AND r2.organization_id=$2 AND ($3::uuid IS NULL OR r2.sector_id=$3)
         ))
         ${periodFilterSql}
       GROUP BY e.id,e.title,e.event_format,e.starts_at,e.location,e.capacity,e.status
       ORDER BY e.starts_at DESC, e.title ASC`,
      [admin, ctx.organizationId, ctx.sectorId, ...extraParams],
    );

    const events = rows.map((row) => ({
      id: row.id,
      title: row.title,
      eventFormat: row.event_format || 'presencial',
      startsAt: row.starts_at,
      location: row.location,
      capacity: row.capacity,
      status: row.status,
      registered: row.registered,
      present: row.present,
      notPresent: Math.max(0, row.registered - row.present),
      sameDay: row.same_day,
      cancelled: row.cancelled,
      attendanceRate: roundPct(row.present, row.registered),
    }));

    const registered = events.reduce((acc, e) => acc + e.registered, 0);
    const present = events.reduce((acc, e) => acc + e.present, 0);
    const sameDay = events.reduce((acc, e) => acc + e.sameDay, 0);
    const notPresent = Math.max(0, registered - present);

    reply.header('Cache-Control', 'private, no-store');
    return {
      period: rawPeriod,
      availableYears: yearsRows.map((y) => y.year),
      totals: {
        eventsCount: events.length,
        registered,
        present,
        notPresent,
        sameDay,
        advance: Math.max(0, registered - sameDay),
        attendanceRate: roundPct(present, registered),
        absenceRate: roundPct(notPresent, registered),
        sameDayRate: roundPct(sameDay, registered),
      },
      events,
    };
  });

  // Relatório Completo do Evento V4
  app.get<{ Params: { id: string } }>(
    '/api/eventos/:id/relatorio-completo',
    async (req, reply) => {
      const ctx = await current(db, req);
      const id = z.uuid().parse(req.params.id);
      const data = await loadFullEventReport(db, ctx, id);
      reply.header('Cache-Control', 'private, no-store');
      return data;
    },
  );

  // Exportação real do PDF Institucional customizável do Evento (A4 retrato)
  app.post<{ Params: { id: string } }>('/api/eventos/:id/relatorio-pdf', async (req, reply) => {
    const id = z.uuid().parse(req.params.id);
    const opts = pdfOptionsSchema.parse(req.body ?? {});

    const { buffer, filename } = await mutate(db, req, async (client, ctx) => {
      const data = await loadFullEventReport(client, ctx, id);
      const emissionId = randomUUID();
      await audit(client, ctx, 'event.report_pdf_exported', 'event', id, {
        emissionId,
        emissionCode: data.emissionCode,
        options: opts,
      });

      const pdf = new InstitutionalDocument({
        title: `Relatório Oficial — ${data.event.title}`,
        emissionId: data.emissionCode,
        emittedBy: ctx.name,
        layout: 'portrait',
      });
      const width = pdf.doc.page.width - 72;

      if (opts.includeHeader) {
        pdf.heading(data.event.title);
        pdf.paragraph(
          `Organizador: ${data.event.organizerName} · Emissão: ${data.emissionCode}`,
        );
        pdf.table(
          ['Informação', 'Detalhe'],
          [
            ['Data e horário', documentDate(data.event.startsAt)],
            ['Local', data.event.location],
            [
              'Formato e vagas',
              `${formatLabel[data.event.eventFormat] ?? 'Presencial'} (${data.event.capacity} vagas · ${data.totals.occupancyRate.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% ocupação)`,
            ],
          ],
          [130, width - 130],
        );
      }

      if (opts.includeKpis) {
        pdf.heading('Indicadores gerais de participação');
        pdf.table(
          ['Inscritos', 'Presentes', 'Não presentes', 'Inscritos no dia', 'Taxa de presença'],
          [
            [
              data.totals.registered,
              data.totals.present,
              data.totals.notPresent,
              data.totals.sameDay,
              `${data.totals.attendanceRate.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`,
            ],
          ],
          Array(5).fill(width / 5),
        );
      }

      if (opts.includeOrgCoverage) {
        pdf.heading('Cobertura de órgãos estaduais');
        pdf.paragraph(
          `${data.totals.organizationsPresent} de ${data.totals.organizationsRegistered} órgãos inscritos registraram presença confirmada (${data.totals.orgCoverageRate.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%).`,
        );
      }

      if (opts.includeOrgRanking && data.organizations.length > 0) {
        pdf.heading('Ranking de órgãos com maior participação');
        const topOrgs = data.organizations.slice(0, 10);
        pdf.table(
          ['Pos.', 'Órgão', 'Inscritos', 'Presentes', 'Ausentes', 'No dia', 'Presença'],
          topOrgs.map((o, idx) => [
            `${idx + 1}º`,
            `${o.code} — ${o.name}`,
            o.registered,
            o.present,
            o.notPresent,
            o.sameDay,
            `${o.attendanceRate.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`,
          ]),
          [34, width - 294, 52, 52, 52, 46, 58],
        );
      }

      if (opts.includeOrgTable && data.organizations.length > 0) {
        pdf.heading('Detalhamento completo por órgão');
        pdf.table(
          ['Órgão', 'Sigla', 'Inscritos', 'Presentes', 'Ausentes', 'No dia', 'Taxa'],
          data.organizations.map((o) => [
            o.name,
            o.code,
            o.registered,
            o.present,
            o.notPresent,
            o.sameDay,
            `${o.attendanceRate.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`,
          ]),
          [width - 298, 52, 50, 50, 50, 44, 52],
        );
      }

      if (opts.includeNominalList) {
        pdf.heading('Lista nominal de participantes presentes');
        if (data.presentParticipants.length === 0) {
          pdf.paragraph('Nenhuma presença confirmada registrada até o momento da emissão.');
        } else {
          pdf.table(
            ['Participante', 'Órgão', 'Setor', 'Cargo', 'Check-in'],
            data.presentParticipants.map((p) => [
              p.fullName,
              p.organizationCode || p.organizationName,
              p.sectorName,
              p.jobTitle || 'Não informado',
              documentDate(p.attendedAt),
            ]),
            [width * 0.28, width * 0.14, width * 0.18, width * 0.22, width * 0.18],
          );
        }
      }

      if (opts.includeFooter) {
        pdf.paragraph(
          'Documento gerado eletronicamente pela Plataforma PRGD · Coordenação de Eventos · GRGD · ATI/PE.',
        );
      }

      const buf = await pdf.finish();
      return {
        buffer: buf,
        filename: `prgd-relatorio-${data.emissionCode.toLowerCase()}.pdf`,
      };
    });

    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('Cache-Control', 'private, no-store')
      .send(buffer);
  });

  // Endpoint legado preservado integralmente para compatibilidade dos testes
  app.get<{ Params: { id: string } }>('/api/eventos/:id/relatorios', async (req, reply) => {
    await staffContext(db, req);
    const id = z.uuid().parse(req.params.id);
    const {
      rows: [event],
    } = await db.query(
      `SELECT e.id,e.title,e.status,${eventEndSql} AS effective_ends_at,
        ats.finalized_at AS attendance_finalized_at,ats.closes_at AS attendance_closes_at
       FROM events e LEFT JOIN event_attendance_settings ats ON ats.event_id=e.id WHERE e.id=$1`,
      [id],
    );
    ensure(event, 404, 'Evento não encontrado.');
    const { rows } = await db.query<{
      organization_id: string;
      organization_name: string;
      registered: number;
      cancelled: number;
      present: number;
    }>(
      `SELECT o.id AS organization_id,o.name AS organization_name,
        count(*) FILTER (WHERE r.status='confirmed')::int AS registered,
        count(*) FILTER (WHERE r.status='cancelled')::int AS cancelled,
        count(*) FILTER (WHERE r.status='confirmed' AND ${effectiveAttendedBoolSql})::int AS present
       FROM registrations r JOIN organizations o ON o.id=r.organization_id
       LEFT JOIN event_attendances a ON a.registration_id=r.id
       ${manualCheckinJoinSql}
       WHERE r.event_id=$1 GROUP BY o.id,o.name ORDER BY o.name`,
      [id],
    );
    const registered = rows.reduce((sum, row) => sum + row.registered, 0);
    const present = rows.reduce((sum, row) => sum + row.present, 0);
    const closed =
      event.status === 'closed' ||
      Boolean(event.attendance_finalized_at) ||
      (event.attendance_closes_at &&
        new Date(event.attendance_closes_at).getTime() <= Date.now()) ||
      new Date(event.effective_ends_at).getTime() <= Date.now();
    reply.header('Cache-Control', 'private, no-store');
    return {
      event: { id: event.id, title: event.title },
      totals: {
        registered,
        present,
        absent: closed ? registered - present : null,
        cancelled: rows.reduce((sum, row) => sum + row.cancelled, 0),
      },
      organizations: rows.map((row) => ({
        id: row.organization_id,
        name: row.organization_name,
        registered: row.registered,
        present: row.present,
        absent: closed ? row.registered - row.present : null,
        cancelled: row.cancelled,
      })),
    };
  });
}
