import { useEffect, useRef, useState } from 'react';
import { Building2, ChevronRight, Download, Plus, Upload } from 'lucide-react';
import { api, downloadFile } from '../api';
import { Empty, ErrorNotice, Modal, Success, formatDate } from '../components/Interface';
import { PageFilters } from '../components/WorkspaceLayout';
import { usePagedSearch } from '../components/usePagedSearch';
const fields = [
  ['name', 'Nome do local'],
  ['space', 'Ambiente / espaço'],
  ['neighborhood', 'Bairro'],
  ['municipality', 'Município'],
  ['address', 'Endereço'],
  ['administrator', 'Instituição administradora'],
  ['chair_type', 'Tipo de cadeira'],
  ['usage', 'Tipos de uso'],
  ['dimensions', 'Medidas do espaço'],
  ['stage_dimensions', 'Medidas do palco'],
  ['photos_url', 'Link de fotos'],
  ['contact', 'Contato institucional'],
  ['email', 'E-mail'],
  ['notes', 'Observações / condições de uso'],
] as const;
type TextKey = (typeof fields)[number][0];
type Data = Record<TextKey, string | null> & {
  resources: Record<string, boolean | null>;
  capacity: number | null;
  chair_count: number | null;
  microphone_count: number | null;
  nature: string;
  status: string;
};
type Venue = Data & {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
  updated_by_name: string;
};
type Options = {
  resources: Record<string, string>;
  natures: Record<string, string>;
  statuses: Record<string, string>;
  importHeaders: string[];
};
type Draft = Record<TextKey, string> & {
  resources: Record<string, boolean | null>;
  capacity: string;
  chair_count: string;
  microphone_count: string;
  nature: string;
  status: string;
};
type Preview = {
  sourceHash: string;
  rows: {
    rowNumber: number;
    sourceName: string;
    sourceSpace: string;
    data: Data | null;
    warnings: string[];
    issues: string[];
    duplicate: boolean;
    exists: boolean;
  }[];
};
const resourceState = (v: boolean | null | undefined) =>
  v === true ? 'Disponível' : v === false ? 'Não disponível' : 'Não informado';
const value = (v: unknown) =>
  v === null || v === undefined || v === '' ? 'Não informado' : String(v);
function draftOf(o: Options, v?: Venue): Draft {
  return {
    ...Object.fromEntries(fields.map(([k]) => [k, v?.[k] ?? ''])),
    resources: Object.fromEntries(
      Object.keys(o.resources).map((k) => [k, v?.resources[k] ?? null]),
    ),
    capacity: v?.capacity?.toString() ?? '',
    chair_count: v?.chair_count?.toString() ?? '',
    microphone_count: v?.microphone_count?.toString() ?? '',
    nature: v?.nature ?? 'nao_informado',
    status: v?.status ?? 'ativo',
  } as Draft;
}
export default function Venues() {
  const [options, setOptions] = useState<Options | null>(null),
    [q, setQ] = useState(''),
    [municipality, setMunicipality] = useState(''),
    [administrator, setAdministrator] = useState(''),
    [nature, setNature] = useState(''),
    [status, setStatus] = useState('ativo'),
    [capacity, setCapacity] = useState(''),
    [chairs, setChairs] = useState(''),
    [resources, setResources] = useState<string[]>([]),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState<Set<string>>(new Set()),
    [detail, setDetail] = useState<Venue | null>(null),
    [editor, setEditor] = useState<{ record?: Venue } | null>(null),
    [importing, setImporting] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    api<Options>('/api/locais/opcoes')
      .then(setOptions)
      .catch((e) => setError(e.message));
  }, []);
  const filters = {
    q,
    municipality,
    administrator,
    status,
    ...(nature ? { nature } : {}),
    ...(capacity !== '' ? { capacityMin: capacity } : {}),
    ...(chairs !== '' ? { chairsMin: chairs } : {}),
    resources: resources.join(','),
  };
  const query = new URLSearchParams(filters).toString(),
    history = usePagedSearch<Venue>('/api/locais?' + query, revision);
  useEffect(() => setSelected(new Set()), [query, revision]);
  function refocus() {
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) heading.current?.focus();
    });
  }
  async function open(id: string, trigger: HTMLButtonElement) {
    detailTrigger.current = trigger;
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
  async function saved(id: string) {
    if (detail?.id === id) setDetail(await api<Venue>('/api/locais/' + id));
    setEditor(null);
    setRevision((v) => v + 1);
    setSuccess('Cadastro do local salvo.');
    refocus();
  }
  async function exportAs(format: 'pdf' | 'xlsx') {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await downloadFile(
        '/api/locais/exportar',
        { format, ids: [...selected], filters },
        'prgd-comparativo-locais.' + format,
      );
      setSuccess('Comparativo exportado. A emissão foi registrada no histórico.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">EVENTOS</span>
          <h1 ref={heading} tabIndex={-1}>
            Locais para eventos
          </h1>
          <p className="venue-intro">Encontre e compare espaços para suas atividades.</p>
        </div>
        <div className="venue-actions">
          <button
            className="secondary"
            disabled={!options || busy}
            onClick={() => setImporting(true)}
          >
            <Upload size={16} />
            Importar CSV
          </button>
          <button className="primary" disabled={!options || busy} onClick={() => setEditor({})}>
            <Plus size={16} />
            Novo local
          </button>
        </div>
      </div>
      <PageFilters>
        <label>
          Buscar local
          <input
            type="search"
            maxLength={100}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Local, ambiente, bairro ou endereço"
          />
        </label>
        <label>
          Capacidade mínima
          <input
            type="number"
            min={0}
            max={1000000}
            step={1}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
          />
        </label>
        <label>
          Quantidade mínima de cadeiras
          <input
            type="number"
            min={0}
            max={1000000}
            step={1}
            value={chairs}
            onChange={(e) => setChairs(e.target.value)}
          />
        </label>
        <label>
          Situação do local
          <select
            aria-label="Situação do local"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="todos">Todas</option>
            {Object.entries(options?.statuses ?? {}).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <details className="venue-filter-resources">
          <summary>Recursos necessários ({resources.length})</summary>
          {Object.entries(options?.resources ?? {}).map(([k, l]) => (
            <label className="venue-check" key={k}>
              <input
                type="checkbox"
                checked={resources.includes(k)}
                onChange={(e) =>
                  setResources((old) =>
                    e.target.checked ? [...old, k] : old.filter((v) => v !== k),
                  )
                }
              />
              {l}
            </label>
          ))}
        </details>
        <details className="venue-more-filters">
          <summary>Localização e administração</summary>
          <label>
            Município
            <input
              value={municipality}
              maxLength={120}
              onChange={(e) => setMunicipality(e.target.value)}
            />
          </label>
          <label>
            Natureza do local
            <select
              aria-label="Natureza do local"
              value={nature}
              onChange={(e) => setNature(e.target.value)}
            >
              <option value="">Todas as naturezas</option>
              {Object.entries(options?.natures ?? {}).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            Administração
            <input
              value={administrator}
              maxLength={180}
              onChange={(e) => setAdministrator(e.target.value)}
            />
          </label>
        </details>
        <button
          className="text-button"
          onClick={() => {
            setQ('');
            setMunicipality('');
            setAdministrator('');
            setNature('');
            setStatus('ativo');
            setCapacity('');
            setChairs('');
            setResources([]);
          }}
        >
          Limpar filtros
        </button>
      </PageFilters>
      <ErrorNotice message={error || history.error} />
      <Success message={success} />
      <div className="venue-export-bar">
        <span>
          <span className="venue-selection-label">
            {selected.size
              ? `${selected.size} espaços selecionados`
              : 'Exportar os resultados dos filtros'}
          </span>
          <small>A disponibilidade na data desejada deve ser confirmada com o local.</small>
        </span>
        <div className="venue-actions">
          <button
            className="text-button"
            disabled={busy || history.loading}
            onClick={() => setRevision((v) => v + 1)}
          >
            Atualizar catálogo
          </button>
          <button
            className="secondary"
            disabled={busy || history.loading}
            onClick={() => void exportAs('pdf')}
          >
            <Download size={16} />
            Exportar PDF
          </button>
          <button
            className="secondary"
            disabled={busy || history.loading}
            onClick={() => void exportAs('xlsx')}
          >
            <Download size={16} />
            Exportar planilha
          </button>
        </div>
      </div>
      <section className="venue-list" aria-label="Locais cadastrados" aria-busy={history.loading}>
        {history.items.map((v) => (
          <article className="venue-row" key={v.id}>
            <input
              type="checkbox"
              aria-label={`Selecionar: ${v.name} — ${v.space}`}
              checked={selected.has(v.id)}
              onChange={(e) => {
                const checked = e.target.checked;
                if (checked && selected.size >= 500) {
                  setError('Selecione até 500 espaços.');
                  return;
                }
                setError('');
                setSelected((old) => {
                  const next = new Set(old);
                  if (checked) {
                    next.add(v.id);
                  } else next.delete(v.id);
                  return next;
                });
              }}
            />
            <button
              className="venue-open"
              disabled={busy}
              onClick={(e) => void open(v.id, e.currentTarget)}
              aria-label={`Ver local: ${v.name} — ${v.space}`}
            >
              <Building2 size={21} aria-hidden="true" />
              <span className="venue-row-content">
                <strong>{v.name}</strong>
                <span>
                  {v.space} ·{' '}
                  {[v.neighborhood, v.municipality].filter(Boolean).join(' · ') ||
                    'Localização não informada'}
                </span>
                <span className="venue-row-meta">
                  Capacidade: {value(v.capacity)} · Cadeiras: {value(v.chair_count)}
                  {v.nature !== 'nao_informado' && ` · ${options?.natures[v.nature] ?? v.nature}`}
                  {v.administrator && ` · ${v.administrator}`}
                  {v.status !== 'ativo' && ` · ${options?.statuses[v.status] ?? v.status}`}
                </span>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </article>
        ))}
        {history.loading && <p role="status">Carregando locais…</p>}
        {!history.loading && !history.error && !history.items.length && (
          <Empty>Nenhum local encontrado com estes filtros.</Empty>
        )}
      </section>
      {history.nextOffset !== null && (
        <button className="secondary more" disabled={history.loading} onClick={history.loadMore}>
          Carregar mais locais
        </button>
      )}
      {detail && options && (
        <Modal
          title="Local para eventos"
          onClose={() => {
            setDetail(null);
            requestAnimationFrame(() => {
              if (detailTrigger.current?.isConnected && !detailTrigger.current.disabled)
                detailTrigger.current.focus();
              else heading.current?.focus();
            });
          }}
          dismissOnEscape
          confirmOnDirty={false}
          className="venue-modal"
        >
          <div className="venue-detail-title">
            <span className="badge gray">{options.statuses[detail.status]}</span>
            <h3>{detail.name}</h3>
            <p>{detail.space}</p>
          </div>
          <VenueFacts data={detail} options={options} />
          <p className="field-help">
            Atualizado por {detail.updated_by_name} em {formatDate(detail.updated_at)}.
          </p>
          <div className="venue-actions">
            <button className="primary" onClick={() => setEditor({ record: detail })}>
              Editar local
            </button>
          </div>
        </Modal>
      )}
      {editor && options && (
        <VenueEditor
          key={editor.record?.id ?? 'new'}
          options={options}
          record={editor.record}
          onClose={() => {
            setEditor(null);
            refocus();
          }}
          onSaved={saved}
        />
      )}
      {importing && options && (
        <VenueImport
          options={options}
          onClose={() => setImporting(false)}
          onImported={(r) => {
            setImporting(false);
            setRevision((v) => v + 1);
            setSuccess(
              `${r.created} espaços cadastrados; ${r.skipped} registros repetidos preservados.`,
            );
          }}
        />
      )}
    </>
  );
}
function VenueFacts({ data: v, options }: { data: Data; options: Options }) {
  return (
    <>
      <dl className="venue-facts">
        {Object.entries({
          Bairro: v.neighborhood,
          Município: v.municipality,
          Endereço: v.address,
          Natureza: options.natures[v.nature],
          Administração: v.administrator,
          Capacidade: v.capacity,
          'Quantidade de cadeiras': v.chair_count,
          'Tipo de cadeira': v.chair_type,
          'Tipos de uso': v.usage,
          'Medidas do espaço': v.dimensions,
          'Medidas do palco': v.stage_dimensions,
          'Quantidade de microfones': v.microphone_count,
          'Contato institucional': v.contact,
          'E-mail': v.email,
        }).map(([k, l]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{value(l)}</dd>
          </div>
        ))}
      </dl>
      {v.photos_url && (
        <a
          className="text-button"
          href={v.photos_url}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
        >
          Abrir link de fotos
        </a>
      )}
      <h3>Recursos do espaço</h3>
      <dl className="venue-resource-summary">
        {Object.entries(options.resources).map(([k, l]) => (
          <div key={k}>
            <dt>{l}</dt>
            <dd className={v.resources[k] === true ? 'venue-available' : ''}>
              {resourceState(v.resources[k])}
            </dd>
          </div>
        ))}
      </dl>
      {v.notes && (
        <>
          <h3>Observações e condições de uso</h3>
          <p className="venue-notes">{v.notes}</p>
        </>
      )}
    </>
  );
}
function VenueEditor({
  options,
  record,
  onClose,
  onSaved,
}: {
  options: Options;
  record?: Venue;
  onClose: () => void;
  onSaved: (id: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(() => draftOf(options, record)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  function resource(key: string, next: boolean | null) {
    setDraft((old) => ({
      ...old,
      resources: { ...old.resources, [key]: next },
      ...(key === 'cadeiras'
        ? {
            chair_count:
              next === false
                ? '0'
                : next === null || old.chair_count === '0'
                  ? ''
                  : old.chair_count,
          }
        : {}),
      ...(key === 'microfone'
        ? {
            microphone_count:
              next === false
                ? '0'
                : next === null || old.microphone_count === '0'
                  ? ''
                  : old.microphone_count,
          }
        : {}),
    }));
  }
  async function save() {
    setBusy(true);
    setError('');
    try {
      const data = {
        ...draft,
        ...Object.fromEntries(
          fields
            .filter(([k]) => k !== 'name' && k !== 'space')
            .map(([k]) => [k, draft[k].trim() || null]),
        ),
        capacity: draft.capacity === '' ? null : Number(draft.capacity),
        chair_count: draft.chair_count === '' ? null : Number(draft.chair_count),
        microphone_count: draft.microphone_count === '' ? null : Number(draft.microphone_count),
        ...(record ? { version: record.version } : {}),
      };
      const r = await api<{ id: string }>(
        record ? '/api/locais/' + record.id : '/api/locais',
        data,
      );
      await onSaved(r.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={record ? 'Editar local' : 'Novo local'}
      onClose={() => {
        if (!busy) onClose();
      }}
      dismissOnEscape
      className="venue-modal"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={busy} className="venue-fieldset">
          <legend>Identificação e condições do espaço</legend>
          <div className="venue-form-grid">
            {fields.map(([key, label]) => (
              <label key={key} className={['address', 'notes'].includes(key) ? 'venue-span' : ''}>
                {label}
                {key === 'name' || key === 'space' ? ' *' : ''}
                {key === 'notes' ? (
                  <textarea
                    value={draft[key]}
                    maxLength={4000}
                    onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                  />
                ) : (
                  <input
                    name={key}
                    value={draft[key]}
                    type={key === 'email' ? 'email' : key === 'photos_url' ? 'url' : 'text'}
                    maxLength={
                      ['name', 'space', 'administrator'].includes(key)
                        ? 180
                        : key === 'email'
                          ? 254
                          : key === 'photos_url'
                            ? 2000
                            : key === 'address' ||
                                key === 'contact' ||
                                key === 'dimensions' ||
                                key === 'stage_dimensions' ||
                                key === 'chair_type'
                              ? 500
                              : key === 'usage'
                                ? 1000
                                : 120
                    }
                    required={key === 'name' || key === 'space'}
                    onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                  />
                )}
              </label>
            ))}
            <label>
              Capacidade de pessoas
              <input
                type="number"
                min={0}
                max={1000000}
                step={1}
                value={draft.capacity}
                onChange={(e) => setDraft({ ...draft, capacity: e.target.value })}
              />
            </label>
            <label>
              Natureza do espaço
              <select
                aria-label="Natureza do espaço"
                value={draft.nature}
                onChange={(e) => setDraft({ ...draft, nature: e.target.value })}
              >
                {Object.entries(options.natures).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Situação do cadastro
              <select
                aria-label="Situação do cadastro"
                value={draft.status}
                onChange={(e) => setDraft({ ...draft, status: e.target.value })}
              >
                {Object.entries(options.statuses).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </fieldset>
        <fieldset className="venue-fieldset" disabled={busy}>
          <legend>Recursos disponíveis</legend>
          <p className="field-help">
            Marque o que o local possui. Um traço no quadradinho indica informação ainda não
            conferida. Use “Limpar informação” para voltar ao estado não informado.
          </p>
          <div className="venue-resource-grid">
            {Object.entries(options.resources).map(([key, label]) => (
              <div
                className={
                  'venue-resource-card' + (draft.resources[key] === true ? ' available' : '')
                }
                key={key}
              >
                <label>
                  <input
                    type="checkbox"
                    aria-label={label}
                    checked={draft.resources[key] === true}
                    ref={(el) => {
                      if (el) el.indeterminate = draft.resources[key] === null;
                    }}
                    onChange={(e) => resource(key, e.target.checked)}
                  />
                  <span>
                    {label}
                    <small>{resourceState(draft.resources[key])}</small>
                  </span>
                </label>
                {draft.resources[key] !== null && (
                  <button
                    type="button"
                    className="text-button"
                    aria-label={`Limpar informação: ${label}`}
                    onClick={() => resource(key, null)}
                  >
                    Limpar informação
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="venue-form-grid">
            <label>
              Quantidade de cadeiras
              <input
                type="number"
                min={1}
                max={1000000}
                step={1}
                disabled={draft.resources.cadeiras !== true}
                value={draft.chair_count}
                onChange={(e) => setDraft({ ...draft, chair_count: e.target.value })}
              />
            </label>
            <label>
              Quantidade de microfones
              <input
                type="number"
                min={1}
                max={1000000}
                step={1}
                disabled={draft.resources.microfone !== true}
                value={draft.microphone_count}
                onChange={(e) => setDraft({ ...draft, microphone_count: e.target.value })}
              />
            </label>
          </div>
        </fieldset>
        <ErrorNotice message={error} />
        <div className="form-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button className="primary" disabled={busy}>
            {busy ? 'Salvando…' : 'Salvar local'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
function VenueImport({
  options,
  onClose,
  onImported,
}: {
  options: Options;
  onClose: () => void;
  onImported: (r: { created: number; skipped: number }) => void;
}) {
  const [csv, setCsv] = useState(''),
    [preview, setPreview] = useState<Preview | null>(null),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const ticket = useRef(0),
    newCount = preview?.rows.filter((r) => r.data && !r.exists && !r.duplicate).length ?? 0;
  async function choose(file?: File) {
    const current = ++ticket.current;
    setPreview(null);
    setCsv('');
    setConfirmed(false);
    setError('');
    if (!file) return;
    if (file.size > 262144) {
      setError('O CSV deve ter até 256 KiB.');
      return;
    }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      if (current === ticket.current) setCsv(text);
    } catch {
      if (current === ticket.current)
        setError('Não foi possível ler o arquivo. Salve como CSV UTF-8 e tente novamente.');
    }
  }
  async function inspect() {
    setBusy(true);
    setError('');
    setConfirmed(false);
    try {
      setPreview(await api<Preview>('/api/locais/importar/previa', { csv }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    if (!preview) return;
    setBusy(true);
    setError('');
    try {
      onImported(
        await api('/api/locais/importar/confirmar', {
          csv,
          sourceHash: preview.sourceHash,
          confirm: confirmed,
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function model() {
    const text =
      options.importHeaders.map((v) => '"' + v.replaceAll('"', '""') + '"').join(',') + '\r\n';
    const url = URL.createObjectURL(
      new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'prgd-modelo-locais.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <Modal
      title="Importar espaços"
      onClose={() => {
        if (!busy) onClose();
      }}
      dismissOnEscape
      confirmOnDirty={false}
      className="venue-modal"
    >
      <p>
        No Google Sheets, abra a aba Espaços e use Arquivo → Fazer download → CSV. O arquivo
        original não será alterado. Confira os dados antes de cadastrar.
      </p>
      <div className="venue-actions">
        <button className="text-button" onClick={model}>
          Baixar modelo CSV
        </button>
      </div>
      <label>
        Arquivo CSV
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(e) => void choose(e.target.files?.[0])}
        />
      </label>
      <div className="venue-actions">
        <button className="secondary" disabled={!csv || busy} onClick={() => void inspect()}>
          Gerar prévia
        </button>
      </div>
      <ErrorNotice message={error} />
      {preview && (
        <>
          <p role="status">
            {newCount} novos espaços · {preview.rows.filter((r) => r.exists || r.duplicate).length}{' '}
            repetidos · {preview.rows.filter((r) => r.issues.length).length} linhas com erro.
          </p>
          <p className="field-help">
            Registros existentes serão preservados. Campos desconhecidos permanecem não informados;
            valores que precisam de conferência ficam nas observações.
          </p>
          <ul className="venue-preview">
            {preview.rows.map((r) => (
              <li key={r.rowNumber}>
                <details>
                  <summary>
                    Linha {r.rowNumber}: {r.data?.name ?? r.sourceName} —{' '}
                    {r.data?.space ?? r.sourceSpace} ·{' '}
                    {r.issues.length
                      ? 'Corrigir'
                      : r.exists
                        ? 'Já cadastrado'
                        : r.duplicate
                          ? 'Repetido no arquivo'
                          : 'Novo'}
                    {r.warnings.length ? ` · ${r.warnings.length} pendências` : ''}
                  </summary>
                  {r.issues.length > 0 && (
                    <ul>
                      {r.issues.map((i, n) => (
                        <li key={n}>{i}</li>
                      ))}
                    </ul>
                  )}
                  {r.data && <VenueFacts data={r.data} options={options} />}
                </details>
              </li>
            ))}
          </ul>
          {preview.rows.some((r) => r.issues.length) ? (
            <p className="notice">Corrija as linhas com erro no CSV e gere uma nova prévia.</p>
          ) : newCount === 0 ? (
            <p>Nenhum novo espaço para cadastrar. Os registros atuais serão mantidos.</p>
          ) : (
            <>
              <label className="venue-check">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                Conferi a prévia e autorizo cadastrar os novos espaços.
              </label>
              <div className="form-actions">
                <button
                  className="primary"
                  disabled={!confirmed || busy}
                  onClick={() => void confirm()}
                >
                  {busy ? 'Importando…' : 'Confirmar importação'}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
