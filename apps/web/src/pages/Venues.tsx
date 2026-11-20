import { useEffect, useRef, useState } from 'react';
import { Building2, ChevronRight, Download, Plus } from 'lucide-react';
import { api, downloadFile } from '../api';
import { Empty, ErrorNotice, Modal, Success, formatDate } from '../components/Interface';
import { PageFilters } from '../components/WorkspaceLayout';
import { usePagedSearch } from '../components/usePagedSearch';
type Address = { address: string; neighborhood: string; municipality: string; state: string };
const contactSlots = [
  [1, 'contact_phone_1', 'contact_name_1'],
  [2, 'contact_phone_2', 'contact_name_2'],
] as const;
type ContactKey = (typeof contactSlots)[number][1 | 2] | 'email';
type Data = Record<keyof Address | ContactKey, string | null> & {
  name: string;
  space: string;
  administrator: string | null;
  chair_type: string | null;
  usage: string | null;
  dimensions: string | null;
  stage_dimensions: string | null;
  photos_url: string | null;
  contact: string | null;
  notes: string | null;
  postal_code: string | null;
  address_number: string | null;
  address_reference: string | null;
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
};
const category = (nature: string) =>
  ['estadual', 'municipal', 'privado'].includes(nature) ? nature : 'outro';
const formattedCep = (cep: string) => cep.replace(/^(\d{5})(\d+)/, '$1-$2');
function formattedPhone(digits: string) {
  if (!digits || digits.length > 11) return digits;
  if (digits.length < 3) return '(' + digits;
  const ddd = digits.slice(0, 2);
  const number = digits.slice(2);
  const prefix = digits.length === 11 ? 5 : 4;
  return `(${ddd}) ${number.slice(0, prefix)}${number.length > prefix ? '-' + number.slice(prefix) : ''}`;
}
const venueName = (v: Venue) => (v.name === v.space ? v.name : `${v.name} — ${v.space}`);
const resourceState = (v: boolean | null | undefined) =>
  v === true ? 'Disponível' : v === false ? 'Não disponível' : 'Não informado';
const value = (v: unknown) =>
  v === null || v === undefined || v === '' ? 'Não informado' : String(v);
export default function Venues() {
  const [options, setOptions] = useState<Options | null>(null),
    [q, setQ] = useState(''),
    [municipality, setMunicipality] = useState(''),
    [nature, setNature] = useState(''),
    [status, setStatus] = useState('ativo'),
    [capacity, setCapacity] = useState(''),
    [chairs, setChairs] = useState(''),
    [resources, setResources] = useState<string[]>([]),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState<Set<string>>(new Set()),
    [detail, setDetail] = useState<Venue | null>(null),
    [editor, setEditor] = useState<{ record?: Venue } | null>(null),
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
  async function saved(id: string, message = 'Cadastro do local salvo.', closeDetail = false) {
    if (closeDetail) setDetail(null);
    else if (detail?.id === id) setDetail(await api<Venue>('/api/locais/' + id));
    setEditor(null);
    setRevision((v) => v + 1);
    setSuccess(message);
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
            placeholder="Nome, bairro ou endereço"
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
            <option value="todos">Ativos e indisponíveis</option>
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
          <summary>Localização e tipo</summary>
          <label>
            Município
            <input
              value={municipality}
              maxLength={120}
              onChange={(e) => setMunicipality(e.target.value)}
            />
          </label>
          <label>
            Tipo de local
            <select
              aria-label="Tipo de local"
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
          </label>
        </details>
        <button
          className="text-button"
          onClick={() => {
            setQ('');
            setMunicipality('');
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
              aria-label={`Selecionar: ${venueName(v)}`}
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
              aria-label={`Ver local: ${venueName(v)}`}
            >
              <Building2 size={21} aria-hidden="true" />
              <span className="venue-row-content">
                <strong>{venueName(v)}</strong>
                <span>
                  {[v.neighborhood, v.municipality].filter(Boolean).join(' · ') ||
                    'Localização não informada'}
                </span>
                <span className="venue-row-meta">
                  Capacidade: {value(v.capacity)} · Cadeiras: {value(v.chair_count)}
                  {options && ` · ${options.natures[category(v.nature)]}`}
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
            <h3>{venueName(detail)}</h3>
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
    </>
  );
}
function VenueFacts({ data: v, options }: { data: Data; options: Options }) {
  return (
    <>
      <dl className="venue-facts">
        {Object.entries({
          Bairro: v.neighborhood,
          Município: [v.municipality, v.state].filter(Boolean).join(' - '),
          Endereço: [v.address, v.address_number].filter(Boolean).join(', '),
          CEP: v.postal_code && formattedCep(v.postal_code),
          'Ponto de referência': v.address_reference,
          Tipo: options.natures[category(v.nature)],
          Capacidade: v.capacity,
          'Quantidade de cadeiras': v.chair_count,
          'Tipo de cadeira': v.chair_type,
          'Tipos de uso': v.usage,
          'Medidas do espaço': v.dimensions,
          'Medidas do palco': v.stage_dimensions,
          'Quantidade de microfones': v.microphone_count,
        }).map(([k, l]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{value(l)}</dd>
          </div>
        ))}
      </dl>
      {(v.contact || v.email || contactSlots.some(([, phone, name]) => v[phone] || v[name])) && (
        <>
          <h3>Contatos</h3>
          <dl className="venue-facts">
            {contactSlots.map(
              ([i, phone, name]) =>
                (v[phone] || v[name]) && (
                  <div key={i}>
                    <dt>Telefone {i}</dt>
                    <dd>
                      {[v[phone] && formattedPhone(v[phone]), v[name]].filter(Boolean).join(' · ')}
                    </dd>
                  </div>
                ),
            )}
            {v.email && (
              <div>
                <dt>E-mail</dt>
                <dd>{v.email}</dd>
              </div>
            )}
            {v.contact && (
              <div>
                <dt>Contato institucional</dt>
                <dd>{v.contact}</dd>
              </div>
            )}
          </dl>
        </>
      )}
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
  onSaved: (id: string, message?: string, closeDetail?: boolean) => Promise<void>;
}) {
  const [name, setName] = useState(record?.name ?? '');
  const [nature, setNature] = useState(record ? category(record.nature) : '');
  const [capacity, setCapacity] = useState(record?.capacity?.toString() ?? '');
  const [status, setStatus] = useState(record?.status ?? 'ativo');
  const [resources, setResources] = useState(() =>
    Object.fromEntries(
      Object.keys(options.resources).map((key) => [
        key,
        record ? (record.resources[key] ?? null) : false,
      ]),
    ),
  );
  const [chairs, setChairs] = useState(record?.chair_count ? String(record.chair_count) : '');
  const [microphones, setMicrophones] = useState(
    record?.microphone_count ? String(record.microphone_count) : '',
  );
  const [cep, setCep] = useState(record?.postal_code ?? '');
  const [lookupCep, setLookupCep] = useState('');
  const [address, setAddress] = useState<Address>({
    address: record?.address ?? '',
    neighborhood: record?.neighborhood ?? '',
    municipality: record?.municipality ?? '',
    state: record?.state ?? '',
  });
  const [number, setNumber] = useState(record?.address_number ?? '');
  const [reference, setReference] = useState(record?.address_reference ?? '');
  const [contacts, setContacts] = useState<Record<ContactKey, string>>({
    contact_phone_1: record?.contact_phone_1 ?? '',
    contact_name_1: record?.contact_name_1 ?? '',
    contact_phone_2: record?.contact_phone_2 ?? '',
    contact_name_2: record?.contact_name_2 ?? '',
    email: record?.email ?? '',
  });
  const [manual, setManual] = useState(false);
  const [lookup, setLookup] = useState('');
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (lookupCep.length !== 8 || manual) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const result = await api<Address>('/api/locais/cep/' + lookupCep);
        if (active) {
          setAddress(result);
          setLookup(result.address && result.neighborhood ? '' : 'Complete os dados do endereço.');
          if (!result.address || !result.neighborhood) setManual(true);
        }
      } catch (e) {
        if (active) {
          setManual(true);
          setLookup((e as Error).message);
        }
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [lookupCep, manual]);

  function changeCep(value: string) {
    const digits = value.replace(/\D/g, '').slice(0, 8);
    if (digits === cep) return;
    setCep(digits);
    setLookupCep(digits);
    setManual(false);
    setLookup(digits.length === 8 ? 'Consultando CEP…' : '');
    setAddress({ address: '', neighborhood: '', municipality: '', state: '' });
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      const cleanedName = name.trim();
      const data = {
        name: cleanedName,
        space: record && record.space !== record.name ? record.space : cleanedName,
        administrator: record?.administrator,
        chair_type: record?.chair_type,
        usage: record?.usage,
        dimensions: record?.dimensions,
        stage_dimensions: record?.stage_dimensions,
        photos_url: record?.photos_url,
        contact: record?.contact,
        contact_phone_1: contacts.contact_phone_1 || null,
        contact_name_1: contacts.contact_name_1,
        contact_phone_2: contacts.contact_phone_2 || null,
        contact_name_2: contacts.contact_name_2,
        email: contacts.email,
        notes: record?.notes,
        nature: record && category(record.nature) === nature ? record.nature : nature,
        status,
        capacity: capacity ? Number(capacity) : null,
        resources,
        chair_count: resources.cadeiras
          ? chairs
            ? Number(chairs)
            : null
          : resources.cadeiras === false
            ? 0
            : null,
        microphone_count: resources.microfone
          ? microphones
            ? Number(microphones)
            : null
          : resources.microfone === false
            ? 0
            : null,
        postal_code: cep || null,
        address: address.address || null,
        neighborhood: address.neighborhood || null,
        municipality: address.municipality || null,
        state: address.state || null,
        address_number: number || null,
        address_reference: reference || null,
        ...(record ? { version: record.version } : {}),
      };
      const result = await api<{ id: string }>(
        record ? '/api/locais/' + record.id : '/api/locais',
        data,
      );
      await onSaved(result.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function changeArchive() {
    if (!record || busy) return;
    const archived = record.status !== 'inativo';
    setBusy(true);
    setError('');
    try {
      await api(`/api/locais/${record.id}/arquivo`, { version: record.version, archived });
      await onSaved(record.id, archived ? 'Local arquivado.' : 'Local restaurado.', true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const lookingUp = lookup === 'Consultando CEP…';
  const resolvedAddress = [
    address.address,
    address.neighborhood,
    [address.municipality, address.state].filter(Boolean).join(' - '),
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Modal
      title={record ? 'Editar local' : 'Novo local'}
      onClose={() => {
        if (!busy) onClose();
      }}
      dismissOnEscape
      className="venue-editor-modal"
    >
      <form
        className="venue-editor"
        onSubmit={(e) => {
          e.preventDefault();
          if (!lookingUp) void save();
        }}
      >
        <fieldset className="venue-fieldset" disabled={busy} aria-label="Dados do local">
          <div className="venue-form-grid venue-basic">
            <label className="venue-span">
              Nome do local
              <input
                required
                maxLength={180}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Tipo de local
              <select
                aria-label="Tipo de local"
                required
                value={nature}
                onChange={(e) => setNature(e.target.value)}
              >
                <option value="" disabled>
                  Selecione
                </option>
                {Object.entries(options.natures).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Capacidade
              <input
                type="number"
                min={0}
                max={1000000}
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
            </label>
          </div>
        </fieldset>
        <fieldset className="venue-fieldset" disabled={busy}>
          <legend>Endereço</legend>
          <div className="venue-form-grid venue-address">
            <label>
              CEP
              <input
                inputMode="numeric"
                autoComplete="postal-code"
                pattern="[0-9]{5}-?[0-9]{3}"
                maxLength={9}
                placeholder="00000-000"
                value={formattedCep(cep)}
                onChange={(e) => changeCep(e.target.value)}
              />
            </label>
            <label>
              Número
              <input
                autoComplete="address-line2"
                maxLength={30}
                value={number}
                onChange={(e) => setNumber(e.target.value)}
              />
            </label>
            <label>
              Ponto de referência (opcional)
              <input
                maxLength={250}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </label>
          </div>
          <div className="venue-address-summary">
            <span role="status">{lookup || (!manual && resolvedAddress)}</span>
            {!manual && (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setManual(true);
                  setLookup('');
                }}
              >
                {resolvedAddress ? 'Corrigir endereço' : 'Preencher endereço manualmente'}
              </button>
            )}
          </div>
          {manual && (
            <div className="venue-form-grid">
              {(
                [
                  ['address', 'Logradouro', 500],
                  ['neighborhood', 'Bairro', 120],
                  ['municipality', 'Município', 120],
                  ['state', 'UF', 2],
                ] as const
              ).map(([key, label, maxLength]) => (
                <label key={key}>
                  {label}
                  <input
                    maxLength={maxLength}
                    pattern={key === 'state' ? '[A-Z]{2}' : undefined}
                    value={address[key]}
                    onChange={(e) => {
                      const value = key === 'state' ? e.target.value.toUpperCase() : e.target.value;
                      setAddress((old) => ({ ...old, [key]: value }));
                    }}
                  />
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <fieldset className="venue-fieldset" disabled={busy}>
          <legend>Recursos disponíveis</legend>
          <div className="venue-resource-grid">
            {Object.entries(options.resources).map(([key, label]) => (
              <label className="venue-resource-card" key={key}>
                <input
                  type="checkbox"
                  checked={resources[key] === true}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setResources((old) => ({ ...old, [key]: checked }));
                  }}
                />
                {label}
              </label>
            ))}
          </div>
          {(resources.cadeiras || resources.microfone) && (
            <div className="venue-form-grid">
              {resources.cadeiras && (
                <label>
                  Quantidade de cadeiras
                  <input
                    type="number"
                    min={1}
                    max={1000000}
                    value={chairs}
                    onChange={(e) => setChairs(e.target.value)}
                  />
                </label>
              )}
              {resources.microfone && (
                <label>
                  Quantidade de microfones
                  <input
                    type="number"
                    min={1}
                    max={1000000}
                    value={microphones}
                    onChange={(e) => setMicrophones(e.target.value)}
                  />
                </label>
              )}
            </div>
          )}
        </fieldset>
        <details
          className="venue-editor-status"
          onInvalidCapture={(e) => {
            e.currentTarget.open = true;
          }}
        >
          <summary>Contatos (opcional)</summary>
          <fieldset className="venue-fieldset" disabled={busy}>
            <div className="venue-form-grid">
              {contactSlots.map(([i, phone, name]) => (
                <div className="venue-form-grid venue-span" key={i}>
                  <label>
                    Telefone {i}
                    <input
                      type="tel"
                      autoComplete={`section-contato${i} tel-national`}
                      placeholder="(00) 00000-0000"
                      pattern={String.raw`\([0-9]{2}\) [0-9]{4,5}-[0-9]{4}`}
                      title="Preencha o DDD e o telefone com 10 ou 11 dígitos."
                      value={formattedPhone(contacts[phone])}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '');
                        setContacts((old) => ({ ...old, [phone]: digits }));
                      }}
                    />
                  </label>
                  <label>
                    Nome do contato {i}
                    <input
                      maxLength={150}
                      value={contacts[name]}
                      onChange={(e) => setContacts({ ...contacts, [name]: e.target.value })}
                    />
                  </label>
                </div>
              ))}
              <label className="venue-span">
                E-mail
                <input
                  type="email"
                  maxLength={254}
                  value={contacts.email}
                  onChange={(e) => setContacts({ ...contacts, email: e.target.value })}
                />
              </label>
            </div>
          </fieldset>
        </details>
        {record && (
          <details className="venue-editor-status">
            <summary>Situação do cadastro</summary>
            {record.status !== 'inativo' && (
              <select
                aria-label="Situação do cadastro"
                disabled={busy}
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                {Object.entries(options.statuses)
                  .filter(([key]) => key !== 'inativo')
                  .map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
              </select>
            )}
            {confirmArchive ? (
              <div className="venue-actions">
                <p>
                  {record.status === 'inativo'
                    ? 'O local voltará à lista de ativos.'
                    : 'O local ficará disponível apenas no filtro Arquivado.'}{' '}
                  Alterações pendentes no formulário serão descartadas.
                </p>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => setConfirmArchive(false)}
                >
                  Voltar
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() => void changeArchive()}
                >
                  {record.status === 'inativo' ? 'Confirmar restauração' : 'Confirmar arquivamento'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => setConfirmArchive(true)}
              >
                {record.status === 'inativo' ? 'Restaurar local' : 'Arquivar local'}
              </button>
            )}
          </details>
        )}
        <ErrorNotice message={error} />
        <div className="form-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button className="primary" disabled={busy || lookingUp}>
            {busy ? 'Salvando…' : 'Salvar local'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
