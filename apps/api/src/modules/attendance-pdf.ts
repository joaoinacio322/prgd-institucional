import { InstitutionalDocument, documentDate } from '../shared/institutional-document.js';
import { summarizeAttendance, attendanceLabels, type AttendanceRow } from './attendance-report.js';
export async function attendancePdf(input: {
  rows: AttendanceRow[];
  metadata: Record<string, any> | null;
  filters: string[];
  scope: string;
  emissionId: string;
  emittedBy: string;
}) {
  const { rows, metadata: e } = input,
    a = summarizeAttendance(rows),
    c = a.totals;
  const pdf = new InstitutionalDocument({
    title: 'Relatório de participação',
    emissionId: input.emissionId,
    emittedBy: input.emittedBy,
  });
  const width = pdf.doc.page.width - 72;
  const partial = rows.some((r) => r.status === 'confirmed' && !r.consolidated);
  pdf.heading(e?.title ?? 'Todos os eventos do acesso');
  pdf.paragraph(
    `Relatório ${!rows.length ? 'sem registros' : partial ? 'parcial' : 'consolidado'} · ${input.scope}`,
  );
  pdf.paragraph(input.filters.filter(Boolean).join(' · '));
  if (e) {
    pdf.paragraph(e.description ?? '');
    pdf.table(
      ['Informação', 'Evento'],
      [
        ['Local', e.location],
        ['Início', documentDate(e.starts_at)],
        ['Término', e.ends_at ? documentDate(e.ends_at) : 'Não informado'],
        ['Capacidade', e.capacity],
        ['Público', e.audience === 'all' ? 'Público' : 'Restrito'],
        ...(e.responsible_name !== undefined ? [['Responsável', e.responsible_name]] : []),
      ],
      [140, width - 140],
    );
  }
  pdf.heading('Resumo de participação');
  pdf.table(
    ['Inscritos', 'Presentes', 'Não presentes', 'Aguardando', 'Canceladas', 'Participação'],
    [
      [
        c.registered,
        c.present,
        c.absent,
        c.pending,
        c.cancelled,
        (c.registered ? (100 * c.present) / c.registered : 0).toLocaleString('pt-BR', {
          maximumFractionDigits: 1,
        }) + '%',
      ],
    ],
    Array(6).fill(width / 6),
  );
  pdf.paragraph(
    'Inscritos são inscrições confirmadas. Canceladas não entram na taxa de participação. Ausências só são definitivas após o encerramento da presença ou término do evento. Cada registro corresponde a uma inscrição; uma pessoa pode constar em mais de um evento.',
  );
  if (partial)
    pdf.paragraph('Resultados parciais: as confirmações ainda podem alterar os indicadores.');
  pdf.heading('Indicadores por ' + (e ? 'órgão' : 'evento'));
  const groups = e ? a.organizations : a.events;
  for (const g of groups) {
    pdf.ensure(55);
    const doc = pdf.doc,
      y = doc.y,
      total = g.registered || 1;
    doc.font('Regular').fontSize(8).text(g.label, 36, y, { width });
    const barY = doc.y + 5;
    let x = 36;
    for (const [n, color] of [
      [g.present, '#28816d'],
      [g.absent, '#c85757'],
      [g.pending, '#dba934'],
    ] as const) {
      if (n) {
        const w = (width * n) / total;
        doc.rect(x, barY, w, 10).fill(color);
        x += w;
      }
    }
    doc.y = barY + 15;
    pdf.paragraph(
      `${g.present} presentes · ${g.absent} não presentes · ${g.pending} aguardando · ${g.cancelled} canceladas`,
    );
  }
  for (const [title, items] of [
    ['Distribuição por órgão', a.organizations],
    ['Distribuição por setor', a.sectors],
  ] as const) {
    pdf.heading(title);
    pdf.table(
      ['Identificação', 'Inscritos', 'Presentes', 'Não presentes', 'Aguardando', 'Canceladas'],
      items.map((g) => [g.label, g.registered, g.present, g.absent, g.pending, g.cancelled]),
      [width * 0.4, ...Array(5).fill(width * 0.12)],
    );
  }
  pdf.heading('Relação detalhada dos participantes');
  pdf.paragraph(
    `${rows.length} registros. Inclui todas as inscrições dos filtros e do escopo de quem emitiu, independentemente da paginação da tela.`,
  );
  pdf.table(
    [
      'Evento',
      'Participante',
      'E-mail',
      'Órgão',
      'Setor',
      'Cargo',
      'Presença',
      'Confirmada em (Recife)',
      'Relatório',
    ],
    rows.map((r) => [
      r.event_title,
      r.participant_name,
      r.work_email,
      r.organization_name,
      r.sector_name,
      r.job_title,
      attendanceLabels[r.attendance_status],
      r.confirmed_at ? documentDate(r.confirmed_at) : '—',
      r.consolidated ? 'Consolidado' : 'Parcial',
    ]),
    [1.1, 1.2, 1.25, 1, 0.9, 1, 1.1, 1, 0.85].map((n) => (width * n) / 9.4),
  );
  if (!rows.length) pdf.paragraph('Nenhuma inscrição encontrada com estes filtros.');
  pdf.heading('Critérios e conferência');
  pdf.paragraph(
    'Órgão e setor refletem o histórico da inscrição. Os filtros e as permissões de quem emitiu se aplicam aos indicadores, gráficos e relação nominal. A emissão é registrada na auditoria do sistema.',
  );
  pdf.paragraph(
    'Responsável pela conferência: _________________________________________\nData da conferência: ____________________',
  );
  return pdf.finish();
}
