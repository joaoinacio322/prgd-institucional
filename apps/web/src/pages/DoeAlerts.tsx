import { DateInput } from '../components/LocalizedInputs';
import DoeReviewControls, { doeStatusLabel, type DoeReview } from './DoeReviewControls';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ChevronRight, Mail, MailOpen } from 'lucide-react';
import { Empty, ErrorNotice, Modal, formatDate } from '../components/Interface';
import { PageFilters } from '../components/WorkspaceLayout';
import { usePagedSearch } from '../components/usePagedSearch';
const types = [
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
];
type Document = { sha256: string; fonte: string | null; dataPublicacao: string | null };
type Readership = { count: number; last_name: string | null };
type Summary = DoeReview & {
  readership: Readership;
  id: string;
  external_id: string;
  received_at: string;
  documento: Document;
  pessoa: string;
  tipo: string;
  tema: string;
  orgao: string | null;
  pagina: number;
  total_pendencias: number;
};
type Detail = DoeReview & {
  readership: Readership;
  id: string;
  external_id: string;
  received_at: string;
  payload: {
    versaoEsquema: 1;
    documento: Document;
    ocorrencia: {
      id: string;
      pessoa: string;
      tipo: string;
      tema: string;
      funcao: string | null;
      orgao: string | null;
      ato: string | null;
      vigencia: string | null;
      condicao: string | null;
      pagina: number;
      origemTexto: string;
      trecho: string;
      pendencias: string[];
      situacao: 'previa_para_conferencia';
    };
  };
};
const publication = (value: string | null) =>
  value ? value.split('-').reverse().join('/') : 'Não informada';
function sourceUrl(value: string | null) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}
export default function DoeAlerts({
  documentHash,
  onClearDocument,
  publicationFilter,
  onClearPublication,
  active,
}: {
  documentHash?: string;
  onClearDocument: () => void;
  publicationFilter?: { date: string; person?: string };
  onClearPublication: () => void;
  active: boolean;
}) {
  const [q, setQ] = useState(''),
    [tipo, setTipo] = useState(''),
    [dateFilterReset, setDateFilterReset] = useState(0),
    [de, setDe] = useState(publicationFilter?.date ?? ''),
    [ate, setAte] = useState(publicationFilter?.date ?? ''),
    [pendencias, setPendencias] = useState(''),
    [situacao, setSituacao] = useState(documentHash || publicationFilter ? 'todos' : 'pendente'),
    [leitura, setLeitura] = useState('todos'),
    [data, setData] = useState('publicacao'),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState<string | null>(null),
    [detail, setDetail] = useState<Detail | null>(null),
    [error, setError] = useState('');
  const query = new URLSearchParams({ q, situacao, leitura, data });
  if (documentHash) query.set('documentoHash', documentHash);
  if (publicationFilter?.person) query.set('pessoa', publicationFilter.person);
  for (const [key, value] of Object.entries({ tipo, de, ate, pendencias }))
    if (value) query.set(key, value);
  const history = usePagedSearch<
    Summary,
    { counts: Record<string, number>; readingCounts: Record<string, number> }
  >('/api/alertas-doe?' + query, revision);
  useEffect(() => {
    setDetail(null);
    setError('');
    if (!selected) return;
    let active = true;
    api<Detail>('/api/alertas-doe/' + selected)
      .then((data) => {
        if (active) setDetail(data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [selected]);
  function closeDetail() {
    setSelected(null);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body)
        document
          .querySelector<HTMLButtonElement>('.doe-status-filters button[aria-pressed="true"]')
          ?.focus();
    });
  }
  async function refreshDetail() {
    if (selected) setDetail(await api<Detail>('/api/alertas-doe/' + selected));
    setRevision((v) => v + 1);
  }
  const dateLabel =
    data === 'publicacao' ? 'Publicação' : data === 'recebimento' ? 'Recebimento' : 'Conferência';
  const o = detail?.payload.ocorrencia,
    d = detail?.payload.documento;
  return (
    <>
      {publicationFilter?.person && (
        <p className="notice">
          Pessoa: {publicationFilter.person}{' '}
          <button className="text-button" onClick={onClearPublication}>
            Remover filtro de pessoa
          </button>
        </p>
      )}
      {documentHash && (
        <p className="notice">
          Mostrando ocorrências já recebidas para a publicação selecionada.{' '}
          <button className="text-button" onClick={onClearDocument}>
            Ver todas as publicações
          </button>
        </p>
      )}
      <p className="doe-inbox-hint">
        Abra um alerta para conferir a publicação. A marcação de leitura é individual e não valida a
        ocorrência.
      </p>
      <div className="doe-status-filters" role="group" aria-label="Situação das ocorrências">
        {Object.entries({
          pendente: 'Pendentes',
          validado: 'Validados',
          descartado: 'Descartados',
          todos: 'Todos',
        }).map(([key, label]) => (
          <button
            key={key}
            className={situacao === key ? 'primary' : 'secondary'}
            aria-pressed={situacao === key}
            onClick={() => setSituacao(key)}
          >
            {label} ({history.meta?.counts[key] ?? '…'})
          </button>
        ))}
      </div>
      {active && (
        <PageFilters>
          <label>
            Leitura individual
            <select
              aria-label="Leitura individual"
              value={leitura}
              onChange={(e) => setLeitura(e.target.value)}
            >
              <option value="todos">Todos ({history.meta?.readingCounts.todos ?? '…'})</option>
              <option value="nao_lidos">
                Não lidos ({history.meta?.readingCounts.nao_lidos ?? '…'})
              </option>
              <option value="lidos">Lidos ({history.meta?.readingCounts.lidos ?? '…'})</option>
            </select>
          </label>
          <label>
            Data utilizada
            <select
              aria-label="Data utilizada"
              value={data}
              onChange={(e) => setData(e.target.value)}
            >
              <option value="publicacao">Publicação</option>
              <option value="recebimento">Recebimento</option>
              <option value="conferencia">Conferência (última decisão)</option>
            </select>
          </label>
          <label>
            Buscar ocorrência
            <input
              type="search"
              value={q}
              maxLength={100}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Pessoa, órgão, tema ou ato"
            />
          </label>
          <label>
            Tipo
            <select aria-label="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
              <option value="">Todos os tipos</option>
              {types.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label>
            {dateLabel} de
            <DateInput key={dateFilterReset} value={de} onValueChange={setDe} />
          </label>
          <label>
            {dateLabel} até
            <DateInput key={dateFilterReset} value={ate} onValueChange={setAte} />
          </label>
          <label>
            Pendências
            <select
              aria-label="Pendências"
              value={pendencias}
              onChange={(e) => setPendencias(e.target.value)}
            >
              <option value="">Todas</option>
              <option value="com">Com pendências informadas</option>
              <option value="sem">Sem pendências informadas</option>
            </select>
          </label>
          <button
            className="text-button"
            onClick={() => {
              setQ('');
              setTipo('');
              if (publicationFilter?.person) onClearPublication();
              setDateFilterReset((reset) => reset + 1);
              setDe('');
              setAte('');
              setPendencias('');
              setSituacao('pendente');
              setLeitura('todos');
              setData('publicacao');
            }}
          >
            Limpar filtros
          </button>
        </PageFilters>
      )}
      <ErrorNotice message={history.error} />
      <section
        className="doe-inbox"
        aria-label="Histórico de alertas DOE"
        aria-busy={history.loading}
      >
        <div className="doe-inbox-heading">
          <span>Ocorrências</span>
          <span>Data do DOE</span>
        </div>
        {history.items.map((item) => (
          <button
            key={item.id}
            className={`doe-inbox-row${item.read_at ? '' : ' is-unread'}`}
            aria-label={`Ver ocorrência: ${item.pessoa}, ${item.tipo}, ${item.orgao ?? 'órgão não informado'}, DOE ${publication(item.documento.dataPublicacao)}, ${doeStatusLabel[item.status]}, ${item.read_at ? 'lido por você' : 'não lido por você'}${item.readership.count ? `, lido por ${item.readership.last_name}${item.readership.count > 1 ? ` e mais ${item.readership.count - 1}` : ''}` : ''}`}
            onClick={() => setSelected(item.id)}
          >
            <span className="doe-inbox-icon" aria-hidden="true">
              {item.read_at ? <MailOpen size={19} /> : <Mail size={19} />}
            </span>
            <span className="doe-inbox-content">
              <span className="doe-inbox-subject">
                <strong className="doe-inbox-person">{item.pessoa}</strong>
                {!item.read_at && (
                  <span className="doe-unread-tag">
                    <span />
                    Não lido
                  </span>
                )}
                {(situacao === 'todos' || item.status !== 'pendente') && (
                  <span className="badge gray">{doeStatusLabel[item.status]}</span>
                )}
              </span>
              <span className="doe-inbox-description">
                <span className="doe-inbox-type">{item.tipo}</span>
                {item.orgao && <span className="doe-inbox-organization">{item.orgao}</span>}
              </span>
              {item.readership.count > 0 && (
                <span className="doe-inbox-readers">
                  Lido por {item.readership.last_name}
                  {item.readership.count > 1 && ` e mais ${item.readership.count - 1}`}
                </span>
              )}
            </span>
            <span
              className="doe-inbox-date"
              aria-label={`Data do DOE: ${publication(item.documento.dataPublicacao)}`}
            >
              {publication(item.documento.dataPublicacao)}
            </span>
            <ChevronRight className="doe-inbox-chevron" size={18} aria-hidden="true" />
          </button>
        ))}
        {history.loading && <p role="status">Carregando alertas DOE…</p>}
        {!history.loading && !history.error && !history.items.length && (
          <Empty>Nenhuma ocorrência encontrada.</Empty>
        )}
      </section>
      {history.nextOffset !== null && (
        <button className="secondary more" disabled={history.loading} onClick={history.loadMore}>
          Carregar mais alertas
        </button>
      )}
      {selected && (
        <Modal title="Ocorrência DOE" onClose={closeDetail} dismissOnEscape confirmOnDirty={false}>
          <ErrorNotice message={error} />
          {!detail && !error && <p role="status">Carregando ocorrência…</p>}
          {detail && o && d && (
            <div className="doe-alert-detail">
              <p className="notice">
                Evidência original do monitor, preservada. A conferência humana é registrada
                separadamente e não aplica atos em cadastros.
              </p>
              <div className="doe-detail-heading">
                <span className="badge gray">{doeStatusLabel[detail.status]}</span>
                <h3>{o.pessoa}</h3>
                <p>
                  {o.tipo} · {o.orgao ?? 'Órgão não informado'}
                </p>
              </div>
              <dl className="doe-detail-facts">
                {Object.entries({
                  Tema: o.tema,
                  Função: o.funcao,
                  Órgão: o.orgao,
                  'Referência do ato': o.ato,
                  Vigência: o.vigencia,
                  Condição: o.condicao,
                }).map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value ?? 'Não informado'}</dd>
                  </div>
                ))}
                <div>
                  <dt>Publicação</dt>
                  <dd>{publication(d.dataPublicacao)}</dd>
                </div>
                <div>
                  <dt>Página</dt>
                  <dd>{o.pagina}</dd>
                </div>
                <div>
                  <dt>Origem do texto</dt>
                  <dd>{o.origemTexto}</dd>
                </div>
                <div>
                  <dt>Recebimento</dt>
                  <dd>{formatDate(detail.received_at)}</dd>
                </div>
                <div>
                  <dt>Fonte</dt>
                  <dd>
                    {sourceUrl(d.fonte) ? (
                      <a
                        className="text-button"
                        href={sourceUrl(d.fonte)}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                      >
                        Abrir publicação
                      </a>
                    ) : (
                      'Não informada'
                    )}
                  </dd>
                </div>
                {sourceUrl(d.fonte) &&
                  new URL(sourceUrl(d.fonte)!).pathname.toLowerCase().endsWith('.pdf') && (
                    <>
                      <div>
                        <dt>Página no PDF</dt>
                        <dd>
                          <a
                            className="text-button"
                            href={(() => {
                              const url = new URL(sourceUrl(d.fonte)!);
                              url.hash = 'page=' + o.pagina;
                              return url.href;
                            })()}
                            target="_blank"
                            rel="noopener noreferrer"
                            referrerPolicy="no-referrer"
                          >
                            Abrir PDF na página {o.pagina}
                          </a>
                        </dd>
                      </div>
                    </>
                  )}
              </dl>
              <h3>Trecho literal</h3>
              <blockquote>{o.trecho}</blockquote>
              <h3>Pendências informadas pelo monitor</h3>
              {o.pendencias.length ? (
                <ul>
                  {o.pendencias.map((value, index) => (
                    <li key={index}>{value}</li>
                  ))}
                </ul>
              ) : (
                <p>
                  O monitor não apontou pendências de extração. A situação da conferência humana é
                  mostrada separadamente.
                </p>
              )}
              <DoeReaders key={detail.id} id={detail.id} revision={revision} />
              <details className="doe-support-info">
                <summary>Informações para o suporte</summary>
                <dl>
                  <dt>Hash SHA-256 do documento</dt>
                  <dd>
                    <code>{d.sha256}</code>
                  </dd>
                  <dt>Identificador da ocorrência</dt>
                  <dd>
                    <code>{detail.external_id}</code>
                  </dd>
                </dl>
              </details>
              <DoeReviewControls id={detail.id} review={detail} onRefresh={refreshDetail} />
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

function DoeReaders({ id, revision }: { id: string; revision: number }) {
  const readers = usePagedSearch<{ name: string; read_at: string }>(
    `/api/alertas-doe/${id}/leituras`,
    revision,
  );
  return (
    <details className="doe-team-reads">
      <summary>Quem leu este alerta</summary>
      <p>A marcação de cada pessoa é independente. Ler não significa validar.</p>
      <ErrorNotice message={readers.error} />
      <ul>
        {readers.items.map((reader, index) => (
          <li key={index}>
            {reader.name} · {formatDate(reader.read_at)}
          </li>
        ))}
      </ul>
      {readers.loading && <p role="status">Carregando leituras…</p>}
      {!readers.loading && !readers.error && !readers.items.length && (
        <p>Ninguém marcou este alerta como lido.</p>
      )}
      {readers.nextOffset !== null && (
        <button className="secondary" disabled={readers.loading} onClick={readers.loadMore}>
          Mostrar mais leituras
        </button>
      )}
    </details>
  );
}
