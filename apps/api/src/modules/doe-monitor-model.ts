import type { MonitorData, MonitorEvent } from './doe-monitor-contract.js';
export type MonitorStatus =
  | 'iniciada'
  | 'localizado'
  | 'andamento'
  | 'interrompida'
  | 'concluida'
  | 'nao_localizada'
  | 'atencao'
  | 'nao_informada';
export type MonitorPublication = {
  key: string;
  dataPublicacao: string | null;
  documento: MonitorEvent['documento'];
  status: MonitorStatus;
  cobertura?: 'parcial';
  ocorrencias: number | null;
  revisoes: number | null;
  codigo: MonitorEvent['codigo'];
  lastRegisteredAt: string;
};
export type MonitorSummary = {
  executionId: string;
  dataAlvo: string;
  origem: MonitorEvent['origem'];
  acionamento: MonitorEvent['acionamento'];
  startedAt: string | null;
  lastRegisteredAt: string;
  startKnown: boolean;
  sortEpoch: number;
  workedDates: string[];
  status: MonitorStatus;
  hasResults: boolean | null;
  attention: boolean;
  stageFinished: boolean;
  demonstracao: boolean;
  conflictingSequence: boolean;
  inconsistentContext: boolean;
  publications: MonitorPublication[];
};
export function summarizeMonitor(input: MonitorData[]): MonitorSummary {
  const events = [...input].sort(
    (a, b) =>
      a.sequencia - b.sequencia ||
      Date.parse(a.registradoEm) - Date.parse(b.registradoEm) ||
      a.id.localeCompare(b.id),
  );
  const first = events.find((e) => e.tipo === 'execucao_iniciada') ?? events[0];
  const starts = events.filter((e) => e.tipo === 'execucao_iniciada');
  const anchor = (starts.length ? starts : events).reduce(
    (min, e) => Math.min(min, Date.parse(e.registradoEm)),
    Infinity,
  );
  const publications = new Map<string, MonitorPublication>();
  let active: string | undefined;
  for (const e of events) {
    if (['execucao_iniciada', 'execucao_finalizada', 'entregas_verificadas'].includes(e.tipo))
      continue;
    const explicit = e.documento.sha256
      ? 'sha:' + e.documento.sha256
      : e.documento.fonte
        ? 'fonte:' + e.documento.fonte
        : null;
    // A análise da referência omite fonte/hash em início/pausa. Vincular pelo contexto sequencial
    // do documento localizado, nunca somente pela data; outro documento abre outro contexto.
    const current = active ? publications.get(active) : undefined;
    let key =
      explicit ?? (current && current.dataPublicacao === e.dataPublicacao ? active : undefined);
    if (e.tipo === 'documento_nao_localizado') key = 'nao-localizado:' + e.id;
    if (!key) key = 'nao-identificado:' + e.id;
    let p = publications.get(key);
    if (!p) {
      p = {
        key,
        dataPublicacao: e.dataPublicacao,
        documento: { ...e.documento },
        status: 'nao_informada',
        ocorrencias: null,
        revisoes: null,
        codigo: null,
        lastRegisteredAt: e.registradoEm,
      };
      publications.set(key, p);
    }
    p.lastRegisteredAt = e.registradoEm;
    if (e.documento.fonte !== null) p.documento.fonte = e.documento.fonte;
    if (e.documento.sha256 !== null) p.documento.sha256 = e.documento.sha256;
    if (e.documento.paginas !== null) p.documento.paginas = e.documento.paginas;
    if (e.tipo === 'documento_localizado') {
      p.status = 'localizado';
      active = key;
    }
    if (
      e.tipo === 'analise_iniciada' ||
      e.tipo === 'analise_pausada' ||
      e.tipo === 'analise_concluida'
    ) {
      p.status =
        e.tipo === 'analise_iniciada'
          ? 'andamento'
          : e.tipo === 'analise_pausada'
            ? 'interrompida'
            : 'concluida';
      if (e.cobertura === 'parcial') p.cobertura = e.cobertura;
      else delete p.cobertura;
      p.ocorrencias = e.contagens.ocorrencias;
      p.revisoes = e.contagens.revisoes;
      p.codigo = e.codigo;
      active = e.tipo === 'analise_concluida' ? undefined : key;
    }
    if (e.tipo === 'documento_nao_localizado') {
      p.status = 'nao_localizada';
      p.codigo = e.codigo;
      active = undefined;
    }
    if (e.tipo === 'falha_coleta_ou_analise') {
      p.status = 'atencao';
      p.codigo = e.codigo;
      active = undefined;
    }
  }
  const pubs = [...publications.values()];
  const conflictingSequence = new Set(events.map((e) => e.sequencia)).size !== events.length;
  const inconsistentContext =
    new Set(
      events.map((e) =>
        JSON.stringify([
          e.dataAlvo,
          e.origem,
          e.acionamento,
          e.versaoAnalise,
          e.parametrosSha256,
          e.demonstracao,
        ]),
      ),
    ).size > 1;
  const queue = [...events].reverse().find((e) => e.tipo === 'entregas_verificadas');
  const stageFinished = events.at(-1)?.tipo === 'execucao_finalizada';
  let status: MonitorStatus = starts.length ? 'iniciada' : 'nao_informada';
  if (pubs.length)
    status = pubs.every((p) => p.status === 'concluida')
      ? 'concluida'
      : pubs.some((p) => p.status === 'atencao')
        ? 'atencao'
        : pubs.some((p) => p.status === 'interrompida')
          ? 'interrompida'
          : pubs.some((p) => p.status === 'andamento')
            ? 'andamento'
            : pubs.some((p) => p.status === 'nao_localizada')
              ? 'nao_localizada'
              : 'localizado';
  if (conflictingSequence || inconsistentContext) status = 'atencao';
  const hasResults = pubs.some((p) => (p.ocorrencias ?? 0) > 0 || (p.revisoes ?? 0) > 0)
    ? true
    : pubs.length > 0 &&
        pubs.every(
          (p) =>
            p.status === 'concluida' && !p.cobertura && p.ocorrencias === 0 && p.revisoes === 0,
        ) &&
        !conflictingSequence &&
        !inconsistentContext
      ? false
      : null;
  return {
    executionId: first.execucaoId,
    dataAlvo: first.dataAlvo,
    origem: first.origem,
    acionamento: first.acionamento,
    startedAt: starts.length ? new Date(anchor).toISOString() : null,
    lastRegisteredAt: events.at(-1)!.registradoEm,
    startKnown: starts.length > 0,
    sortEpoch: anchor,
    workedDates: [
      ...new Set(events.flatMap((e) => (e.dataPublicacao ? [e.dataPublicacao] : []))),
    ].sort(),
    status,
    hasResults,
    stageFinished,
    conflictingSequence,
    inconsistentContext,
    demonstracao: events.some((e) => e.demonstracao),
    publications: pubs,
    attention:
      !starts.length ||
      conflictingSequence ||
      inconsistentContext ||
      ['interrompida', 'nao_localizada', 'atencao'].includes(status) ||
      (stageFinished && status !== 'concluida') ||
      pubs.some(
        (p) =>
          p.status === 'concluida' &&
          (p.cobertura === 'parcial' ||
            p.ocorrencias === null ||
            p.revisoes === null ||
            p.revisoes > 0),
      ) ||
      Boolean(queue?.codigo) ||
      (queue?.contagens.pendentesNaFila ?? 0) > 0 ||
      (queue?.contagens.falhasImportacaoNaFila ?? 0) > 0,
  };
}
