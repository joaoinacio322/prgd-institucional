import { documentBrandHtml, documentBrandCss } from '../shared/institutional-document.js';
/** Indicadores usam inscrições confirmadas; canceladas permanecem separadas. */
export type AttendanceCounts = {
  registered: number;
  present: number;
  absent: number;
  pending: number;
  cancelled: number;
};
export type AttendanceGroup = AttendanceCounts & { id: string; label: string };
export type AttendanceRow = {
  id: string;
  event_id: string;
  organization_id: string;
  sector_id: string;
  event_title: string;
  organization_name: string;
  sector_name: string;
  participant_name: string;
  work_email: string;
  job_title: string;
  status: string;
  attendance_status: string;
  confirmed_at: Date | null;
  consolidated: boolean;
};
export const attendanceLabels: Record<string, string> = {
  present: 'Presente',
  absent: 'Não presente (ausente)',
  pending: 'Aguardando confirmação',
  cancelled: 'Inscrição cancelada',
};
export function summarizeAttendance(rows: AttendanceRow[]) {
  const totals: AttendanceCounts = {
    registered: 0,
    present: 0,
    absent: 0,
    pending: 0,
    cancelled: 0,
  };
  const maps = {
    events: new Map<string, AttendanceGroup>(),
    organizations: new Map<string, AttendanceGroup>(),
    sectors: new Map<string, AttendanceGroup>(),
  };
  for (const r of rows) {
    const counts: AttendanceCounts = {
      registered: Number(r.status === 'confirmed'),
      present: Number(r.attendance_status === 'present'),
      absent: Number(r.attendance_status === 'absent'),
      pending: Number(r.attendance_status === 'pending'),
      cancelled: Number(r.status === 'cancelled'),
    };
    for (const k of Object.keys(totals) as (keyof AttendanceCounts)[]) totals[k] += counts[k];
    for (const [dimension, id, label] of [
      ['events', r.event_id, r.event_title],
      ['organizations', r.organization_id, r.organization_name],
      ['sectors', r.sector_id, r.sector_name + ' · ' + r.organization_name],
    ] as const) {
      const group = maps[dimension].get(id) ?? {
        id,
        label,
        registered: 0,
        present: 0,
        absent: 0,
        pending: 0,
        cancelled: 0,
      };
      for (const k of Object.keys(totals) as (keyof AttendanceCounts)[]) group[k] += counts[k];
      maps[dimension].set(id, group);
    }
  }
  const sorted = (m: Map<string, AttendanceGroup>) =>
    [...m.values()].sort(
      (a, b) =>
        b.registered - a.registered ||
        a.label.localeCompare(b.label, 'pt-BR') ||
        a.id.localeCompare(b.id),
    );
  return {
    totals,
    events: sorted(maps.events),
    organizations: sorted(maps.organizations),
    sectors: sorted(maps.sectors),
  };
}
const escape = (v: unknown) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const date = (v: unknown) =>
  v ? new Date(String(v)).toLocaleString('pt-BR', { timeZone: 'America/Recife' }) : 'Não informado';
const series = [
  ['registered', 'Inscritos', '#244e85'],
  ['present', 'Presentes', '#137a58'],
  ['absent', 'Não presentes', '#ae3845'],
  ['pending', 'Aguardando', '#976200'],
] as const;
function chart(groups: AttendanceGroup[], title: string) {
  const max = Math.max(1, ...groups.map((g) => g.registered));
  return `<section class="chart"><h3>${escape(title)}</h3><p class="legend">Inscritos · Presentes · Não presentes · Aguardando confirmação</p>${groups.length ? groups.map((g) => `<div class="chart-group"><h4>${escape(g.label)}</h4><svg role="img" aria-label="${escape(g.label)}: ${g.registered} inscritos, ${g.present} presentes, ${g.absent} não presentes, ${g.pending} aguardando" viewBox="0 0 700 104">${series.map(([key, label, color], i) => `<text x="0" y="${i * 25 + 15}" font-size="12" fill="#16253c">${label}</text><rect x="120" y="${i * 25 + 2}" width="${(g[key] / max) * 520}" height="16" rx="2" fill="${color}"/><text x="${128 + (g[key] / max) * 520}" y="${i * 25 + 15}" font-size="12" fill="#16253c">${g[key]}</text>`).join('')}</svg></div>`).join('') : '<p>Nenhuma inscrição encontrada com os filtros selecionados.</p>'}</section>`;
}
function breakdown(groups: AttendanceGroup[], title: string) {
  return `<section><h2>${title}</h2><table><thead><tr><th>Unidade</th><th>Inscritos</th><th>Presentes</th><th>Não presentes</th><th>Aguardando</th><th>Canceladas</th><th>Participação</th></tr></thead><tbody>${groups.length ? groups.map((g) => `<tr><td>${escape(g.label)}</td><td>${g.registered}</td><td>${g.present}</td><td>${g.absent}</td><td>${g.pending}</td><td>${g.cancelled}</td><td>${g.registered ? ((100 * g.present) / g.registered).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '0,0'}%</td></tr>`).join('') : '<tr><td colspan="7">Nenhum registro encontrado.</td></tr>'}</tbody></table></section>`;
}
export function institutionalAttendanceReport(input: {
  rows: AttendanceRow[];
  metadata: Record<string, any> | null;
  filters: string[];
  scope: string;
  emissionId: string;
}) {
  const { rows, metadata: e, filters, scope, emissionId } = input;
  const a = summarizeAttendance(rows),
    c = a.totals;
  const partial = rows.some((r) => r.status === 'confirmed' && !r.consolidated);
  const heading = e?.title ?? 'Todos os eventos do acesso';
  const details = [
    'Evento',
    'Participante',
    'E-mail',
    'Órgão',
    'Setor',
    'Cargo',
    'Presença',
    'Confirmada em (Recife)',
    'Relatório',
  ];
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>PRGD — Relatório institucional de participação</title><link rel="stylesheet" href="/api/presencas/impressao.css"></head><body>
  <header>${documentBrandHtml()}<span class="brand">PRGD</span><p>Plataforma de Relacionamento do Governo Digital</p><h1>PRGD — Relatório de participação</h1><p>Relatório institucional detalhado · ${rows.length ? (partial ? 'PARCIAL' : 'CONSOLIDADO') : 'SEM REGISTROS'}</p></header>
  <section><h2>1. Identificação e abrangência</h2><h3>${escape(heading)}</h3>${e ? `<p>${escape(e.description)}</p><dl><dt>Local</dt><dd>${escape(e.location)}</dd><dt>Início</dt><dd>${escape(date(e.starts_at))}</dd><dt>Término</dt><dd>${escape(date(e.ends_at))}</dd>${e.responsible_name !== undefined ? `<dt>Responsável pelo evento</dt><dd>${escape(e.responsible_name ?? 'Não informado')}</dd>` : ''}<dt>Capacidade</dt><dd>${escape(e.capacity)}</dd><dt>Público</dt><dd>${e.audience === 'all' ? 'Público' : 'Restrito'}</dd></dl>` : ''}<p><strong>Emitido em:</strong> ${escape(date(new Date()))} (America/Recife)<br><strong>Identificador da emissão:</strong> ${escape(emissionId)}<br><strong>Escopo:</strong> ${escape(scope)}<br><strong>Filtros:</strong> ${escape(filters.filter(Boolean).join(' · '))}</p></section>
  <section><h2>2. Resumo executivo</h2><div class="indicators">${[
    ['Inscritos', c.registered],
    ['Presentes', c.present],
    ['Não presentes', c.absent],
    ['Aguardando confirmação', c.pending],
    ['Inscrições canceladas', c.cancelled],
    [
      'Participação',
      (c.registered
        ? ((100 * c.present) / c.registered).toLocaleString('pt-BR', {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1,
          })
        : '0,0') + '%',
    ],
  ]
    .map(([label, value]) => `<div><span>${label}</span><strong>${value}</strong></div>`)
    .join(
      '',
    )}</div><p>Inscritos são inscrições confirmadas. Presentes + não presentes + aguardando confirmação = inscritos. Canceladas não entram na taxa de participação. Ausências só são definitivas após o encerramento da presença ou término do evento; antes disso são aguardando confirmação.</p><p>${partial ? 'Resultados parciais: as confirmações ainda podem alterar os indicadores.' : rows.length ? 'Resultados consolidados para as inscrições confirmadas deste recorte.' : 'Não há inscrições para os filtros selecionados; os indicadores são zero.'} Cada registro corresponde a uma inscrição; no conjunto de eventos, uma pessoa pode constar mais de uma vez.</p></section>
  <section><h2>3. Indicadores gráficos</h2>${chart([{ id: 'total', label: heading, ...c }], 'Participação no recorte selecionado')}${chart(e ? a.organizations : a.events, e ? 'Distribuição por órgão' : 'Comparativo por evento')}</section>
  <section class="distribution"><h2>4. Distribuição institucional</h2>${breakdown(a.organizations, 'Órgãos')}${breakdown(a.sectors, 'Setores por órgão')}</section>
  <section class="participants"><h2>5. Relação detalhada dos participantes</h2><p>${rows.length} registros. Inclui todas as inscrições dos filtros informados, independentemente da paginação da tela.</p><table><thead><tr>${details.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map((r) => `<tr>${[r.event_title, r.participant_name, r.work_email, r.organization_name, r.sector_name, r.job_title, attendanceLabels[r.attendance_status], r.confirmed_at ? date(r.confirmed_at) : '—', r.consolidated ? 'Consolidado' : 'Parcial'].map((v) => `<td>${escape(v)}</td>`).join('')}</tr>`).join('') : '<tr><td colspan="9">Nenhuma inscrição encontrada com estes filtros.</td></tr>'}</tbody></table></section>
  <section><h2>6. Critérios e conferência</h2><p>Órgão e setor refletem o histórico da inscrição. Os filtros e as permissões de quem emitiu se aplicam aos indicadores, gráficos e relação nominal. O código de confirmação e os segredos do evento não integram este documento. A preparação desta emissão é registrada na auditoria do sistema.</p><p>Responsável pela conferência: ____________________________________________________</p><p>Data da conferência: ____________________</p></section><footer>PRGD · Relatório institucional de participação · Emissão ${escape(emissionId)}</footer></body></html>`;
}
export const attendancePrintCss = `${documentBrandCss}

@page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font:12px Arial,sans-serif;line-height:1.45;color:#16253c;margin:24px}header{border-bottom:3px solid #244e85;padding-bottom:12px}header p{margin:3px 0}.brand{font-size:25px;font-weight:bold;color:#244e85}h1{font-size:24px;margin:8px 0}h2{font-size:17px;margin-top:24px}h3{font-size:14px}h4{margin:4px 0}p,dd{overflow-wrap:anywhere}dl{display:grid;grid-template-columns:150px 1fr;gap:4px}dt{font-weight:bold}dd{margin:0}.indicators{display:grid;grid-template-columns:repeat(6,1fr);gap:10px}.indicators div{border:1px solid #bbc4d0;padding:10px}.indicators span{display:block;font-size:11px}.indicators strong{font-size:24px;display:block}.chart{border:1px solid #bbc4d0;padding:12px;margin:12px 0}.chart-group{break-inside:avoid;margin:12px 0}.chart svg{display:block;width:100%;max-width:700px;height:auto}.legend{font-size:11px;color:#46556b}table{border-collapse:collapse;width:100%;font-size:10px}th,td{border:1px solid #bbc4d0;padding:6px;text-align:left;overflow-wrap:anywhere}th{background:#eef2f8}thead{display:table-header-group}tr,.indicators{break-inside:avoid}.distribution{break-before:page}footer{border-top:1px solid #bbc4d0;margin-top:24px;padding-top:10px;font-size:10px}h2,h3,h4{break-after:avoid}@media print{body{margin:0}a{color:inherit}svg{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
`;
