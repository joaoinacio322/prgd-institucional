import { useEffect, useState } from 'react';
import { api } from '../api';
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
type Summary = {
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
type Detail = {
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
export default function DoeAlerts() {
  const [q, setQ] = useState(''),
    [tipo, setTipo] = useState(''),
    [de, setDe] = useState(''),
    [ate, setAte] = useState(''),
    [pendencias, setPendencias] = useState(''),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState<string | null>(null),
    [detail, setDetail] = useState<Detail | null>(null),
    [error, setError] = useState('');
  const query = new URLSearchParams({ q });
  for (const [key, value] of Object.entries({ tipo, de, ate, pendencias }))
    if (value) query.set(key, value);
  const history = usePagedSearch<Summary>('/api/alertas-doe?' + query, revision);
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
  const o = detail?.payload.ocorrencia,
    d = detail?.payload.documento;
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">DIÁRIO OFICIAL DO ESTADO</span>
          <h1>Alertas DOE</h1>
        </div>
        <button
          className="secondary"
          disabled={history.loading}
          onClick={() => setRevision((v) => v + 1)}
        >
          Atualizar histórico
        </button>
      </div>
      <p className="notice">
        Ocorrências recebidas do monitor, pendentes de conferência humana. O recebimento não valida
        o acontecimento nem altera cadastros.
      </p>
      <PageFilters>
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
          Publicação de
          <input type="date" value={de} onChange={(e) => setDe(e.target.value)} />
        </label>
        <label>
          Publicação até
          <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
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
            setDe('');
            setAte('');
            setPendencias('');
          }}
        >
          Limpar filtros
        </button>
      </PageFilters>
      <ErrorNotice message={history.error} />
      <section className="doe-alert-list" aria-label="Histórico de alertas DOE">
        {history.items.map((item) => (
          <article key={item.id} className="panel doe-alert-card">
            <span className="badge gray">Pendente de conferência</span>
            <h2>{item.pessoa}</h2>
            <p>
              {item.tipo} · {item.tema}
            </p>
            <dl>
              <dt>Órgão informado</dt>
              <dd>{item.orgao ?? 'Não informado'}</dd>
              <dt>Publicação</dt>
              <dd>
                {publication(item.documento.dataPublicacao)} · página {item.pagina}
              </dd>
              <dt>Recebimento</dt>
              <dd>{formatDate(item.received_at)}</dd>
              <dt>Pendências informadas</dt>
              <dd>{item.total_pendencias}</dd>
            </dl>
            <button className="secondary" onClick={() => setSelected(item.id)}>
              Ver ocorrência
            </button>
          </article>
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
        <Modal
          title="Ocorrência DOE"
          onClose={() => setSelected(null)}
          dismissOnEscape
          confirmOnDirty={false}
        >
          <ErrorNotice message={error} />
          {!detail && !error && <p role="status">Carregando ocorrência…</p>}
          {detail && o && d && (
            <div className="doe-alert-detail">
              <p className="notice">
                Prévia para conferência humana. Nenhum cadastro foi alterado por este recebimento.
              </p>
              <dl>
                {Object.entries({
                  'Nome no DOE': o.pessoa,
                  'Tipo informado': o.tipo,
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
                <dt>Publicação</dt>
                <dd>{publication(d.dataPublicacao)}</dd>
                <dt>Página</dt>
                <dd>{o.pagina}</dd>
                <dt>Origem do texto</dt>
                <dd>{o.origemTexto}</dd>
                <dt>Recebimento</dt>
                <dd>{formatDate(detail.received_at)}</dd>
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
                      Abrir publicação de origem
                    </a>
                  ) : (
                    'Não informada'
                  )}
                </dd>
                <dt>Hash SHA-256 do documento</dt>
                <dd>
                  <code>{d.sha256}</code>
                </dd>
                <dt>Identificador da ocorrência</dt>
                <dd>
                  <code>{detail.external_id}</code>
                </dd>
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
                <p>O monitor não apontou pendências. A conferência humana continua necessária.</p>
              )}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
