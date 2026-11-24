import { createHash } from 'node:crypto';
import { ensure } from '../shared/errors.js';
import { validDoeDate } from './doe-contract.js';
export const doeMonitorPath = '/api/integracao/doe/monitoramento/eventos';
export const doeMonitorBodyLimit = 16384;
export const monitorTypes = [
  'execucao_iniciada',
  'documento_localizado',
  'documento_nao_localizado',
  'analise_iniciada',
  'analise_pausada',
  'analise_concluida',
  'falha_coleta_ou_analise',
  'entregas_verificadas',
  'execucao_finalizada',
] as const;
export const monitorCodes = [
  'TEMPO_DA_ETAPA',
  'ACESSO_FONTE_NEGADO',
  'FONTE_INDISPONIVEL',
  'COLETA_OU_ANALISE_FALHOU',
  'FILA_INDISPONIVEL',
] as const;
export type MonitorCounts = {
  ocorrencias: number | null;
  revisoes: number | null;
  confirmadasNaFila: number | null;
  pendentesNaFila: number | null;
  falhasImportacaoNaFila: number | null;
};
export type MonitorEvent = {
  versaoEsquema: 1;
  id: string;
  execucaoId: string;
  sequencia: number;
  registradoEm: string;
  origem: 'actions' | 'local';
  acionamento: 'agendada' | 'manual' | 'nao_informada';
  dataAlvo: string;
  dataPublicacao: string | null;
  tipo: (typeof monitorTypes)[number];
  codigo: (typeof monitorCodes)[number] | null;
  versaoAnalise: string;
  parametrosSha256: string;
  documento: {
    fonte: string | null;
    sha256: string | null;
    paginas: number | null;
    caderno: 'Poder Executivo';
    identificacaoEdicao: null;
    tipoEdicao: 'nao_identificada';
  };
  contagens: MonitorCounts;
  [extra: string]: unknown;
};
// Mesmo algoritmo da referência e84608f7: inclui TODAS as chaves, antes de qualquer projeção.
function canonical(v: unknown): unknown {
  return v !== null && typeof v === 'object'
    ? Array.isArray(v)
      ? v.map(canonical)
      : Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, canonical((v as Record<string, unknown>)[k])]),
        )
    : v;
}
export function monitorEventId(value: Record<string, unknown>) {
  const { id: _id, ...body } = value;
  return (
    'doe-monitor-v1-' +
    createHash('sha256')
      .update(JSON.stringify(canonical(body)))
      .digest('hex')
  );
}
const hex = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const count = (v: unknown) => v === null || (Number.isSafeInteger(v) && Number(v) >= 0);
export function monitorSource(value: unknown): string | null {
  if (value === null) return null;
  const u = new URL(value as string);
  if (
    u.protocol !== 'https:' ||
    u.hostname !== 'diariooficial.cepe.com.br' ||
    u.username ||
    u.password ||
    u.port ||
    u.search ||
    u.hash
  )
    throw Error('Fonte inválida');
  return u.href;
}
export function parseMonitorEvent(value: unknown): MonitorEvent {
  let valid = false;
  try {
    const e = value as MonitorEvent;
    valid = Boolean(
      e &&
        e.versaoEsquema === 1 &&
        /^doe-exec-[0-9a-f-]{36}$/.test(e.execucaoId ?? '') &&
        Number.isSafeInteger(e.sequencia) &&
        e.sequencia >= 1 &&
        monitorTypes.includes(e.tipo) &&
        ['actions', 'local'].includes(e.origem) &&
        ['agendada', 'manual', 'nao_informada'].includes(e.acionamento) &&
        /^\d{4}-\d{2}-\d{2}T.*Z$/.test(e.registradoEm ?? '') &&
        Number.isFinite(Date.parse(e.registradoEm)) &&
        hex(e.versaoAnalise) &&
        hex(e.parametrosSha256) &&
        validDoeDate(e.dataAlvo) &&
        e.dataAlvo &&
        (e.dataPublicacao === null || (validDoeDate(e.dataPublicacao) && e.dataPublicacao)) &&
        (e.codigo === null || monitorCodes.includes(e.codigo)) &&
        e.documento &&
        (e.documento.sha256 === null || hex(e.documento.sha256)) &&
        count(e.documento.paginas) &&
        e.documento.caderno === 'Poder Executivo' &&
        e.documento.identificacaoEdicao === null &&
        e.documento.tipoEdicao === 'nao_identificada' &&
        e.contagens &&
        [
          'ocorrencias',
          'revisoes',
          'confirmadasNaFila',
          'pendentesNaFila',
          'falhasImportacaoNaFila',
        ].every((k) => count(e.contagens[k as keyof MonitorCounts])),
    );
    if (valid) {
      monitorSource(e.documento.fonte);
      valid =
        e.id === monitorEventId(e) && Buffer.byteLength(JSON.stringify(e)) <= doeMonitorBodyLimit;
    }
  } catch {
    valid = false;
  }
  ensure(valid, 400, 'Evento de acompanhamento fora do contrato.', 'DOE_MONITOR_INVALID_CONTRACT');
  return value as MonitorEvent;
}
// Projeção segura para busca/telas. Campos extras do corpo original nunca vão ao navegador.
export type MonitorData = Pick<
  MonitorEvent,
  | 'id'
  | 'execucaoId'
  | 'sequencia'
  | 'registradoEm'
  | 'origem'
  | 'acionamento'
  | 'dataAlvo'
  | 'dataPublicacao'
  | 'tipo'
  | 'codigo'
  | 'versaoAnalise'
  | 'parametrosSha256'
  | 'documento'
  | 'contagens'
> & { demonstracao: boolean; cobertura?: 'parcial' };
export function monitorData(e: MonitorEvent): MonitorData {
  return {
    id: e.id,
    execucaoId: String(e.execucaoId),
    sequencia: e.sequencia,
    registradoEm: new Date(Date.parse(e.registradoEm)).toISOString(),
    origem: e.origem,
    acionamento: e.acionamento,
    dataAlvo: e.dataAlvo,
    dataPublicacao: e.dataPublicacao,
    tipo: e.tipo,
    codigo: e.codigo,
    versaoAnalise: e.versaoAnalise,
    parametrosSha256: e.parametrosSha256,
    documento: {
      fonte: monitorSource(e.documento.fonte),
      sha256: e.documento.sha256,
      paginas: e.documento.paginas,
      caderno: 'Poder Executivo',
      identificacaoEdicao: null,
      tipoEdicao: 'nao_identificada',
    },
    contagens: Object.fromEntries(
      [
        'ocorrencias',
        'revisoes',
        'confirmadasNaFila',
        'pendentesNaFila',
        'falhasImportacaoNaFila',
      ].map((k) => [k, e.contagens[k as keyof MonitorCounts]]),
    ) as MonitorCounts,
    demonstracao: e.demonstracao === true,
    ...(e.tipo === 'analise_concluida' && e.cobertura === 'parcial'
      ? { cobertura: 'parcial' as const }
      : {}),
  };
}
