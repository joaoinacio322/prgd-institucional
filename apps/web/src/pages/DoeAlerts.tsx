import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { DateInput } from '../components/LocalizedInputs';
import { Empty, ErrorNotice, formatDate } from '../components/Interface';
import { usePagedSearch } from '../components/usePagedSearch';
import PaginationBar, { usePagination } from '../components/PaginationBar';
import DoeReviewControls, { doeStatusLabel, type DoeReview } from './DoeReviewControls';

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

const capitalize = (value: string) =>
  value ? value.charAt(0).toUpperCase() + value.slice(1) : value;

function sourceUrl(value: string | null) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function doePageHref(doc: Document, pagina: number) {
  const safe = sourceUrl(doc.fonte);
  if (safe) {
    try {
      const url = new URL(safe);
      if (url.pathname.toLowerCase().endsWith('.pdf') && pagina > 0) {
        url.hash = 'page=' + pagina;
      }
      return url.href;
    } catch {
      return safe;
    }
  }
  if (doc.dataPublicacao && /^\d{4}-\d{2}-\d{2}$/.test(doc.dataPublicacao)) {
    const params = new URLSearchParams({ edicao: doc.dataPublicacao });
    if (pagina > 0) params.set('pagina', String(pagina));
    return `https://diariooficial.cepe.com.br/diariooficialweb/#/visualizar-jornal?${params.toString()}`;
  }
  return undefined;
}

export default function DoeAlerts({
  documentHash,
  onClearDocument,
  publicationFilter,
  onClearPublication,
  onToast,
}: {
  documentHash?: string;
  onClearDocument: () => void;
  publicationFilter?: { date: string; person?: string };
  onClearPublication: () => void;
  active: boolean;
  onToast?: (message: string) => void;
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
    [filtersOpen, setFiltersOpen] = useState(false),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState<string | null>(null),
    [detail, setDetail] = useState<Detail | null>(null),
    [error, setError] = useState('');

  const readerRef = useRef<HTMLElement | null>(null);

  const query = new URLSearchParams({ q, situacao, leitura, data });
  if (documentHash) query.set('documentoHash', documentHash);
  if (publicationFilter?.person) query.set('pessoa', publicationFilter.person);
  for (const [key, value] of Object.entries({ tipo, de, ate, pendencias })) {
    if (value) query.set(key, value);
  }

  const history = usePagedSearch<
    Summary,
    { counts: Record<string, number>; readingCounts: Record<string, number> }
  >('/api/alertas-doe?' + query, revision, 100);
  const doePag = usePagination(
    history.items,
    [q, situacao, leitura, data, documentHash, publicationFilter?.person, tipo, de, ate, pendencias, revision],
    10,
  );

  // Auto-select first alert in queue so the Live Publication Reader stays populated
  useEffect(() => {
    if (!history.items.length) {
      setSelected(null);
      setDetail(null);
      return;
    }
    if (!selected || !history.items.some((item) => item.id === selected)) {
      setSelected(history.items[0].id);
    }
  }, [history.items, selected]);

  useEffect(() => {
    setError('');
    if (!selected) {
      setDetail(null);
      return;
    }
    let activeFetch = true;
    api<Detail>('/api/alertas-doe/' + selected)
      .then((loaded) => {
        if (activeFetch) setDetail(loaded);
      })
      .catch((e) => {
        if (activeFetch) setError(e.message);
      });
    return () => {
      activeFetch = false;
    };
  }, [selected, revision]);

  async function refreshDetail() {
    if (selected) {
      try {
        setDetail(await api<Detail>('/api/alertas-doe/' + selected));
      } catch {
        // list reload below will handle selection fallback
      }
    }
    setRevision((v) => v + 1);
  }

  const activeAdvancedCount =
    (leitura !== 'todos' ? 1 : 0) +
    (data !== 'publicacao' ? 1 : 0) +
    (tipo ? 1 : 0) +
    (de ? 1 : 0) +
    (ate ? 1 : 0) +
    (pendencias ? 1 : 0);

  const dateLabel =
    data === 'publicacao' ? 'Publicação' : data === 'recebimento' ? 'Recebimento' : 'Conferência';

  const o = detail?.payload.ocorrencia;
  const d = detail?.payload.documento;
  const pdfHref = d ? sourceUrl(d.fonte) : undefined;
  const isPdf = Boolean(pdfHref && new URL(pdfHref).pathname.toLowerCase().endsWith('.pdf'));

  function handleSelectRow(id: string) {
    setSelected(id);
    if (window.innerWidth <= 1024) {
      requestAnimationFrame(() => {
        readerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }

  function clearFilters() {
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
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {publicationFilter?.person && (
        <div className="v4-doe-banner" role="status">
          <span>
            Filtrando publicações por pessoa: <strong>{publicationFilter.person}</strong>
          </span>
          <button type="button" className="v4-doe-btn-outline" onClick={onClearPublication}>
            Remover filtro de pessoa
          </button>
        </div>
      )}

      {documentHash && (
        <div className="v4-doe-banner" role="status">
          <span>Mostrando ocorrências já recebidas para a publicação selecionada.</span>
          <button type="button" className="v4-doe-btn-outline" onClick={onClearDocument}>
            Ver todas as publicações
          </button>
        </div>
      )}

      {/* Inline Triage Control Bar */}
      <section className="v4-doe-control-card" aria-label="Filtros da fila de alertas">
        <div className="v4-doe-control-row">
          <div
            className="v4-doe-chips doe-status-filters"
            role="group"
            aria-label="Situação das ocorrências"
          >
            {Object.entries({
              pendente: 'Pendentes',
              validado: 'Validados',
              descartado: 'Descartados',
              todos: 'Todos',
            }).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`v4-doe-chip${situacao === key ? ' active' : ''}`}
                aria-pressed={situacao === key}
                onClick={() => setSituacao(key)}
              >
                {label} ({history.meta?.counts[key] ?? '…'})
              </button>
            ))}
          </div>

          <div className="v4-doe-control-right">
            <div className="v4-doe-search-wrap">
              <span className="material-symbols-outlined" aria-hidden="true">
                search
              </span>
              <input
                type="search"
                className="v4-doe-search-input"
                aria-label="Buscar ocorrência"
                value={q}
                maxLength={100}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar pessoa, órgão ou tema..."
              />
            </div>

            <button
              type="button"
              className={`v4-doe-filter-toggle${filtersOpen || activeAdvancedCount > 0 ? ' has-active' : ''}`}
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                tune
              </span>
              <span>Filtros</span>
              {activeAdvancedCount > 0 && (
                <span className="v4-doe-filter-badge">{activeAdvancedCount}</span>
              )}
            </button>
          </div>
        </div>

        {filtersOpen && (
          <div className="v4-doe-filters-drawer">
            <div className="v4-doe-filter-field">
              <label htmlFor="doe-filter-leitura">Leitura individual</label>
              <span className="v4-doe-select-wrap">
                <select
                  id="doe-filter-leitura"
                  className="v4-doe-select"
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
                <span className="material-symbols-outlined" aria-hidden="true">
                  expand_more
                </span>
              </span>
            </div>

            <div className="v4-doe-filter-field">
              <label htmlFor="doe-filter-data">Data utilizada</label>
              <span className="v4-doe-select-wrap">
                <select
                  id="doe-filter-data"
                  className="v4-doe-select"
                  aria-label="Data utilizada"
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                >
                  <option value="publicacao">Publicação</option>
                  <option value="recebimento">Recebimento</option>
                  <option value="conferencia">Conferência (última decisão)</option>
                </select>
                <span className="material-symbols-outlined" aria-hidden="true">
                  expand_more
                </span>
              </span>
            </div>

            <div className="v4-doe-filter-field">
              <label htmlFor="doe-filter-tipo">Tipo de ato</label>
              <span className="v4-doe-select-wrap">
                <select
                  id="doe-filter-tipo"
                  className="v4-doe-select"
                  aria-label="Tipo"
                  value={tipo}
                  onChange={(e) => setTipo(e.target.value)}
                >
                  <option value="">Todos os tipos</option>
                  {types.map((value) => (
                    <option key={value} value={value}>
                      {capitalize(value)}
                    </option>
                  ))}
                </select>
                <span className="material-symbols-outlined" aria-hidden="true">
                  expand_more
                </span>
              </span>
            </div>

            <div className="v4-doe-filter-field">
              <label>
                {dateLabel} de
                <DateInput key={`de-${dateFilterReset}`} value={de} onValueChange={setDe} />
              </label>
            </div>

            <div className="v4-doe-filter-field">
              <label>
                {dateLabel} até
                <DateInput key={`ate-${dateFilterReset}`} value={ate} onValueChange={setAte} />
              </label>
            </div>

            <div className="v4-doe-filter-field">
              <label htmlFor="doe-filter-pendencias">Pendências</label>
              <span className="v4-doe-select-wrap">
                <select
                  id="doe-filter-pendencias"
                  className="v4-doe-select"
                  aria-label="Pendências"
                  value={pendencias}
                  onChange={(e) => setPendencias(e.target.value)}
                >
                  <option value="">Todas</option>
                  <option value="com">Com pendências informadas</option>
                  <option value="sem">Sem pendências informadas</option>
                </select>
                <span className="material-symbols-outlined" aria-hidden="true">
                  expand_more
                </span>
              </span>
            </div>

            <div className="v4-doe-filter-field" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="v4-doe-btn-outline" onClick={clearFilters}>
                Limpar filtros
              </button>
            </div>
          </div>
        )}
      </section>

      <ErrorNotice message={history.error} />

      {/* True Split-Pane Reader (5 cols queue + 7 cols live reader) */}
      <section className="v4-doe-split" aria-label="Triagem e leitor de publicações do DOE">
        {/* Left (5 cols): Inbox Queue */}
        <div
          className="v4-doe-queue"
          aria-label="Histórico de alertas DOE"
          aria-busy={history.loading}
        >
          {doePag.pageItems.map((item) => {
            const isSelected = selected === item.id;
            const dateStr = publication(item.documento.dataPublicacao);
            const subtitleParts = [capitalize(item.tipo), item.orgao || item.tema].filter(Boolean);
            const itemDoeUrl = doePageHref(item.documento, item.pagina);
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                className={`v4-doe-row doe-inbox-row${item.read_at ? '' : ' is-unread'}${isSelected ? ' is-selected' : ''}`}
                aria-label={`Ver ocorrência: ${item.pessoa}, ${item.tipo}, ${item.orgao ?? 'órgão não informado'}, DOE ${dateStr}, ${doeStatusLabel[item.status]}, ${item.read_at ? 'lido por você' : 'não lido por você'}`}
                onClick={() => handleSelectRow(item.id)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleSelectRow(item.id);
                  }
                }}
              >
                <div className="v4-doe-row-top">
                  <span className="v4-doe-row-date" aria-label={`Data do DOE: ${dateStr}`}>
                    {dateStr}
                    {item.pagina > 0 ? ` · Pág. ${item.pagina}` : ''}
                  </span>
                  <span className="v4-doe-row-tags">
                    {(situacao === 'todos' || item.status !== 'pendente') && (
                      <span className={`v4-doe-status-mini is-${item.status}`}>
                        {doeStatusLabel[item.status]}
                      </span>
                    )}
                    {!item.read_at ? (
                      <span className="v4-doe-unread-pill doe-unread-tag">Não lido</span>
                    ) : (
                      <span className="v4-doe-read-label">Lido</span>
                    )}
                  </span>
                </div>

                <strong className="v4-doe-row-person doe-inbox-person">{item.pessoa}</strong>

                <span className="v4-doe-row-meta">{subtitleParts.join(' · ')}</span>

                {item.readership.count > 0 && (
                  <span className="v4-doe-row-readers doe-inbox-readers">
                    Lido por {item.readership.last_name}
                    {item.readership.count > 1 && ` e mais ${item.readership.count - 1}`}
                  </span>
                )}

                {itemDoeUrl && (
                  <div className="v4-doe-row-footer">
                    <a
                      href={itemDoeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      referrerPolicy="no-referrer"
                      className="v4-doe-card-open-link"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span>Abrir página no DOE</span>
                      <span className="material-symbols-outlined" aria-hidden="true">
                        open_in_new
                      </span>
                    </a>
                  </div>
                )}
              </div>
            );
          })}

          {history.loading && (
            <div className="v4-empty-card" role="status">
              <span className="material-symbols-outlined" aria-hidden="true">
                hourglass_top
              </span>
              <p style={{ margin: 0 }}>Carregando alertas DOE…</p>
            </div>
          )}

          {!history.loading && !history.error && !history.items.length && (
            <div className="v4-empty-card">
              <span className="material-symbols-outlined" aria-hidden="true">
                inbox
              </span>
              <strong style={{ fontSize: '15px' }}>Nenhuma ocorrência encontrada</strong>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--v4-on-surface-variant)' }}>
                Ajuste a situação, o termo de busca ou os filtros para consultar outras publicações.
              </p>
              {(q || activeAdvancedCount > 0 || situacao !== 'todos') && (
                <button
                  type="button"
                  className="v4-doe-btn-outline"
                  style={{ marginTop: '6px' }}
                  onClick={() => {
                    clearFilters();
                    setSituacao('todos');
                  }}
                >
                  Ver todas as ocorrências
                </button>
              )}
            </div>
          )}

          <PaginationBar
            id="doe-pagination"
            variant="card"
            page={doePag.page}
            total={doePag.total}
            onPageChange={doePag.setPage}
            emptyText="Nenhuma ocorrência encontrada"
            hasMore={history.nextOffset !== null}
            loadingMore={history.loading}
            onLoadMore={history.loadMore}
          />
        </div>

        {/* Right (7 cols): Live Publication Reader */}
        <article
          ref={readerRef}
          className="v4-doe-reader"
          aria-label="Leitor da publicação oficial do DOE"
        >
          {!selected && !history.loading ? (
            <div className="v4-doe-reader-body" style={{ alignItems: 'center', textAlign: 'center', padding: '48px 24px' }}>
              <span
                className="material-symbols-outlined"
                aria-hidden="true"
                style={{ fontSize: '40px', color: 'var(--v4-outline)' }}
              >
                article
              </span>
              <strong style={{ fontSize: '16px', color: 'var(--v4-on-surface)' }}>
                Selecione uma ocorrência na fila ao lado
              </strong>
              <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--v4-on-surface-variant)', maxWidth: '380px' }}>
                O trecho literal da publicação, os metadados oficiais e os controles de conferência humana aparecerão aqui.
              </p>
            </div>
          ) : (
            <>
              <div className="v4-doe-reader-head">
                <div>
                  <span className="v4-doe-reader-edition">
                    EDIÇÃO DOE-PE · {d ? publication(d.dataPublicacao) : '…'}
                    {o ? ` · PÁG. ${o.pagina}` : ''}
                  </span>
                  <h2 className="v4-doe-reader-title">
                    {o ? o.pessoa : 'Carregando publicação…'}
                  </h2>
                </div>
                {detail && (
                  <span className={`v4-doe-reader-status is-${detail.status}`}>
                    {doeStatusLabel[detail.status]}
                  </span>
                )}
              </div>

              <div className="v4-doe-reader-body">
                <ErrorNotice message={error} />
                {!detail && !error && <p role="status">Carregando ocorrência…</p>}

                {detail && o && d && (
                  <>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <span className="v4-doe-reader-sub">
                        {[capitalize(o.tipo), o.funcao || o.orgao || o.tema].filter(Boolean).join(' · ')}
                      </span>

                      <blockquote className="v4-doe-excerpt">{o.trecho}</blockquote>
                    </div>

                    {pdfHref && (
                      <div className="v4-doe-source-links">
                        <a
                          className="v4-doe-source-link"
                          href={pdfHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          referrerPolicy="no-referrer"
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">
                            open_in_new
                          </span>
                          <span>Abrir publicação</span>
                        </a>
                        {isPdf && (
                          <a
                            className="v4-doe-source-link"
                            href={(() => {
                              const url = new URL(pdfHref);
                              url.hash = 'page=' + o.pagina;
                              return url.href;
                            })()}
                            target="_blank"
                            rel="noopener noreferrer"
                            referrerPolicy="no-referrer"
                          >
                            <span className="material-symbols-outlined" aria-hidden="true">
                              picture_as_pdf
                            </span>
                            <span>Abrir PDF na página {o.pagina}</span>
                          </a>
                        )}
                      </div>
                    )}

                    <dl className="v4-doe-facts-card">
                      {Object.entries({
                        Tema: o.tema,
                        Função: o.funcao,
                        Órgão: o.orgao,
                        'Referência do ato': o.ato,
                        Vigência: o.vigencia,
                        Condição: o.condicao,
                        'Origem do texto': o.origemTexto,
                        Recebimento: formatDate(detail.received_at),
                      }).map(([label, value]) => (
                        <div className="v4-doe-fact-item" key={label}>
                          <dt>{label}</dt>
                          <dd>{value ?? 'Não informado'}</dd>
                        </div>
                      ))}
                    </dl>

                    {o.pendencias.length > 0 && (
                      <div className="v4-doe-pendencias">
                        <strong>Pendências informadas pelo monitor</strong>
                        <ul>
                          {o.pendencias.map((value, index) => (
                            <li key={index}>{value}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <DoeReviewControls
                      key={detail.id}
                      id={detail.id}
                      review={detail}
                      doePageUrl={doePageHref(d, o.pagina)}
                      onRefresh={refreshDetail}
                      onToast={onToast}
                    />

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <DoeReaders key={`readers-${detail.id}`} id={detail.id} revision={revision} />

                      <details className="v4-doe-accordion doe-support-info">
                        <summary>
                          <span>Informações para o suporte</span>
                          <span
                            className="material-symbols-outlined"
                            aria-hidden="true"
                            style={{ fontSize: '18px' }}
                          >
                            expand_more
                          </span>
                        </summary>
                        <div className="v4-doe-accordion-body">
                          <div className="v4-doe-fact-item">
                            <dt style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--v4-on-surface-variant)' }}>
                              Hash SHA-256 do documento
                            </dt>
                            <dd style={{ margin: 0 }}>
                              <code style={{ wordBreak: 'break-all', fontSize: '12px' }}>{d.sha256}</code>
                            </dd>
                          </div>
                          <div className="v4-doe-fact-item">
                            <dt style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--v4-on-surface-variant)' }}>
                              Identificador da ocorrência
                            </dt>
                            <dd style={{ margin: 0 }}>
                              <code style={{ wordBreak: 'break-all', fontSize: '12px' }}>{detail.external_id}</code>
                            </dd>
                          </div>
                        </div>
                      </details>
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </article>
      </section>
    </div>
  );
}

function DoeReaders({ id, revision }: { id: string; revision: number }) {
  const readers = usePagedSearch<{ name: string; read_at: string }>(
    `/api/alertas-doe/${id}/leituras`,
    revision,
  );
  return (
    <details className="v4-doe-accordion doe-team-reads">
      <summary>
        <span>Quem leu este alerta ({readers.items.length})</span>
        <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '18px' }}>
          expand_more
        </span>
      </summary>
      <div className="v4-doe-accordion-body">
        <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--v4-on-surface-variant)' }}>
          A marcação de cada pessoa é independente. Ler não significa validar.
        </p>
        <ErrorNotice message={readers.error} />
        {readers.items.length > 0 && (
          <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {readers.items.map((reader, index) => (
              <li key={index}>
                {reader.name} · {formatDate(reader.read_at)}
              </li>
            ))}
          </ul>
        )}
        {readers.loading && <p role="status">Carregando leituras…</p>}
        {!readers.loading && !readers.error && !readers.items.length && (
          <Empty>Ninguém marcou este alerta como lido.</Empty>
        )}
        {readers.nextOffset !== null && (
          <button
            type="button"
            className="v4-doe-btn-outline"
            disabled={readers.loading}
            onClick={readers.loadMore}
          >
            Mostrar mais leituras
          </button>
        )}
      </div>
    </details>
  );
}
