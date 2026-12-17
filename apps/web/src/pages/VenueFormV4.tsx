import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import ContactsRepeater, {
  cleanContactsForSave,
  emptyContact,
  normalizeContacts,
  type ContactEntry,
} from '../components/ContactsRepeater';
import { ErrorNotice } from '../components/Interface';
import { formatCep } from '../components/LocalizedInputs';
import StructuredAddressFields, {
  type StructuredAddress,
} from '../components/StructuredAddressFields';
import type { Organization, Page } from '../types';

export type VenueRecord = {
  id: string;
  version: number;
  name: string;
  space: string;
  space_type?: string | null;
  organization_id?: string | null;
  administrator: string | null;
  nature: string;
  status: string;
  unavailable_reason?: string | null;
  capacity: number | null;
  chair_count: number | null;
  microphone_count: number | null;
  chair_type: string | null;
  usage: string | null;
  dimensions: string | null;
  stage_dimensions: string | null;
  photos_url: string | null;
  photos?: string[] | null;
  postal_code: string | null;
  address: string | null;
  address_number: string | null;
  address_complement?: string | null;
  address_reference: string | null;
  neighborhood: string | null;
  municipality: string | null;
  state: string | null;
  contact: string | null;
  contact_name_1: string | null;
  contact_phone_1: string | null;
  contact_name_2: string | null;
  contact_phone_2: string | null;
  email: string | null;
  contacts?: ContactEntry[] | null;
  notes: string | null;
  resources: Record<string, boolean | null>;
  created_at: string;
  updated_at: string;
  updated_by_name: string;
  event_count?: number;
};

export type VenueOptions = {
  resources: Record<string, string>;
  natures: Record<string, string>;
  statuses: Record<string, string>;
};

const SPACE_TYPES = [
  { value: 'auditorio', label: 'Auditório' },
  { value: 'sala', label: 'Sala de treinamento' },
  { value: 'centro', label: 'Centro de convenções' },
  { value: 'anfiteatro', label: 'Anfiteatro / Espaço aberto' },
] as const;

const RESOURCE_ICONS: Record<string, string> = {
  cadeiras: 'chair',
  iluminacao: 'lightbulb',
  som: 'speaker',
  projetor: 'videocam',
  microfone: 'mic',
  internet: 'wifi',
  ar_condicionado: 'ac_unit',
  acessibilidade: 'accessible',
  palco: 'podium',
  tela: 'present_to_all',
  passador: 'slideshow',
  cabo_p2: 'cable',
  coffee_break: 'coffee',
  operador: 'engineering',
  mesas: 'table_restaurant',
  estacionamento: 'local_parking',
  banheiro_acessivel: 'wc',
};

function categoryOf(nature: string) {
  return ['estadual', 'municipal', 'privado'].includes(nature) ? nature : 'outro';
}

async function prepareVenuePhoto(file: File): Promise<string> {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('Envie imagens JPG, PNG ou WEBP de até 5 MB por foto.');
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Não foi possível processar a foto.');
    const natW = img.naturalWidth || 960;
    const natH = img.naturalHeight || 540;
    for (const [maxW, quality] of [
      [960, 0.82],
      [760, 0.78],
      [600, 0.72],
      [480, 0.66],
    ] as const) {
      const scale = Math.min(1, maxW / Math.max(natW, natH));
      canvas.width = Math.max(1, Math.round(natW * scale));
      canvas.height = Math.max(1, Math.round(natH * scale));
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/webp', quality);
      if (dataUrl.startsWith('data:image/webp;base64,') && dataUrl.length <= 120000) {
        return dataUrl;
      }
    }
    throw new Error('Uma das fotos ficou muito pesada. Escolha uma imagem menor.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

type FormState = {
  name: string;
  space: string;
  spaceType: string;
  capacity: string;
  nature: string;
  administeredBySystem: boolean;
  organizationId: string;
  externalAdmin: string;
  address: StructuredAddress;
  contacts: ContactEntry[];
  notes: string;
  resources: Record<string, boolean | null>;
  chairCount: string;
  microphoneCount: string;
  available: boolean;
  unavailableReason: string;
  archived: boolean;
  photos: string[];
};

function buildInitialState(options: VenueOptions, record?: VenueRecord): FormState {
  const defaultResources = Object.fromEntries(
    Object.keys(options.resources).map((k) => [k, record?.resources?.[k] ?? null]),
  ) as Record<string, boolean | null>;

  const fallbackContacts: Partial<ContactEntry>[] = [];
  if (record?.contact_name_1 || record?.contact_phone_1 || record?.email) {
    fallbackContacts.push({
      name: record.contact_name_1 ?? '',
      phone: record.contact_phone_1 ?? '',
      email: record.email ?? '',
    });
  }
  if (record?.contact_name_2 || record?.contact_phone_2) {
    fallbackContacts.push({
      name: record.contact_name_2 ?? '',
      phone: record.contact_phone_2 ?? '',
      email: '',
    });
  }

  const hasOrgId = Boolean(record?.organization_id);
  const administeredBySystem = record ? hasOrgId || !record.administrator : true;

  return {
    name: record?.name ?? '',
    space: record?.space ?? '',
    spaceType: record?.space_type || 'auditorio',
    capacity: record?.capacity != null ? String(record.capacity) : '',
    nature: record ? categoryOf(record.nature) : 'estadual',
    administeredBySystem,
    organizationId: record?.organization_id ?? '',
    externalAdmin: hasOrgId ? '' : (record?.administrator ?? ''),
    address: {
      cep: record?.postal_code ? formatCep(record.postal_code) : '',
      street: record?.address ?? '',
      number: record?.address_number ?? '',
      complement: record?.address_complement ?? '',
      neighborhood: record?.neighborhood ?? '',
      city: record?.municipality ?? '',
      state: record?.state || 'PE',
      reference: record?.address_reference ?? '',
    },
    contacts: normalizeContacts(record?.contacts, fallbackContacts),
    notes: record?.notes ?? '',
    resources: defaultResources,
    chairCount: record?.chair_count != null ? String(record.chair_count) : '',
    microphoneCount: record?.microphone_count != null ? String(record.microphone_count) : '',
    available: record ? record.status !== 'indisponivel' : true,
    unavailableReason: record?.unavailable_reason ?? '',
    archived: record?.status === 'inativo',
    photos: Array.isArray(record?.photos) ? record.photos : [],
  };
}

export default function VenueFormV4({
  options,
  record,
  onCancel,
  onSaved,
}: {
  options: VenueOptions;
  record?: VenueRecord;
  onCancel: () => void;
  onSaved: (id: string, message: string, closeDetail?: boolean) => Promise<void> | void;
}) {
  const isEdit = Boolean(record);
  const [form, setForm] = useState<FormState>(() => buildInitialState(options, record));
  const initialRef = useRef<string>(JSON.stringify(buildInitialState(options, record)));
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState('');
  const [archiveModalOpen, setArchiveModalOpen] = useState(false);
  const [discardModalOpen, setDiscardModalOpen] = useState(false);

  useEffect(() => {
    let active = true;
    api<Page<Organization>>('/api/orgaos?limit=100')
      .then((res) => {
        if (!active) return;
        setOrgs(res.items);
        if (record && !record.organization_id && record.administrator) {
          const matched = res.items.find(
            (o) =>
              record.administrator === `${o.code} — ${o.name}` ||
              record.administrator?.toUpperCase() === o.code.toUpperCase() ||
              record.administrator?.toLowerCase() === o.name.toLowerCase(),
          );
          if (matched) {
            setForm((old) => {
              const next = {
                ...old,
                administeredBySystem: true,
                organizationId: matched.id,
                externalAdmin: '',
              };
              initialRef.current = JSON.stringify(next);
              return next;
            });
          }
        }
      })
      .catch(() => active && setOrgs([]));
    return () => {
      active = false;
    };
  }, [record]);

  const isDirty = useMemo(() => JSON.stringify(form) !== initialRef.current, [form]);

  const availableResourcesCount = useMemo(
    () => Object.values(form.resources).filter((v) => v === true).length,
    [form.resources],
  );

  function cycleResource(key: string) {
    setForm((old) => {
      const current = old.resources[key] ?? null;
      const nextVal: boolean | null = current === null ? true : current === true ? false : null;
      const next: FormState = {
        ...old,
        resources: { ...old.resources, [key]: nextVal },
      };
      if (key === 'cadeiras' && nextVal !== true) next.chairCount = '';
      if (key === 'microfone' && nextVal !== true) next.microphoneCount = '';
      return next;
    });
  }

  function requestExit() {
    if (isDirty) {
      setDiscardModalOpen(true);
      return;
    }
    onCancel();
  }

  async function handlePhotosUpload(files: FileList | null) {
    if (!files || !files.length) return;
    setError('');
    setPhotoBusy(true);
    try {
      const remaining = Math.max(0, 12 - form.photos.length);
      if (remaining === 0) {
        setError('Limite máximo de 12 fotos por local atingido.');
        return;
      }
      const list = Array.from(files).slice(0, remaining);
      const prepared: string[] = [];
      for (const file of list) {
        prepared.push(await prepareVenuePhoto(file));
      }
      setForm((old) => ({ ...old, photos: [...old.photos, ...prepared] }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPhotoBusy(false);
    }
  }

  async function confirmArchiveToggle() {
    if (!isEdit || !record) {
      setForm((old) => ({ ...old, archived: !old.archived }));
      setArchiveModalOpen(false);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const nextArchived = !form.archived;
      await api(`/api/locais/${record.id}/arquivo`, {
        version: record.version,
        archived: nextArchived,
      });
      setArchiveModalOpen(false);
      await onSaved(
        record.id,
        nextArchived
          ? 'Local arquivado. Histórico preservado.'
          : 'Local desarquivado e restaurado ao catálogo.',
        nextArchived,
      );
    } catch (e) {
      setArchiveModalOpen(false);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSave() {
    setError('');
    const trimmedName = form.name.trim();
    if (!trimmedName) {
      setError('Informe o nome do espaço / auditório.');
      return;
    }

    const capNum = form.capacity.trim() === '' ? null : Number(form.capacity);
    if (capNum !== null && (!Number.isInteger(capNum) || capNum < 0 || capNum > 1000000)) {
      setError('Informe uma capacidade válida (número inteiro positivo).');
      return;
    }

    const chairNum =
      form.resources.cadeiras === true && form.chairCount.trim() !== ''
        ? Number(form.chairCount)
        : null;
    if (chairNum !== null && (!Number.isInteger(chairNum) || chairNum <= 0)) {
      setError('A quantidade de cadeiras deve ser maior que zero quando disponível.');
      return;
    }

    const micNum =
      form.resources.microfone === true && form.microphoneCount.trim() !== ''
        ? Number(form.microphoneCount)
        : null;
    if (micNum !== null && (!Number.isInteger(micNum) || micNum <= 0)) {
      setError('A quantidade de microfones deve ser maior que zero quando disponível.');
      return;
    }

    const cepDigits = form.address.cep.replace(/\D/g, '');
    if (cepDigits && cepDigits.length !== 8) {
      setError('Informe um CEP completo com 8 dígitos ou deixe em branco.');
      return;
    }

    const cleanedContacts = cleanContactsForSave(form.contacts);
    for (const c of cleanedContacts) {
      if (c.phone && (c.phone.length < 10 || c.phone.length > 11)) {
        setError('Confira os telefones informados: use DDD + 8 ou 9 dígitos.');
        return;
      }
      if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) {
        setError(`E-mail inválido nos contatos: ${c.email}`);
        return;
      }
    }

    const selectedOrg = form.administeredBySystem
      ? orgs.find((o) => o.id === form.organizationId) ?? null
      : null;
    const administrator = form.administeredBySystem
      ? selectedOrg
        ? `${selectedOrg.code} — ${selectedOrg.name}`
        : null
      : form.externalAdmin.trim() || null;

    const firstWithPhone = cleanedContacts.filter((c) => c.phone || c.name);
    const firstEmail = cleanedContacts.find((c) => c.email)?.email ?? null;
    const status = form.archived ? 'inativo' : form.available ? 'ativo' : 'indisponivel';

    const distinctSpace =
      record && record.space && record.space !== record.name ? form.space.trim() : '';

    const payload = {
      name: trimmedName,
      space: distinctSpace || trimmedName,
      space_type: form.spaceType || null,
      organization_id: form.administeredBySystem && selectedOrg ? selectedOrg.id : null,
      administrator,
      nature: form.nature || 'estadual',
      status,
      unavailable_reason: !form.available ? form.unavailableReason.trim() || null : null,
      capacity: capNum,
      chair_count: chairNum,
      microphone_count: micNum,
      chair_type: record?.chair_type ?? null,
      usage: record?.usage ?? null,
      dimensions: record?.dimensions ?? null,
      stage_dimensions: record?.stage_dimensions ?? null,
      photos_url: record?.photos_url ?? null,
      photos: form.photos,
      postal_code: cepDigits || null,
      address: form.address.street.trim() || null,
      address_number: form.address.number.trim() || null,
      address_complement: form.address.complement.trim() || null,
      address_reference: form.address.reference.trim() || null,
      neighborhood: form.address.neighborhood.trim() || null,
      municipality: form.address.city.trim() || null,
      state: form.address.state.trim().toUpperCase() || null,
      contact: record?.contact ?? null,
      contact_name_1: firstWithPhone[0]?.name || null,
      contact_phone_1: firstWithPhone[0]?.phone || null,
      contact_name_2: firstWithPhone[1]?.name || null,
      contact_phone_2: firstWithPhone[1]?.phone || null,
      email: firstEmail,
      contacts: cleanedContacts,
      notes: form.notes.trim() || null,
      resources: form.resources,
      ...(record ? { version: record.version } : {}),
    };

    setBusy(true);
    try {
      const saved = await api<{ id: string }>(
        record ? `/api/locais/${record.id}` : '/api/locais',
        payload,
      );
      await onSaved(
        saved.id,
        record ? 'Alterações do local salvas com sucesso.' : 'Local cadastrado com sucesso.',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="v4-vform-page">
      {/* Contextual Back & Page Header */}
      <section className="v4-vform-head">
        <button type="button" className="v4-back-link" onClick={requestExit}>
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar para Locais</span>
        </button>

        <div className="v4-vform-head-row">
          <div className="v4-vform-head-copy">
            <div className="v4-vform-badges">
              <span className={`v4-venue-badge ${form.archived ? 'is-archived' : 'is-events'}`}>
                {form.archived ? 'Arquivado' : 'Ativo'}
              </span>
              <span
                className={`v4-venue-badge ${form.available ? 'is-available' : 'is-unavailable'}`}
              >
                {form.available ? 'Disponível' : 'Indisponível'}
              </span>
              <span className="v4-venues-eyebrow">Eventos · Locais</span>
            </div>
            <h1 className="v4-venues-title">
              {isEdit ? 'Editar local' : 'Cadastrar novo local'}
            </h1>
            <p className="v4-venues-subtitle">
              Defina dados do espaço, órgão administrador, contatos, fotos e recursos disponíveis.
            </p>
          </div>

          <div className="v4-vform-head-actions">
            {isEdit && (
              <button
                type="button"
                className="v4-btn-secondary"
                disabled={busy}
                onClick={() => setArchiveModalOpen(true)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  {form.archived ? 'unarchive' : 'archive'}
                </span>
                <span>{form.archived ? 'Desarquivar' : 'Arquivar'}</span>
              </button>
            )}

            <button type="button" className="v4-btn-secondary" disabled={busy} onClick={requestExit}>
              Cancelar
            </button>

            <button
              type="button"
              className="v4-btn-primary"
              disabled={busy || !isDirty}
              onClick={() => void handleSave()}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                save
              </span>
              <span>
                {busy ? 'Salvando…' : isEdit ? 'Salvar alterações' : 'Salvar local'}
              </span>
            </button>
          </div>
        </div>
      </section>

      <ErrorNotice message={error} />

      {/* Two-Column Workspace (8 + 4) */}
      <div className="v4-vform-grid">
        {/* Left Column: Main Form */}
        <div className="v4-vform-main">
          {/* Card 1: Dados do local e administração */}
          <article className="v4-card">
            <div className="v4-vform-card-head">
              <div className="v4-vform-card-icon" aria-hidden="true">
                <span className="material-symbols-outlined">apartment</span>
              </div>
              <div>
                <h2 className="v4-profile-card-title">1. Dados do local e administração</h2>
                <p className="v4-event-meta" style={{ margin: '2px 0 0' }}>
                  Informe nome, capacidade, vínculo com órgão do sistema e localização.
                </p>
              </div>
            </div>

            <div className="v4-form-grid-12">
              <div className="v4-col-12 v4-form-field">
                <label htmlFor="vf-nome">Nome do espaço / auditório</label>
                <input
                  id="vf-nome"
                  type="text"
                  required
                  maxLength={180}
                  placeholder="Ex.: Auditório da ATI — Recife"
                  value={form.name}
                  disabled={busy}
                  onChange={(e) => setForm((old) => ({ ...old, name: e.target.value }))}
                  className="v4-field-input"
                />
              </div>

              <div className="v4-col-4 v4-form-field">
                <label htmlFor="vf-tipo">Tipo de espaço</label>
                <div className="v4-doe-select-wrap">
                  <select
                    id="vf-tipo"
                    className="v4-field-select"
                    value={form.spaceType}
                    disabled={busy}
                    onChange={(e) => setForm((old) => ({ ...old, spaceType: e.target.value }))}
                  >
                    {SPACE_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    expand_more
                  </span>
                </div>
              </div>

              <div className="v4-col-4 v4-form-field">
                <label htmlFor="vf-capacidade">Capacidade máxima (lugares)</label>
                <input
                  id="vf-capacidade"
                  type="number"
                  min={1}
                  max={1000000}
                  step={1}
                  placeholder="Ex.: 200"
                  value={form.capacity}
                  disabled={busy}
                  onChange={(e) => setForm((old) => ({ ...old, capacity: e.target.value }))}
                  className="v4-field-input is-mono"
                />
              </div>

              <div className="v4-col-4 v4-form-field">
                <label htmlFor="vf-natureza">Esfera / natureza</label>
                <div className="v4-doe-select-wrap">
                  <select
                    id="vf-natureza"
                    className="v4-field-select"
                    value={form.nature}
                    disabled={busy}
                    onChange={(e) => setForm((old) => ({ ...old, nature: e.target.value }))}
                  >
                    {Object.entries(options.natures).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    expand_more
                  </span>
                </div>
              </div>

              {/* Administrado por órgão do sistema */}
              <div className="v4-col-12 v4-vform-divider-section">
                <span className="v4-vform-sublabel">
                  Este local é administrado por algum órgão cadastrado no sistema?
                </span>
                <div
                  className="v4-vform-toggle-grid"
                  role="radiogroup"
                  aria-label="Administração do local"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={form.administeredBySystem}
                    disabled={busy}
                    className={`v4-vform-toggle-btn${form.administeredBySystem ? ' is-selected' : ''}`}
                    onClick={() =>
                      setForm((old) => ({
                        ...old,
                        administeredBySystem: true,
                        nature: old.nature === 'privado' ? 'estadual' : old.nature,
                      }))
                    }
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      account_balance
                    </span>
                    <span>Sim, órgão do sistema</span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!form.administeredBySystem}
                    disabled={busy}
                    className={`v4-vform-toggle-btn${!form.administeredBySystem ? ' is-selected' : ''}`}
                    onClick={() =>
                      setForm((old) => ({
                        ...old,
                        administeredBySystem: false,
                        organizationId: '',
                      }))
                    }
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      domain
                    </span>
                    <span>Não, espaço externo / parceiro</span>
                  </button>
                </div>

                {form.administeredBySystem ? (
                  <div className="v4-form-field">
                    <label htmlFor="vf-orgao-sistema">Selecione o órgão administrador</label>
                    <div className="v4-doe-select-wrap">
                      <select
                        id="vf-orgao-sistema"
                        className="v4-field-select"
                        value={form.organizationId}
                        disabled={busy}
                        onChange={(e) =>
                          setForm((old) => ({ ...old, organizationId: e.target.value }))
                        }
                      >
                        <option value="">Selecione um órgão da lista...</option>
                        {orgs.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.code} — {o.name}
                          </option>
                        ))}
                      </select>
                      <span className="material-symbols-outlined" aria-hidden="true">
                        expand_more
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="v4-form-field">
                    <label htmlFor="vf-entidade-externa">
                      Nome da instituição ou parceiro responsável
                    </label>
                    <input
                      id="vf-entidade-externa"
                      type="text"
                      maxLength={180}
                      placeholder="Ex.: Porto Digital / Associação Parceira"
                      value={form.externalAdmin}
                      disabled={busy}
                      onChange={(e) =>
                        setForm((old) => ({ ...old, externalAdmin: e.target.value }))
                      }
                      className="v4-field-input"
                    />
                  </div>
                )}
              </div>

              {/* Endereço estruturado com busca por CEP */}
              <div className="v4-col-12 v4-vform-divider-section">
                <span className="v4-vform-sublabel">Endereço do local</span>
                <StructuredAddressFields
                  idPrefix="vf-addr"
                  value={form.address}
                  disabled={busy}
                  onChange={(nextAddr) => setForm((old) => ({ ...old, address: nextAddr }))}
                />
              </div>
            </div>
          </article>

          {/* Card 2: Contatos e observações */}
          <article className="v4-card">
            <div className="v4-vform-card-head is-between">
              <div className="v4-vform-card-head-left">
                <div className="v4-vform-card-icon" aria-hidden="true">
                  <span className="material-symbols-outlined">contact_phone</span>
                </div>
                <div>
                  <h2 className="v4-profile-card-title">2. Contatos e observações</h2>
                  <p className="v4-event-meta" style={{ margin: '2px 0 0' }}>
                    Adicione um ou mais responsáveis pela reserva ou portaria e orientações gerais.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="v4-btn-tonal"
                disabled={busy}
                onClick={() =>
                  setForm((old) => ({ ...old, contacts: [...old.contacts, emptyContact()] }))
                }
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  person_add
                </span>
                <span>Adicionar contato</span>
              </button>
            </div>

            <ContactsRepeater
              idPrefix="vf-contact"
              contacts={form.contacts}
              disabled={busy}
              onChange={(contacts) => setForm((old) => ({ ...old, contacts }))}
              nameLabel="Nome da pessoa / responsável"
              namePlaceholder="Ex.: Mariana Alves (Portaria)"
              phonePlaceholder="(81) 3183-0000"
              emailPlaceholder="auditorio@ati.pe.gov.br"
            />

            <div className="v4-form-field">
              <label htmlFor="vf-observacoes">Observações e regras de uso</label>
              <textarea
                id="vf-observacoes"
                rows={3}
                maxLength={4000}
                placeholder="Horário de abertura, necessidade de crachá na portaria, acesso de carga e descarga, restrições..."
                value={form.notes}
                disabled={busy}
                onChange={(e) => setForm((old) => ({ ...old, notes: e.target.value }))}
                className="v4-field-textarea"
              />
            </div>
          </article>

          {/* Card 3: Recursos do espaço (3-state selector) */}
          <article className="v4-card">
            <div className="v4-vform-card-head is-between">
              <div className="v4-vform-card-head-left">
                <div className="v4-vform-card-icon" aria-hidden="true">
                  <span className="material-symbols-outlined">checklist</span>
                </div>
                <div>
                  <h2 className="v4-profile-card-title">3. Recursos do espaço</h2>
                  <p className="v4-event-meta" style={{ margin: '2px 0 0' }}>
                    Clique em cada recurso para alternar entre Disponível, Não disponível e Não
                    informado.
                  </p>
                </div>
              </div>
              <span className="v4-vform-res-summary">
                {availableResourcesCount}{' '}
                {availableResourcesCount === 1 ? 'disponível' : 'disponíveis'}
              </span>
            </div>

            <div className="v4-vform-res-grid">
              {Object.entries(options.resources).map(([key, label]) => {
                const state = form.resources[key] ?? null;
                const stateClass =
                  state === true ? 'is-yes' : state === false ? 'is-no' : 'is-unknown';
                const stateText =
                  state === true
                    ? 'Disponível'
                    : state === false
                      ? 'Não disponível'
                      : 'Não informado';
                const statusIcon =
                  state === true ? 'check_circle' : state === false ? 'cancel' : 'help';
                const icon = RESOURCE_ICONS[key] ?? 'check_circle';
                const hasQty = key === 'cadeiras' || key === 'microfone';
                const qtyValue = key === 'cadeiras' ? form.chairCount : form.microphoneCount;

                return (
                  <div
                    key={key}
                    role="button"
                    tabIndex={0}
                    aria-label={`${label}: ${stateText}. Clique para alternar.`}
                    className={`v4-res-card ${stateClass}`}
                    onClick={() => !busy && cycleResource(key)}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
                        e.preventDefault();
                        if (!busy) cycleResource(key);
                      }
                    }}
                  >
                    <span className="v4-res-card-name">
                      <span className="material-symbols-outlined v4-res-icon" aria-hidden="true">
                        {icon}
                      </span>
                      <span className="v4-res-label">{label}</span>
                    </span>

                    <span className="v4-res-card-right">
                      {hasQty && state === true && (
                        <span
                          className="v4-res-qty-inline"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <label htmlFor={`vf-qty-${key}`}>Qtde:</label>
                          <input
                            id={`vf-qty-${key}`}
                            type="number"
                            min={1}
                            max={1000000}
                            step={1}
                            placeholder={key === 'cadeiras' ? '200' : '4'}
                            aria-label={`Quantidade de ${label}`}
                            value={qtyValue}
                            disabled={busy}
                            onChange={(e) =>
                              setForm((old) =>
                                key === 'cadeiras'
                                  ? { ...old, chairCount: e.target.value }
                                  : { ...old, microphoneCount: e.target.value },
                              )
                            }
                            className="v4-res-qty-input"
                          />
                        </span>
                      )}

                      <span className={`v4-res-status ${stateClass}`}>
                        <span className="material-symbols-outlined" aria-hidden="true">
                          {statusIcon}
                        </span>
                        <span>{stateText}</span>
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          </article>
        </div>

        {/* Right Column: Disponibilidade, Fotos e Arquivamento */}
        <aside className="v4-vform-aside">
          {/* Disponibilidade */}
          <article className="v4-card">
            <h2 className="v4-profile-card-title">Disponibilidade</h2>
            <p className="v4-event-meta" style={{ margin: 0 }}>
              Defina se o espaço pode ser selecionado ao criar novos eventos.
            </p>

            <div
              className="v4-vform-avail-grid"
              role="radiogroup"
              aria-label="Disponibilidade do local"
            >
              <button
                type="button"
                role="radio"
                aria-checked={form.available}
                disabled={busy}
                className={`v4-vform-avail-btn${form.available ? ' is-available' : ''}`}
                onClick={() => setForm((old) => ({ ...old, available: true }))}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  check_circle
                </span>
                <span>Disponível</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={!form.available}
                disabled={busy}
                className={`v4-vform-avail-btn${!form.available ? ' is-unavailable' : ''}`}
                onClick={() => setForm((old) => ({ ...old, available: false }))}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  block
                </span>
                <span>Indisponível</span>
              </button>
            </div>

            {!form.available && (
              <div className="v4-form-field">
                <label htmlFor="vf-indisp-motivo">Motivo da indisponibilidade</label>
                <input
                  id="vf-indisp-motivo"
                  type="text"
                  maxLength={500}
                  placeholder="Ex.: Em reforma até jan/2027"
                  value={form.unavailableReason}
                  disabled={busy}
                  onChange={(e) =>
                    setForm((old) => ({ ...old, unavailableReason: e.target.value }))
                  }
                  className="v4-field-input"
                />
              </div>
            )}
          </article>

          {/* Fotos do local */}
          <article className="v4-card">
            <div className="v4-card-head">
              <h2 className="v4-profile-card-title">Fotos do local</h2>
              <span className="v4-event-meta">
                {form.photos.length} {form.photos.length === 1 ? 'foto' : 'fotos'}
              </span>
            </div>

            <label className="v4-vform-photo-drop">
              <span className="material-symbols-outlined" aria-hidden="true">
                add_photo_alternate
              </span>
              <strong>{photoBusy ? 'Processando fotos…' : 'Adicionar fotos do espaço'}</strong>
              <span>JPG, PNG ou WEBP · até 5 MB por foto</span>
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                multiple
                disabled={busy || photoBusy}
                style={{ display: 'none' }}
                onChange={(e) => {
                  void handlePhotosUpload(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>

            {form.photos.length > 0 && (
              <div className="v4-vform-photo-grid">
                {form.photos.map((src, idx) => (
                  <div key={idx} className="v4-vform-photo-item">
                    <img src={src} alt={`Foto ${idx + 1} do local`} />
                    <button
                      type="button"
                      className="v4-vform-photo-remove"
                      aria-label={`Remover foto ${idx + 1}`}
                      disabled={busy}
                      onClick={() =>
                        setForm((old) => ({
                          ...old,
                          photos: old.photos.filter((_, i) => i !== idx),
                        }))
                      }
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        close
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </article>

          {/* Arquivamento */}
          <article className="v4-card">
            <div className="v4-card-head">
              <h2 className="v4-profile-card-title">Arquivamento</h2>
              <span className={`v4-venue-badge ${form.archived ? 'is-archived' : 'is-events'}`}>
                {form.archived ? 'Arquivado' : 'Ativo'}
              </span>
            </div>
            <p className="v4-event-meta" style={{ margin: 0 }}>
              Locais arquivados ficam ocultos na seleção de novos eventos, mas mantêm o histórico
              preservado e podem ser desarquivados a qualquer momento.
            </p>
            <button
              type="button"
              className="v4-btn-secondary"
              style={{ width: '100%', justifyContent: 'center' }}
              disabled={busy}
              onClick={() => setArchiveModalOpen(true)}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                {form.archived ? 'unarchive' : 'archive'}
              </span>
              <span>{form.archived ? 'Desarquivar local' : 'Arquivar local'}</span>
            </button>
          </article>
        </aside>
      </div>

      {/* Modal: Confirmar Arquivar / Desarquivar */}
      {archiveModalOpen && (
        <div
          className="v4-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vf-modal-arch-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) setArchiveModalOpen(false);
          }}
        >
          <div className="v4-modal-box">
            <div className="v4-modal-head-row">
              <div className="v4-modal-icon-circle is-danger" aria-hidden="true">
                <span className="material-symbols-outlined">
                  {form.archived ? 'unarchive' : 'archive'}
                </span>
              </div>
              <div>
                <h3 id="vf-modal-arch-title">
                  {form.archived ? 'Desarquivar este local?' : 'Arquivar este local?'}
                </h3>
                <p>
                  {form.archived
                    ? 'O local voltará a aparecer como opção disponível para seleção em novos eventos.'
                    : 'O local deixará de aparecer nas opções de novos eventos, mas o histórico de eventos anteriores será preservado e você poderá desarquivá-lo depois.'}
                </p>
              </div>
            </div>
            <div className="v4-modal-actions">
              <button
                type="button"
                className="v4-btn-secondary"
                disabled={busy}
                onClick={() => setArchiveModalOpen(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="v4-btn-primary"
                disabled={busy}
                onClick={() => void confirmArchiveToggle()}
              >
                {busy
                  ? 'Processando…'
                  : form.archived
                    ? 'Confirmar desarquivamento'
                    : 'Confirmar arquivamento'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Descartar alterações */}
      {discardModalOpen && (
        <div
          className="v4-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vf-modal-disc-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDiscardModalOpen(false);
          }}
        >
          <div className="v4-modal-box">
            <div className="v4-modal-head-row">
              <div className="v4-modal-icon-circle is-danger" aria-hidden="true">
                <span className="material-symbols-outlined">warning</span>
              </div>
              <div>
                <h3 id="vf-modal-disc-title">Descartar alterações?</h3>
                <p>
                  Você alterou informações deste local. Se sair sem salvar, todas as informações
                  editadas serão perdidas.
                </p>
              </div>
            </div>
            <div className="v4-modal-actions">
              <button
                type="button"
                className="v4-btn-secondary"
                onClick={() => setDiscardModalOpen(false)}
              >
                Continuar editando
              </button>
              <button
                type="button"
                className="v4-btn-danger"
                onClick={() => {
                  setDiscardModalOpen(false);
                  onCancel();
                }}
              >
                Descartar e sair
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
