import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ensure } from '../shared/errors.js';

// Compatível com contrato-entrega.mjs e resultado.mjs do monitor no SHA a1496371.
export const doeBodyLimit = 64 * 1024;
export const doeReceivePath = '/api/integracao/doe/ocorrencias';
export const doeTypes = [
  'nomeação',
  'designação',
  'substituição',
  'dispensa',
  'exoneração',
  'retificação',
  'revogação',
  'tornado sem efeito',
  'férias',
  'afastamento',
  'retorno',
  'menção',
  'outro ato',
] as const;
const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => value.trim().length > 0);
export function validDoeDate(value: string) {
  const date = new Date(value + 'T12:00:00Z');
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}
const schema = z.object({
  versaoEsquema: z.literal(1),
  documento: z.object({
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    fonte: text(2000)
      .refine((value) => {
        try {
          const url = new URL(value);
          return url.protocol === 'https:' && !url.username && !url.password;
        } catch {
          return false;
        }
      })
      .nullable(),
    dataPublicacao: z.string().refine(validDoeDate).nullable(),
  }),
  ocorrencia: z.object({
    id: z.string(),
    tema: text(160),
    tipo: z.enum(doeTypes),
    pessoa: text(300),
    funcao: text(2000).nullable(),
    orgao: text(2000).nullable(),
    ato: text(2000).nullable(),
    vigencia: text(2000).nullable(),
    condicao: text(2000).nullable(),
    pagina: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    origemTexto: z.enum(['PDF', 'OCR', 'texto']),
    trecho: text(16000),
    pendencias: z.array(text(2000)).max(20),
    situacao: z.literal('previa_para_conferencia'),
  }),
});
export type DoeDelivery = z.infer<typeof schema>;
const normalize = (value: string) =>
  value
    .normalize('NFC')
    .replace(/\u00ad/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLowerCase();
export function doeOccurrenceId(
  documentHash: string,
  o: Pick<DoeDelivery['ocorrencia'], 'pagina' | 'trecho' | 'pessoa' | 'tipo'>,
) {
  return (
    'doe-v1-' +
    createHash('sha256')
      .update(
        JSON.stringify([
          documentHash,
          o.pagina,
          normalize(o.trecho),
          normalize(o.pessoa),
          normalize(o.tipo),
        ]),
      )
      .digest('hex')
  );
}
export function parseDoeDelivery(value: unknown): DoeDelivery {
  const parsed = schema.safeParse(value);
  ensure(parsed.success, 400, 'Entrega DOE fora do contrato.', 'DOE_INVALID_CONTRACT');
  const data = parsed.data;
  ensure(
    data.ocorrencia.id === doeOccurrenceId(data.documento.sha256, data.ocorrencia) &&
      Buffer.byteLength(JSON.stringify(data)) <= doeBodyLimit,
    400,
    'Entrega DOE fora do contrato.',
    'DOE_INVALID_CONTRACT',
  );
  return data;
}

/** Só a projeção SQL substitui caracteres não representáveis; o JSON original não é alterado. */
export function doeSearchText(value: string) {
  return value.replace(/[\u0000\uD800-\uDFFF]/gu, '\uFFFD');
}
export function doeSearchData(data: DoeDelivery) {
  const o = data.ocorrencia;
  return {
    versaoEsquema: 1,
    externalId: o.id,
    pessoa: doeSearchText(o.pessoa),
    tema: doeSearchText(o.tema),
    tipo: o.tipo,
    orgao: o.orgao === null ? null : doeSearchText(o.orgao),
    ato: o.ato === null ? null : doeSearchText(o.ato),
    dataPublicacao: data.documento.dataPublicacao,
    totalPendencias: o.pendencias.length,
  };
}
