import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import atiLogo from '../assets/ati-logo.png';
import type { Context } from '../types';
import ContactsRepeater, { cleanContactsForSave, emptyContact } from './ContactsRepeater';
import { eventMapEmbed, type EventPin } from './event-map';
import {
  composeGeocodeAddress,
  formatShortAddress,
  institutionForm,
  institutionPayload,
  legalNatures,
  mapsLink,
  prepareOrgLogo,
  type InstitutionDetail,
  type InstitutionForm,
} from './InstitutionFields';
import { ErrorNotice } from './Interface';
import { PhoneInput } from './LocalizedInputs';
import StructuredAddressFields from './StructuredAddressFields';

const EventMapPicker = lazy(() => import('./EventMapPicker'));

type CatalogSectorLink = {
  sectorId: string;
  organizationId: string;
  organizationCode: string;
  organizationName: string;
  responsibleName: string;
  responsibleRole: string;
  responsiblePhone: string;
  responsibleEmail: string;
  employmentType: 'proprio' | 'cedido';
  originOrg: string;
};

type CatalogSectorDef = {
  id: string;
  code: string;
  name: string;
  area: string;
  description: string;
  active: boolean;
  links: CatalogSectorLink[];
};

type EditableSectorLink = {
  catalogId: string;
  code: string;
  name: string;
  area: string;
  sectorId?: string;
  responsibleName: string;
  responsibleRole: string;
  responsiblePhone: string;
  responsibleEmail: string;
  employmentType: 'proprio' | 'cedido';
  originOrg: string;
};

type InitialSectorDraft = {
  catalogId: string;
  responsibleName: string;
  responsibleRole: string;
  responsiblePhone: string;
  responsibleEmail: string;
  employmentType: 'proprio' | 'cedido';
  originOrg: string;
};

const EMPTY_INITIAL_SECTOR: InitialSectorDraft = {
  catalogId: '',
  responsibleName: '',
  responsibleRole: '',
  responsiblePhone: '',
  responsibleEmail: '',
  employmentType: 'proprio',
  originOrg: '',
};

export default function OrganizationFormV4({
  mode,
  id,
  ctx,
  backLabel,
  onCancel,
  onSaved,
  onNavigate,
}: {
  mode: 'create' | 'edit';
  id?: string;
  ctx: Context;
  backLabel?: string;
  onCancel: () => void;
  onSaved: (message: string, savedId?: string) => void;
  onNavigate?: (view: string) => void;
}) {
  const isEdit = mode === 'edit';
  const proposal = ctx.role === 'grgd' && isEdit;
  const staff = ctx.role === 'admin' || ctx.role === 'grgd';
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const [value, setValue] = useState<InstitutionForm>(() => institutionForm());
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(null);
  const [detail, setDetail] = useState<InstitutionDetail | null>(null);
  const [catalogSectors, setCatalogSectors] = useState<CatalogSectorDef[]>([]);
  const [sectorLinks, setSectorLinks] = useState<EditableSectorLink[]>([]);
  const [initialSectorSnapshot, setInitialSectorSnapshot] = useState<string>('[]');
  const [selectedCatalogId, setSelectedCatalogId] = useState('');
  const [sectorFeedback, setSectorFeedback] = useState('');
  const [initialSector, setInitialSector] = useState<InitialSectorDraft>(EMPTY_INITIAL_SECTOR);
  const [reason, setReason] = useState('');
  const [geoBusy, setGeoBusy] = useState(false);
  const [mapNotice, setMapNotice] = useState('');
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  const [logoError, setLogoError] = useState('');
  const [loading, setLoading] = useState(isEdit);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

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
    let active = true;
    api<{ sectors: CatalogSectorDef[] }>('/api/setores-catalogo')
      .then((res) => {
        if (!active) return;
        const defs = res.sectors ?? [];
        setCatalogSectors(defs);
        if (isEdit && id) {
          const linked: EditableSectorLink[] = [];
          for (const def of defs) {
            const match = def.links.find((l) => l.organizationId === id);
            if (match) {
              linked.push({
                catalogId: def.id,
                code: def.code,
                name: def.name,
                area: def.area,
                sectorId: match.sectorId,
                responsibleName: match.responsibleName || '',
                responsibleRole: match.responsibleRole || '',
                responsiblePhone: match.responsiblePhone || '',
                responsibleEmail: match.responsibleEmail || '',
                employmentType: match.employmentType === 'cedido' ? 'cedido' : 'proprio',
                originOrg: match.originOrg || '',
              });
            }
          }
          setSectorLinks(linked);
          setInitialSectorSnapshot(JSON.stringify(linked));
          const firstUnlinked = defs.find(
            (def) => def.active && !linked.some((l) => l.catalogId === def.id),
          );
          setSelectedCatalogId(firstUnlinked?.id ?? '');
        }
      })
      .catch(() => {
        if (active) setCatalogSectors([]);
      });
    return () => {
      active = false;
    };
  }, [isEdit, id]);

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

  const orgDirty = isEdit && initialSnapshot !== null && JSON.stringify(value) !== initialSnapshot;
  const sectorsDirty = isEdit && JSON.stringify(sectorLinks) !== initialSectorSnapshot;
  const isOrgDirty = orgDirty || sectorsDirty;

  function handleAddSectorLink() {
    setSectorFeedback('');
    const def = catalogSectors.find((s) => s.id === selectedCatalogId);
    if (!def) return;
    if (sectorLinks.some((s) => s.catalogId === def.id)) {
      setSectorFeedback(`O setor ${def.code} já está vinculado a este órgão.`);
      return;
    }
    const nextLinks: EditableSectorLink[] = [
      ...sectorLinks,
      {
        catalogId: def.id,
        code: def.code,
        name: def.name,
        area: def.area,
        responsibleName: '',
        responsibleRole: '',
        responsiblePhone: '',
        responsibleEmail: '',
        employmentType: 'proprio',
        originOrg: '',
      },
    ];
    setSectorLinks(nextLinks);
    setSectorFeedback(`Setor ${def.code} vinculado. Informe o responsável.`);
    const nextAvailable = catalogSectors.find(
      (s) => s.active && !nextLinks.some((l) => l.catalogId === s.id),
    );
    setSelectedCatalogId(nextAvailable?.id ?? '');
  }

  function updateSectorLink(catalogId: string, patch: Partial<EditableSectorLink>) {
    setSectorLinks((prev) =>
      prev.map((item) => (item.catalogId === catalogId ? { ...item, ...patch } : item)),
    );
  }

  function removeSectorLink(catalogId: string) {
    const target = sectorLinks.find((item) => item.catalogId === catalogId);
    setSectorLinks((prev) => prev.filter((item) => item.catalogId !== catalogId));
    if (target) {
      setSectorFeedback(`Setor ${target.code} desvinculado do órgão ao salvar.`);
      if (!selectedCatalogId) setSelectedCatalogId(target.catalogId);
    }
  }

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
    for (const c of cleanContactsForSave(value.contacts)) {
      if (c.phone && (c.phone.length < 10 || c.phone.length > 11)) {
        setError('Confira os telefones nos contatos institucionais: use DDD + 8 ou 9 dígitos.');
        return;
      }
      if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) {
        setError(`E-mail inválido nos contatos institucionais: ${c.email}`);
        return;
      }
    }
    if (!isEdit && initialSector.catalogId) {
      const digits = initialSector.responsiblePhone.replace(/\D/g, '');
      if (digits && (digits.length < 10 || digits.length > 11)) {
        setError('Confira o telefone do responsável pelo setor: use DDD + 8 ou 9 dígitos.');
        return;
      }
      if (
        initialSector.responsibleEmail.trim() &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(initialSector.responsibleEmail.trim())
      ) {
        setError(`E-mail inválido no responsável pelo setor: ${initialSector.responsibleEmail.trim()}`);
        return;
      }
    }
    if (isEdit) {
      for (const s of sectorLinks) {
        const digits = s.responsiblePhone.replace(/\D/g, '');
        if (digits && (digits.length < 10 || digits.length > 11)) {
          setError(`Confira o telefone do responsável no setor ${s.code}: use DDD + 8 ou 9 dígitos.`);
          return;
        }
        if (
          s.responsibleEmail.trim() &&
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.responsibleEmail.trim())
        ) {
          setError(`E-mail inválido no setor ${s.code}: ${s.responsibleEmail.trim()}`);
          return;
        }
      }
    }
    if (isEdit && orgDirty && reason.trim().length < 3) {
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
      let createdId: string | undefined;
      let resultStatus: string | undefined;
      if (!isEdit || orgDirty) {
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
        createdId = result.id;
        resultStatus = result.status;
      }

      if (!isEdit && createdId && initialSector.catalogId) {
        try {
          await api(`/api/setores-catalogo/${initialSector.catalogId}/vinculos`, {
            organizationId: createdId,
            responsibleName: initialSector.responsibleName.trim(),
            responsibleRole: initialSector.responsibleRole.trim(),
            responsiblePhone: initialSector.responsiblePhone.trim(),
            responsibleEmail: initialSector.responsibleEmail.trim(),
            employmentType: initialSector.employmentType,
            originOrg: initialSector.employmentType === 'cedido' ? initialSector.originOrg.trim() : '',
          });
        } catch {
          // O órgão foi criado; eventuais vínculos de setor podem ser ajustados na ficha
        }
      }

      if (isEdit && id && sectorsDirty) {
        const prevLinks = JSON.parse(initialSectorSnapshot) as EditableSectorLink[];
        for (const prev of prevLinks) {
          if (prev.sectorId && !sectorLinks.some((curr) => curr.catalogId === prev.catalogId)) {
            await api(
              `/api/setores-catalogo/${prev.catalogId}/vinculos/${prev.sectorId}`,
              undefined,
              'DELETE',
            );
          }
        }
        for (const curr of sectorLinks) {
          const prev = prevLinks.find((p) => p.catalogId === curr.catalogId);
          if (!prev || JSON.stringify(prev) !== JSON.stringify(curr)) {
            await api(`/api/setores-catalogo/${curr.catalogId}/vinculos`, {
              organizationId: id,
              responsibleName: curr.responsibleName.trim(),
              responsibleRole: curr.responsibleRole.trim(),
              responsiblePhone: curr.responsiblePhone.trim(),
              responsibleEmail: curr.responsibleEmail.trim(),
              employmentType: curr.employmentType,
              originOrg: curr.employmentType === 'cedido' ? curr.originOrg.trim() : '',
            });
          }
        }
      }

      setConfirmOpen(false);
      onSaved(
        resultStatus === 'pending'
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

                <div className="v4-col-12 v4-form-field">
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

                <div className="v4-col-12 v4-vform-divider-section">
                  <div className="v4-contacts-section-head">
                    <span className="v4-vform-sublabel">Contatos institucionais</span>
                    <button
                      type="button"
                      className="v4-btn-tonal v4-btn-xs"
                      disabled={busy || inactive}
                      onClick={() =>
                        setValue((old) => ({
                          ...old,
                          contacts: [...old.contacts, emptyContact()],
                        }))
                      }
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        person_add
                      </span>
                      <span>Adicionar contato</span>
                    </button>
                  </div>
                  <ContactsRepeater
                    idPrefix="org-contact"
                    contacts={value.contacts}
                    disabled={busy || inactive}
                    onChange={(contacts) => setValue((old) => ({ ...old, contacts }))}
                    nameLabel="Nome da pessoa / setor"
                    namePlaceholder="Ex.: Gabinete / Ouvidoria"
                    phonePlaceholder="(81) 3183-0000"
                    emailPlaceholder="contato@orgao.pe.gov.br"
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

              <StructuredAddressFields
                idPrefix="org-v4"
                value={{
                  cep: value.cep,
                  street: value.street,
                  number: value.address_number,
                  complement: value.address_complement,
                  neighborhood: value.neighborhood,
                  city: value.city,
                  state: value.state,
                  reference: value.reference_point,
                }}
                disabled={busy || inactive}
                streetPlaceholder="Ex.: Rua Tabira"
                referencePlaceholder="Próximo ao Parque 13 de Maio"
                onChange={(addr) =>
                  setValue((old) => ({
                    ...old,
                    cep: addr.cep,
                    street: addr.street,
                    address_number: addr.number,
                    address_complement: addr.complement,
                    neighborhood: addr.neighborhood,
                    city: addr.city,
                    state: addr.state,
                    reference_point: addr.reference,
                  }))
                }
                onCepResolved={(addr) => {
                  const next: InstitutionForm = {
                    ...value,
                    cep: addr.cep,
                    street: addr.street,
                    address_number: addr.number,
                    address_complement: addr.complement,
                    neighborhood: addr.neighborhood,
                    city: addr.city,
                    state: addr.state,
                    reference_point: addr.reference,
                  };
                  if (staff) void geocodeAddress(next);
                }}
              />

              <div className="v4-form-grid-12">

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

            {/* Card 4: Setores vinculados e responsáveis (Catálogo Único V4) */}
            {isEdit ? (
              <>
                <article className="v4-card">
                  <div className="v4-card-head" style={{ flexWrap: 'wrap', gap: '12px' }}>
                    <div>
                      <h2 className="v4-profile-card-title">Setores vinculados e responsáveis</h2>
                      <p className="v4-event-meta" style={{ marginTop: '2px' }}>
                        Selecione setores do catálogo único e informe o gestor/stakeholder que atua
                        neste órgão.
                      </p>
                    </div>
                    {staff && (
                      <div className="v4-org-sector-add-bar">
                        <select
                          aria-label="Selecionar setor do catálogo"
                          className="v4-field-input"
                          value={selectedCatalogId}
                          onChange={(e) => setSelectedCatalogId(e.target.value)}
                          disabled={busy || inactive}
                        >
                          <option value="">Selecionar setor do catálogo…</option>
                          {catalogSectors
                            .filter(
                              (s) => s.active && !sectorLinks.some((l) => l.catalogId === s.id),
                            )
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.code} — {s.name}
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          className="v4-btn-tonal"
                          disabled={!selectedCatalogId || busy || inactive}
                          onClick={handleAddSectorLink}
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">
                            add
                          </span>
                          <span>Vincular setor</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {sectorFeedback && (
                    <div className="v4-info-banner" role="status">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        info
                      </span>
                      <span>{sectorFeedback}</span>
                    </div>
                  )}

                  {sectorLinks.length === 0 ? (
                    <div className="v4-empty-box">
                      Nenhum setor vinculado a este órgão. Selecione um setor do catálogo único acima.
                    </div>
                  ) : (
                    <div className="v4-modal-grid-2">
                      {sectorLinks.map((s) => (
                        <div key={s.catalogId} className="v4-org-sector-edit-card">
                          <div className="v4-org-sector-edit-head">
                            <div className="v4-org-title-row">
                              <span className="v4-sigla-pill-solid">{s.code}</span>
                              <span className="v4-event-name">{s.name}</span>
                            </div>
                            {staff && (
                              <button
                                type="button"
                                className="v4-icon-btn-danger"
                                aria-label={`Desvincular setor ${s.code}`}
                                disabled={busy || inactive}
                                onClick={() => removeSectorLink(s.catalogId)}
                              >
                                <span className="material-symbols-outlined" aria-hidden="true">
                                  delete
                                </span>
                              </button>
                            )}
                          </div>

                          <div className="v4-org-sector-fields">
                            <div className="v4-form-field">
                              <label htmlFor={`sec-resp-${s.catalogId}`}>Stakeholder / Gestor</label>
                              <input
                                id={`sec-resp-${s.catalogId}`}
                                type="text"
                                maxLength={150}
                                placeholder="Nome do responsável"
                                value={s.responsibleName}
                                onChange={(e) =>
                                  updateSectorLink(s.catalogId, { responsibleName: e.target.value })
                                }
                                disabled={busy || inactive || !staff}
                                className="v4-field-input"
                              />
                            </div>

                            <div className="v4-form-field">
                              <label htmlFor={`sec-role-${s.catalogId}`}>Cargo</label>
                              <input
                                id={`sec-role-${s.catalogId}`}
                                type="text"
                                maxLength={120}
                                placeholder="Cargo / Função"
                                value={s.responsibleRole}
                                onChange={(e) =>
                                  updateSectorLink(s.catalogId, { responsibleRole: e.target.value })
                                }
                                disabled={busy || inactive || !staff}
                                className="v4-field-input"
                              />
                            </div>

                            <div className="v4-form-field">
                              <label htmlFor={`sec-phone-${s.catalogId}`}>Telefone</label>
                              <PhoneInput
                                id={`sec-phone-${s.catalogId}`}
                                value={s.responsiblePhone}
                                onValueChange={(val) =>
                                  updateSectorLink(s.catalogId, { responsiblePhone: val })
                                }
                                disabled={busy || inactive || !staff}
                                className="v4-field-input"
                              />
                            </div>

                            <div className="v4-form-field">
                              <label htmlFor={`sec-email-${s.catalogId}`}>E-mail</label>
                              <input
                                id={`sec-email-${s.catalogId}`}
                                type="email"
                                maxLength={200}
                                placeholder="gestor@orgao.pe.gov.br"
                                value={s.responsibleEmail}
                                onChange={(e) =>
                                  updateSectorLink(s.catalogId, { responsibleEmail: e.target.value })
                                }
                                disabled={busy || inactive || !staff}
                                className="v4-field-input"
                              />
                            </div>

                            <div className="v4-form-field">
                              <label htmlFor={`sec-vinc-${s.catalogId}`}>Vínculo</label>
                              <select
                                id={`sec-vinc-${s.catalogId}`}
                                value={s.employmentType}
                                onChange={(e) =>
                                  updateSectorLink(s.catalogId, {
                                    employmentType:
                                      e.target.value === 'cedido' ? 'cedido' : 'proprio',
                                  })
                                }
                                disabled={busy || inactive || !staff}
                                className="v4-field-input"
                              >
                                <option value="proprio">Quadro próprio</option>
                                <option value="cedido">Servidor cedido</option>
                              </select>
                            </div>

                            {s.employmentType === 'cedido' && (
                              <div className="v4-form-field">
                                <label htmlFor={`sec-orig-${s.catalogId}`}>Órgão de origem</label>
                                <input
                                  id={`sec-orig-${s.catalogId}`}
                                  type="text"
                                  maxLength={120}
                                  placeholder="Ex.: SEPLAG-PE"
                                  value={s.originOrg}
                                  onChange={(e) =>
                                    updateSectorLink(s.catalogId, { originOrg: e.target.value })
                                  }
                                  disabled={busy || inactive || !staff}
                                  className="v4-field-input"
                                />
                              </div>
                            )}
                          </div>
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
                      {orgDirty
                        ? proposal
                          ? 'Explique o motivo da edição proposta para análise do administrador PRGD'
                          : 'Registre o motivo da alteração para auditoria institucional'
                        : 'Opcional quando você altera apenas os setores vinculados'}
                    </label>
                    <textarea
                      id="org-v4-reason"
                      required={orgDirty}
                      minLength={orgDirty ? 3 : undefined}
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
                  <div>
                    <h2 className="v4-profile-card-title">Setor inicial e responsável</h2>
                    <p className="v4-event-meta" style={{ marginTop: '2px' }}>
                      Escolha um setor do catálogo único e informe os dados do gestor/stakeholder
                      neste órgão.
                    </p>
                  </div>
                  {onNavigate && (
                    <button
                      type="button"
                      className="v4-link-btn"
                      onClick={() => onNavigate('setores')}
                    >
                      Ver catálogo →
                    </button>
                  )}
                </div>
                <div className="v4-form-grid-12">
                  <div className="v4-col-6 v4-form-field">
                    <label htmlFor="org-v4-init-sector">Setor do catálogo único</label>
                    <select
                      id="org-v4-init-sector"
                      value={initialSector.catalogId}
                      onChange={(e) =>
                        setInitialSector((old) => ({ ...old, catalogId: e.target.value }))
                      }
                      disabled={busy}
                      className="v4-field-input"
                    >
                      <option value="">Selecione um setor (opcional)</option>
                      {catalogSectors
                        .filter((s) => s.active)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.code} — {s.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="v4-col-6 v4-form-field">
                    <label htmlFor="org-v4-init-st-name">Stakeholder / Responsável</label>
                    <input
                      id="org-v4-init-st-name"
                      type="text"
                      maxLength={150}
                      placeholder="Nome completo do responsável"
                      value={initialSector.responsibleName}
                      onChange={(e) =>
                        setInitialSector((old) => ({ ...old, responsibleName: e.target.value }))
                      }
                      disabled={busy || !initialSector.catalogId}
                      className="v4-field-input"
                    />
                  </div>
                  <div className="v4-col-4 v4-form-field">
                    <label htmlFor="org-v4-init-st-role">Cargo</label>
                    <input
                      id="org-v4-init-st-role"
                      type="text"
                      maxLength={120}
                      placeholder="Ex.: Coordenador de TI"
                      value={initialSector.responsibleRole}
                      onChange={(e) =>
                        setInitialSector((old) => ({ ...old, responsibleRole: e.target.value }))
                      }
                      disabled={busy || !initialSector.catalogId}
                      className="v4-field-input"
                    />
                  </div>
                  <div className="v4-col-4 v4-form-field">
                    <label htmlFor="org-v4-init-st-phone">Telefone</label>
                    <PhoneInput
                      id={`org-v4-init-st-phone`}
                      value={initialSector.responsiblePhone}
                      onValueChange={(val) =>
                        setInitialSector((old) => ({ ...old, responsiblePhone: val }))
                      }
                      disabled={busy || !initialSector.catalogId}
                      className="v4-field-input"
                    />
                  </div>
                  <div className="v4-col-4 v4-form-field">
                    <label htmlFor="org-v4-init-st-email">E-mail do responsável</label>
                    <input
                      id="org-v4-init-st-email"
                      type="email"
                      maxLength={200}
                      placeholder="gestor@orgao.pe.gov.br"
                      value={initialSector.responsibleEmail}
                      onChange={(e) =>
                        setInitialSector((old) => ({ ...old, responsibleEmail: e.target.value }))
                      }
                      disabled={busy || !initialSector.catalogId}
                      className="v4-field-input"
                    />
                  </div>
                  <div className="v4-col-6 v4-form-field">
                    <label htmlFor="org-v4-init-st-vinculo">Vínculo do servidor</label>
                    <select
                      id="org-v4-init-st-vinculo"
                      value={initialSector.employmentType}
                      onChange={(e) =>
                        setInitialSector((old) => ({
                          ...old,
                          employmentType: e.target.value === 'cedido' ? 'cedido' : 'proprio',
                        }))
                      }
                      disabled={busy || !initialSector.catalogId}
                      className="v4-field-input"
                    >
                      <option value="proprio">Quadro próprio do órgão</option>
                      <option value="cedido">Servidor cedido de outro órgão</option>
                    </select>
                  </div>
                  {initialSector.employmentType === 'cedido' && (
                    <div className="v4-col-6 v4-form-field">
                      <label htmlFor="org-v4-init-st-origem">Órgão de origem</label>
                      <input
                        id="org-v4-init-st-origem"
                        type="text"
                        maxLength={120}
                        placeholder="Ex.: ATI-PE, SEPLAG-PE"
                        value={initialSector.originOrg}
                        onChange={(e) =>
                          setInitialSector((old) => ({ ...old, originOrg: e.target.value }))
                        }
                        disabled={busy || !initialSector.catalogId}
                        className="v4-field-input"
                      />
                    </div>
                  )}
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

    </section>
  );
}
