import { useEffect, useRef, useState } from 'react';
import { api, downloadFile } from '../api';
import { ErrorNotice, formatDate } from '../components/Interface';
import { formatPhone } from '../components/LocalizedInputs';
import { usePagedSearch } from '../components/usePagedSearch';
import PaginationBar, { usePagination } from '../components/PaginationBar';
import VenueFormV4, { type VenueOptions, type VenueRecord } from './VenueFormV4';

type Venue = VenueRecord;
type Options = VenueOptions;

const contactSlots = [
  [1, 'contact_phone_1', 'contact_name_1'],
  [2, 'contact_phone_2', 'contact_name_2'],
] as const;

const spaceTypeLabels: Record<string, string> = {
  auditorio: 'Auditório',
  sala: 'Sala de treinamento',
  centro: 'Centro de convenções',
  anfiteatro: 'Anfiteatro / Espaço aberto',
};

const category = (nature: string) =>
  ['estadual', 'municipal', 'privado'].includes(nature) ? nature : 'outro';

const formattedCep = (cep: string) => cep.replace(/^(\d{5})(\d+)/, '$1-$2');
const venueName = (v: Venue) => (v.name === v.space ? v.name : `${v.name} — ${v.space}`);
const resourceState = (v: boolean | null | undefined) =>
  v === true ? 'Disponível' : v === false ? 'Não disponível' : 'Não informado';
const displayValue = (v: unknown) =>
  v === null || v === undefined || v === '' ? 'Não informado' : String(v);

function formatFullAddress(v: Venue) {
  const street = [v.address, v.address_number, v.address_complement].filter(Boolean).join(', ');
  const cityState = [v.municipality, v.state].filter(Boolean).join(' - ');
  const area = [v.neighborhood, cityState].filter(Boolean).join(', ');
  const main = [street, area].filter(Boolean).join(' — ');
  const cep = v.postal_code ? `CEP ${formattedCep(v.postal_code)}` : '';
  return [main, cep].filter(Boolean).join(', ') || 'Endereço não informado';
}

function mapsQueryUrl(v: Venue) {
  const parts = [
    v.address ? [v.address, v.address_number].filter(Boolean).join(' ') : venueName(v),
    v.neighborhood,
    v.municipality,
    v.state || 'PE',
  ].filter(Boolean);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.join(', '))}`;
}

function summarizeHighlights(v: Venue, resourceLabels?: Record<string, string>) {
  const parts: string[] = [];
  if (v.capacity != null) {
    parts.push(`Capacidade: ${v.capacity} ${v.capacity === 1 ? 'lugar' : 'lugares'}`);
  } else {
    parts.push('Capacidade não informada');
  }
  const enabled: string[] = [];
  if (v.resources?.acessibilidade === true) enabled.push('Acessível');
  if (v.resources?.estacionamento === true) enabled.push('Estacionamento');
  if (v.resources?.som === true && v.resources?.projetor === true) {
    enabled.push('Som e projeção');
  } else {
    if (v.resources?.som === true) enabled.push('Sonorização');
    if (v.resources?.projetor === true) enabled.push('Projetor');
  }
  if (v.resources?.internet === true) enabled.push('Wi-Fi');
  if (v.resources?.ar_condicionado === true) enabled.push('Climatizado');
  if (!enabled.length && resourceLabels) {
    for (const [k, label] of Object.entries(resourceLabels)) {
      if (v.resources?.[k] === true) {
        enabled.push(label);
        break;
      }
    }
  }
  if (enabled.length) parts.push(enabled.slice(0, 2).join(' · '));
  return parts.join(' · ');
}

export default function Venues() {
  const [options, setOptions] = useState<Options | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const [municipality, setMunicipality] = useState('');
  const [nature, setNature] = useState('');
  const [status, setStatus] = useState('ativo');
  const [capacity, setCapacity] = useState('');
  const [chairs, setChairs] = useState('');
  const [resources, setResources] = useState<string[]>([]);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<Venue | null>(null);
  const [editor, setEditor] = useState<{ record?: Venue } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const timer = window.setTimeout(() => setQ(searchInput.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    api<Options>('/api/locais/opcoes')
      .then(setOptions)
      .catch((e: Error) => setError(e.message));
  }, []);

  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3200);
  }

  const filters = {
    q,
    municipality,
    status,
    ...(nature ? { nature } : {}),
    ...(capacity !== '' ? { capacityMin: capacity } : {}),
    ...(chairs !== '' ? { chairsMin: chairs } : {}),
    resources: resources.join(','),
  };
  const query = new URLSearchParams(filters).toString();
  const list = usePagedSearch<Venue>('/api/locais?' + query, revision, 100);
  const venuePag = usePagination(list.items, [query, revision], 10);

  useEffect(() => setSelected(new Set()), [query, revision]);

  const activeAdvancedCount =
    (municipality.trim() ? 1 : 0) +
    (nature ? 1 : 0) +
    (capacity !== '' ? 1 : 0) +
    (chairs !== '' ? 1 : 0) +
    resources.length;

  function clearAllFilters() {
    setSearchInput('');
    setQ('');
    setMunicipality('');
    setNature('');
    setStatus('ativo');
    setCapacity('');
    setChairs('');
    setResources([]);
  }

  async function openDetail(id: string) {
    setBusy(true);
    setError('');
    try {
      setDetail(await api<Venue>('/api/locais/' + id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function openEdit(venue: Venue) {
    setBusy(true);
    setError('');
    try {
      const fresh = await api<Venue>('/api/locais/' + venue.id);
      setDetail(null);
      setEditor({ record: fresh });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaved(
    id: string,
    message = 'Cadastro do local salvo.',
    closeDetail = false,
  ) {
    if (closeDetail) setDetail(null);
    else if (detail?.id === id) setDetail(await api<Venue>('/api/locais/' + id));
    setEditor(null);
    setRevision((v) => v + 1);
    showToast(message);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function exportAs(format: 'pdf' | 'xlsx') {
    setBusy(true);
    setError('');
    try {
      await downloadFile(
        '/api/locais/exportar',
        { format, ids: [...selected], filters },
        'prgd-comparativo-locais.' + format,
      );
      showToast(
        format === 'pdf' ? 'Comparativo exportado em PDF' : 'Planilha de locais exportada',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function toggleSelect(id: string) {
    setSelected((old) => {
      const next = new Set(old);
      if (next.has(id)) {
        next.delete(id);
      } else {
        if (next.size >= 500) {
          setError('Selecione até 500 espaços.');
          return old;
        }
        next.add(id);
      }
      setError('');
      return next;
    });
  }

  if (editor && options) {
    return (
      <VenueFormV4
        key={editor.record?.id ?? 'new'}
        options={options}
        record={editor.record}
        onCancel={() => {
          setEditor(null);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onSaved={handleSaved}
      />
    );
  }

  return (
    <div className="v4-venues-page">
      <section className="v4-venues-head">
        <div className="v4-venues-title-group">
          <span className="v4-venues-eyebrow">Eventos · Locais</span>
          <h1 ref={heading} tabIndex={-1} className="v4-venues-title">
            Locais e auditórios
          </h1>
          <p className="v4-venues-subtitle">
            Espaços pré-cadastrados para reutilização rápida na criação e edição de eventos.
          </p>
        </div>

        <div className="v4-venues-head-actions">
          <div className="v4-venues-search">
            <span className="material-symbols-outlined" aria-hidden="true">
              search
            </span>
            <input
              type="search"
              maxLength={100}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Buscar local ou cidade..."
              aria-label="Buscar local"
            />
          </div>

          <button
            type="button"
            className="v4-venues-btn-primary"
            disabled={!options || busy}
            onClick={() => {
              setEditor({});
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              add
            </span>
            <span>Cadastrar local</span>
          </button>
        </div>
      </section>

      <section className="v4-venues-utility" aria-label="Filtros e exportação de locais">
        <div className="v4-venues-status-tabs" role="tablist" aria-label="Situação dos locais">
          {(
            [
              ['ativo', 'Ativos'],
              ['indisponivel', 'Indisponíveis'],
              ['todos', 'Ativos e indisponíveis'],
              ['inativo', 'Arquivados'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={status === key}
              className={'v4-venues-tab' + (status === key ? ' is-active' : '')}
              onClick={() => setStatus(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="v4-venues-utility-right">
          {selected.size > 0 && (
            <span className="v4-venues-selection-pill">
              {selected.size} {selected.size === 1 ? 'selecionado' : 'selecionados'}
            </span>
          )}
          <button
            type="button"
            className={
              'v4-venues-btn-subtle' + (showAdvanced || activeAdvancedCount ? ' is-active' : '')
            }
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced((v) => !v)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              tune
            </span>
            <span>Filtros{activeAdvancedCount ? ` (${activeAdvancedCount})` : ''}</span>
          </button>
          <button
            type="button"
            className="v4-venues-btn-subtle"
            disabled={busy || list.loading}
            onClick={() => void exportAs('pdf')}
            title="Exportar comparativo em PDF"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              picture_as_pdf
            </span>
            <span>PDF</span>
          </button>
          <button
            type="button"
            className="v4-venues-btn-subtle"
            disabled={busy || list.loading}
            onClick={() => void exportAs('xlsx')}
            title="Exportar comparativo em planilha XLSX"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              table_view
            </span>
            <span>Planilha</span>
          </button>
        </div>
      </section>

      {showAdvanced && (
        <section className="v4-venues-adv-card" aria-label="Filtros avançados de locais">
          <div className="v4-venues-adv-grid">
            <label className="v4-venues-field">
              <span>Município</span>
              <input
                type="text"
                maxLength={120}
                placeholder="Ex: Recife, Olinda..."
                value={municipality}
                onChange={(e) => setMunicipality(e.target.value)}
              />
            </label>
            <label className="v4-venues-field">
              <span>Tipo de local</span>
              <div className="v4-doe-select-wrap">
                <select
                  aria-label="Tipo de local"
                  className="v4-doe-select"
                  value={nature}
                  onChange={(e) => setNature(e.target.value)}
                >
                  <option value="">Todos os tipos</option>
                  {Object.entries(options?.natures ?? {}).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
                <span
                  className="material-symbols-outlined v4-doe-select-caret"
                  aria-hidden="true"
                >
                  expand_more
                </span>
              </div>
            </label>
            <label className="v4-venues-field">
              <span>Capacidade mínima</span>
              <input
                type="number"
                min={0}
                max={1000000}
                step={1}
                placeholder="Ex: 100"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
            </label>
            <label className="v4-venues-field">
              <span>Cadeiras mínimas</span>
              <input
                type="number"
                min={0}
                max={1000000}
                step={1}
                placeholder="Ex: 80"
                value={chairs}
                onChange={(e) => setChairs(e.target.value)}
              />
            </label>
          </div>

          <div className="v4-venues-adv-resources">
            <span className="v4-venues-adv-label">Recursos necessários</span>
            <div className="v4-venues-chip-grid">
              {Object.entries(options?.resources ?? {}).map(([k, l]) => {
                const active = resources.includes(k);
                return (
                  <label key={k} className={'v4-venues-chip' + (active ? ' is-checked' : '')}>
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={(e) =>
                        setResources((old) =>
                          e.target.checked ? [...old, k] : old.filter((item) => item !== k),
                        )
                      }
                    />
                    <span>{l}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="v4-venues-adv-foot">
            <span className="v4-venues-adv-hint">
              A disponibilidade na data desejada deve ser confirmada com a administração do local.
            </span>
            <button type="button" className="v4-venues-btn-subtle" onClick={clearAllFilters}>
              Limpar filtros
            </button>
          </div>
        </section>
      )}

      <ErrorNotice message={error || list.error} />

      <section
        className="v4-venues-grid"
        aria-label="Locais cadastrados"
        aria-busy={list.loading}
      >
        {venuePag.pageItems.map((v) => {
          const count = v.event_count ?? 0;
          const badgeVariant =
            v.status === 'inativo'
              ? 'is-archived'
              : v.status === 'indisponivel'
                ? 'is-unavailable'
                : count > 0
                  ? 'is-events'
                  : 'is-available';
          const badgeLabel =
            v.status === 'inativo'
              ? 'Arquivado'
              : v.status === 'indisponivel'
                ? 'Indisponível'
                : count > 0
                  ? `${count} ${count === 1 ? 'evento' : 'eventos'}`
                  : 'Disponível';
          const isChecked = selected.has(v.id);

          return (
            <article key={v.id} className={'v4-venue-card' + (isChecked ? ' is-selected' : '')}>
              <div className="v4-venue-card-top">
                <div className="v4-venue-card-id">
                  <div className="v4-venue-icon-box" aria-hidden="true">
                    <span className="material-symbols-outlined">apartment</span>
                  </div>
                  <div className="v4-venue-title-col">
                    <h2 className="v4-venue-name">
                      <button
                        type="button"
                        className="v4-venue-name-btn"
                        disabled={busy}
                        onClick={() => void openDetail(v.id)}
                      >
                        {venueName(v)}
                      </button>
                    </h2>
                    <span className="v4-venue-meta">
                      {summarizeHighlights(v, options?.resources)}
                    </span>
                  </div>
                </div>
                <span className={`v4-venue-badge ${badgeVariant}`}>{badgeLabel}</span>
              </div>

              <div className="v4-venue-address-block">
                <p className="v4-venue-address">{formatFullAddress(v)}</p>
                {v.administrator && <span className="v4-venue-admin">{v.administrator}</span>}
              </div>

              <div className="v4-venue-card-foot">
                <div className="v4-venue-foot-left">
                  <a
                    href={mapsQueryUrl(v)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="v4-venue-map-link"
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      location_on
                    </span>
                    <span>Ver no mapa</span>
                  </a>
                </div>

                <div className="v4-venue-foot-right">
                  <label
                    className="v4-venue-compare-check"
                    title="Selecionar espaço para comparativo PDF/Planilha"
                  >
                    <input
                      type="checkbox"
                      aria-label={`Selecionar para comparativo: ${venueName(v)}`}
                      checked={isChecked}
                      onChange={() => toggleSelect(v.id)}
                    />
                    <span>Comparar</span>
                  </label>
                  <button
                    type="button"
                    className="v4-venue-btn-edit"
                    disabled={busy}
                    onClick={() => void openDetail(v.id)}
                  >
                    Detalhes
                  </button>
                  <button
                    type="button"
                    className="v4-venue-btn-edit"
                    disabled={busy}
                    onClick={() => void openEdit(v)}
                  >
                    Editar
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {list.loading && (
        <div className="v4-venues-state" role="status">
          Carregando locais…
        </div>
      )}

      {!list.loading && !list.error && !list.items.length && (
        <div className="v4-venues-empty">
          <span className="material-symbols-outlined" aria-hidden="true">
            apartment
          </span>
          <p>Nenhum local encontrado com os filtros informados.</p>
          {(q || activeAdvancedCount > 0 || status !== 'ativo') && (
            <button type="button" className="v4-venues-btn-subtle" onClick={clearAllFilters}>
              Limpar filtros
            </button>
          )}
        </div>
      )}

      <PaginationBar
        id="venues-pagination"
        variant="card"
        page={venuePag.page}
        total={venuePag.total}
        onPageChange={venuePag.setPage}
        emptyText="Nenhum local encontrado"
        hasMore={list.nextOffset !== null}
        loadingMore={list.loading}
        onLoadMore={list.loadMore}
      />

      {detail && options && (
        <VenueDetailModal
          venue={detail}
          options={options}
          onClose={() => setDetail(null)}
          onEdit={() => void openEdit(detail)}
        />
      )}

      {toast && (
        <div className="v4-venues-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

function VenueDetailModal({
  venue: v,
  options,
  onClose,
  onEdit,
}: {
  venue: Venue;
  options: Options;
  onClose: () => void;
  onEdit: () => void;
}) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const structuredContacts = Array.isArray(v.contacts)
    ? v.contacts.filter((c) => c.name || c.phone || c.email)
    : [];
  const hasLegacyContacts =
    Boolean(v.contact) ||
    Boolean(v.email) ||
    contactSlots.some(([, phone, name]) => Boolean(v[phone] || v[name]));

  return (
    <div
      className="v4-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="venue-detail-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="v4-venues-modal v4-venues-modal-wide">
        <div className="v4-venues-modal-head">
          <div className="v4-venues-modal-titles">
            <div className="v4-venues-detail-badges">
              <span className="v4-venue-badge is-events">
                {options.statuses[v.status] ?? v.status}
              </span>
              <span className="v4-venue-badge is-available">
                {options.natures[category(v.nature)]}
              </span>
              {v.space_type && spaceTypeLabels[v.space_type] && (
                <span className="v4-venue-badge is-archived">
                  {spaceTypeLabels[v.space_type]}
                </span>
              )}
            </div>
            <h2 id="venue-detail-title">{venueName(v)}</h2>
            <p>{formatFullAddress(v)}</p>
          </div>
          <button
            type="button"
            className="v4-venues-modal-close"
            aria-label="Fechar"
            onClick={onClose}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <div className="v4-venues-modal-body">
          {v.status === 'indisponivel' && v.unavailable_reason && (
            <div className="v4-vform-unavail-banner">
              <span className="material-symbols-outlined" aria-hidden="true">
                block
              </span>
              <span>Motivo da indisponibilidade: {v.unavailable_reason}</span>
            </div>
          )}

          <dl className="v4-venues-facts-grid">
            {[
              ['Órgão / entidade', v.administrator],
              ['Capacidade', v.capacity != null ? `${v.capacity} lugares` : null],
              ['Cadeiras', v.chair_count],
              ['Microfones', v.microphone_count],
              ['Complemento', v.address_complement],
              ['Ponto de referência', v.address_reference],
              ...(v.chair_type ? [['Tipo de cadeira', v.chair_type]] : []),
              ...(v.dimensions ? [['Medidas do espaço', v.dimensions]] : []),
              ...(v.stage_dimensions ? [['Medidas do palco', v.stage_dimensions]] : []),
              ...(v.usage ? [['Tipos de uso', v.usage]] : []),
            ].map(([label, val]) => (
              <div key={String(label)} className="v4-venues-fact-item">
                <dt>{label}</dt>
                <dd>{displayValue(val)}</dd>
              </div>
            ))}
          </dl>

          {(structuredContacts.length > 0 || hasLegacyContacts) && (
            <div className="v4-venues-detail-section">
              <h3>Contatos</h3>
              {structuredContacts.length > 0 ? (
                <dl className="v4-venues-facts-grid">
                  {structuredContacts.map((c, idx) => (
                    <div key={idx} className="v4-venues-fact-item">
                      <dt>{c.name || `Contato ${idx + 1}`}</dt>
                      <dd>
                        {[c.phone && formatPhone(c.phone), c.email].filter(Boolean).join(' · ') ||
                          'Não informado'}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <dl className="v4-venues-facts-grid">
                  {contactSlots.map(
                    ([i, phone, name]) =>
                      (v[phone] || v[name]) && (
                        <div key={i} className="v4-venues-fact-item">
                          <dt>Telefone {i}</dt>
                          <dd>
                            {[v[phone] && formatPhone(v[phone]), v[name]]
                              .filter(Boolean)
                              .join(' · ')}
                          </dd>
                        </div>
                      ),
                  )}
                  {v.email && (
                    <div className="v4-venues-fact-item">
                      <dt>E-mail</dt>
                      <dd>{v.email}</dd>
                    </div>
                  )}
                  {v.contact && (
                    <div className="v4-venues-fact-item">
                      <dt>Contato institucional</dt>
                      <dd>{v.contact}</dd>
                    </div>
                  )}
                </dl>
              )}
            </div>
          )}

          <div className="v4-venues-detail-section">
            <h3>Recursos do espaço</h3>
            <div className="v4-venues-res-summary">
              {Object.entries(options.resources).map(([k, label]) => {
                const state = v.resources[k];
                return (
                  <div
                    key={k}
                    className={
                      'v4-venues-res-pill' +
                      (state === true ? ' is-yes' : state === false ? ' is-no' : '')
                    }
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      {state === true ? 'check_circle' : state === false ? 'cancel' : 'help'}
                    </span>
                    <span>{label}</span>
                    <small>{resourceState(state)}</small>
                  </div>
                );
              })}
            </div>
          </div>

          {Array.isArray(v.photos) && v.photos.length > 0 && (
            <div className="v4-venues-detail-section">
              <h3>Fotos do local</h3>
              <div className="v4-vform-photo-grid is-detail">
                {v.photos.map((src, idx) => (
                  <div key={idx} className="v4-vform-photo-item">
                    <img src={src} alt={`Foto ${idx + 1} de ${venueName(v)}`} />
                  </div>
                ))}
              </div>
            </div>
          )}

          {v.notes && (
            <div className="v4-venues-detail-section">
              <h3>Observações e condições de uso</h3>
              <p className="v4-venues-notes">{v.notes}</p>
            </div>
          )}

          {v.photos_url && (
            <div>
              <a
                href={v.photos_url}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
                className="v4-venue-map-link"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  photo_library
                </span>
                <span>Abrir link de fotos</span>
              </a>
            </div>
          )}

          <p className="v4-venues-audit-note">
            Atualizado por {v.updated_by_name} em {formatDate(v.updated_at)}.
          </p>
        </div>

        <div className="v4-venues-modal-foot">
          <a
            href={mapsQueryUrl(v)}
            target="_blank"
            rel="noopener noreferrer"
            className="v4-venue-map-link"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              location_on
            </span>
            <span>Ver no mapa</span>
          </a>
          <div className="v4-venues-modal-foot-actions">
            <button type="button" className="v4-venues-btn-outline" onClick={onClose}>
              Fechar
            </button>
            <button type="button" className="v4-venues-btn-primary" onClick={onEdit}>
              <span className="material-symbols-outlined" aria-hidden="true">
                edit
              </span>
              <span>Editar local</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
