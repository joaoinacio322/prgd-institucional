import { useEffect, useState } from 'react';
import { api } from '../api';
import { DateInput } from '../components/LocalizedInputs';
import { Empty, ErrorNotice, formatDate } from '../components/Interface';
import { usePagedSearch } from '../components/usePagedSearch';
import PaginationBar, { usePagination } from '../components/PaginationBar';
import V4Dialog from '../components/V4Dialog';
import DoeMonitorReviews from './DoeMonitorReviews';

type Status =
  | 'iniciada'
  | 'localizado'
  | 'andamento'
  | 'interrompida'
  | 'concluida'
  | 'nao_localizada'
  | 'atencao'
  | 'nao_informada';

type Document = {
  fonte: string | null;
  sha256: string | null;
  paginas: number | null;
  caderno: string;
  tipoEdicao: 'nao_identificada';
};

type Publication = {
  key: string;
  dataPublicacao: string | null;
  documento: Document;
  status: Status;
  cobertura?: 'parcial';
  ocorrencias: number | null;
  revisoes: number | null;
  codigo: string | null;
  receivedOccurrences: number | null;
  lastRegisteredAt: string;
};

type Run = {
  id: string;
  executionId: string;
  dataAlvo: string;
  origem: string;
  acionamento: string;
  startedAt: string | null;
  lastRegisteredAt: string;
  lastReceivedAt: string;
  startKnown: boolean;
  workedDates: string[];
  status: Status;
  hasResults: boolean | null;
  attention: boolean;
  stageFinished: boolean;
  demonstracao: boolean;
  conflictingSequence: boolean;
  inconsistentContext: boolean;
  publications: Publication[];
};

type Event = {
  id: string;
  execucaoId: string;
  sequencia: number;
  registradoEm: string;
  receivedAt: string;
  origem: string;
  acionamento: string;
  dataAlvo: string;
  dataPublicacao: string | null;
  tipo: string;
  cobertura?: 'parcial';
  codigo: string | null;
  versaoAnalise: string;
  parametrosSha256: string;
  documento: Document;
  contagens: {
    ocorrencias: number | null;
    revisoes: number | null;
    confirmadasNaFila: number | null;
    pendentesNaFila: number | null;
    falhasImportacaoNaFila: number | null;
  };
  demonstracao: boolean;
};

type Overview = {
  latest: Run | null;
  queue: Event | null;
  totals: { execucoes: number; atencao: number };
};

const labels: Record<Status, string> = {
  iniciada: 'Verificação iniciada',
  localizado: 'Diário localizado',
  andamento: 'Leitura em andamento',
  interrompida: 'Leitura interrompida; progresso preservado',
  concluida: 'Leitura concluída',
  nao_localizada: 'Publicação ainda não localizada',
  atencao: 'Precisa de atenção',
  nao_informada: 'Leitura ainda não informada',
};

const eventLabels: Record<string, string> = {
  execucao_iniciada: 'Verificação iniciada',
  documento_localizado: 'Diário localizado',
  documento_nao_localizado: 'Publicação ainda não localizada',
  analise_iniciada: 'Leitura iniciada ou retomada',
  analise_pausada: 'Leitura interrompida; progresso preservado',
  analise_concluida: 'Leitura concluída',
  falha_coleta_ou_analise: 'Não foi possível concluir a busca ou leitura',
  entregas_verificadas: 'Situação da fila de entregas verificada',
  execucao_finalizada: 'Esta etapa da execução terminou',
};

const problems: Record<string, string> = {
  TEMPO_DA_ETAPA:
    'A etapa atingiu seu limite de tempo. O monitor informou que preservou o progresso; a leitura ainda precisa ser continuada.',
  ACESSO_FONTE_NEGADO:
    'A fonte não permitiu o acesso nesta tentativa. A equipe responsável pelo monitor precisa conferir o acesso. Isso não comprova ausência de publicação.',
  FONTE_INDISPONIVEL:
    'A fonte não respondeu como esperado. Não foi possível concluir a consulta; a existência da publicação não foi descartada.',
  COLETA_OU_ANALISE_FALHOU:
    'A busca ou a leitura não pôde ser concluída. Peça à equipe responsável pelo monitor que confira essa tentativa.',
  FILA_INDISPONIVEL:
    'Não foi possível conferir a fila de entregas. A entrega dos resultados desta execução ainda não está comprovada.',
};

const date = (v: string | null) => (v ? v.split('-').reverse().join('/') : 'Não informada');
const quantity = (v: number | null | undefined) =>
  v == null ? 'Ainda não apurada' : v.toLocaleString('pt-BR');

function Demo({ show }: { show: boolean }) {
  return show ? (
    <p className="notice">
      <strong>Demonstração — dados fictícios.</strong>
    </p>
  ) : null;
}

function source(value: string | null) {
  try {
    if (!value) return undefined;
    const u = new URL(value);
    return u.protocol === 'https:' &&
      u.hostname === 'diariooficial.cepe.com.br' &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.search &&
      !u.hash
      ? u.href
      : undefined;
  } catch {
    return undefined;
  }
}

function Source({ url }: { url: string | null }) {
  const href = source(url);
  return href ? (
    <a
      className="v4-doe-source-link"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
    >
      <span className="material-symbols-outlined" aria-hidden="true">
        open_in_new
      </span>
      <span>Abrir diário original</span>
    </a>
  ) : (
    <span style={{ fontSize: '13px', color: 'var(--v4-on-surface-variant)' }}>
      Fonte ainda não informada.
    </span>
  );
}

const partialLabel = 'Análise concluída com cobertura parcial';
const isPartial = (p: Publication) =>
  p.status === 'concluida' && (p.cobertura === 'parcial' || (p.revisoes ?? 0) > 0);
const publicationLabel = (p: Publication) => (isPartial(p) ? partialLabel : labels[p.status]);

function resultText(p: Publication) {
  if (isPartial(p))
    return 'O processamento terminou. Alertas da publicação podem já ter sido recebidos e há material que precisa de conferência manual.';
  if (p.status === 'concluida' && p.ocorrencias === 0 && p.revisoes === 0)
    return 'Nenhuma correspondência encontrada nesta leitura.';
  if (p.status === 'concluida')
    return p.ocorrencias === null || p.revisoes === null
      ? 'A leitura foi concluída, mas nem todas as quantidades foram informadas.'
      : 'Há resultados ou itens para conferência informados nesta leitura.';
  if (p.status === 'nao_localizada')
    return 'O diário não foi localizado nesta consulta. Isso não confirma ausência de publicação, inclusive em fins de semana.';
  return 'A leitura completa ainda não foi confirmada. Quantidades informadas nesta etapa podem ser parciais.';
}

function PublicationCard({
  item,
  index,
  onAlerts,
  runId,
}: {
  item: Publication;
  runId: string;
  index: number;
  onAlerts: (hash: string) => void;
}) {
  return (
    <article className="v4-doe-monitor-card doe-monitor-publication">
      <h3 style={{ margin: 0 }}>
        Publicação {index + 1} · {date(item.dataPublicacao)}
      </h3>
      <p style={{ margin: 0 }}>
        <strong>{publicationLabel(item)}</strong>
      </p>
      <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--v4-on-surface-variant)' }}>
        {resultText(item)}
      </p>
      {item.codigo && <p className="notice">{problems[item.codigo]}</p>}
      <dl className="v4-doe-facts-card">
        <div className="v4-doe-fact-item">
          <dt>Caderno</dt>
          <dd>{item.documento.caderno}</dd>
        </div>
        <div className="v4-doe-fact-item">
          <dt>Edição</dt>
          <dd>Não identificada</dd>
        </div>
        <div className="v4-doe-fact-item">
          <dt>Quantidade de páginas</dt>
          <dd>{quantity(item.documento.paginas)}</dd>
        </div>
        <div className="v4-doe-fact-item">
          <dt>Ocorrências informadas</dt>
          <dd>{quantity(item.ocorrencias)}</dd>
        </div>
        <div className="v4-doe-fact-item">
          <dt>Itens para conferência</dt>
          <dd>{quantity(item.revisoes)}</dd>
        </div>
        <div className="v4-doe-fact-item">
          <dt>Ocorrências desta publicação já recebidas no PRGD</dt>
          <dd>{quantity(item.receivedOccurrences)}</dd>
        </div>
      </dl>
      <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--v4-on-surface-variant)' }}>
        O recebimento é identificado pelo documento e pode incluir análises anteriores. Não comprova
        a entrega desta execução.
      </p>
      <div className="v4-doe-action-group doe-actions">
        <Source url={item.documento.fonte} />
        {item.documento.sha256 &&
          item.receivedOccurrences !== null &&
          item.receivedOccurrences > 0 && (
            <button
              type="button"
              className="v4-doe-btn-outline"
              onClick={() => onAlerts(item.documento.sha256!)}
            >
              Consultar ocorrências recebidas
            </button>
          )}
      </div>
      {item.documento.sha256 && (
        <DoeMonitorReviews runId={runId} hash={item.documento.sha256} reported={item.revisoes} />
      )}
      <details className="v4-doe-accordion">
        <summary>Informações para o suporte da publicação</summary>
        <div className="v4-doe-accordion-body">
          <p style={{ margin: 0 }}>
            Identificador do documento:{' '}
            <code style={{ wordBreak: 'break-all' }}>{item.documento.sha256 ?? 'Não informado'}</code>
          </p>
          {item.codigo && (
            <p style={{ margin: 0 }}>
              Código: <code>{item.codigo}</code>
            </p>
          )}
        </div>
      </details>
    </article>
  );
}

function RunHeading({ run }: { run: Run }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <Demo show={run.demonstracao} />
      <p style={{ margin: 0 }}>
        <strong>
          {run.status === 'concluida' && run.publications.some(isPartial)
            ? partialLabel
            : labels[run.status]}
        </strong>
        {run.attention && run.status !== 'atencao' ? ' · Precisa de atenção' : ''}
      </p>
      <dl className="v4-doe-facts-card">
        <div className="v4-doe-fact-item">
          <dt>Data alvo da consulta</dt>
          <dd>{date(run.dataAlvo)}</dd>
        </div>
        <div className="v4-doe-fact-item">
          <dt>Datas efetivamente trabalhadas</dt>
          <dd>
            {run.workedDates.length ? run.workedDates.map(date).join(', ') : 'Ainda não informadas'}
          </dd>
        </div>
        <div className="v4-doe-fact-item">
          <dt>Início informado pelo monitor</dt>
          <dd>{run.startedAt ? formatDate(run.startedAt) : 'Ainda não informado'}</dd>
        </div>
        <div className="v4-doe-fact-item">
          <dt>Última informação da sequência</dt>
          <dd>{formatDate(run.lastRegisteredAt)}</dd>
        </div>
        <div className="v4-doe-fact-item">
          <dt>Último recebimento desta execução no PRGD</dt>
          <dd>{formatDate(run.lastReceivedAt)}</dd>
        </div>
      </dl>
      {!run.startKnown && (
        <p className="notice">
          O início desta execução ainda não chegou ao PRGD. O histórico pode estar incompleto.
        </p>
      )}
      {run.stageFinished && (
        <p style={{ margin: 0, fontSize: '13px', color: 'var(--v4-on-surface-variant)' }}>
          Esta etapa terminou. O encerramento, sozinho, não comprova leitura completa ou entrega dos
          resultados.
        </p>
      )}
      {(run.conflictingSequence || run.inconsistentContext) && (
        <p className="notice error">
          Há informações divergentes nesta execução. Peça conferência à equipe responsável pelo
          monitor antes de concluir o acompanhamento.
        </p>
      )}
      <p style={{ margin: 0, fontSize: '13px', color: 'var(--v4-on-surface-variant)' }}>
        {run.acionamento === 'manual'
          ? 'Acionamento manual fora do PRGD; a pessoa não foi identificada pelo monitor.'
          : run.acionamento === 'agendada'
            ? 'Execução agendada pelo monitor.'
            : 'Forma de acionamento não informada.'}
      </p>
    </div>
  );
}

function QueueCard({ event }: { event: Event | null }) {
  if (!event)
    return (
      <section className="v4-doe-monitor-card doe-monitor-publication">
        <h2 style={{ margin: 0, fontSize: '18px' }}>Entrega dos resultados</h2>
        <Empty>A situação da fila ainda não foi informada.</Empty>
      </section>
    );
  const c = event.contagens;
  return (
    <section
      className="v4-doe-monitor-card doe-monitor-publication"
      aria-label="Fila de entregas do destino"
    >
      <h2 style={{ margin: 0, fontSize: '18px' }}>Entrega dos resultados</h2>
      <Demo show={event.demonstracao} />
      <p style={{ margin: 0 }}>
        <strong>
          {c.pendentesNaFila === null
            ? 'Situação das entregas ainda não apurada'
            : c.pendentesNaFila > 0
              ? 'Resultados aguardando entrega na fila do destino'
              : 'Nenhuma pendência informada nessa verificação da fila'}
        </strong>
      </p>
      {event.codigo && <p className="notice">{problems[event.codigo]}</p>}
      <p style={{ margin: 0, fontSize: '13px', color: 'var(--v4-on-surface-variant)' }}>
        Estes números abrangem a fila do destino inteiro informada pelo monitor. Não são novos
        envios de uma edição nem comprovam a entrega desta execução.
      </p>
      <dl className="v4-doe-facts-card">
        <div className="v4-doe-fact-item">
          <dt>Confirmadas na fila do destino</dt>
          <dd>{quantity(c.confirmadasNaFila)}</dd>
        </div>
        <div className="v4-doe-fact-item">
          <dt>Pendentes na fila do destino</dt>
          <dd>{quantity(c.pendentesNaFila)}</dd>
        </div>
        <div className="v4-doe-fact-item">
          <dt>Falhas de importação na fila do destino</dt>
          <dd>{quantity(c.falhasImportacaoNaFila)}</dd>
        </div>
        <div className="v4-doe-fact-item">
          <dt>Verificação informada pelo monitor</dt>
          <dd>{formatDate(event.registradoEm)}</dd>
        </div>
        <div className="v4-doe-fact-item">
          <dt>Chegada ao PRGD</dt>
          <dd>{formatDate(event.receivedAt)}</dd>
        </div>
      </dl>
    </section>
  );
}

function Timeline({ id }: { id: string }) {
  const history = usePagedSearch<Event>(`/api/monitoramento-doe/execucoes/${id}/eventos`);
  return (
    <section aria-label="Sequência dos acontecimentos" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <h3 style={{ margin: 0 }}>Sequência dos acontecimentos</h3>
      <p style={{ margin: 0, fontSize: '13px', color: 'var(--v4-on-surface-variant)' }}>
        Ordem informada dentro desta execução. Horários no fuso de Recife.
      </p>
      <ErrorNotice message={history.error} />
      <ol className="doe-monitor-timeline" style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingLeft: '18px' }}>
        {history.items.map((e) => (
          <li key={e.id}>
            <strong>{e.cobertura === 'parcial' ? partialLabel : eventLabels[e.tipo]}</strong>
            <p style={{ margin: '4px 0', fontSize: '13px', color: 'var(--v4-on-surface-variant)' }}>
              Monitor: {formatDate(e.registradoEm)} · PRGD: {formatDate(e.receivedAt)}
            </p>
            {e.dataPublicacao && (
              <p style={{ margin: '4px 0', fontSize: '13px' }}>
                Publicação trabalhada: {date(e.dataPublicacao)} · consulta para {date(e.dataAlvo)}
              </p>
            )}
            {e.tipo === 'execucao_finalizada' && (
              <p style={{ margin: '4px 0', fontSize: '13px' }}>
                O término desta etapa não confirma análise completa nem entrega.
              </p>
            )}
            {e.tipo === 'documento_nao_localizado' && (
              <p style={{ margin: '4px 0', fontSize: '13px' }}>
                A ausência de publicação não foi confirmada.
              </p>
            )}
            {e.codigo && <p style={{ margin: '4px 0', fontSize: '13px' }}>{problems[e.codigo]}</p>}
            {e.tipo === 'analise_concluida' && (
              <p style={{ margin: '4px 0', fontSize: '13px' }}>
                Ocorrências: {quantity(e.contagens.ocorrencias)} · itens para conferência:{' '}
                {quantity(e.contagens.revisoes)}
              </p>
            )}
            <details className="v4-doe-accordion" style={{ marginTop: '6px' }}>
              <summary>Informações para o suporte deste evento</summary>
              <div className="v4-doe-accordion-body">
                <dl className="v4-doe-facts-card">
                  <div className="v4-doe-fact-item">
                    <dt>Evento</dt>
                    <dd><code>{e.id}</code></dd>
                  </div>
                  <div className="v4-doe-fact-item">
                    <dt>Sequência</dt>
                    <dd>{e.sequencia}</dd>
                  </div>
                  <div className="v4-doe-fact-item">
                    <dt>Tipo</dt>
                    <dd><code>{e.tipo}</code></dd>
                  </div>
                  <div className="v4-doe-fact-item">
                    <dt>Código</dt>
                    <dd><code>{e.codigo ?? 'Não informado'}</code></dd>
                  </div>
                  <div className="v4-doe-fact-item">
                    <dt>Origem</dt>
                    <dd><code>{e.origem}</code></dd>
                  </div>
                  <div className="v4-doe-fact-item">
                    <dt>Versão da análise</dt>
                    <dd><code>{e.versaoAnalise}</code></dd>
                  </div>
                  <div className="v4-doe-fact-item">
                    <dt>Identificação dos parâmetros</dt>
                    <dd><code style={{ wordBreak: 'break-all' }}>{e.parametrosSha256}</code></dd>
                  </div>
                  <div className="v4-doe-fact-item">
                    <dt>Documento</dt>
                    <dd><code style={{ wordBreak: 'break-all' }}>{e.documento.sha256 ?? 'Não informado'}</code></dd>
                  </div>
                  <div className="v4-doe-fact-item">
                    <dt>Páginas informadas</dt>
                    <dd>{quantity(e.documento.paginas)}</dd>
                  </div>
                </dl>
                <p style={{ margin: 0, fontSize: '12px', color: 'var(--v4-on-surface-variant)' }}>
                  Estes identificadores não são uma lista de nomes. O cadastro completo dos critérios
                  não é transmitido neste contrato.
                </p>
              </div>
            </details>
          </li>
        ))}
      </ol>
      {history.loading && <p role="status">Carregando acontecimentos…</p>}
      {!history.loading && !history.error && !history.items.length && (
        <Empty>Nenhum acontecimento recebido.</Empty>
      )}
      {history.nextOffset !== null && (
        <button
          type="button"
          className="v4-doe-btn-outline"
          disabled={history.loading}
          onClick={history.loadMore}
        >
          Carregar mais acontecimentos
        </button>
      )}
    </section>
  );
}

export default function DoeMonitor({
  onAlerts,
  publicationDate,
}: {
  onAlerts: (hash: string) => void;
  publicationDate?: string;
}) {
  const [overview, setOverview] = useState<Overview | null>(null),
    [error, setError] = useState(''),
    [dateFilterReset, setDateFilterReset] = useState(0),
    [de, setDe] = useState(publicationDate ?? ''),
    [ate, setAte] = useState(publicationDate ?? ''),
    [data, setData] = useState('publicacao'),
    [situacao, setSituacao] = useState('todas'),
    [resultados, setResultados] = useState('todos'),
    [selected, setSelected] = useState<string | null>(null),
    [detail, setDetail] = useState<Run | null>(null),
    [detailError, setDetailError] = useState('');

  useEffect(() => {
    let active = true;
    setError('');
    api<Overview>('/api/monitoramento-doe/resumo')
      .then((r) => {
        if (active) setOverview(r);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setDetail(null);
    setDetailError('');
    if (selected)
      api<Run>('/api/monitoramento-doe/execucoes/' + selected)
        .then((r) => {
          if (active) setDetail(r);
        })
        .catch((e) => {
          if (active) setDetailError(e.message);
        });
    return () => {
      active = false;
    };
  }, [selected]);

  const query = new URLSearchParams({ data, situacao, resultados });
  if (de) query.set('de', de);
  if (ate) query.set('ate', ate);
  const history = usePagedSearch<Run>('/api/monitoramento-doe/execucoes?' + query, 0, 100);
  const runsPag = usePagination(history.items, [data, situacao, resultados, de, ate], 10);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div className="v4-doe-monitor-card">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span className="v4-role-label">ACOMPANHAMENTO DOE</span>
          <h2 style={{ margin: 0, fontSize: '20px' }}>Monitoramento do Diário Oficial</h2>
          <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--v4-on-surface-variant)' }}>
            Este acompanhamento mostra as informações que chegaram ao PRGD. O monitor consulta o
            caderno Poder Executivo; a descoberta de todas as edições extras ainda não existe.
            Edição não identificada não significa edição principal.
          </p>
        </div>
      </div>

      <ErrorNotice message={error} />
      {!overview && !error && <p role="status">Carregando acompanhamento…</p>}

      {overview && (
        <section
          aria-label="Visão geral do acompanhamento"
          className="v4-doe-monitor-grid doe-monitor-overview"
        >
          <section className="v4-doe-monitor-card doe-monitor-publication">
            <h2 style={{ margin: 0, fontSize: '18px' }}>Visão geral</h2>
            {overview.latest ? (
              <>
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--v4-on-surface-variant)' }}>
                  {overview.latest.startKnown
                    ? 'Execução mais recente com início informado'
                    : 'Execução recebida sem informação de início'}
                </p>
                <RunHeading run={overview.latest} />
                <div>
                  <button
                    type="button"
                    className="v4-doe-btn-outline"
                    onClick={() => setSelected(overview.latest!.id)}
                  >
                    Detalhar execução mais recente
                  </button>
                </div>
              </>
            ) : (
              <Empty>
                Nenhuma informação do monitor recebida. Isso não comprova que o monitor esteja
                desligado.
              </Empty>
            )}
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--v4-on-surface-variant)' }}>
              Execuções recebidas: <strong>{overview.totals.execucoes}</strong> · com atenção
              indicada: <strong>{overview.totals.atencao}</strong>
            </p>
          </section>

          <QueueCard event={overview.queue} />
        </section>
      )}

      <section className="v4-doe-monitor-card doe-monitor-publication">
        <h2 style={{ margin: 0, fontSize: '18px' }}>Executar pelo PRGD</h2>
        <p
          id="doe-monitor-commands"
          style={{ margin: 0, fontSize: '13.5px', color: 'var(--v4-on-surface-variant)' }}
        >
          O canal de pedidos ao monitor ainda não está disponível. Estes botões não executam ações;
          não há previsão de próxima tentativa informada por este contrato.
        </p>
        <div className="v4-doe-action-group doe-actions">
          {['Buscar novas edições agora', 'Continuar leitura', 'Refazer verificação'].map(
            (label) => (
              <button
                key={label}
                type="button"
                className="v4-doe-btn-outline"
                disabled
                aria-describedby="doe-monitor-commands"
              >
                {label}
              </button>
            ),
          )}
        </div>
      </section>

      <div className="v4-doe-control-card">
        <div>
          <h3 style={{ margin: 0, fontSize: '16px' }}>Histórico por consulta e publicação</h3>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--v4-on-surface-variant)' }}>
            Os filtros abaixo afetam o histórico. A visão geral acima mantém a execução mais recente
            com início informado.
          </p>
        </div>

        <div className="v4-doe-filters-drawer" style={{ paddingTop: '10px' }}>
          <div className="v4-doe-filter-field">
            <label htmlFor="doe-mon-data">Data do período</label>
            <span className="v4-doe-select-wrap">
              <select
                id="doe-mon-data"
                className="v4-doe-select"
                aria-label="Data do período"
                value={data}
                onChange={(e) => setData(e.target.value)}
              >
                <option value="publicacao">Data efetivamente trabalhada</option>
                <option value="alvo">Data alvo da consulta</option>
              </select>
              <span className="material-symbols-outlined" aria-hidden="true">
                expand_more
              </span>
            </span>
          </div>

          <div className="v4-doe-filter-field">
            <label>
              De
              <DateInput key={`mon-de-${dateFilterReset}`} value={de} onValueChange={setDe} />
            </label>
          </div>

          <div className="v4-doe-filter-field">
            <label>
              Até
              <DateInput key={`mon-ate-${dateFilterReset}`} value={ate} onValueChange={setAte} />
            </label>
          </div>

          <div className="v4-doe-filter-field">
            <label htmlFor="doe-mon-sit">Situação</label>
            <span className="v4-doe-select-wrap">
              <select
                id="doe-mon-sit"
                className="v4-doe-select"
                aria-label="Situação do acompanhamento"
                value={situacao}
                onChange={(e) => setSituacao(e.target.value)}
              >
                <option value="todas">Todas</option>
                <option value="concluida_parcial">{partialLabel}</option>
                {Object.entries(labels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <span className="material-symbols-outlined" aria-hidden="true">
                expand_more
              </span>
            </span>
          </div>

          <div className="v4-doe-filter-field">
            <label htmlFor="doe-mon-res">Resultados</label>
            <span className="v4-doe-select-wrap">
              <select
                id="doe-mon-res"
                className="v4-doe-select"
                aria-label="Resultados do acompanhamento"
                value={resultados}
                onChange={(e) => setResultados(e.target.value)}
              >
                <option value="todos">Todos</option>
                <option value="com">Com resultados informados</option>
                <option value="sem">Sem correspondências — leitura concluída</option>
                <option value="desconhecidos">Ainda não apurados</option>
              </select>
              <span className="material-symbols-outlined" aria-hidden="true">
                expand_more
              </span>
            </span>
          </div>

          <div className="v4-doe-filter-field" style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="v4-doe-btn-outline"
              onClick={() => {
                setDateFilterReset((reset) => reset + 1);
                setDe('');
                setAte('');
                setData('publicacao');
                setSituacao('todas');
                setResultados('todos');
              }}
            >
              Limpar filtros do acompanhamento
            </button>
          </div>
        </div>
      </div>

      <ErrorNotice message={history.error} />

      <section
        className="doe-monitor-list"
        aria-label="Histórico do acompanhamento"
        style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
      >
        {runsPag.pageItems.map((run) => (
          <article className="v4-doe-monitor-card doe-monitor-run" key={run.id}>
            <h3 style={{ margin: 0 }}>Consulta para {date(run.dataAlvo)}</h3>
            <RunHeading run={run} />
            <p style={{ margin: 0, fontSize: '13.5px' }}>
              {run.hasResults === null
                ? 'Resultados ainda não apurados por completo.'
                : run.hasResults
                  ? 'Há resultados ou itens para conferência informados.'
                  : 'Nenhuma correspondência encontrada nas leituras concluídas informadas.'}
            </p>
            {run.publications.length > 0 && (
              <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13px' }}>
                {run.publications.map((p, i) => (
                  <li key={p.key}>
                    Publicação {i + 1}: {date(p.dataPublicacao)} · {publicationLabel(p)}
                  </li>
                ))}
              </ul>
            )}
            <div>
              <button
                type="button"
                className="v4-doe-btn-outline"
                onClick={() => setSelected(run.id)}
              >
                Ver execução
              </button>
            </div>
          </article>
        ))}

        {history.loading && <p role="status">Carregando histórico…</p>}

        {!history.loading && !history.error && !history.items.length && (
          <div className="v4-empty-card">
            <p style={{ margin: 0 }}>Nenhuma execução encontrada para estes filtros.</p>
          </div>
        )}
      </section>

      <PaginationBar
        variant="card"
        page={runsPag.page}
        total={runsPag.total}
        onPageChange={runsPag.setPage}
        emptyText="Nenhuma execução encontrada"
        hasMore={history.nextOffset !== null}
        loadingMore={history.loading}
        onLoadMore={history.loadMore}
      />

      {selected && (
        <V4Dialog
          title="Detalhes da execução do monitor"
          icon="monitoring"
          size="lg"
          dismissOnEscape
          onClose={() => setSelected(null)}
        >
          <ErrorNotice message={detailError} />
          {!detail && !detailError && <p role="status">Carregando execução…</p>}
          {detail && (
            <div
              className="doe-monitor-detail"
              style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
            >
              <RunHeading run={detail} />
              {detail.publications.length ? (
                detail.publications.map((p, i) => (
                  <PublicationCard
                    key={p.key}
                    item={p}
                    runId={detail.id}
                    index={i}
                    onAlerts={(hash) => {
                      setSelected(null);
                      onAlerts(hash);
                    }}
                  />
                ))
              ) : (
                <Empty>A publicação trabalhada ainda não foi informada.</Empty>
              )}
              <Timeline id={detail.id} />
              <details className="v4-doe-accordion">
                <summary>Informações para o suporte da execução</summary>
                <div className="v4-doe-accordion-body">
                  <p style={{ margin: 0 }}>
                    Execução: <code>{detail.executionId}</code>
                  </p>
                  <p style={{ margin: 0 }}>
                    Origem: <code>{detail.origem}</code>
                  </p>
                </div>
              </details>
            </div>
          )}
        </V4Dialog>
      )}
    </div>
  );
}
