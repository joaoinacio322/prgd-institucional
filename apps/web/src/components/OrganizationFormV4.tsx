import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import atiLogo from '../assets/ati-logo.png';
import type { Context, Page } from '../types';
import { eventMapEmbed, type EventPin } from './event-map';
import {
  composeGeocodeAddress,
  formatShortAddress,
  institutionForm,
  institutionPayload,
  legalNatures,
  mapsLink,
  prepareOrgLogo,
  sectorTypes,
  type InstitutionForm,
} from './InstitutionFields';
import type { InstitutionDetail } from './InstitutionRecordModal';
import { ErrorNotice } from './Interface';
import { PhoneInput } from './LocalizedInputs';
import SectorCreate from './SectorCreate';

const EventMapPicker = lazy(() => import('./EventMapPicker'));

type SectorItem = {
  id: string;
  name: string;
  code?: string | null;
  type?: string | null;
};

type StakeholderItem = {
  id: string;
  full_name: string;
  organization_name: string;
  tic_manager: boolean;
};

export default function OrganizationFormV4({
  mode,
  id,
  ctx,
  backLabel,
  onCancel,
  onSaved,
}: {
  mode: 'create' | 'edit';
  id?: string;
  ctx: Context;
  backLabel?: string;
  onCancel: () => void;
  onSaved: (message: string, savedId?: string) => void;
}) {
  const isEdit = mode === 'edit';
  const proposal = ctx.role === 'grgd' && isEdit;
  const staff = ctx.role === 'admin' || ctx.role === 'grgd';
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const [value, setValue] = useState<InstitutionForm>(() => institutionForm());
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(null);
  const [detail, setDetail] = useState<InstitutionDetail | null>(null);
  const [sectors, setSectors] = useState<SectorItem[]>([]);
  const [stakeholders, setStakeholders] = useState<StakeholderItem[]>([]);
  const [initialSectorName, setInitialSectorName] = useState('');
  const [initialSectorCode, setInitialSectorCode] = useState('');
  const [reason, setReason] = useState('');
  const [cepBusy, setCepBusy] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);
  const [mapNotice, setMapNotice] = useState('');
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  const [logoError, setLogoError] = useState('');
  const [loading, setLoading] = useState(isEdit);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [addSectorOpen, setAddSectorOpen] = useState(false);
  const [sectorRev, setSectorRev] = useState(0);

  useEffect(() => {
    if (!isEdit || !id) return;
    let active = true;
    setLoading(true);
    setError('');
    api<InstitutionDetail>(`/api/orgaos/${id}`)
      .then((data) => {
        if (!active) return;
        setDetail(data);
        const parsed = institutionForm(data.record);
        // If only legacy `address` exists, surface it cleanly in `street` when editing
        if (!parsed.street && parsed.address) {
          parsed.street = parsed.address;
        }
        setValue(parsed);
        setInitialSnapshot(JSON.stringify(parsed));
      })
      .catch((e) => active && setError((e as Error).message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [isEdit, id]);

  useEffect(() => {
    if (!isEdit || !id) return;
    let active = true;
    api<Page<SectorItem>>(`/api/setores?organizationId=${encodeURIComponent(id)}&limit=50`)
      .then((res) => active && setSectors(res.items))
      .catch(() => active && setSectors([]));
    return () => {
      active = false;
    };
  }, [isEdit, id, sectorRev]);

  useEffect(() => {
    if (!isEdit || !staff || !detail?.record.name) return;
    let active = true;
    const orgName = String(detail.record.name);
    api<Page<StakeholderItem>>(`/api/stakeholders?q=${encodeURIComponent(orgName)}&limit=50`)
      .then((res) => {
        if (!active) return;
        setStakeholders(
          res.items.filter((s) => s.organization_name.toLowerCase() === orgName.toLowerCase()),
        );
      })
      .catch(() => active && setStakeholders([]));
    return () => {
      active = false;
    };
  }, [isEdit, staff, detail]);

  function change(key: keyof InstitutionForm, text: string) {
    setValue((old) => ({ ...old, [key]: text }));
  }

  async function geocodeAddress(nextValue: InstitutionForm) {
    const queryAddr = composeGeocodeAddress(nextValue);
    if (!queryAddr) {
      setMapNotice('Preencha logradouro, cidade e UF para localizar no mapa.');
      return;
    }
    setGeoBusy(true);
    setMapNotice('Localizando endereço no OpenStreetMap…');
    try {
      let attempts = 0;
      while (attempts < 5) {
        const res = await api<{ status: string; pin?: EventPin }>('/api/eventos/mapa/posicao', {
          location: nextValue.name.trim() || 'Órgão estadual',
          address: queryAddr,
        });
        if (res.status === 'ready' && res.pin) {
          setValue((old) => ({
            ...old,
            latitude: String(Number(res.pin!.latitude.toFixed(6))),
            longitude: String(Number(res.pin!.longitude.toFixed(6))),
          }));
          setMapNotice('Coordenadas geocodificadas automaticamente pelo endereço.');
          return;
        }
        if (res.status !== 'pending') break;
        attempts++;
        await new Promise((r) => setTimeout(r, 1500));
      }
      setMapNotice(
        'Não foi possível localizar automaticamente. Use "Ajustar ponto no mapa" para marcar o local.',
      );
    } catch {
      setMapNotice('Serviço de geolocalização indisponível. Você pode marcar o ponto manualmente no mapa.');
    } finally {
      setGeoBusy(false);
    }
  }

  async function lookupCep() {
    const digits = value.cep.replace(/\D/g, '');
    if (digits.length !== 8) {
      setMapNotice('Informe um CEP válido com 8 dígitos.');
      return;
    }
    setCepBusy(true);
    setMapNotice('');
    try {
      const data = await api<{
        address?: string;
        neighborhood?: string;
        municipality?: string;
        state?: string;
      }>(`/api/locais/cep/${digits}`);
      const formattedCep = `${digits.slice(0, 5)}-${digits.slice(5)}`;
      const next: InstitutionForm = {
        ...value,
        cep: formattedCep,
        street: data.address || value.street,
        neighborhood: data.neighborhood || value.neighborhood,
        city: data.municipality || value.city,
        state: (data.state || value.state || 'PE').toUpperCase(),
      };
      setValue(next);
      setMapNotice('Endereço atualizado pelo CEP. Geocodificando localização…');
      void geocodeAddress(next);
    } catch (e) {
      setMapNotice((e as Error).message);
    } finally {
      setCepBusy(false);
    }
  }

  async function handleLogoFile(file: File | undefined) {
    if (!file) return;
    setLogoError('');
    try {
      const prepared = await prepareOrgLogo(file);
      change('logo_image', prepared);
    } catch (e) {
      setLogoError((e as Error).message);
    }
  }

  const isOrgDirty = isEdit && initialSnapshot !== null && JSON.stringify(value) !== initialSnapshot;

  function requestCancel() {
    if (isOrgDirty) {
      setDiscardOpen(true);
      return;
    }
    onCancel();
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isEdit && !isOrgDirty) return;
    setError('');
    if (value.name.trim().length < 3) {
      setError('Informe o nome oficial do órgão (mínimo 3 caracteres).');
      return;
    }
    if (value.code.trim().length < 2) {
      setError('Informe a sigla do órgão (mínimo 2 caracteres).');
      return;
    }
    if (isEdit && reason.trim().length < 3) {
      setError(
        proposal
          ? 'Informe a justificativa da solicitação (mínimo 3 caracteres).'
          : 'Informe o motivo da alteração (mínimo 3 caracteres).',
      );
      return;
    }
    setConfirmOpen(true);
  }

  async function confirmSave() {
    setBusy(true);
    setError('');
    try {
      const payload = institutionPayload('orgaos', value);
      const result = await api<{ id?: string; status?: string }>(
        isEdit ? `/api/orgaos/${id}/editar` : '/api/orgaos',
        isEdit
          ? {
              expectedVersion: detail!.record.version,
              reason: reason.trim(),
              data: payload,
            }
          : payload,
      );
      const createdId = result.id;
      if (!isEdit && createdId && initialSectorName.trim().length >= 2) {
        try {
          await api('/api/setores', {
            organizationId: createdId,
            name: initialSectorName.trim(),
            code: initialSectorCode.trim().toUpperCase(),
            phone: '',
            email: '',
            type: null,
          });
        } catch {
          // O órgão foi criado; o setor pode ser ajustado depois se houver validação pendente
        }
      }
      setConfirmOpen(false);
      onSaved(
        result.status === 'pending'
          ? 'Solicitação enviada para aprovação do administrador PRGD.'
          : isEdit
            ? 'Ficha do órgão atualizada com sucesso.'
            : 'Novo órgão cadastrado com sucesso.',
        createdId ?? id,
      );
    } catch (e) {
      setConfirmOpen(false);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const previewSigla = (value.code.trim() || 'ORG').toUpperCase();
  const isAti = previewSigla === 'ATI';
  const href = mapsLink(value);
  const inactive = Boolean(detail && !detail.record.active);
  const currentPin: EventPin | null =
    value.latitude.trim() !== '' && value.longitude.trim() !== ''
      ? { latitude: Number(value.latitude), longitude: Number(value.longitude) }
      : null;
  const mapFocus = useMemo(
    () => (currentPin ? { pin: currentPin, zoom: 16 } : null),
    [currentPin?.latitude, currentPin?.longitude],
  );
  const previewShortAddress = formatShortAddress(value);

  return (
    <section className="v4-org-hub" aria-label={isEdit ? 'Editar ficha do órgão' : 'Novo órgão'}>
      {/* Contextual Header (Exact Stitch layout) */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <button type="button" className="v4-back-link" onClick={requestCancel}>
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>
            {backLabel || (isEdit ? 'Voltar para ficha do órgão' : 'Voltar para Órgãos')}
          </span>
        </button>

        <header className="v4-editorial-header" style={{ paddingTop: '4px' }}>
          <div className="v4-editorial-left">
            <h1 className="v4-editorial-title">
              {isEdit
                ? proposal
                  ? 'Solicitar edição de órgão'
                  : 'Editar ficha do órgão'
                : 'Novo órgão'}
            </h1>
            <p className="v4-editorial-subtitle">
              {isEdit
                ? `${previewSigla} — ${value.name.trim() || 'Órgão estadual'}`
                : 'Cadastre uma nova secretaria, autarquia ou empresa pública na rede institucional do PRGD.'}
            </p>
          </div>

          <span className={isEdit ? 'v4-pill-tonal' : 'v4-org-pill'}>
            {isEdit ? 'Edição cadastral' : 'Novo cadastro'}
          </span>
        </header>
      </section>

      <ErrorNotice message={error} />

      {loading ? (
        <div className="v4-empty-card" role="status">
          <p className="v4-event-meta">Carregando ficha do órgão…</p>
        </div>
      ) : (
        <form className="v4-bento-grid" onSubmit={handleFormSubmit} noValidate>
          {/* Left (8 cols): Stitch Form Cards */}
          <div className="v4-bento-col">
            {/* Card 1: Dados institucionais / Identificação do órgão */}
            <article className="v4-card">
              <div className="v4-card-head">
                <h2 className="v4-profile-card-title">
                  {isEdit ? 'Dados institucionais' : 'Identificação do órgão'}
                </h2>
              </div>

              <div className="v4-form-grid-12">
                <div className="v4-col-8 v4-form-field">
                  <label htmlFor="org-v4-name">
                    {isEdit ? 'Nome oficial do órgão' : 'Nome completo do órgão'}
                  </label>
                  <input
                    id="org-v4-name"
                    name="name"
                    type="text"
                    required
                    minLength={3}
                    maxLength={160}
                    placeholder="Ex.: Secretaria de Administração de Pernambuco"
                    value={value.name}
                    onChange={(e) => change('name', e.target.value)}
                    disabled={busy || inactive}
                    className="v4-field-input"
                  />
                </div>

                <div className="v4-col-4 v4-form-field">
                  <label htmlFor="org-v4-code">Sigla</label>
                  <input
                    id="org-v4-code"
                    name="code"
                    type="text"
                    required
                    minLength={2}
                    maxLength={30}
                    pattern="[A-Za-z0-9_-]+"
                    placeholder="SAD"
                    value={value.code}
                    onChange={(e) => change('code', e.target.value.toUpperCase())}
                    disabled={busy || inactive}
                    className="v4-field-input is-mono"
                  />
                </div>

                <div className="v4-col-4 v4-form-field">
                  <label htmlFor="org-v4-cnpj">CNPJ</label>
                  <input
                    id="org-v4-cnpj"
                    name="cnpj"
                    type="text"
                    maxLength={18}
                    placeholder="00.000.000/0001-00"
                    value={value.cnpj}
                    onChange={(e) => change('cnpj', e.target.value)}
                    disabled={busy || inactive}
                    className="v4-field-input is-mono"
                  />
                </div>

                <div className="v4-col-4 v4-form-field">
                  <label htmlFor="org-v4-nature">Natureza jurídica</label>
                  <span className="v4-doe-select-wrap">
                    <select
                      id="org-v4-nature"
                      name="legal_nature"
                      value={value.legal_nature}
                      onChange={(e) => change('legal_nature', e.target.value)}
                      disabled={busy || inactive}
                      className="v4-field-select"
                    >
                      <option value="">Selecionar natureza</option>
                      {legalNatures.map((nature) => (
                        <option key={nature} value={nature}>
                          {nature}
                        </option>
                      ))}
                    </select>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      expand_more
                    </span>
                  </span>
                </div>

                <div className="v4-col-4 v4-form-field">
                  <label htmlFor="org-v4-siafe">Código SIAFE</label>
                  <input
                    id="org-v4-siafe"
                    name="siafe_code"
                    type="text"
                    maxLength={30}
                    placeholder="Ex.: 230101"
                    value={value.siafe_code}
                    onChange={(e) => change('siafe_code', e.target.value)}
                    disabled={busy || inactive}
                    className="v4-field-input is-mono"
                  />
                </div>

                <div className="v4-col-4 v4-form-field">
                  <label htmlFor="org-v4-phone">Telefone</label>
                  <PhoneInput
                    id="org-v4-phone"
                    name="phone"
                    value={value.phone}
                    onValueChange={(next) => change('phone', next)}
                    fixed
                    disabled={busy || inactive}
                    className="v4-field-input is-mono"
                  />
                </div>

                <div className="v4-col-4 v4-form-field">
                  <label htmlFor="org-v4-email">E-mail institucional</label>
                  <input
                    id="org-v4-email"
                    name="email"
                    type="email"
                    maxLength={200}
                    placeholder="contato@orgao.pe.gov.br"
                    value={value.email}
                    onChange={(e) => change('email', e.target.value)}
                    disabled={busy || inactive}
                    className="v4-field-input"
                  />
                </div>

                <div className="v4-col-4 v4-form-field">
                  <label htmlFor="org-v4-site">Portal oficial</label>
                  <input
                    id="org-v4-site"
                    name="website"
                    type="text"
                    maxLength={200}
                    placeholder="orgao.pe.gov.br"
                    value={value.website}
                    onChange={(e) => change('website', e.target.value)}
                    disabled={busy || inactive}
                    className="v4-field-input is-mono"
                  />
                </div>
              </div>
            </article>

            {/* Card 2: Logotipo institucional */}
            <article className="v4-card">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                style={{ display: 'none' }}
                onChange={(e) => {
                  void handleLogoFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              {isEdit || value.logo_image ? (
                <div className="v4-logo-upload-row">
                  <div className="v4-ficha-header-card">
                    <div className="v4-ficha-avatar-lg" style={{ width: '64px', height: '64px' }}>
                      {value.logo_image ? (
                        <img src={value.logo_image} alt="Logotipo do órgão" />
                      ) : isAti ? (
                        <img src={atiLogo} width={191} height={222} alt="Logo ATI" />
                      ) : (
                        <span className="material-symbols-outlined" style={{ fontSize: '28px' }}>
                          account_balance
                        </span>
                      )}
                    </div>
                    <div className="v4-event-info">
                      <span className="v4-event-name">Logotipo do órgão</span>
                      <span className="v4-event-meta">
                        SVG, PNG ou WebP transparente (recomendado 256×256 px).
                      </span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    <button
                      type="button"
                      className="v4-btn-secondary"
                      disabled={busy || inactive}
                      onClick={() => logoInputRef.current?.click()}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        upload
                      </span>
                      <span>Substituir logo</span>
                    </button>
                    {value.logo_image && (
                      <button
                        type="button"
                        className="v4-btn-danger-outline"
                        disabled={busy || inactive}
                        onClick={() => change('logo_image', '')}
                      >
                        Remover
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <h2 className="v4-profile-card-title">Logotipo institucional</h2>
                  <button
                    type="button"
                    className="v4-logo-dropzone"
                    disabled={busy || inactive}
                    onClick={() => logoInputRef.current?.click()}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      cloud_upload
                    </span>
                    <span className="v4-event-name" style={{ fontSize: '13.5px' }}>
                      Clique para enviar a marca do órgão (SVG, PNG ou WebP)
                    </span>
                    <span className="v4-event-meta">
                      Caso não envie agora, será exibido o monograma institucional da sigla.
                    </span>
                  </button>
                </>
              )}
              {logoError && <ErrorNotice message={logoError} />}
            </article>

            {/* Card 3: Endereço e geolocalização / Endereço oficial */}
            <article className="v4-card">
              <div className="v4-card-head">
                <h2 className="v4-profile-card-title">
                  {isEdit ? 'Endereço e geolocalização' : 'Endereço oficial'}
                </h2>
                {href && (
                  <a href={href} target="_blank" rel="noreferrer" className="v4-text-link">
                    Abrir no Maps →
                  </a>
                )}
              </div>

              <div className="v4-form-grid-12">
                <div className="v4-col-4 v4-form-field">
                  <label htmlFor="org-v4-cep">CEP</label>
                  <div className="v4-cep-row">
                    <input
                      id="org-v4-cep"
                      name="cep"
                      type="text"
                      inputMode="numeric"
                      maxLength={9}
                      placeholder="50050-330"
                      value={value.cep}
                      onChange={(e) => change('cep', e.target.value)}
                      disabled={busy || cepBusy || inactive}
                      className="v4-field-input is-mono"
                    />
                    <button
                      type="button"
                      className="v4-btn-tonal"
                      style={{ height: '42px', flexShrink: 0 }}
                      disabled={busy || cepBusy || inactive}
                      onClick={() => void lookupCep()}
                    >
                      {cepBusy ? '…' : 'Buscar'}
                    </button>
                  </div>
                </div>

                <div className="v4-col-6 v4-form-field">
                  <label htmlFor="org-v4-street">
                    {isEdit ? 'Logradouro' : 'Logradouro e número'}
                  </label>
                  <input
                    id="org-v4-street"
                    name="street"
                    type="text"
                    maxLength={200}
                    placeholder="Ex.: Rua Tabira, 128"
                    value={value.street}
                    onChange={(e) => change('street', e.target.value)}
                    disabled={busy || inactive}
                    className="v4-field-input"
                  />
                </div>

                <div className="v4-col-2 v4-form-field">
                  <label htmlFor="org-v4-state">UF</label>
                  <input
                    id="org-v4-state"
                    name="state"
                    type="text"
                    maxLength={2}
                    placeholder="PE"
                    value={value.state}
                    onChange={(e) => change('state', e.target.value.toUpperCase())}
                    disabled={busy || inactive}
                    className="v4-field-input is-mono"
                    style={{ textAlign: 'center' }}
                  />
                </div>

                <div className="v4-col-4 v4-form-field">
                  <label htmlFor="org-v4-neighborhood">Bairro</label>
                  <input
                    id="org-v4-neighborhood"
                    name="neighborhood"
                    type="text"
                    maxLength={120}
                    placeholder="Boa Vista"
                    value={value.neighborhood}
                    onChange={(e) => change('neighborhood', e.target.value)}
                    disabled={busy || inactive}
                    className="v4-field-input"
                  />
                </div>

                <div className="v4-col-4 v4-form-field">
                  <label htmlFor="org-v4-city">Cidade</label>
                  <input
                    id="org-v4-city"
                    name="city"
                    type="text"
                    maxLength={120}
                    placeholder="Recife"
                    value={value.city}
                    onChange={(e) => change('city', e.target.value)}
                    disabled={busy || inactive}
                    className="v4-field-input"
                  />
                </div>

                <div className="v4-col-4 v4-form-field">
                  <label htmlFor="org-v4-ref">Ponto de referência</label>
                  <input
                    id="org-v4-ref"
                    name="reference_point"
                    type="text"
                    maxLength={200}
                    placeholder="Próximo ao Parque 13 de Maio"
                    value={value.reference_point}
                    onChange={(e) => change('reference_point', e.target.value)}
                    disabled={busy || inactive}
                    className="v4-field-input"
                  />
                </div>

                <div
                  className="v4-col-12"
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    paddingTop: '6px',
                    borderTop: '1px solid var(--v4-outline-variant)',
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {staff && (
                      <button
                        type="button"
                        className="v4-btn-tonal"
                        disabled={busy || geoBusy || inactive}
                        onClick={() => void geocodeAddress(value)}
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">
                          my_location
                        </span>
                        <span>
                          {geoBusy ? 'Localizando…' : 'Localizar no mapa pelo endereço'}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="v4-btn-secondary"
                      disabled={busy || inactive}
                      onClick={() => setMapPickerOpen((open) => !open)}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        map
                      </span>
                      <span>
                        {mapPickerOpen ? 'Ocultar mapa interativo' : 'Ajustar ponto no mapa'}
                      </span>
                    </button>
                  </div>
                  {currentPin && (
                    <span className="v4-mono-meta">
                      {currentPin.latitude.toFixed(5)}, {currentPin.longitude.toFixed(5)}
                    </span>
                  )}
                </div>

                {mapNotice && (
                  <p className="v4-col-12 v4-event-meta" role="status" style={{ margin: 0 }}>
                    {mapNotice}
                  </p>
                )}

                {mapPickerOpen && (
                  <div className="v4-col-12">
                    <Suspense fallback={<p role="status">Abrindo mapa interativo…</p>}>
                      <EventMapPicker
                        pin={currentPin}
                        focus={mapFocus}
                        onSelect={(pin) => {
                          setValue((old) => ({
                            ...old,
                            latitude: String(pin.latitude),
                            longitude: String(pin.longitude),
                          }));
                          setMapNotice('Ponto marcado manualmente no mapa.');
                        }}
                      />
                    </Suspense>
                  </div>
                )}

                <div className="v4-col-6 v4-form-field">
                  <label htmlFor="org-v4-lat">Latitude (opcional)</label>
                  <input
                    id="org-v4-lat"
                    name="latitude"
                    type="number"
                    step="any"
                    min={-90}
                    max={90}
                    placeholder="-8.0543"
                    value={value.latitude}
                    onChange={(e) => change('latitude', e.target.value)}
                    disabled={busy || inactive}
                    className="v4-field-input is-mono"
                  />
                </div>

                <div className="v4-col-6 v4-form-field">
                  <label htmlFor="org-v4-lng">Longitude (opcional)</label>
                  <input
                    id="org-v4-lng"
                    name="longitude"
                    type="number"
                    step="any"
                    min={-180}
                    max={180}
                    placeholder="-34.8889"
                    value={value.longitude}
                    onChange={(e) => change('longitude', e.target.value)}
                    disabled={busy || inactive}
                    className="v4-field-input is-mono"
                  />
                </div>
              </div>
            </article>

            {/* Card 4: Setores e stakeholder de TIC */}
            {isEdit ? (
              <>
                <article className="v4-card">
                  <div className="v4-card-head">
                    <h2 className="v4-profile-card-title">Setores e stakeholder de TIC</h2>
                    <button
                      type="button"
                      className="v4-btn-tonal"
                      onClick={() => setAddSectorOpen(true)}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        add
                      </span>
                      <span>Adicionar setor</span>
                    </button>
                  </div>

                  {staff && (
                    <div className="v4-form-field">
                      <label>Stakeholder responsável (Gestor de TIC)</label>
                      <div className="v4-field-input" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                        <span>
                          {stakeholders.length
                            ? stakeholders
                                .map(
                                  (s) =>
                                    `${s.full_name}${s.tic_manager ? ' — Gestor de TIC' : ''}`,
                                )
                                .join(', ')
                            : 'Aguardando designação / cadastro em Stakeholders'}
                        </span>
                      </div>
                    </div>
                  )}

                  {sectors.length === 0 ? (
                    <div className="v4-empty-box">Nenhum setor cadastrado para este órgão.</div>
                  ) : (
                    <div className="v4-modal-grid-2">
                      {sectors.map((s) => (
                        <div key={s.id} className="v4-profile-sector-item">
                          <div className="v4-event-info">
                            <span className="v4-event-name">{s.code || s.name}</span>
                            <span className="v4-event-meta">
                              {s.code ? s.name : s.type ? sectorTypes[s.type] || s.type : 'Setor'}
                            </span>
                          </div>
                          {s.code && <span className="v4-sigla-pill-solid">{s.code}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </article>

                <article className="v4-card">
                  <div className="v4-card-head">
                    <h2 className="v4-profile-card-title">
                      {proposal ? 'Justificativa da solicitação' : 'Motivo da alteração'}
                    </h2>
                  </div>
                  <div className="v4-form-field">
                    <label htmlFor="org-v4-reason">
                      {proposal
                        ? 'Explique o motivo da edição proposta para análise do administrador PRGD'
                        : 'Registre o motivo da alteração para auditoria institucional'}
                    </label>
                    <textarea
                      id="org-v4-reason"
                      required
                      minLength={3}
                      maxLength={300}
                      rows={2}
                      placeholder="Ex.: Atualização de endereço oficial, contatos e logotipo"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      disabled={busy || inactive}
                      className="v4-field-input"
                    />
                  </div>
                </article>
              </>
            ) : (
              <article className="v4-card">
                <div className="v4-card-head">
                  <h2 className="v4-profile-card-title">Setor inicial (opcional)</h2>
                </div>
                <div className="v4-form-grid-12">
                  <div className="v4-col-8 v4-form-field">
                    <label htmlFor="org-v4-init-sector">Setor principal</label>
                    <input
                      id="org-v4-init-sector"
                      type="text"
                      maxLength={120}
                      placeholder="Ex.: Núcleo de Segurança da Informação"
                      value={initialSectorName}
                      onChange={(e) => setInitialSectorName(e.target.value)}
                      disabled={busy}
                      className="v4-field-input"
                    />
                  </div>
                  <div className="v4-col-4 v4-form-field">
                    <label htmlFor="org-v4-init-sector-code">Sigla do setor</label>
                    <input
                      id="org-v4-init-sector-code"
                      type="text"
                      maxLength={30}
                      placeholder="Ex.: NSI"
                      value={initialSectorCode}
                      onChange={(e) => setInitialSectorCode(e.target.value.toUpperCase())}
                      disabled={busy}
                      className="v4-field-input is-mono"
                    />
                  </div>
                </div>
              </article>
            )}
          </div>

          {/* Right (4 cols): Exact Stitch Sticky Tinted Preview Card */}
          <aside className="v4-form-preview-card" aria-label="Pré-visualização da ficha">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span className="v4-role-label">
                {isEdit ? 'Pré-visualização da ficha' : 'Ficha em criação'}
              </span>
              <span className="v4-sigla-pill-solid">{previewSigla}</span>
            </div>

            {isEdit ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <h3 className="v4-profile-card-title">
                  {value.name.trim() || 'Órgão estadual'}
                </h3>
                <span className="v4-mono-meta" style={{ color: 'var(--v4-primary)' }}>
                  {value.website.trim() || 'pe.gov.br'}
                </span>
                <span className="v4-event-meta" style={{ marginTop: '4px' }}>
                  {previewShortAddress || 'Endereço será exibido ao preencher.'}
                </span>
              </div>
            ) : (
              <>
                <div className="v4-ficha-header-card">
                  {value.logo_image ? (
                    <span className="v4-ficha-avatar-lg" style={{ width: '48px', height: '48px' }}>
                      <img src={value.logo_image} alt="" />
                    </span>
                  ) : (
                    <div className="v4-monogram-badge">{previewSigla.slice(0, 4)}</div>
                  )}
                  <div className="v4-event-info">
                    <h3 className="v4-profile-card-title" style={{ fontSize: '17px' }}>
                      {value.name.trim() || 'Novo órgão estadual'}
                    </h3>
                    <span className="v4-mono-meta" style={{ color: 'var(--v4-primary)' }}>
                      {value.website.trim() || 'orgao.pe.gov.br'}
                    </span>
                  </div>
                </div>
                <p className="v4-event-meta" style={{ margin: 0 }}>
                  {previewShortAddress || 'Endereço será geocodificado no mapa ao salvar.'}
                </p>
              </>
            )}

            <div className="v4-form-map-preview">
              {currentPin ? (
                <iframe
                  title="Prévia do mapa do órgão"
                  src={eventMapEmbed(currentPin)}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  sandbox="allow-scripts allow-same-origin"
                />
              ) : (
                <svg
                  viewBox="0 0 320 120"
                  style={{ width: '100%', height: '112px', display: 'block' }}
                  aria-hidden="true"
                >
                  <rect width="320" height="120" fill="#EEF4FF" />
                  <path d="M0 30H320M0 65H320M0 98H320" stroke="#CBD5E1" strokeWidth="2" />
                  <path
                    d="M45 0V120M115 0V120M195 0V120M265 0V120"
                    stroke="#CBD5E1"
                    strokeWidth="2"
                  />
                  <path
                    d="M20 110L160 56L290 24"
                    stroke="#1D4ED8"
                    strokeWidth="2.5"
                    strokeDasharray="4 3"
                    fill="none"
                  />
                  <circle cx="160" cy="56" r="14" fill="#1D4ED8" fillOpacity="0.18" />
                  <circle cx="160" cy="56" r="6" fill="#0A2558" stroke="#FFFFFF" strokeWidth="2" />
                </svg>
              )}
            </div>

            <div
              className="v4-ficha-btn-stack"
              style={{ paddingTop: '10px', borderTop: '1px solid rgba(10, 37, 88, 0.16)' }}
            >
              <button
                type="submit"
                className="v4-btn-primary"
                style={{ width: '100%', justifyContent: 'center' }}
                disabled={busy || inactive || (isEdit && !isOrgDirty)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  {isEdit ? 'save' : 'add_business'}
                </span>
                <span>
                  {isEdit
                    ? proposal
                      ? 'Enviar para aprovação'
                      : 'Salvar alterações'
                    : 'Cadastrar órgão'}
                </span>
              </button>
              <button
                type="button"
                className="v4-btn-secondary"
                style={{ width: '100%', justifyContent: 'center' }}
                disabled={busy}
                onClick={requestCancel}
              >
                Cancelar
              </button>
            </div>
          </aside>
        </form>
      )}

      {/* Mandatory Confirmation Modal (Stitch V4) */}
      {confirmOpen && (
        <div
          className="v4-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="v4-org-confirm-title"
        >
          <div className="v4-confirm-sheet">
            <div className="v4-ficha-header-card">
              <span className="v4-route-icon" aria-hidden="true">
                <span className="material-symbols-outlined">help</span>
              </span>
              <h2 id="v4-org-confirm-title" className="v4-agenda-row-title">
                {isEdit
                  ? proposal
                    ? 'Enviar solicitação de edição?'
                    : 'Confirmar alterações na ficha?'
                  : 'Confirmar cadastro do novo órgão?'}
              </h2>
            </div>
            <p className="v4-event-meta">
              {isEdit
                ? proposal
                  ? 'A solicitação será registrada em Revisões cadastrais para avaliação do administrador PRGD.'
                  : 'Os dados institucionais, endereço e setores deste órgão serão atualizados em toda a plataforma PRGD.'
                : 'O órgão será registrado na rede institucional do PRGD e ficará disponível para vinculação de eventos, locais e stakeholders.'}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="v4-btn-secondary"
                disabled={busy}
                onClick={() => setConfirmOpen(false)}
              >
                Revisar
              </button>
              <button
                type="button"
                className="v4-btn-primary"
                disabled={busy}
                onClick={() => void confirmSave()}
              >
                {busy
                  ? 'Salvando…'
                  : isEdit
                    ? proposal
                      ? 'Confirmar envio'
                      : 'Confirmar e salvar'
                    : 'Confirmar cadastro'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Discard Unsaved Changes Modal (Stitch V4) */}
      {discardOpen && (
        <div
          className="v4-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="v4-org-discard-title"
        >
          <div className="v4-confirm-sheet">
            <div className="v4-ficha-header-card">
              <span className="v4-warning-badge" aria-hidden="true">
                <span className="material-symbols-outlined">warning</span>
              </span>
              <h2 id="v4-org-discard-title" className="v4-agenda-row-title">
                Descartar alterações?
              </h2>
            </div>
            <p className="v4-event-meta">
              Você alterou dados da ficha deste órgão. Se sair sem salvar, todas as informações
              editadas serão perdidas.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="v4-btn-secondary"
                onClick={() => setDiscardOpen(false)}
              >
                Continuar editando
              </button>
              <button
                type="button"
                className="v4-btn-danger-solid"
                onClick={() => {
                  setDiscardOpen(false);
                  onCancel();
                }}
              >
                Descartar e sair
              </button>
            </div>
          </div>
        </div>
      )}

      {addSectorOpen && id && (
        <SectorCreate
          initialOrganizationId={id}
          onClose={() => setAddSectorOpen(false)}
          onSaved={() => {
            setAddSectorOpen(false);
            setSectorRev((v) => v + 1);
          }}
        />
      )}
    </section>
  );
}
