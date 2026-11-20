import ExcelJS from 'exceljs';
import {
  InstitutionalDocument,
  documentDate,
  displayValue,
} from '../shared/institutional-document.js';
import {
  venueResources,
  venueNatures,
  venueCategories,
  venueCategory,
  venueStatuses,
  resourceKeys,
  type Venue,
} from './venue-contract.js';
export type VenueExport = {
  rows: Venue[];
  emissionId: string;
  emittedBy: string;
  filters: Record<string, unknown>;
};
export const resourceLabel = (v: boolean | null | undefined) =>
  v === true ? 'Sim' : v === false ? 'Não' : 'Não informado';
function filterLabels(f: Record<string, unknown>) {
  const labels: string[] = [];
  for (const [key, label] of Object.entries({
    q: 'Busca',
    municipality: 'Município',
    administrator: 'Administração',
    capacityMin: 'Capacidade mínima',
    chairsMin: 'Cadeiras mínimas',
  }))
    if (f[key] !== undefined && f[key] !== '') labels.push(label + ': ' + f[key]);
  if (f.nature)
    labels.push('Tipo: ' + venueCategories[venueCategory(f.nature as keyof typeof venueNatures)]);
  labels.push('Situação: ' + (venueStatuses[f.status as keyof typeof venueStatuses] ?? 'Todas'));
  const resources = String(f.resources ?? '')
    .split(',')
    .filter(Boolean);
  if (resources.length)
    labels.push(
      'Recursos exigidos: ' +
        resources.map((k) => venueResources[k as keyof typeof venueResources]).join(', '),
    );
  return labels;
}
const presentResources = (r: Venue) =>
  resourceKeys
    .filter((k) => r.resources[k] === true)
    .map((k) => venueResources[k])
    .join(' · ') || 'Nenhum recurso confirmado';
const venueName = (r: Venue) => (r.name === r.space ? r.name : r.name + ' — ' + r.space);
const location = (r: Venue) =>
  [r.neighborhood, [r.municipality, r.state].filter(Boolean).join(' - ')]
    .filter(Boolean)
    .join(' · ') || 'Não informado';
const addressFields = (r: Venue) => ({
  Endereço: [r.address, r.address_number].filter(Boolean).join(', '),
  CEP: r.postal_code?.replace(/^(\d{5})(\d{3})$/, '$1-$2'),
  'Ponto de referência': r.address_reference,
  Tipo: venueCategories[venueCategory(r.nature)],
});
export async function venuePdf(input: VenueExport) {
  const pdf = new InstitutionalDocument({
    title: 'Comparativo de locais para eventos',
    emissionId: input.emissionId,
    emittedBy: input.emittedBy,
  });
  pdf.paragraph(filterLabels(input.filters).join(' · '));
  pdf.paragraph(
    `${input.rows.length} espaços. Informações do cadastro; a disponibilidade para uma data depende de confirmação com a administração do local. Não informado significa dado ainda não conferido.`,
  );
  pdf.table(
    [
      'Local',
      'Bairro / município',
      'Capacidade',
      'Cadeiras',
      'Microfones',
      'Recursos confirmados',
      'Situação',
    ],
    input.rows.map((r) => [
      venueName(r),
      location(r),
      r.capacity,
      r.chair_count,
      r.microphone_count,
      presentResources(r),
      venueStatuses[r.status],
    ]),
    [170, 102, 68, 55, 60, 165, 150].map((n) => (n * (pdf.doc.page.width - 72)) / 770),
  );
  for (const r of input.rows) {
    pdf.heading(venueName(r));
    pdf.table(
      ['Informação', 'Dados do espaço'],
      Object.entries({
        'Bairro / município': location(r),
        ...addressFields(r),
        Capacidade: r.capacity,
        'Quantidade de cadeiras': r.chair_count,
        'Tipo de cadeira': r.chair_type,
        'Tipos de uso': r.usage,
        'Medidas do espaço': r.dimensions,
        'Medidas do palco': r.stage_dimensions,
        'Quantidade de microfones': r.microphone_count,
        'Link de fotos': r.photos_url,
        'Contato institucional': r.contact,
        'E-mail': r.email,
        Situação: venueStatuses[r.status],
        'Última atualização': documentDate(r.updated_at),
      }),
      [160, pdf.doc.page.width - 232],
    );
    pdf.table(
      ['Recurso', 'Disponibilidade informada'],
      resourceKeys.map((k) => [venueResources[k], resourceLabel(r.resources[k])]),
      [300, pdf.doc.page.width - 372],
    );
    if (r.notes) {
      pdf.heading('Observações');
      pdf.paragraph(r.notes);
    }
  }
  if (!input.rows.length) pdf.paragraph('Nenhum espaço encontrado para esta seleção.');
  return pdf.finish();
}
export async function venueWorkbook(input: VenueExport) {
  const book = new ExcelJS.Workbook();
  book.creator = 'ATI / GRGD — PRGD';
  book.created = new Date();
  book.subject = 'Comparativo de locais e recursos';
  function sheet(name: string, headers: string[], widths: number[]) {
    const s = book.addWorksheet(name, {
      views: [{ state: 'frozen', ySplit: 6, xSplit: 2 }],
      pageSetup: {
        paperSize: 9,
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        printTitlesRow: '1:6',
        margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
      },
    });
    const end = s.getColumn(headers.length).letter;
    for (let row = 1; row <= 4; row++) s.mergeCells(`A${row}:${end}${row}`);
    s.getCell('A1').value = 'ATI / GRGD — PRGD';
    s.getCell('A2').value = 'Comparativo de locais para eventos';
    s.getCell('A3').value = filterLabels(input.filters).join(' · ');
    s.getCell('A4').value =
      `${documentDate(book.created!)} (Recife) · ${input.emittedBy} · Emissão ${input.emissionId}`;
    s.getRow(1).font = { name: 'Calibri', bold: true, size: 15, color: { argb: 'FF084C94' } };
    s.getRow(2).font = { name: 'Calibri', bold: true, size: 13 };
    s.getRow(3).height = 32;
    s.getRow(3).alignment = { wrapText: true, vertical: 'middle' };
    s.getRow(6).values = headers;
    s.getRow(6).height = 30;
    s.getRow(6).eachCell((c) => {
      c.font = { name: 'Calibri', bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF084C94' } };
      c.alignment = { wrapText: true, vertical: 'middle' };
    });
    widths.forEach((width, i) => {
      s.getColumn(i + 1).width = width;
    });
    s.autoFilter = { from: { row: 6, column: 1 }, to: { row: 6, column: headers.length } };
    s.headerFooter.oddFooter = '&LATI / GRGD · PRGD&R Página &P de &N';
    return s;
  }
  function row(s: ExcelJS.Worksheet, values: ExcelJS.CellValue[]) {
    const r = s.addRow(values);
    r.alignment = { wrapText: true, vertical: 'top' };
    r.font = { name: 'Calibri', size: 10 };
    r.eachCell({ includeEmpty: true }, (c) => {
      c.border = { bottom: { style: 'hair', color: { argb: 'FFD7DFE9' } } };
    });
    r.height = Math.min(
      409,
      Math.max(32, ...values.map((v) => Math.ceil(String(v ?? '').length / 45) * 14)),
    );
  }
  const summary = sheet(
    'Comparativo',
    [
      'Local',
      'Bairro / município',
      'Capacidade',
      'Cadeiras',
      'Microfones',
      'Recursos confirmados',
      'Situação',
    ],
    [38, 28, 14, 14, 14, 64, 24],
  );
  const resources = sheet(
    'Recursos',
    ['Local', ...resourceKeys.map((k) => venueResources[k])],
    [38, ...resourceKeys.map(() => 22)],
  );
  const details = sheet('Detalhes', ['Local', 'Informação', 'Valor'], [38, 30, 90]);
  for (const r of input.rows) {
    row(summary, [
      venueName(r),
      location(r),
      r.capacity ?? 'Não informado',
      r.chair_count ?? 'Não informado',
      r.microphone_count ?? 'Não informado',
      presentResources(r),
      venueStatuses[r.status],
    ]);
    row(resources, [venueName(r), ...resourceKeys.map((k) => resourceLabel(r.resources[k]))]);
    for (const [label, value] of Object.entries({
      ...addressFields(r),
      'Tipo de cadeira': r.chair_type,
      'Tipos de uso': r.usage,
      'Medidas do espaço': r.dimensions,
      'Medidas do palco': r.stage_dimensions,
      'Contato institucional': r.contact,
      'E-mail': r.email,
      'Link de fotos': r.photos_url,
      Observações: r.notes,
      'Atualizado em': documentDate(r.updated_at),
    }))
      row(details, [venueName(r), label, displayValue(value)]);
  }
  if (!input.rows.length) row(summary, ['Nenhum espaço encontrado.']);
  return Buffer.from(await book.xlsx.writeBuffer());
}
