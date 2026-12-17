import ExcelJS from 'exceljs';
import { InstitutionalDocument, documentDate } from '../shared/institutional-document.js';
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
  labels.push(
    'Situação: ' +
      (venueStatuses[f.status as keyof typeof venueStatuses] ?? 'Ativos e indisponíveis'),
  );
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
    .join(' · ');
const address = (r: Venue) => {
  const street = [r.address, r.address_number, r.address_complement].filter(Boolean).join(', ');
  const cep = r.postal_code?.replace(/^(\d{5})(\d{3})$/, '$1-$2');
  return (
    [street, location(r), cep, r.address_reference].filter(Boolean).join(' · ') || 'Não informado'
  );
};
function venueContacts(r: Venue) {
  const format = (phone: string | null, name: string | null) =>
    [phone?.replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3'), name].filter(Boolean).join(' · ');
  return (
    [
      format(r.contact_phone_1, r.contact_name_1),
      format(r.contact_phone_2, r.contact_name_2),
      r.email,
      r.contact,
    ]
      .filter(Boolean)
      .join('\n') || 'NÃO INFORMADO'
  );
}
const venueType = (r: Venue) => venueCategories[venueCategory(r.nature)];
export async function venuePdf(input: VenueExport) {
  const pdf = new InstitutionalDocument({
    title: 'Comparativo de locais para eventos',
    emissionId: input.emissionId,
    emittedBy: input.emittedBy,
  });
  pdf.paragraph(filterLabels(input.filters).join(' · '));
  pdf.paragraph(
    `${input.rows.length} locais · Confirme a disponibilidade para a data com o local.`,
  );
  if (input.rows.some((r) => [r.capacity, r.chair_count, r.microphone_count].includes(null)))
    pdf.paragraph('— Quantidade não informada.');
  if (input.rows.length)
    pdf.table(
      [
        'Local',
        'Endereço',
        'Capacidade',
        'Cadeiras',
        'Microfones',
        'Recursos confirmados',
        'Contatos',
      ],
      input.rows.map((r) => [
        venueName(r) + '\n' + [venueType(r), venueStatuses[r.status]].join(' · '),
        address(r),
        r.capacity ?? '—',
        r.chair_count ?? '—',
        r.microphone_count ?? '—',
        presentResources(r),
        venueContacts(r),
      ]),
      [140, 164, 68, 58, 70, 132, 138].map((n) => (n * (pdf.doc.page.width - 72)) / 770),
    );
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
    const lines = values.map((value, index) => {
      const width = Math.floor((s.getColumn(index + 1).width ?? 12) * 0.85);
      return String(value ?? '')
        .split('\n')
        .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / width)), 0);
    });
    r.height = Math.min(409, Math.max(32, Math.max(...lines) * 14));
  }
  const summary = sheet(
    'Comparativo',
    [
      'Local',
      'Tipo',
      'Situação',
      'Endereço',
      'Capacidade',
      'Cadeiras',
      'Microfones',
      'Recursos confirmados',
      'Contatos',
    ],
    [30, 13, 19, 36, 13, 11, 13, 42, 38],
  );
  for (const r of input.rows) {
    row(summary, [
      venueName(r),
      venueType(r),
      venueStatuses[r.status],
      address(r),
      r.capacity ?? '—',
      r.chair_count ?? '—',
      r.microphone_count ?? '—',
      presentResources(r),
      venueContacts(r),
    ]);
  }
  if (!input.rows.length) row(summary, ['Nenhum espaço encontrado.']);
  return Buffer.from(await book.xlsx.writeBuffer());
}
