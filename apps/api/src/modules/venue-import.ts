import { createHash } from 'node:crypto';
import { venueBody, venueIdentity, type VenueData } from './venue-contract.js';
import { ensure } from '../shared/errors.js';
export const venueImportHeaders = [
  'Local',
  'Espaço',
  'Bairro',
  'Capacidade',
  'Fotos',
  'Cadeiras',
  'Quantidade',
  'Tipos',
  'Tipos de uso',
  'Medidas do espaço',
  'Palco',
  'Medidas',
  'Sonorização',
  'Microfone',
  'Quantidade',
  'Tela',
  'Projetor',
  'Wifi',
  'Climatização',
  'Espaço para coffee break',
  'Operador',
  'Contato',
  'E-mail',
];
const normalize = (s: string) =>
  s.normalize('NFKD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
export const sourceDigest = (s: string) => createHash('sha256').update(s).digest('hex');
/** CSV UTF-8: vírgula/ponto e vírgula, aspas duplicadas e quebras dentro de célula. */
export function parseVenueCsv(csv: string) {
  ensure(Buffer.byteLength(csv, 'utf8') <= 262144, 413, 'A planilha CSV deve ter até 256 KiB.');
  csv = csv.replace(/^\uFEFF/, '');
  const first = csv.split(/\r?\n/, 1)[0],
    delimiter = first.includes(';') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false,
    afterQuote = false;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (quoted) {
      if (c === '"' && csv[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        afterQuote = true;
      } else cell += c;
    } else if (c === delimiter) {
      row.push(cell);
      cell = '';
      afterQuote = false;
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && csv[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      afterQuote = false;
      ensure(rows.length <= 202, 422, 'Importe até 200 espaços por arquivo.');
    } else if (c === '"') {
      ensure(!cell && !afterQuote, 400, 'Aspas inválidas no CSV.');
      quoted = true;
    } else {
      ensure(!afterQuote, 400, 'Confira as aspas e separadores do CSV.');
      cell += c;
    }
  }
  ensure(!quoted, 400, 'Uma célula do CSV ficou com aspas abertas.');
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const header = (rows.shift() ?? []).map(normalize);
  const expected = venueImportHeaders.map(normalize);
  ensure(
    header.length === expected.length && header.every((h, i) => h === expected[i]),
    400,
    'Use o CSV da aba Espaços, com as 23 colunas originais, incluindo as duas colunas Quantidade.',
  );
  const seen = new Map<string, string>();
  const parsed = rows
    .map((r, i) => ({ r, rowNumber: i + 2 }))
    .filter(({ r }) => r.some((s) => s.trim()))
    .map(({ r, rowNumber }) => {
      const warnings: string[] = [],
        issues: string[] = [];
      if (r.length > 23) issues.push('Há colunas além do cabeçalho.');
      const value = (n: number) => {
        const v = r[n]?.trim();
        return !v ||
          ['-', '—', 'n/a', 'n/d', 'nao informado', 'nao informada'].includes(normalize(v))
          ? null
          : v;
      };
      const bool = (n: number, label: string): boolean | null => {
        const v = normalize(value(n) ?? '');
        if (['sim', 's', 'true', 'verdadeiro', 'x', '✓'].includes(v)) return true;
        if (['nao', 'n', 'false', 'falso'].includes(v)) return false;
        if (v && !['-', '—', 'nao informado'].includes(v))
          warnings.push(`${label}: valor a conferir (${value(n)}).`);
        return null;
      };
      const integer = (n: number, label: string): number | null => {
        const v = value(n);
        if (!v || ['-', '—'].includes(v)) return null;
        const numeric = /^\d{1,3}(\.\d{3})+$/.test(v) ? v.replaceAll('.', '') : v;
        if (/^\d+$/.test(numeric) && Number(numeric) <= 1000000) return Number(numeric);
        warnings.push(`${label}: valor a conferir (${v}).`);
        return null;
      };
      let photo = value(4),
        email = value(22);
      if (photo) {
        try {
          const u = new URL(photo);
          if (u.protocol !== 'https:' || u.username || u.password) throw Error();
        } catch {
          warnings.push('Link de fotos a conferir: ' + photo);
          photo = null;
        }
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        warnings.push('E-mail a conferir: ' + email);
        email = null;
      }
      const input = {
        name: value(0) ?? '',
        space: value(1) ?? '',
        neighborhood: value(2),
        capacity: integer(3, 'Capacidade'),
        photos_url: photo,
        chair_count: integer(6, 'Quantidade de cadeiras'),
        chair_type: value(7),
        usage: value(8),
        dimensions: value(9),
        stage_dimensions: value(11),
        microphone_count: integer(14, 'Quantidade de microfones'),
        contact: value(21),
        email,
        resources: {
          cadeiras: bool(5, 'Cadeiras'),
          palco: bool(10, 'Palco'),
          som: bool(12, 'Som'),
          microfone: bool(13, 'Microfone'),
          tela: bool(15, 'Tela'),
          projetor: bool(16, 'Projetor'),
          internet: bool(17, 'Wi-Fi'),
          ar_condicionado: bool(18, 'Climatização'),
          coffee_break: bool(19, 'Coffee break'),
          operador: bool(20, 'Operador'),
        },
        notes: null as string | null,
      };
      for (const [resource, field, flagColumn, countColumn, label] of [
        ['cadeiras', 'chair_count', 5, 6, 'Cadeiras'],
        ['microfone', 'microphone_count', 13, 14, 'Microfones'],
      ] as const) {
        const flag = input.resources[resource],
          n = input[field];
        if (n !== null && ((flag !== true && n > 0) || (flag === true && n === 0))) {
          warnings.push(
            `${label}: disponibilidade (${value(flagColumn) ?? 'não informada'}) e quantidade (${value(countColumn)}) incompatíveis; confirmar ambos.`,
          );
          input.resources[resource] = null;
          input[field] = null;
        }
      }
      if (warnings.length) input.notes = 'Conferir dados da planilha:\n' + warnings.join('\n');
      const result = venueBody.safeParse(input);
      if (!result.success)
        issues.push(
          ...result.error.issues.map(
            (e) =>
              (String(e.path[0]) === 'name'
                ? 'Nome do local'
                : String(e.path[0]) === 'space'
                  ? 'Ambiente'
                  : String(e.path[0]) === 'chair_count'
                    ? 'Quantidade de cadeiras'
                    : String(e.path[0]) === 'microphone_count'
                      ? 'Quantidade de microfones'
                      : 'Dados do espaço') +
              ': ' +
              e.message,
          ),
        );
      const data = result.success ? result.data : null;
      const identity = data ? venueIdentity(data) : null;
      const importKey = data
        ? sourceDigest(
            'espacos-csv-v1:' +
              JSON.stringify(
                [data.name, data.space, data.neighborhood].map((s) => normalize(s ?? '')),
              ),
          )
        : null;
      const duplicate = Boolean(importKey && seen.has(importKey));
      if (importKey) {
        const fingerprint = JSON.stringify(data);
        if (duplicate && seen.get(importKey) !== fingerprint)
          issues.push(
            'Identificação repetida com dados diferentes. Confira o CSV antes de importar.',
          );
        else if (!duplicate) seen.set(importKey, fingerprint);
      }
      return {
        rowNumber,
        sourceName: value(0) ?? '',
        sourceSpace: value(1) ?? '',
        data,
        identity,
        importKey,
        warnings,
        issues,
        duplicate,
        exists: false,
      };
    });
  ensure(parsed.length > 0, 400, 'A planilha não contém espaços preenchidos.');
  ensure(parsed.length <= 200, 422, 'Importe até 200 espaços por arquivo.');
  return { sourceHash: sourceDigest(csv), rows: parsed };
}
export type VenueImportRow = ReturnType<typeof parseVenueCsv>['rows'][number];
