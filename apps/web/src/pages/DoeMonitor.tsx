import { DateInput } from '../components/LocalizedInputs';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Empty, ErrorNotice, Modal, formatDate } from '../components/Interface';
import { PageFilters } from '../components/WorkspaceLayout';
import DoeMonitorReviews from './DoeMonitorReviews';
import { usePagedSearch } from '../components/usePagedSearch';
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
      className="text-button"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
    >
      Abrir diário original
    </a>
  ) : (
    <span>Fonte ainda não informada.</span>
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
    <article className="panel doe-monitor-publication">
      <h3>
        Publicação {index + 1} · {date(item.dataPublicacao)}
      </h3>
      <p>
        <strong>{publicationLabel(item)}</strong>
      </p>
      <p>{resultText(item)}</p>
      {item.codigo && <p className="notice">{problems[item.codigo]}</p>}
      <dl>
        <dt>Caderno</dt>
        <dd>{item.documento.caderno}</dd>
        <dt>Edição</dt>
        <dd>Não identificada</dd>
        <dt>Quantidade de páginas</dt>
        <dd>{quantity(item.documento.paginas)}</dd>
        <dt>Ocorrências informadas</dt>
        <dd>{quantity(item.ocorrencias)}</dd>
        <dt>Itens para conferência</dt>
        <dd>{quantity(item.revisoes)}</dd>
        <dt>Ocorrências desta publicação já recebidas no PRGD</dt>
        <dd>{quantity(item.receivedOccurrences)}</dd>
      </dl>
      <p className="muted">
        O recebimento é identificado pelo documento e pode incluir análises anteriores. Não comprova
        a entrega desta execução.
      </p>
      <div className="doe-actions">
        <Source url={item.documento.fonte} />
        {item.documento.sha256 &&
          item.receivedOccurrences !== null &&
          item.receivedOccurrences > 0 && (
            <button className="secondary" onClick={() => onAlerts(item.documento.sha256!)}>
              Consultar ocorrências recebidas
            </button>
          )}
      </div>
      {item.documento.sha256 && (
        <DoeMonitorReviews runId={runId} hash={item.documento.sha256} reported={item.revisoes} />
      )}
      <details>
        <summary>Informações para o suporte da publicação</summary>
        <p>
          Identificador do documento: <code>{item.documento.sha256 ?? 'Não informado'}</code>
        </p>
        {item.codigo && (
          <p>
            Código: <code>{item.codigo}</code>
          </p>
        )}
      </details>
    </article>
  );
}
function RunHeading({ run }: { run: Run }) {
  return (
    <>
      <Demo show={run.demonstracao} />
      <p>
        <strong>
          {run.status === 'concluida' && run.publications.some(isPartial)
            ? partialLabel
            : labels[run.status]}
        </strong>
        {run.attention && run.status !== 'atencao' ? ' · Precisa de atenção' : ''}
      </p>
      <dl>
        <dt>Data alvo da consulta</dt>
        <dd>{date(run.dataAlvo)}</dd>
        <dt>Datas efetivamente trabalhadas</dt>
        <dd>
          {run.workedDates.length ? run.workedDates.map(date).join(', ') : 'Ainda não informadas'}
        </dd>
        <dt>Início informado pelo monitor</dt>
        <dd>{run.startedAt ? formatDate(run.startedAt) : 'Ainda não informado'}</dd>
        <dt>Última informação da sequência</dt>
        <dd>{formatDate(run.lastRegisteredAt)}</dd>
        <dt>Último recebimento desta execução no PRGD</dt>
        <dd>{formatDate(run.lastReceivedAt)}</dd>
      </dl>
      {!run.startKnown && (
        <p className="notice">
          O início desta execução ainda não chegou ao PRGD. O histórico pode estar incompleto.
        </p>
      )}
      {run.stageFinished && (
        <p>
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
      <p>
        {run.acionamento === 'manual'
          ? 'Acionamento manual fora do PRGD; a pessoa não foi identificada pelo monitor.'
          : run.acionamento === 'agendada'
            ? 'Execução agendada pelo monitor.'
            : 'Forma de acionamento não informada.'}
      </p>
    </>
  );
}
function QueueCard({ event }: { event: Event | null }) {
  if (!event)
    return (
      <section className="panel doe-monitor-publication">
        <h2>Entrega dos resultados</h2>
        <Empty>A situação da fila ainda não foi informada.</Empty>
      </section>
    );
  const c = event.contagens;
  return (
    <section className="panel doe-monitor-publication" aria-label="Fila de entregas do destino">
      <h2>Entrega dos resultados</h2>
      <Demo show={event.demonstracao} />
      <p>
        <strong>
          {c.pendentesNaFila === null
            ? 'Situação das entregas ainda não apurada'
            : c.pendentesNaFila > 0
              ? 'Resultados aguardando entrega na fila do destino'
              : 'Nenhuma pendência informada nessa verificação da fila'}
        </strong>
      </p>
      {event.codigo && <p className="notice">{problems[event.codigo]}</p>}
      <p>
        Estes números abrangem a fila do destino inteiro informada pelo monitor. Não são novos
        envios de uma edição nem comprovam a entrega desta execução.
      </p>
      <dl>
        <dt>Confirmadas na fila do destino</dt>
        <dd>{quantity(c.confirmadasNaFila)}</dd>
        <dt>Pendentes na fila do destino</dt>
        <dd>{quantity(c.pendentesNaFila)}</dd>
        <dt>Falhas de importação na fila do destino</dt>
        <dd>{quantity(c.falhasImportacaoNaFila)}</dd>
        <dt>Verificação informada pelo monitor</dt>
        <dd>{formatDate(event.registradoEm)}</dd>
        <dt>Chegada ao PRGD</dt>
        <dd>{formatDate(event.receivedAt)}</dd>
      </dl>
    </section>
  );
}
function Timeline({ id }: { id: string }) {
  const history = usePagedSearch<Event>(`/api/monitoramento-doe/execucoes/${id}/eventos`);
  return (
    <section aria-label="Sequência dos acontecimentos">
      <h3>Sequência dos acontecimentos</h3>
      <p>Ordem informada dentro desta execução. Horários no fuso de Recife.</p>
      <ErrorNotice message={history.error} />
      <ol className="doe-monitor-timeline">
        {history.items.map((e) => (
          <li key={e.id}>
            <strong>{e.cobertura === 'parcial' ? partialLabel : eventLabels[e.tipo]}</strong>
            <p>
              Monitor: {formatDate(e.registradoEm)} · PRGD: {formatDate(e.receivedAt)}
            </p>
            {e.dataPublicacao && (
              <p>
                Publicação trabalhada: {date(e.dataPublicacao)} · consulta para {date(e.dataAlvo)}
              </p>
            )}
            {e.tipo === 'execucao_finalizada' && (
              <p>O término desta etapa não confirma análise completa nem entrega.</p>
            )}
            {e.tipo === 'documento_nao_localizado' && (
              <p>A ausência de publicação não foi confirmada.</p>
            )}
            {e.codigo && <p>{problems[e.codigo]}</p>}
            {e.tipo === 'analise_concluida' && (
              <p>
                Ocorrências: {quantity(e.contagens.ocorrencias)} · itens para conferência:{' '}
                {quantity(e.contagens.revisoes)}
              </p>
            )}
            <details>
              <summary>Informações para o suporte deste evento</summary>
              <dl>
                <dt>Evento</dt>
                <dd>
                  <code>{e.id}</code>
                </dd>
                <dt>Sequência</dt>
                <dd>{e.sequencia}</dd>
                <dt>Tipo</dt>
                <dd>
                  <code>{e.tipo}</code>
                </dd>
                <dt>Código</dt>
                <dd>
                  <code>{e.codigo ?? 'Não informado'}</code>
                </dd>
                <dt>Origem</dt>
                <dd>
                  <code>{e.origem}</code>
                </dd>
                <dt>Versão da análise</dt>
                <dd>
                  <code>{e.versaoAnalise}</code>
                </dd>
                <dt>Identificação dos parâmetros</dt>
                <dd>
                  <code>{e.parametrosSha256}</code>
                </dd>
                <dt>Documento</dt>
                <dd>
                  <code>{e.documento.sha256 ?? 'Não informado'}</code>
                </dd>
                <dt>Páginas informadas</dt>
                <dd>{quantity(e.documento.paginas)}</dd>
              </dl>
              <p>
                Estes identificadores não são uma lista de nomes. O cadastro completo dos critérios
                não é transmitido neste contrato.
              </p>
            </details>
          </li>
        ))}
      </ol>
      {history.loading && <p role="status">Carregando acontecimentos…</p>}
      {!history.loading && !history.error && !history.items.length && (
        <Empty>Nenhum acontecimento recebido.</Empty>
      )}
      {history.nextOffset !== null && (
        <button className="secondary" disabled={history.loading} onClick={history.loadMore}>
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
  const history = usePagedSearch<Run>('/api/monitoramento-doe/execucoes?' + query);
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">ACOMPANHAMENTO DOE</span>
          <h1>Monitoramento do Diário Oficial</h1>
        </div>
      </div>
      <p className="notice">
        Este acompanhamento mostra as informações que chegaram ao PRGD. O monitor consulta o caderno
        Poder Executivo; a descoberta de todas as edições extras ainda não existe. Edição não
        identificada não significa edição principal.
      </p>
      <ErrorNotice message={error} />
      {!overview && !error && <p role="status">Carregando acompanhamento…</p>}
      {overview && (
        <section aria-label="Visão geral do acompanhamento" className="doe-monitor-overview">
          <section className="panel doe-monitor-publication">
            <h2>Visão geral</h2>
            {overview.latest ? (
              <>
                <p>
                  {overview.latest.startKnown
                    ? 'Execução mais recente com início informado'
                    : 'Execução recebida sem informação de início'}
                </p>
                <RunHeading run={overview.latest} />
                <button className="secondary" onClick={() => setSelected(overview.latest!.id)}>
                  Detalhar execução mais recente
                </button>
              </>
            ) : (
              <Empty>
                Nenhuma informação do monitor recebida. Isso não comprova que o monitor esteja
                desligado.
              </Empty>
            )}
            <p>
              Execuções recebidas: {overview.totals.execucoes} · com atenção indicada:{' '}
              {overview.totals.atencao}
            </p>
          </section>
          <QueueCard event={overview.queue} />
        </section>
      )}
      <section className="panel doe-monitor-publication">
        <h2>Executar pelo PRGD</h2>
        <p id="doe-monitor-commands">
          O canal de pedidos ao monitor ainda não está disponível. Estes botões não executam ações;
          não há previsão de próxima tentativa informada por este contrato.
        </p>
        <div className="doe-actions">
          {['Buscar novas edições agora', 'Continuar leitura', 'Refazer verificação'].map(
            (label) => (
              <button
                key={label}
                className="secondary"
                disabled
                aria-describedby="doe-monitor-commands"
              >
                {label}
              </button>
            ),
          )}
        </div>
      </section>
      <h2>Histórico por consulta e publicação</h2>
      <p>
        Os filtros abaixo afetam o histórico. A visão geral acima mantém a execução mais recente com
        início informado.
      </p>
      <PageFilters>
        <label>
          Data do período
          <select
            aria-label="Data do período"
            value={data}
            onChange={(e) => setData(e.target.value)}
          >
            <option value="publicacao">Data efetivamente trabalhada</option>
            <option value="alvo">Data alvo da consulta</option>
          </select>
        </label>
        <label>
          De
          <DateInput key={dateFilterReset} value={de} onValueChange={setDe} />
        </label>
        <label>
          Até
          <DateInput key={dateFilterReset} value={ate} onValueChange={setAte} />
        </label>
        <label>
          Situação
          <select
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
        </label>
        <label>
          Resultados
          <select
            aria-label="Resultados do acompanhamento"
            value={resultados}
            onChange={(e) => setResultados(e.target.value)}
          >
            <option value="todos">Todos</option>
            <option value="com">Com resultados informados</option>
            <option value="sem">Sem correspondências — leitura concluída</option>
            <option value="desconhecidos">Ainda não apurados</option>
          </select>
        </label>
        <button
          className="text-button"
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
      </PageFilters>
      <ErrorNotice message={history.error} />
      <section className="doe-monitor-list" aria-label="Histórico do acompanhamento">
        {history.items.map((run) => (
          <article className="panel doe-monitor-run" key={run.id}>
            <h3>Consulta para {date(run.dataAlvo)}</h3>
            <RunHeading run={run} />
            <p>
              {run.hasResults === null
                ? 'Resultados ainda não apurados por completo.'
                : run.hasResults
                  ? 'Há resultados ou itens para conferência informados.'
                  : 'Nenhuma correspondência encontrada nas leituras concluídas informadas.'}
            </p>
            <ul>
              {run.publications.map((p, i) => (
                <li key={p.key}>
                  Publicação {i + 1}: {date(p.dataPublicacao)} · {publicationLabel(p)}
                </li>
              ))}
            </ul>
            <button className="secondary" onClick={() => setSelected(run.id)}>
              Ver execução
            </button>
          </article>
        ))}
        {history.loading && <p role="status">Carregando histórico…</p>}
        {!history.loading && !history.error && !history.items.length && (
          <Empty>Nenhuma execução encontrada para estes filtros.</Empty>
        )}
      </section>
      {history.nextOffset !== null && (
        <button className="secondary more" disabled={history.loading} onClick={history.loadMore}>
          Carregar mais execuções
        </button>
      )}
      {selected && (
        <Modal
          title="Detalhes da execução do monitor"
          onClose={() => setSelected(null)}
          dismissOnEscape
          confirmOnDirty={false}
        >
          <ErrorNotice message={detailError} />
          {!detail && !detailError && <p role="status">Carregando execução…</p>}
          {detail && (
            <div className="doe-monitor-detail">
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
              <details>
                <summary>Informações para o suporte da execução</summary>
                <p>
                  Execução: <code>{detail.executionId}</code>
                </p>
                <p>
                  Origem: <code>{detail.origem}</code>
                </p>
              </details>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
