import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import atiLogo from '../assets/ati-logo.png';
import type { Context, Page } from '../types';
import { eventMapEmbed, type EventPin } from './event-map';
import {
  composeGeocodeAddress,
  formatStructuredAddress,
  institutionForm,
  mapsLink,
} from './InstitutionFields';
import { ErrorNotice, formatDate } from './Interface';
import { formatPhone } from './LocalizedInputs';

type OrganizationRecord = Record<string, unknown>;

type OrgSector = {
  id: string;
  name: string;
  code: string;
  area?: string;
  responsibleName?: string;
  responsibleRole?: string;
  responsiblePhone?: string;
  responsibleEmail?: string;
  employmentType?: 'proprio' | 'cedido';
  originOrg?: string;
};

type OrgStakeholder = {
  id: string;
  full_name: string;
  organization_name: string;
  tic_manager: boolean;
};

type OrgVenue = {
  id: string;
  name: string;
  space?: string | null;
  capacity?: number | null;
  municipality?: string | null;
  neighborhood?: string | null;
  status?: string | null;
  resources?: Record<string, boolean> | null;
};

const venueResourceLabels: Record<string, string> = {
  projector: 'Projetor',
  sound: 'Sonorização',
  air_conditioning: 'Climatização',
  wifi: 'Wi-Fi',
  accessibility: 'Acessibilidade',
  parking: 'Estacionamento',
  livestream: 'Transmissão ao vivo',
  videoconference: 'Videoconferência',
  computers: 'Estações',
};

function str(value: unknown) {
  return value == null ? '' : String(value);
}

function venueResourcesText(resources?: Record<string, boolean> | null) {
  if (!resources) return '';
  return Object.entries(resources)
    .filter(([, enabled]) => Boolean(enabled))
    .map(([key]) => venueResourceLabels[key] || key.replace(/_/g, ' '))
    .join(', ');
}

export default function OrganizationProfileV4({
  id,
  ctx,
  focusSection,
  onBack,
  onEdit,
  onManageVenues,
}: {
  id: string;
  ctx: Context;
  focusSection?: 'dados' | 'locais';
  onBack: () => void;
  onEdit: () => void;
  onManageVenues?: () => void;
}) {
  const staff = ctx.role === 'admin' || ctx.role === 'grgd';
  const [record, setRecord] = useState<OrganizationRecord | null>(null);
  const [sectors, setSectors] = useState<OrgSector[]>([]);
  const [stakeholders, setStakeholders] = useState<OrgStakeholder[]>([]);
  const [venues, setVenues] = useState<OrgVenue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [geoPin, setGeoPin] = useState<EventPin | null>(null);
  const [geoStatus, setGeoStatus] = useState<'idle' | 'loading' | 'not_found'>('idle');
  const venuesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setGeoPin(null);
    setGeoStatus('idle');
    api<{ record: OrganizationRecord }>(`/api/orgaos/${id}`)
      .then(async (res) => {
        if (!active) return;
        const org = res.record;
        setRecord(org);
        const orgName = str(org.name);
        const orgCode = str(org.code);

        const [secRes, stRes, venueRes] = await Promise.all([
          api<{
            sectors: Array<{
              id: string;
              code: string;
              name: string;
              area: string;
              links: Array<{
                sectorId: string;
                organizationId: string;
                responsibleName: string;
                responsibleRole: string;
                responsiblePhone: string;
                responsibleEmail: string;
                employmentType: 'proprio' | 'cedido';
                originOrg: string;
              }>;
            }>;
          }>('/api/setores-catalogo')
            .then((cat) => {
              const items: OrgSector[] = [];
              for (const def of cat.sectors ?? []) {
                const match = def.links.find((l) => l.organizationId === id);
                if (match) {
                  items.push({
                    id: match.sectorId || def.id,
                    name: def.name,
                    code: def.code,
                    area: def.area,
                    responsibleName: match.responsibleName,
                    responsibleRole: match.responsibleRole,
                    responsiblePhone: match.responsiblePhone,
                    responsibleEmail: match.responsibleEmail,
                    employmentType: match.employmentType,
                    originOrg: match.originOrg,
                  });
                }
              }
              return { items };
            })
            .catch(() => ({ items: [] as OrgSector[] })),
          staff
            ? api<Page<OrgStakeholder>>(
                `/api/stakeholders?q=${encodeURIComponent(orgName)}&limit=50`,
              ).catch(() => ({ items: [], nextOffset: null }))
            : Promise.resolve({ items: [], nextOffset: null }),
          staff
            ? api<Page<OrgVenue>>(
                `/api/locais?administrator=${encodeURIComponent(orgCode || orgName)}&status=todos&limit=50`,
              ).catch(() => ({ items: [], nextOffset: null }))
            : Promise.resolve({ items: [], nextOffset: null }),
        ]);
        if (!active) return;
        setSectors(secRes.items);
        setStakeholders(
          stRes.items.filter((s) => s.organization_name.toLowerCase() === orgName.toLowerCase()),
        );
        setVenues(venueRes.items);
      })
      .catch((e) => active && setError((e as Error).message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id, staff]);

  useEffect(() => {
    if (!loading && focusSection === 'locais') {
      requestAnimationFrame(() => {
        venuesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, [loading, focusSection]);

  const form = record ? institutionForm(record) : null;
  const savedPin: EventPin | null =
    form && form.latitude !== '' && form.longitude !== ''
      ? { latitude: Number(form.latitude), longitude: Number(form.longitude) }
      : null;

  const geocodeAddr = form ? composeGeocodeAddress(form) : '';

  useEffect(() => {
    if (!record || !form || savedPin || !geocodeAddr || !staff) return;
    let active = true;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout>;
    async function resolvePin() {
      try {
        const res = await api<{ status: string; pin?: EventPin }>('/api/eventos/mapa/posicao', {
          location: str(record?.name) || 'Órgão estadual',
          address: geocodeAddr,
        });
        if (!active) return;
        if (res.status === 'ready' && res.pin) {
          setGeoPin(res.pin);
          setGeoStatus('idle');
        } else if (res.status === 'pending' && ++attempts < 5) {
          timer = setTimeout(resolvePin, 1800);
        } else {
          setGeoStatus('not_found');
        }
      } catch {
        if (active) setGeoStatus('not_found');
      }
    }
    setGeoStatus('loading');
    void resolvePin();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [record, savedPin, geocodeAddr, staff]);

  const activePin = savedPin ?? geoPin;
  const fullAddress = form ? formatStructuredAddress(form) : '';
  const cepRef = form
    ? [form.cep ? `CEP ${form.cep}` : '', form.reference_point].filter(Boolean).join(' · ')
    : '';
  const mapHref = form ? mapsLink(form) : '';
  const code = str(record?.code);
  const name = str(record?.name);
  const logoImage = str(record?.logo_image);
  const isAti = code.trim().toUpperCase() === 'ATI';
  const ticStakeholders = stakeholders.filter((s) => s.tic_manager);
  const displayStakeholders = ticStakeholders.length ? ticStakeholders : stakeholders;
  const updatedLabel = str(record?.updated_at) ? formatDate(str(record?.updated_at)) : '—';

  return (
    <section className="v4-org-hub" aria-label="Ficha completa do órgão">
      {/* Contextual Back Bar */}
      <div className="v4-profile-topbar">
        <button type="button" className="v4-back-link" onClick={onBack}>
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar para Órgãos</span>
        </button>

        {ctx.role !== 'manager' && record && (
          <button type="button" className="v4-btn-primary" onClick={onEdit}>
            <span className="material-symbols-outlined" aria-hidden="true">
              edit
            </span>
            <span>{ctx.role === 'admin' ? 'Editar ficha' : 'Solicitar edição'}</span>
          </button>
        )}
      </div>

      <ErrorNotice message={error} />

      {loading && (
        <div className="v4-empty-card" role="status">
          <span className="material-symbols-outlined" aria-hidden="true">
            hourglass_top
          </span>
          <p className="v4-event-meta">Carregando ficha institucional…</p>
        </div>
      )}

      {!loading && record && form && (
        <>
          {/* Institutional Banner Header (#071A3F) */}
          <section className="v4-profile-banner">
            <div className="v4-profile-banner-left">
              <div className="v4-profile-logo-xl" aria-hidden="true">
                {logoImage ? (
                  <img src={logoImage} alt="" />
                ) : isAti ? (
                  <img src={atiLogo} width={191} height={222} alt="" />
                ) : (
                  <span className="material-symbols-outlined" style={{ fontSize: '38px' }}>
                    account_balance
                  </span>
                )}
              </div>

              <div className="v4-profile-banner-info">
                <div className="v4-profile-banner-pills">
                  {code && <span className="v4-banner-pill-code">{code}</span>}
                  {form.legal_nature && (
                    <span className="v4-banner-pill-glass">{form.legal_nature}</span>
                  )}
                  <span className="v4-banner-pill-active">
                    {record.active === false ? 'Inativo' : 'Cadastro ativo'}
                  </span>
                </div>
                <h1 className="v4-profile-banner-title">{name}</h1>
                <p className="v4-profile-banner-sub">
                  {[fullAddress || 'Endereço não cadastrado', form.cep ? `CEP ${form.cep}` : '']
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </div>

            <div className="v4-profile-banner-meta">
              <span>Última atualização cadastral</span>
              <strong>{updatedLabel}</strong>
            </div>
          </section>

          {/* Main 12-col Content (5 cols Left + 7 cols Right) */}
          <section className="v4-profile-grid">
            {/* Left (5 cols) */}
            <div className="v4-profile-col">
              {/* Identificação e contato */}
              <article className="v4-card">
                <div className="v4-card-head">
                  <h2 className="v4-profile-card-title">Identificação e contato</h2>
                  <span
                    className="material-symbols-outlined"
                    aria-hidden="true"
                    style={{ color: 'var(--v4-primary)', fontSize: '20px' }}
                  >
                    badge
                  </span>
                </div>

                <div className="v4-profile-kv-list">
                  <div className="v4-ficha-kv-row">
                    <span className="v4-ficha-kv-label">CNPJ</span>
                    <span className="v4-ficha-kv-value is-mono">
                      {form.cnpj || 'Não informado'}
                    </span>
                  </div>
                  {(() => {
                    const savedContacts = form.contacts.filter((c) => c.name || c.phone || c.email);
                    if (savedContacts.length > 0) {
                      return savedContacts.map((c, idx) => (
                        <div key={idx} className="v4-ficha-kv-row">
                          <span className="v4-ficha-kv-label">
                            {c.name || (savedContacts.length > 1 ? `Contato ${idx + 1}` : 'Contato')}
                          </span>
                          <span className="v4-ficha-kv-value">
                            {[c.phone && formatPhone(c.phone), c.email].filter(Boolean).join(' · ') ||
                              'Não informado'}
                          </span>
                        </div>
                      ));
                    }
                    return (
                      <>
                        <div className="v4-ficha-kv-row">
                          <span className="v4-ficha-kv-label">Telefone</span>
                          <span className="v4-ficha-kv-value is-mono">
                            {form.phone ? formatPhone(form.phone) : 'Não informado'}
                          </span>
                        </div>
                        <div className="v4-ficha-kv-row">
                          <span className="v4-ficha-kv-label">E-mail institucional</span>
                          <span className="v4-ficha-kv-value">{form.email || 'Não informado'}</span>
                        </div>
                      </>
                    );
                  })()}
                  <div className="v4-ficha-kv-row">
                    <span className="v4-ficha-kv-label">Portal oficial</span>
                    <span
                      className="v4-ficha-kv-value is-mono"
                      style={{ color: form.website ? 'var(--v4-primary)' : undefined }}
                    >
                      {form.website || 'Não informado'}
                    </span>
                  </div>
                  <div className="v4-ficha-kv-row">
                    <span className="v4-ficha-kv-label">Código SIAFE</span>
                    <span className="v4-ficha-kv-value is-mono">
                      {form.siafe_code || 'Não informado'}
                    </span>
                  </div>
                  {staff && (
                    <div className="v4-ficha-kv-row">
                      <span className="v4-ficha-kv-label">Stakeholder de TIC</span>
                      <span className="v4-ficha-kv-value">
                        {displayStakeholders.length
                          ? displayStakeholders.map((s) => s.full_name).join(', ')
                          : 'Nenhum vinculado'}
                      </span>
                    </div>
                  )}
                </div>
              </article>

              {/* Endereço oficial (tinted Stitch card) */}
              <article className="v4-profile-address-card">
                <div className="v4-profile-address-head">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    pin_drop
                  </span>
                  <h2>Endereço oficial</h2>
                </div>
                <p className="v4-profile-address-main">
                  {fullAddress || 'Endereço oficial não informado no cadastro.'}
                </p>
                {cepRef && <p className="v4-profile-address-sub">{cepRef}</p>}
                <div className="v4-profile-coords-row">
                  <span>Coordenadas</span>
                  <strong>
                    {activePin
                      ? `${activePin.latitude.toFixed(4)}, ${activePin.longitude.toFixed(4)}`
                      : 'Ainda não geocodificadas'}
                  </strong>
                </div>
              </article>

              {/* Setores vinculados */}
              <article className="v4-card">
                <div className="v4-card-head">
                  <h2 className="v4-profile-card-title">Setores vinculados</h2>
                  <span className="v4-pill-tonal">
                    {sectors.length} {sectors.length === 1 ? 'setor' : 'setores'}
                  </span>
                </div>

                {sectors.length === 0 ? (
                  <p className="v4-event-meta" style={{ margin: 0 }}>
                    Nenhum setor vinculado a este órgão.
                  </p>
                ) : (
                  <div className="v4-profile-sector-list">
                    {sectors.map((s) => (
                      <div key={s.id} className="v4-profile-sector-item">
                        <div className="v4-event-info">
                          <span className="v4-event-name">{s.name}</span>
                          <span className="v4-event-meta">
                            {[
                              s.responsibleName
                                ? `${s.responsibleName}${s.responsibleRole ? ` (${s.responsibleRole})` : ''}`
                                : s.area || 'Setor institucional',
                              s.responsiblePhone ? formatPhone(s.responsiblePhone) : null,
                              s.responsibleEmail || null,
                              s.employmentType === 'cedido'
                                ? `Cedido${s.originOrg ? ` · ${s.originOrg}` : ''}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </div>
                        {s.code && <span className="v4-sigla-pill-solid">{s.code}</span>}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            </div>

            {/* Right (7 cols) */}
            <div className="v4-profile-col">
              {/* Mapa gerado pelo endereço */}
              <article className="v4-card">
                <div className="v4-profile-card-head-row">
                  <div>
                    <h2 className="v4-profile-card-title">Mapa gerado pelo endereço</h2>
                    <p className="v4-event-meta" style={{ margin: '2px 0 0' }}>
                      Localização geocodificada automaticamente a partir do endereço oficial
                      cadastrado.
                    </p>
                  </div>
                  {mapHref && (
                    <a
                      href={mapHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="v4-btn-tonal"
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        open_in_new
                      </span>
                      <span>Abrir no Maps</span>
                    </a>
                  )}
                </div>

                <div className="v4-profile-map-frame">
                  {activePin ? (
                    <iframe
                      title={`Mapa da localização de ${name}`}
                      src={eventMapEmbed(activePin)}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      sandbox="allow-scripts allow-same-origin"
                    />
                  ) : (
                    <div className="v4-profile-map-empty">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        map
                      </span>
                      <strong>
                        {geoStatus === 'loading'
                          ? 'Localizando endereço no OpenStreetMap…'
                          : 'Localização no mapa ainda não definida'}
                      </strong>
                      <p>
                        {fullAddress
                          ? 'Clique em "Editar ficha" para confirmar ou marcar o ponto exato deste órgão no mapa.'
                          : 'Cadastre o CEP e endereço oficial na edição da ficha para gerar o mapa automaticamente.'}
                      </p>
                      {ctx.role !== 'manager' && (
                        <button type="button" className="v4-btn-secondary" onClick={onEdit}>
                          Definir endereço e mapa
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>

              {/* Locais cadastrados para eventos */}
              <article ref={venuesRef} className="v4-card">
                <div className="v4-profile-card-head-row">
                  <div>
                    <h2 className="v4-profile-card-title">Locais cadastrados para eventos</h2>
                    <p className="v4-event-meta" style={{ margin: '2px 0 0' }}>
                      Auditórios e salas vinculados a este órgão disponíveis para reserva na agenda.
                    </p>
                  </div>
                  {staff && onManageVenues && (
                    <button type="button" className="v4-btn-tonal" onClick={onManageVenues}>
                      <span className="material-symbols-outlined" aria-hidden="true">
                        add_location_alt
                      </span>
                      <span>Gerenciar locais</span>
                    </button>
                  )}
                </div>

                {venues.length === 0 ? (
                  <div className="v4-empty-box">
                    Nenhum local de evento vinculado diretamente a este órgão.
                  </div>
                ) : (
                  <div className="v4-modal-grid-2">
                    {venues.map((v) => {
                      const available = v.status !== 'indisponivel' && v.status !== 'inativo';
                      const resText = venueResourcesText(v.resources);
                      return (
                        <div key={v.id} className="v4-venue-card">
                          <div className="v4-venue-card-head">
                            <span className="v4-event-name">{v.name}</span>
                            <span
                              className={available ? 'v4-pill-tonal' : 'v4-venue-pill-muted'}
                            >
                              {available ? 'Disponível' : 'Indisponível'}
                            </span>
                          </div>
                          <div className="v4-venue-card-meta">
                            {v.capacity != null && (
                              <span>
                                <span className="material-symbols-outlined" aria-hidden="true">
                                  groups
                                </span>
                                {v.capacity} lugares
                              </span>
                            )}
                            {(v.space || v.neighborhood) && (
                              <span>
                                <span className="material-symbols-outlined" aria-hidden="true">
                                  stairs
                                </span>
                                {[v.space, v.neighborhood, v.municipality]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            )}
                          </div>
                          {resText && <p className="v4-venue-card-resources">{resText}</p>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>
            </div>
          </section>
        </>
      )}
    </section>
  );
}
