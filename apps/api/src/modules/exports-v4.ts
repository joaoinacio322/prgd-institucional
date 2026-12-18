import ExcelJS from 'exceljs';
import type { FastifyInstance } from 'fastify';
import PDFDocument from 'pdfkit';
import type { Pool } from 'pg';
import { z } from 'zod';
import { isGrgd } from '../auth/access.js';
import { LDAP_ISSUER } from '../auth/ldap.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import {
  effectiveAttendedBoolSql,
  manualCheckinJoinSql,
} from './attendance-rules.js';
import { current } from './catalogs.js';

const regColumnEnum = z.enum([
  'name',
  'organization',
  'email',
  'phone',
  'registered_at',
  'attendance',
]);

const exportRegistrationsSchema = z
  .object({
    columns: z.array(regColumnEnum).min(1, 'Selecione ao menos uma coluna.'),
    attendanceFilter: z.enum(['all', 'present', 'absent']).default('all'),
    sortBy: z.enum(['name', 'registered_at', 'organization']).default('name'),
    groupByOrganization: z.boolean().default(true),
    format: z.enum(['xlsx', 'csv', 'pdf', 'preview']).default('xlsx'),
  })
  .strict();

const partColumnEnum = z.enum([
  'name',
  'organization',
  'job_title',
  'email',
  'phone',
  'account_type',
  'events_count',
]);

const exportParticipantsSchema = z
  .object({
    columns: z.array(partColumnEnum).min(1, 'Selecione ao menos uma coluna.'),
    scopeFilter: z.enum(['all', 'current', 'ldap', 'padrao']).default('all'),
    q: z.string().trim().max(150).optional(),
    organizationId: z.string().uuid().optional().or(z.literal('')),
    eventId: z.string().uuid().optional().or(z.literal('')),
    sortBy: z.enum(['name', 'organization', 'events_count']).default('name'),
    groupByOrganization: z.boolean().default(false),
    format: z.enum(['xlsx', 'csv', 'pdf']).default('xlsx'),
  })
  .strict();

const REG_COL_LABELS: Record<z.infer<typeof regColumnEnum>, string> = {
  name: 'Nome',
  organization: 'Órgão',
  email: 'E-mail',
  phone: 'Telefone',
  registered_at: 'Data inscrição',
  attendance: 'Presença',
};

const PART_COL_LABELS: Record<z.infer<typeof partColumnEnum>, string> = {
  name: 'Nome',
  organization: 'Órgão',
  job_title: 'Cargo / Função',
  email: 'E-mail',
  phone: 'Telefone',
  account_type: 'Tipo de conta',
  events_count: 'Eventos participados',
};

const stColumnEnum = z.enum([
  'name',
  'organization',
  'sector',
  'job_title',
  'email',
  'phone',
  'doe_monitored',
  'login_status',
]);

const exportStakeholdersSchema = z
  .object({
    columns: z.array(stColumnEnum).min(1, 'Selecione ao menos uma coluna.'),
    scopeFilter: z.enum(['all', 'current', 'doe_active', 'doe_inactive']).default('all'),
    q: z.string().trim().max(150).optional(),
    doeFilter: z.enum(['all', 'monitored', 'inactive']).optional(),
    sortBy: z.enum(['name', 'organization', 'doe_desc']).default('name'),
    groupByOrganization: z.boolean().default(false),
    format: z.enum(['xlsx', 'csv', 'pdf']).default('xlsx'),
  })
  .strict();

const ST_COL_LABELS: Record<z.infer<typeof stColumnEnum>, string> = {
  name: 'Nome',
  organization: 'Órgão',
  sector: 'Setor',
  job_title: 'Cargo / Função',
  email: 'E-mail',
  phone: 'Telefone',
  doe_monitored: 'Monitoramento DOE',
  login_status: 'Acesso PRGD',
};

function slugifyFile(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'exportacao'
  );
}

function fmtDateTime(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return (
    d.toLocaleDateString('pt-BR') +
    ' ' +
    d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  );
}

function csvEscape(v: unknown): string {
  const s = String(v ?? '').replace(/\r?\n/g, ' ');
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildCsvBuffer(
  headers: string[],
  groups: Array<{ title: string | null; rows: string[][] }>,
  groupByOrganization: boolean,
): Buffer {
  const lines: string[] = [];
  if (!groupByOrganization) {
    lines.push(headers.map(csvEscape).join(';'));
    for (const g of groups) {
      for (const r of g.rows) lines.push(r.map(csvEscape).join(';'));
    }
  } else {
    for (const g of groups) {
      if (g.title) lines.push(csvEscape(g.title));
      lines.push(headers.map(csvEscape).join(';'));
      for (const r of g.rows) lines.push(r.map(csvEscape).join(';'));
      lines.push('');
    }
  }
  return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
}

async function buildXlsxBuffer(
  sheetTitle: string,
  subtitle: string,
  headers: string[],
  groups: Array<{ title: string | null; rows: (string | number)[][] }>,
  groupByOrganization: boolean,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PRGD Institucional';
  const ws = wb.addWorksheet('Exportação');

  const titleRow = ws.addRow([sheetTitle]);
  titleRow.font = { bold: true, size: 13, color: { argb: 'FF0C2856' } };
  const subRow = ws.addRow([subtitle]);
  subRow.font = { size: 10, color: { argb: 'FF4C5A74' } };
  ws.addRow([]);

  const addHeaderRow = () => {
    const r = ws.addRow(headers);
    r.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0C2856' } };
      cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    });
  };

  if (!groupByOrganization) {
    addHeaderRow();
    for (const g of groups) {
      for (const vals of g.rows) ws.addRow(vals);
    }
  } else {
    for (const g of groups) {
      if (g.title) {
        const gr = ws.addRow([g.title]);
        gr.font = { bold: true, size: 11, color: { argb: 'FF0C2856' } };
      }
      addHeaderRow();
      for (const vals of g.rows) ws.addRow(vals);
      ws.addRow([]);
    }
  }

  ws.columns.forEach((col) => {
    let maxLen = 14;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const len = String(cell.value ?? '').length;
      if (len > maxLen && len < 48) maxLen = len;
    });
    col.width = maxLen + 4;
  });

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

async function buildInstitutionalPdfBuffer(params: {
  eyebrow: string;
  title: string;
  subtitle: string;
  filterChips: string[];
  summaryText: string;
  headers: string[];
  groups: Array<{ title: string | null; countLabel?: string; rows: string[][] }>;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - 80;
    const navy = '#0C2856';
    const slate = '#4C5A74';
    const border = '#D4DCEB';
    const bgTint = '#F4F7FC';

    // Institutional Header
    doc.rect(40, 36, pageWidth, 58).fill(navy);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9).text(params.eyebrow, 54, 47);
    doc
      .font('Helvetica-Bold')
      .fontSize(14)
      .text(params.title, 54, 62, { width: pageWidth - 28, ellipsis: true });

    let y = 106;
    doc.fillColor(slate).font('Helvetica').fontSize(9.5).text(params.subtitle, 40, y, {
      width: pageWidth,
    });
    y = doc.y + 8;

    // Filter & Summary Box
    doc.roundedRect(40, y, pageWidth, 42, 6).fillAndStroke(bgTint, border);
    doc
      .fillColor(navy)
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text(`Filtros: ${params.filterChips.join(' · ')}`, 50, y + 9, {
        width: pageWidth - 20,
      });
    doc
      .fillColor('#131C2E')
      .font('Helvetica')
      .fontSize(8.5)
      .text(params.summaryText, 50, y + 23, { width: pageWidth - 20 });
    y += 54;

    const colCount = Math.max(1, params.headers.length);
    const colWidth = pageWidth / colCount;

    const ensureSpace = (needed: number) => {
      if (y + needed > doc.page.height - 52) {
        doc.addPage();
        y = 42;
      }
    };

    const drawTableHeader = () => {
      ensureSpace(24);
      doc.rect(40, y, pageWidth, 20).fill(navy);
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5);
      params.headers.forEach((h, i) => {
        doc.text(h, 46 + i * colWidth, y + 6, {
          width: colWidth - 10,
          ellipsis: true,
        });
      });
      y += 20;
    };

    for (const g of params.groups) {
      if (g.title) {
        ensureSpace(44);
        doc
          .fillColor(navy)
          .font('Helvetica-Bold')
          .fontSize(10.5)
          .text(g.countLabel ? `${g.title} (${g.countLabel})` : g.title, 40, y, {
            width: pageWidth,
          });
        y = doc.y + 5;
      }
      drawTableHeader();
      g.rows.forEach((r, rowIdx) => {
        ensureSpace(20);
        if (rowIdx % 2 === 1) {
          doc.rect(40, y, pageWidth, 18).fill('#F8FAFD');
        }
        doc.strokeColor(border).lineWidth(0.5).moveTo(40, y + 18).lineTo(40 + pageWidth, y + 18).stroke();
        doc.fillColor('#131C2E').font('Helvetica').fontSize(8.2);
        r.forEach((cell, i) => {
          doc.text(cell || '—', 46 + i * colWidth, y + 5, {
            width: colWidth - 10,
            ellipsis: true,
          });
        });
        y += 18;
      });
      y += 12;
    }

    doc.end();
  });
}

export async function exportsV4Routes(app: FastifyInstance, db: Pool) {
  // -------------------------------------------------------------------------
  // POST /api/eventos/:id/inscritos/exportar
  // -------------------------------------------------------------------------
  app.post('/api/eventos/:id/inscritos/exportar', async (req, reply) => {
    const ctx = await current(db, req);
    const eventId = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const body = exportRegistrationsSchema.parse(req.body);

    const eventRow = (
      await db.query(
        `SELECT id, title, starts_at, location, audience
         FROM events WHERE id = $1`,
        [eventId],
      )
    ).rows[0] as
      | { id: string; title: string; starts_at: string; location: string | null; audience: string }
      | undefined;
    ensure(eventRow, 404, 'Evento não encontrado.');

    const rows = (
      await db.query(
        `SELECT r.id, r.created_at AS registered_at,
                pe.full_name,
                o.id AS organization_id, o.code AS organization_code, o.name AS organization_name,
                COALESCE(NULLIF(pt.work_email,''), NULLIF(pp.work_email,''), '') AS email,
                COALESCE(NULLIF(pp.phone,''), '') AS phone,
                ${effectiveAttendedBoolSql} AS attended
         FROM registrations r
         JOIN participants pt ON pt.id = r.participant_id
         JOIN people pe ON pe.id = pt.person_id
         JOIN organizations o ON o.id = r.organization_id
         LEFT JOIN professional_profiles pp ON pp.person_id = pe.id
         LEFT JOIN event_attendances a ON a.registration_id = r.id
         ${manualCheckinJoinSql}
         WHERE r.event_id = $1
           AND r.status = 'confirmed'
           AND ($2::boolean OR r.organization_id = $3)`,
        [eventId, isGrgd(ctx), ctx.organizationId],
      )
    ).rows as Array<{
      id: string;
      registered_at: string;
      full_name: string;
      organization_id: string;
      organization_code: string;
      organization_name: string;
      email: string;
      phone: string;
      attended: boolean;
    }>;

    const filtered = rows.filter((r) => {
      if (body.attendanceFilter === 'present') return Boolean(r.attended);
      if (body.attendanceFilter === 'absent') return !r.attended;
      return true;
    });

    filtered.sort((a, b) => {
      if (body.sortBy === 'registered_at') {
        return new Date(a.registered_at).getTime() - new Date(b.registered_at).getTime();
      }
      if (body.sortBy === 'organization') {
        const orgCmp = a.organization_name.localeCompare(b.organization_name, 'pt-BR');
        if (orgCmp !== 0) return orgCmp;
      }
      return a.full_name.localeCompare(b.full_name, 'pt-BR');
    });

    const totalAll = rows.length;
    const totalPresent = rows.filter((r) => r.attended).length;
    const totalAbsent = totalAll - totalPresent;
    const attendanceRate = totalAll > 0 ? Math.round((totalPresent * 1000) / totalAll) / 10 : 0;

    const mapRow = (r: (typeof filtered)[number]): Record<z.infer<typeof regColumnEnum>, string> => ({
      name: r.full_name,
      organization: `${r.organization_code} — ${r.organization_name}`,
      email: r.email || 'Não informado',
      phone: r.phone || 'Não informado',
      registered_at: fmtDateTime(r.registered_at),
      attendance: r.attended ? 'Presente' : 'Não presente',
    });

    type GroupOut = {
      organizationCode: string;
      organizationName: string;
      rows: Array<Record<z.infer<typeof regColumnEnum>, string>>;
    };

    const groups: GroupOut[] = [];
    if (body.groupByOrganization) {
      const byOrg = new Map<string, GroupOut>();
      for (const r of filtered) {
        const key = r.organization_id;
        let g = byOrg.get(key);
        if (!g) {
          g = {
            organizationCode: r.organization_code,
            organizationName: r.organization_name,
            rows: [],
          };
          byOrg.set(key, g);
        }
        g.rows.push(mapRow(r));
      }
      groups.push(
        ...[...byOrg.values()].sort((a, b) =>
          a.organizationName.localeCompare(b.organizationName, 'pt-BR'),
        ),
      );
    } else {
      groups.push({
        organizationCode: 'TODOS',
        organizationName: 'Todos os órgãos',
        rows: filtered.map(mapRow),
      });
    }

    const filterLabel =
      body.attendanceFilter === 'present'
        ? 'Apenas presentes'
        : body.attendanceFilter === 'absent'
          ? 'Apenas não presentes'
          : 'Todos os inscritos';
    const sortLabel =
      body.sortBy === 'registered_at'
        ? 'Ordem de inscrição'
        : body.sortBy === 'organization'
          ? 'Por órgão (A–Z)'
          : 'Ordem alfabética (A–Z)';

    if (body.format === 'preview') {
      return {
        event: {
          id: eventRow.id,
          title: eventRow.title,
          startsAt: eventRow.starts_at,
          location: eventRow.location || 'Local a definir',
        },
        filters: {
          attendanceFilter: body.attendanceFilter,
          attendanceLabel: filterLabel,
          sortBy: body.sortBy,
          sortLabel,
          groupByOrganization: body.groupByOrganization,
        },
        summary: {
          total: totalAll,
          filteredCount: filtered.length,
          present: totalPresent,
          absent: totalAbsent,
          attendanceRate,
        },
        columns: body.columns.map((key) => ({ key, label: REG_COL_LABELS[key] })),
        groups,
      };
    }

    const auditClient = await db.connect();
    try {
      await audit(auditClient, ctx, 'registrations.exported', 'event', eventId, {
        format: body.format,
        attendanceFilter: body.attendanceFilter,
        columns: body.columns,
        count: filtered.length,
      });
    } finally {
      auditClient.release();
    }

    const headers = body.columns.map((k) => REG_COL_LABELS[k]);
    const fileSlug = slugifyFile(eventRow.title);
    const formattedGroups = groups.map((g) => ({
      title: body.groupByOrganization ? `${g.organizationCode} — ${g.organizationName}` : null,
      countLabel: `${g.rows.length} ${g.rows.length === 1 ? 'inscrito' : 'inscritos'}`,
      rows: g.rows.map((r) => body.columns.map((k) => r[k])),
    }));

    if (body.format === 'csv') {
      const buf = buildCsvBuffer(headers, formattedGroups, body.groupByOrganization);
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="inscritos-${fileSlug}.csv"`)
        .send(buf);
    }

    if (body.format === 'xlsx') {
      const buf = await buildXlsxBuffer(
        `Inscritos · ${eventRow.title}`,
        `Filtro: ${filterLabel} · Ordenação: ${sortLabel} · Total exibido: ${filtered.length}`,
        headers,
        formattedGroups,
        body.groupByOrganization,
      );
      return reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        .header('Content-Disposition', `attachment; filename="inscritos-${fileSlug}.xlsx"`)
        .send(buf);
    }

    const pdfBuf = await buildInstitutionalPdfBuffer({
      eyebrow: 'GOVERNO DE PERNAMBUCO · ATI/PE · GRGD',
      title: eventRow.title,
      subtitle: `${fmtDateTime(eventRow.starts_at)} · ${eventRow.location || 'Local a definir'}`,
      filterChips: [filterLabel, sortLabel, body.groupByOrganization ? 'Agrupado por órgão' : 'Lista única'],
      summaryText: `Exibindo ${filtered.length} de ${totalAll} inscritos · Presentes: ${totalPresent} (${attendanceRate}%) · Não presentes: ${totalAbsent}`,
      headers,
      groups: formattedGroups,
    });
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="inscritos-${fileSlug}.pdf"`)
      .send(pdfBuf);
  });

  // -------------------------------------------------------------------------
  // POST /api/participantes-perfis/exportar
  // -------------------------------------------------------------------------
  app.post('/api/participantes-perfis/exportar', async (req, reply) => {
    const ctx = await current(db, req);
    const body = exportParticipantsSchema.parse(req.body);

    const rows = (
      await db.query(
        `SELECT p.id AS person_id, p.full_name,
                COALESCE(NULLIF(pp.work_email,''), NULLIF(pt_email.email,''), NULLIF(id_email.email,''), '') AS email,
                COALESCE(NULLIF(pp.phone,''), '') AS phone,
                COALESCE(NULLIF(pp.job_title,''), '') AS job_title,
                o.id AS organization_id, COALESCE(o.code, 'SEM ORG') AS organization_code,
                COALESCE(o.name, 'Sem órgão vinculado') AS organization_name,
                EXISTS(SELECT 1 FROM identities i WHERE i.person_id = p.id AND i.active AND i.issuer = $3) AS has_ldap,
                EXISTS(SELECT 1 FROM identities i WHERE i.person_id = p.id AND i.active AND i.issuer NOT IN ('urn:prgd:password','urn:prgd:development','https://accounts.google.com')) AS has_oidc,
                (SELECT count(*)::int FROM registrations r JOIN participants pt ON pt.id = r.participant_id WHERE pt.person_id = p.id AND r.status = 'confirmed') AS events_count,
                ARRAY(SELECT DISTINCT r.event_id::text FROM registrations r JOIN participants pt ON pt.id = r.participant_id WHERE pt.person_id = p.id AND r.status = 'confirmed') AS event_ids
         FROM people p
         LEFT JOIN professional_profiles pp ON pp.person_id = p.id
         LEFT JOIN organizations o ON o.id = pp.organization_id
         LEFT JOIN LATERAL (SELECT work_email AS email FROM participants WHERE person_id = p.id ORDER BY created_at DESC LIMIT 1) pt_email ON true
         LEFT JOIN LATERAL (SELECT institutional_email AS email FROM identities WHERE person_id = p.id AND active LIMIT 1) id_email ON true
         WHERE p.active
           AND ($1::boolean OR pp.organization_id = $2 OR EXISTS (SELECT 1 FROM participants pt WHERE pt.person_id = p.id AND pt.organization_id = $2))`,
        [isGrgd(ctx), ctx.organizationId, LDAP_ISSUER],
      )
    ).rows as Array<{
      person_id: string;
      full_name: string;
      email: string;
      phone: string;
      job_title: string;
      organization_id: string | null;
      organization_code: string;
      organization_name: string;
      has_ldap: boolean;
      has_oidc: boolean;
      events_count: number;
      event_ids: string[];
    }>;

    const qLower = (body.q || '').toLowerCase();
    const filtered = rows.filter((r) => {
      if (body.scopeFilter === 'ldap') return r.has_ldap || r.has_oidc;
      if (body.scopeFilter === 'padrao') return !r.has_ldap && !r.has_oidc;
      if (body.scopeFilter === 'current') {
        if (qLower) {
          const hay = `${r.full_name} ${r.email} ${r.job_title} ${r.organization_code} ${r.organization_name}`.toLowerCase();
          if (!hay.includes(qLower)) return false;
        }
        if (body.organizationId && r.organization_id !== body.organizationId) return false;
        if (body.eventId && !(r.event_ids || []).includes(body.eventId)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (body.sortBy === 'events_count') {
        if (b.events_count !== a.events_count) return b.events_count - a.events_count;
      }
      if (body.sortBy === 'organization') {
        const cmp = a.organization_name.localeCompare(b.organization_name, 'pt-BR');
        if (cmp !== 0) return cmp;
      }
      return a.full_name.localeCompare(b.full_name, 'pt-BR');
    });

    const mapRow = (r: (typeof filtered)[number]): Record<z.infer<typeof partColumnEnum>, string> => ({
      name: r.full_name,
      organization: `${r.organization_code} — ${r.organization_name}`,
      job_title: r.job_title || 'Não informado',
      email: r.email || 'Não informado',
      phone: r.phone || 'Não informado',
      account_type: r.has_ldap || r.has_oidc ? 'LDAP' : 'Conta Padrão',
      events_count: String(r.events_count),
    });

    const groups: Array<{ title: string | null; countLabel?: string; rows: string[][] }> = [];
    if (body.groupByOrganization) {
      const byOrg = new Map<string, { name: string; code: string; rows: string[][] }>();
      for (const r of filtered) {
        const key = r.organization_code + '::' + r.organization_name;
        let g = byOrg.get(key);
        if (!g) {
          g = { code: r.organization_code, name: r.organization_name, rows: [] };
          byOrg.set(key, g);
        }
        const m = mapRow(r);
        g.rows.push(body.columns.map((k) => m[k]));
      }
      for (const g of [...byOrg.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))) {
        groups.push({
          title: `${g.code} — ${g.name}`,
          countLabel: `${g.rows.length} ${g.rows.length === 1 ? 'participante' : 'participantes'}`,
          rows: g.rows,
        });
      }
    } else {
      groups.push({
        title: null,
        rows: filtered.map((r) => {
          const m = mapRow(r);
          return body.columns.map((k) => m[k]);
        }),
      });
    }

    const scopeLabel =
      body.scopeFilter === 'ldap'
        ? 'Apenas contas LDAP/SOGo'
        : body.scopeFilter === 'padrao'
          ? 'Apenas cadastro padrão'
          : body.scopeFilter === 'current'
            ? 'Filtros atuais da tela'
            : 'Todos os participantes';
    const sortLabel =
      body.sortBy === 'events_count'
        ? 'Mais eventos participados'
        : body.sortBy === 'organization'
          ? 'Por órgão (A–Z)'
          : 'Ordem alfabética (A–Z)';

    const headers = body.columns.map((k) => PART_COL_LABELS[k]);

    if (body.format === 'csv') {
      const buf = buildCsvBuffer(headers, groups, body.groupByOrganization);
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="participantes-prgd.csv"')
        .send(buf);
    }

    if (body.format === 'xlsx') {
      const buf = await buildXlsxBuffer(
        'Base Geral de Participantes · PRGD',
        `Escopo: ${scopeLabel} · Ordenação: ${sortLabel} · Total: ${filtered.length}`,
        headers,
        groups,
        body.groupByOrganization,
      );
      return reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        .header('Content-Disposition', 'attachment; filename="participantes-prgd.xlsx"')
        .send(buf);
    }

    const pdfBuf = await buildInstitutionalPdfBuffer({
      eyebrow: 'GOVERNO DE PERNAMBUCO · ATI/PE · GRGD',
      title: 'Base Geral de Participantes e Perfis',
      subtitle: 'Relatório personalizado gerado pela Plataforma de Relacionamento do Governo Digital',
      filterChips: [scopeLabel, sortLabel, body.groupByOrganization ? 'Agrupado por órgão' : 'Lista única'],
      summaryText: `Total de participantes exportados: ${filtered.length}`,
      headers,
      groups,
    });
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', 'attachment; filename="participantes-prgd.pdf"')
      .send(pdfBuf);
  });

  app.post('/api/exportacoes/stakeholders', async (req, reply) => {
    const ctx = await current(db, req);
    ensure(isGrgd(ctx), 403, 'Exportação de stakeholders restrita à equipe GRGD ou Administração.');
    const body = exportStakeholdersSchema.parse(req.body);

    const searchLike = body.scopeFilter === 'current' && body.q ? `%${body.q}%` : '%%';
    const { rows } = await db.query<{
      id: string;
      full_name: string;
      organization_code: string;
      organization_name: string;
      sector_code: string | null;
      job_title: string | null;
      email: string | null;
      phone: string | null;
      doe_monitored: boolean;
      doe_mentions_count: number;
      has_active_login: boolean;
      account_status: string | null;
    }>(
      `SELECT s.id,
              p.full_name,
              o.code AS organization_code,
              o.name AS organization_name,
              COALESCE(
                COALESCE(NULLIF(ssec.code, ''), ssec.name),
                (SELECT COALESCE(NULLIF(sec.code, ''), sec.name) FROM memberships m JOIN sectors sec ON sec.id=m.sector_id
                 WHERE m.person_id=s.person_id AND m.organization_id=s.organization_id AND m.status='active'
                 ORDER BY m.created_at DESC LIMIT 1),
                (SELECT COALESCE(NULLIF(sec.code, ''), sec.name) FROM participants pt JOIN sectors sec ON sec.id=pt.sector_id
                 WHERE pt.person_id=s.person_id AND pt.organization_id=s.organization_id AND pt.active
                 ORDER BY pt.created_at DESC LIMIT 1)
              ) AS sector_code,
              COALESCE(
                CASE
                  WHEN NULLIF(s.role_level, '') IS NOT NULL AND NULLIF(s.job_title, '') IS NOT NULL AND lower(s.role_level) <> lower(s.job_title)
                    THEN s.role_level || ' · ' || s.job_title
                  ELSE COALESCE(NULLIF(s.job_title, ''), NULLIF(s.role_level, ''))
                END,
                NULLIF(pp.job_title, ''),
                CASE WHEN EXISTS(
                  SELECT 1 FROM memberships m
                  WHERE m.person_id=s.person_id AND m.organization_id=s.organization_id
                    AND m.role='manager' AND m.sector_id IS NULL AND m.status='active'
                ) THEN 'Gestor de TIC' ELSE NULL END
              ) AS job_title,
              COALESCE(NULLIF(s.email, ''), contact.email) AS email,
              COALESCE(
                NULLIF(s.phone, ''),
                (SELECT NULLIF(w.phone, '') FROM password_accounts w WHERE w.person_id=p.id AND w.phone IS NOT NULL AND w.phone <> '' LIMIT 1),
                NULLIF(pp.phone, '')
              ) AS phone,
              s.doe_monitored,
              (SELECT count(*)::int FROM doe_occurrences d
               WHERE lower(trim(d.search_data->>'pessoa')) = lower(trim(p.full_name))) AS doe_mentions_count,
              EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active) AS has_active_login,
              a.status AS account_status
         FROM stakeholders s
         JOIN people p ON p.id=s.person_id
         JOIN organizations o ON o.id=s.organization_id
         LEFT JOIN sectors ssec ON ssec.id=s.sector_id AND ssec.active
         LEFT JOIN access_accounts a ON a.person_id=p.id
         LEFT JOIN professional_profiles pp ON pp.person_id=p.id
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
          AND (p.full_name ILIKE $1 OR o.name ILIKE $1 OR o.code ILIKE $1)`,
      [searchLike],
    );

    const filtered = rows.filter((r) => {
      if (body.scopeFilter === 'doe_active') return r.doe_monitored;
      if (body.scopeFilter === 'doe_inactive') return !r.doe_monitored;
      if (body.scopeFilter === 'current') {
        if (body.doeFilter === 'monitored') return r.doe_monitored;
        if (body.doeFilter === 'inactive') return !r.doe_monitored;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (body.sortBy === 'doe_desc') {
        const diff = b.doe_mentions_count - a.doe_mentions_count;
        if (diff !== 0) return diff;
      } else if (body.sortBy === 'organization') {
        const orgCmp = a.organization_name.localeCompare(b.organization_name, 'pt-BR');
        if (orgCmp !== 0) return orgCmp;
      }
      return a.full_name.localeCompare(b.full_name, 'pt-BR');
    });

    const mapRow = (r: (typeof filtered)[number]): Record<z.infer<typeof stColumnEnum>, string> => ({
      name: r.full_name,
      organization: `${r.organization_code} — ${r.organization_name}`,
      sector: r.sector_code || 'Não informado',
      job_title: r.job_title || 'Stakeholder',
      email: r.email || 'Não informado',
      phone: r.phone || 'Não informado',
      doe_monitored: r.doe_monitored ? 'Monitorado no DOE' : 'Sem monitoramento',
      login_status:
        r.account_status === 'blocked'
          ? 'Bloqueado'
          : r.has_active_login
            ? 'Login ativo'
            : 'Sem login',
    });

    const groups: Array<{ title: string | null; countLabel?: string; rows: string[][] }> = [];
    if (body.groupByOrganization) {
      const byOrg = new Map<string, { name: string; code: string; rows: string[][] }>();
      for (const r of filtered) {
        const key = r.organization_code + '::' + r.organization_name;
        let g = byOrg.get(key);
        if (!g) {
          g = { code: r.organization_code, name: r.organization_name, rows: [] };
          byOrg.set(key, g);
        }
        const m = mapRow(r);
        g.rows.push(body.columns.map((k) => m[k]));
      }
      for (const g of [...byOrg.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))) {
        groups.push({
          title: `${g.code} — ${g.name}`,
          countLabel: `${g.rows.length} ${g.rows.length === 1 ? 'stakeholder' : 'stakeholders'}`,
          rows: g.rows,
        });
      }
    } else {
      groups.push({
        title: null,
        rows: filtered.map((r) => {
          const m = mapRow(r);
          return body.columns.map((k) => m[k]);
        }),
      });
    }

    const scopeLabel =
      body.scopeFilter === 'doe_active'
        ? 'Apenas monitorados no DOE'
        : body.scopeFilter === 'doe_inactive'
          ? 'Apenas sem monitoramento'
          : body.scopeFilter === 'current'
            ? 'Filtros atuais da tela'
            : 'Todos os stakeholders';
    const sortLabel =
      body.sortBy === 'doe_desc'
        ? 'Mais menções no DOE'
        : body.sortBy === 'organization'
          ? 'Por órgão (A–Z)'
          : 'Ordem alfabética (A–Z)';
    const headers = body.columns.map((k) => ST_COL_LABELS[k]);

    if (body.format === 'csv') {
      const buf = buildCsvBuffer(headers, groups, body.groupByOrganization);
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="stakeholders-prgd.csv"')
        .send(buf);
    }

    if (body.format === 'xlsx') {
      const buf = await buildXlsxBuffer(
        'Stakeholders · Rede Institucional PRGD',
        `Escopo: ${scopeLabel} · Ordenação: ${sortLabel} · Total: ${filtered.length}`,
        headers,
        groups,
        body.groupByOrganization,
      );
      return reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        .header('Content-Disposition', 'attachment; filename="stakeholders-prgd.xlsx"')
        .send(buf);
    }

    const pdfBuf = await buildInstitutionalPdfBuffer({
      eyebrow: 'GOVERNO DE PERNAMBUCO · ATI/PE · GRGD',
      title: 'Lista de Stakeholders e Monitoramento DOE',
      subtitle: 'Relatório personalizado gerado pela Plataforma de Relacionamento do Governo Digital',
      filterChips: [scopeLabel, sortLabel, body.groupByOrganization ? 'Agrupado por órgão' : 'Lista única'],
      summaryText: `Total de stakeholders exportados: ${filtered.length}`,
      headers,
      groups,
    });
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', 'attachment; filename="stakeholders-prgd.pdf"')
      .send(pdfBuf);
  });
}
