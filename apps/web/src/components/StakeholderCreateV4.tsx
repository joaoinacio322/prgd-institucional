import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from '../api';
import { legalNatures } from './InstitutionFields';
import { ErrorNotice } from './Interface';
import { formatPhone, PhoneInput } from './LocalizedInputs';
import V4Dialog from './V4Dialog';
import type { Context, Organization, Page } from '../types';

type Person = {
  id: string;
  full_name: string;
  organization_names: string | null;
  login_email: string | null;
  email?: string | null;
  phone?: string | null;
  job_title?: string | null;
  role_level?: string | null;
  organization_id?: string | null;
  organization_code?: string | null;
  organization_name?: string | null;
  sector_id?: string | null;
  sector_catalog_id?: string | null;
  sector_code?: string | null;
  sector_name?: string | null;
  events_count?: number;
  last_event_title?: string | null;
};

function inferRoleLevel(
  roleLevel?: string | null,
  jobTitle?: string | null,
): StakeholderRoleLevel | '' {
  if (roleLevel && (STAKEHOLDER_ROLE_LEVELS as readonly string[]).includes(roleLevel)) {
    return roleLevel as StakeholderRoleLevel;
  }
  const normalized = (jobTitle || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (!normalized) return '';
  if (/\bdiretor(a)?\b/.test(normalized)) return 'Diretor';
  if (/\bgerente\b/.test(normalized)) return 'Gerente';
  if (/\bcoordenador(a)?\b/.test(normalized)) return 'Coordenador';
  if (/\banalista\b/.test(normalized)) return 'Analista';
  if (/\bcomissionad[oa]\b/.test(normalized)) return 'Comissionado';
  if (/\bterceirizad[oa]\b/.test(normalized)) return 'Terceirizado';
  return '';
}

type CatalogSectorLink = {
  sectorId: string;
  organizationId: string;
  organizationCode: string;
  organizationName: string;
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

type SectorCatalogResponse = {
  canManage: boolean;
  organizations: Array<{ id: string; code: string; name: string }>;
  sectors: CatalogSectorDef[];
};

export const STAKEHOLDER_ROLE_LEVELS = [
  'Diretor',
  'Gerente',
  'Coordenador',
  'Analista',
  'Comissionado',
  'Terceirizado',
] as const;

export type StakeholderRoleLevel = (typeof STAKEHOLDER_ROLE_LEVELS)[number];

const SECTOR_AREAS = [
  'Governança Digital e TIC',
  'Privacidade e Dados (LGPD)',
  'Infraestrutura e Segurança',
  'Sistemas e Arquitetura',
  'Administração e Orçamento de TIC',
  'Atendimento ao Cidadão e Serviços',
];

const ROLE_ICONS: Record<StakeholderRoleLevel, string> = {
  Diretor: 'workspace_premium',
  Gerente: 'manage_accounts',
  Coordenador: 'supervisor_account',
  Analista: 'engineering',
  Comissionado: 'badge',
  Terceirizado: 'handshake',
};

export default function StakeholderCreateV4({
  ctx: _ctx,
  onCancel,
  onSaved,
}: {
  ctx: Context;
  onCancel: () => void;
  onSaved: (message: string, savedId?: string) => void;
}) {
  const [personMode, setPersonMode] = useState<'new' | 'existing'>('new');
  const [name, setName] = useState('');
  const [personQuery, setPersonQuery] = useState('');
  const [personResults, setPersonResults] = useState<Person[]>([]);
  const [personSelected, setPersonSelected] = useState<Person | null>(null);
  const [personLoading, setPersonLoading] = useState(false);

  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [catalogSectors, setCatalogSectors] = useState<CatalogSectorDef[]>([]);
  const [loadingBase, setLoadingBase] = useState(true);

  const [organizationId, setOrganizationId] = useState('');
  // '' = sem vínculo setorial, 'sector:<sectorId>' = vínculo já existente no órgão, 'catalog:<catalogId>' = setor do catálogo único
  const [sectorChoice, setSectorChoice] = useState('');

  const [roleLevel, setRoleLevel] = useState<StakeholderRoleLevel | ''>('');
  const [jobTitle, setJobTitle] = useState('');
  const [doeMonitored, setDoeMonitored] = useState(true);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [autofillNotice, setAutofillNotice] = useState('');
  const [discardOpen, setDiscardOpen] = useState(false);
  const [toast, setToast] = useState('');

  // Quick-create Órgão dialog
  const [orgModalOpen, setOrgModalOpen] = useState(false);
  const [quickOrgCode, setQuickOrgCode] = useState('');
  const [quickOrgName, setQuickOrgName] = useState('');
  const [quickOrgNature, setQuickOrgNature] = useState('');
  const [quickOrgBusy, setQuickOrgBusy] = useState(false);
  const [quickOrgError, setQuickOrgError] = useState('');

  // Quick-create Setor dialog
  const [sectorModalOpen, setSectorModalOpen] = useState(false);
  const [quickSecCode, setQuickSecCode] = useState('');
  const [quickSecName, setQuickSecName] = useState('');
  const [quickSecArea, setQuickSecArea] = useState(SECTOR_AREAS[0]);
  const [quickSecDesc, setQuickSecDesc] = useState('');
  const [quickSecBusy, setQuickSecBusy] = useState(false);
  const [quickSecError, setQuickSecError] = useState('');

  function flashToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3200);
  }

  async function loadBaseData() {
    setLoadingBase(true);
    try {
      const [orgsRes, secRes] = await Promise.all([
        api<Page<Organization>>('/api/orgaos?limit=100'),
        api<SectorCatalogResponse>('/api/setores-catalogo'),
      ]);
      setOrgs(orgsRes.items ?? []);
      setCatalogSectors((secRes.sectors ?? []).filter((s) => s.active));
    } catch (e) {
      setError((e as Error).message || 'Não foi possível carregar órgãos e setores.');
    } finally {
      setLoadingBase(false);
    }
  }

  useEffect(() => {
    void loadBaseData();
  }, []);

  useEffect(() => {
    if (personMode !== 'existing') return;
    let active = true;
    setPersonLoading(true);
    const timer = window.setTimeout(() => {
      api<Page<Person>>(
        `/api/stakeholders/pessoas?q=${encodeURIComponent(personQuery.trim())}&limit=50`,
      )
        .then((res) => {
          if (active) setPersonResults(res.items ?? []);
        })
        .catch(() => {
          if (active) setPersonResults([]);
        })
        .finally(() => {
          if (active) setPersonLoading(false);
        });
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [personMode, personQuery]);

  // Setores já vinculados ao órgão escolhido vs. outros setores ativos do catálogo único
  const { linkedToOrg, catalogOthers } = useMemo(() => {
    const linked: Array<{ sectorId: string; catalogId: string; code: string; name: string }> = [];
    const others: Array<{ catalogId: string; code: string; name: string }> = [];
    for (const def of catalogSectors) {
      const match = organizationId
        ? def.links.find((l) => l.organizationId === organizationId)
        : undefined;
      if (match) {
        linked.push({
          sectorId: match.sectorId,
          catalogId: def.id,
          code: def.code,
          name: def.name,
        });
      } else {
        others.push({ catalogId: def.id, code: def.code, name: def.name });
      }
    }
    return { linkedToOrg: linked, catalogOthers: others };
  }, [catalogSectors, organizationId]);

  // Se o órgão mudar e o setor selecionado era `sector:<id>` de outro órgão, converte para `catalog:<catalogId>`
  function handleOrganizationChange(nextOrgId: string) {
    setOrganizationId(nextOrgId);
    if (!sectorChoice) return;
    if (sectorChoice.startsWith('sector:')) {
      const oldSectorId = sectorChoice.slice('sector:'.length);
      const oldDef = catalogSectors.find((d) => d.links.some((l) => l.sectorId === oldSectorId));
      if (!oldDef) {
        setSectorChoice('');
        return;
      }
      const nextLink = nextOrgId ? oldDef.links.find((l) => l.organizationId === nextOrgId) : undefined;
      setSectorChoice(nextLink ? `sector:${nextLink.sectorId}` : `catalog:${oldDef.id}`);
    } else if (sectorChoice.startsWith('catalog:') && nextOrgId) {
      const catId = sectorChoice.slice('catalog:'.length);
      const def = catalogSectors.find((d) => d.id === catId);
      const match = def?.links.find((l) => l.organizationId === nextOrgId);
      if (match) setSectorChoice(`sector:${match.sectorId}`);
    }
  }

  const selectedOrg = useMemo(
    () => orgs.find((o) => o.id === organizationId) ?? null,
    [orgs, organizationId],
  );

  const fallbackPersonSector = useMemo(() => {
    if (!personSelected?.sector_id || !organizationId) return null;
    if (personSelected.organization_id && personSelected.organization_id !== organizationId) {
      return null;
    }
    const alreadyInCatalog = linkedToOrg.some((s) => s.sectorId === personSelected.sector_id);
    if (alreadyInCatalog) return null;
    return {
      sectorId: personSelected.sector_id,
      label: personSelected.sector_code
        ? `${personSelected.sector_code} — ${personSelected.sector_name || personSelected.sector_code}`
        : personSelected.sector_name || 'Setor da inscrição',
    };
  }, [personSelected, organizationId, linkedToOrg]);

  const selectedSectorLabel = useMemo(() => {
    if (!sectorChoice) return '';
    if (sectorChoice.startsWith('sector:')) {
      const sId = sectorChoice.slice('sector:'.length);
      const hit = linkedToOrg.find((s) => s.sectorId === sId);
      if (hit) return `${hit.code} — ${hit.name}`;
      if (fallbackPersonSector && fallbackPersonSector.sectorId === sId) {
        return fallbackPersonSector.label;
      }
      return '';
    }
    if (sectorChoice.startsWith('catalog:')) {
      const cId = sectorChoice.slice('catalog:'.length);
      const hit = catalogOthers.find((s) => s.catalogId === cId);
      return hit ? `${hit.code} — ${hit.name}` : '';
    }
    return '';
  }, [sectorChoice, linkedToOrg, catalogOthers, fallbackPersonSector]);

  function selectExistingPerson(p: Person) {
    setPersonSelected(p);
    setEmail(p.email || p.login_email || '');
    setPhone(p.phone ? formatPhone(p.phone) : '');
    setJobTitle(p.job_title || '');
    setRoleLevel(inferRoleLevel(p.role_level, p.job_title));

    const hasOrg = Boolean(p.organization_id && orgs.some((o) => o.id === p.organization_id));
    if (hasOrg && p.organization_id) {
      setOrganizationId(p.organization_id);
    } else {
      setOrganizationId('');
    }

    if (p.sector_id && hasOrg) {
      setSectorChoice(`sector:${p.sector_id}`);
    } else if (
      p.sector_catalog_id &&
      catalogSectors.some((d) => d.id === p.sector_catalog_id)
    ) {
      setSectorChoice(`catalog:${p.sector_catalog_id}`);
    } else {
      setSectorChoice('');
    }

    const originHint =
      p.events_count && p.events_count > 0
        ? `inscrição em ${p.events_count === 1 ? 'evento' : `${p.events_count} eventos`}`
        : 'cadastro no PRGD';
    setAutofillNotice(
      `Dados preenchidos automaticamente a partir de ${originHint} de ${p.full_name}. Você pode ajustar qualquer campo antes de salvar.`,
    );
  }

  const isDirty = Boolean(
    name.trim() ||
      personSelected ||
      email.trim() ||
      phone.trim() ||
      organizationId ||
      sectorChoice ||
      roleLevel ||
      jobTitle.trim() ||
      !doeMonitored,
  );

  function handleBack() {
    if (isDirty) {
      setDiscardOpen(true);
      return;
    }
    onCancel();
  }

  async function handleQuickCreateOrg(e: FormEvent) {
    e.preventDefault();
    setQuickOrgError('');
    const code = quickOrgCode.trim().toUpperCase();
    const orgName = quickOrgName.trim();
    if (code.length < 2) {
      setQuickOrgError('Informe a sigla com pelo menos 2 caracteres.');
      return;
    }
    if (orgName.length < 3) {
      setQuickOrgError('Informe o nome oficial do órgão com pelo menos 3 caracteres.');
      return;
    }
    setQuickOrgBusy(true);
    try {
      const created = await api<{ id: string }>('/api/orgaos', {
        method: 'POST',
        body: JSON.stringify({
          code,
          name: orgName,
          legal_nature: quickOrgNature,
        }),
      });
      const [orgsRes, secRes] = await Promise.all([
        api<Page<Organization>>('/api/orgaos?limit=100'),
        api<SectorCatalogResponse>('/api/setores-catalogo'),
      ]);
      setOrgs(orgsRes.items ?? []);
      setCatalogSectors((secRes.sectors ?? []).filter((s) => s.active));
      setOrganizationId(created.id);
      if (sectorChoice.startsWith('sector:')) {
        const oldId = sectorChoice.slice('sector:'.length);
        const oldDef = (secRes.sectors ?? []).find((d) =>
          d.links.some((l) => l.sectorId === oldId),
        );
        setSectorChoice(oldDef ? `catalog:${oldDef.id}` : '');
      }
      setOrgModalOpen(false);
      setQuickOrgCode('');
      setQuickOrgName('');
      setQuickOrgNature('');
      flashToast(`Órgão ${code} cadastrado e selecionado.`);
    } catch (err) {
      setQuickOrgError((err as Error).message || 'Não foi possível cadastrar o órgão.');
    } finally {
      setQuickOrgBusy(false);
    }
  }

  async function handleQuickCreateSector(e: FormEvent) {
    e.preventDefault();
    setQuickSecError('');
    const code = quickSecCode.trim().toUpperCase();
    const secName = quickSecName.trim();
    const desc = quickSecDesc.trim() || `Setor ${secName} cadastrado no catálogo único do PRGD.`;
    if (code.length < 2) {
      setQuickSecError('Informe a sigla do setor com pelo menos 2 caracteres.');
      return;
    }
    if (secName.length < 3) {
      setQuickSecError('Informe o nome completo do setor.');
      return;
    }
    setQuickSecBusy(true);
    try {
      const created = await api<{ id: string; code: string; name: string }>('/api/setores-catalogo', {
        method: 'POST',
        body: JSON.stringify({
          code,
          name: secName,
          area: quickSecArea,
          description: desc.length >= 5 ? desc : `${secName} — catálogo institucional`,
          active: true,
          links: organizationId
            ? [
                {
                  organizationId,
                  responsibleName: '',
                  responsibleRole: '',
                  responsiblePhone: '',
                  responsibleEmail: '',
                  employmentType: 'proprio',
                  originOrg: '',
                },
              ]
            : [],
        }),
      });
      const secRes = await api<SectorCatalogResponse>('/api/setores-catalogo');
      const activeDefs = (secRes.sectors ?? []).filter((s) => s.active);
      setCatalogSectors(activeDefs);
      const createdDef = activeDefs.find((d) => d.id === created.id);
      const linked = organizationId
        ? createdDef?.links.find((l) => l.organizationId === organizationId)
        : undefined;
      setSectorChoice(linked ? `sector:${linked.sectorId}` : `catalog:${created.id}`);
      setSectorModalOpen(false);
      setQuickSecCode('');
      setQuickSecName('');
      setQuickSecDesc('');
      flashToast(`Setor ${code} cadastrado e selecionado.`);
    } catch (err) {
      setQuickSecError((err as Error).message || 'Não foi possível cadastrar o setor.');
    } finally {
      setQuickSecBusy(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!organizationId) {
      setError('Selecione o órgão vinculado ao stakeholder.');
      return;
    }
    if (personMode === 'new' && name.trim().length < 3) {
      setError('Informe o nome completo com pelo menos 3 caracteres.');
      return;
    }
    if (personMode === 'existing' && !personSelected) {
      setError('Selecione uma pessoa cadastrada na lista de resultados.');
      return;
    }

    const sectorId = sectorChoice.startsWith('sector:')
      ? sectorChoice.slice('sector:'.length)
      : undefined;
    const catalogSectorId = sectorChoice.startsWith('catalog:')
      ? sectorChoice.slice('catalog:'.length)
      : undefined;

    setBusy(true);
    try {
      const payload = {
        organizationId,
        ...(personMode === 'new'
          ? { personMode: 'new' as const, name: name.trim() }
          : { personMode: 'existing' as const, personId: personSelected!.id }),
        ...(sectorId ? { sectorId } : {}),
        ...(catalogSectorId ? { catalogSectorId } : {}),
        ...(roleLevel ? { roleLevel } : {}),
        ...(jobTitle.trim() ? { jobTitle: jobTitle.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(email.trim() ? { email: email.trim().toLowerCase() } : {}),
        doeMonitored,
      };
      const res = await api<{ id: string }>('/api/stakeholders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onSaved('Stakeholder cadastrado com sucesso.', res.id);
    } catch (err) {
      setError((err as Error).message || 'Não foi possível cadastrar o stakeholder.');
    } finally {
      setBusy(false);
    }
  }

  const previewName =
    personMode === 'existing'
      ? personSelected?.full_name || 'Selecione uma pessoa'
      : name.trim() || 'Novo stakeholder';
  const previewEmail =
    email.trim() || (personMode === 'existing' ? personSelected?.login_email || '' : '');

  return (
    <div className="v4-sec-page">
      {/* Contextual Back Bar & Editorial Header */}
      <section className="v4-sec-header-wrap">
        <a
          href="#stakeholders"
          className="v4-sec-backlink"
          onClick={(e) => {
            e.preventDefault();
            handleBack();
          }}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar para Stakeholders</span>
        </a>

        <div className="v4-sec-header-row">
          <div className="v4-sec-header-copy">
            <div className="v4-sec-eyebrow-row">
              <span className="v4-sec-eyebrow-pill">Stakeholders &amp; Pontos Focais</span>
              <span className="v4-sec-eyebrow-meta">Cadastro institucional</span>
            </div>
            <h1 className="v4-sec-title">Cadastrar novo stakeholder</h1>
            <p className="v4-sec-sub">
              Vincule um diretor, gestor, coordenador, analista ou ponto focal a um órgão e setor
              da base oficial e defina o monitoramento no DOE-PE.
            </p>
          </div>
          <span className="v4-sec-status-pill">Novo cadastro</span>
        </div>
      </section>

      <ErrorNotice message={error} />

      {loadingBase ? (
        <div className="v4-sec-empty" role="status">
          Carregando órgãos e setores cadastrados…
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="v4-sec-grid-8-4">
          {/* Left (8 cols) */}
          <div className="v4-sec-stack">
            {/* Card 1: Identificação do stakeholder */}
            <div className="v4-sec-card">
              <div className="v4-sec-card-head">
                <h2>Identificação do stakeholder</h2>
              </div>

              <div className="v4-st-mode-tabs" role="tablist" aria-label="Tipo de cadastro">
                <button
                  type="button"
                  role="tab"
                  aria-selected={personMode === 'new'}
                  className={'v4-st-mode-tab' + (personMode === 'new' ? ' is-active' : '')}
                  disabled={busy}
                  onClick={() => {
                    setPersonMode('new');
                    setAutofillNotice('');
                    setError('');
                  }}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    person_add_alt
                  </span>
                  <span>Nova pessoa</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={personMode === 'existing'}
                  className={'v4-st-mode-tab' + (personMode === 'existing' ? ' is-active' : '')}
                  disabled={busy}
                  onClick={() => {
                    setPersonMode('existing');
                    setError('');
                  }}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    person_search
                  </span>
                  <span>Pessoa existente</span>
                </button>
              </div>

              <div className="v4-sec-grid-12">
                {personMode === 'new' ? (
                  <div className="v4-sec-field v4-sec-col-12">
                    <label htmlFor="v4-st-full-name">Nome completo *</label>
                    <input
                      id="v4-st-full-name"
                      type="text"
                      required
                      minLength={3}
                      maxLength={150}
                      autoComplete="off"
                      className="v4-sec-input"
                      placeholder="Nome completo do servidor ou ponto focal"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      disabled={busy}
                    />
                  </div>
                ) : (
                  <div className="v4-sec-field v4-sec-col-12">
                    <label htmlFor="v4-st-existing-search">Buscar pessoa cadastrada *</label>
                    <input
                      id="v4-st-existing-search"
                      type="search"
                      autoComplete="off"
                      className="v4-sec-input"
                      placeholder="Digite nome, e-mail, órgão ou cargo (inclui participantes de eventos)…"
                      value={personQuery}
                      onChange={(e) => {
                        setPersonQuery(e.target.value);
                        setPersonSelected(null);
                        setAutofillNotice('');
                      }}
                      disabled={busy}
                    />
                    <div className="v4-st-person-results" role="listbox" aria-label="Pessoas encontradas">
                      {personLoading ? (
                        <span className="v4-event-meta" style={{ padding: '10px 12px' }}>
                          Buscando pessoas…
                        </span>
                      ) : personResults.length === 0 ? (
                        <span className="v4-event-meta" style={{ padding: '10px 12px' }}>
                          Nenhuma pessoa encontrada para essa busca.
                        </span>
                      ) : (
                        personResults.map((p) => {
                          const selected = personSelected?.id === p.id;
                          const eventsCount = Number(p.events_count ?? 0);
                          const orgLabel = p.organization_code || p.organization_names || '';
                          const detailParts = [
                            p.email || p.login_email,
                            orgLabel,
                            p.sector_code || p.sector_name,
                            p.job_title,
                          ].filter(Boolean);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              className={'v4-st-person-option' + (selected ? ' is-selected' : '')}
                              onClick={() => selectExistingPerson(p)}
                            >
                              <div className="v4-st-person-head">
                                <span className="v4-event-name">{p.full_name}</span>
                                {eventsCount > 0 && (
                                  <span className="v4-st-event-chip">
                                    {eventsCount} {eventsCount === 1 ? 'evento' : 'eventos'}
                                  </span>
                                )}
                              </div>
                              <span className="v4-event-meta">
                                {detailParts.join(' · ') || 'Cadastro PRGD'}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                    {autofillNotice && (
                      <div className="v4-st-autofill-note" role="status">
                        <span className="material-symbols-outlined" aria-hidden="true">
                          auto_fix_high
                        </span>
                        <span>{autofillNotice}</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="v4-sec-field v4-sec-col-6">
                  <label htmlFor="v4-st-email">E-mail institucional / contato</label>
                  <input
                    id="v4-st-email"
                    type="email"
                    maxLength={200}
                    className="v4-sec-input"
                    placeholder="nome@orgao.pe.gov.br"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={busy}
                  />
                </div>

                <div className="v4-sec-field v4-sec-col-6">
                  <label htmlFor="v4-st-phone">Telefone</label>
                  <PhoneInput
                    id="v4-st-phone"
                    className="v4-sec-input"
                    value={phone}
                    onValueChange={setPhone}
                    disabled={busy}
                  />
                </div>
              </div>
            </div>

            {/* Card 2: Vínculo institucional (Órgão e Setor) */}
            <div className="v4-sec-card">
              <div className="v4-sec-card-head">
                <h2>Vínculo institucional</h2>
              </div>

              <div className="v4-sec-grid-12">
                <div className="v4-sec-field v4-sec-col-12">
                  <div className="v4-st-field-label-row">
                    <label htmlFor="v4-st-org-select">Órgão vinculado *</label>
                    <button
                      type="button"
                      className="v4-st-inline-create-btn"
                      onClick={() => {
                        setQuickOrgError('');
                        setOrgModalOpen(true);
                      }}
                      disabled={busy}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        add
                      </span>
                      <span>Cadastrar novo órgão</span>
                    </button>
                  </div>
                  <div className="v4-sec-select-wrap">
                    <select
                      id="v4-st-org-select"
                      required
                      className="v4-sec-select"
                      value={organizationId}
                      onChange={(e) => handleOrganizationChange(e.target.value)}
                      disabled={busy}
                    >
                      <option value="">Selecione o órgão na base cadastrada…</option>
                      {orgs.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.code ? `${o.code} — ${o.name}` : o.name}
                        </option>
                      ))}
                    </select>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      expand_more
                    </span>
                  </div>
                </div>

                <div className="v4-sec-field v4-sec-col-12">
                  <div className="v4-st-field-label-row">
                    <label htmlFor="v4-st-sector-select">Setor vinculado (opcional)</label>
                    <button
                      type="button"
                      className="v4-st-inline-create-btn"
                      onClick={() => {
                        setQuickSecError('');
                        setSectorModalOpen(true);
                      }}
                      disabled={busy}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        add
                      </span>
                      <span>Cadastrar novo setor</span>
                    </button>
                  </div>
                  <div className="v4-sec-select-wrap">
                    <select
                      id="v4-st-sector-select"
                      className="v4-sec-select"
                      value={sectorChoice}
                      onChange={(e) => setSectorChoice(e.target.value)}
                      disabled={busy}
                    >
                      <option value="">Sem vínculo setorial específico (nível do órgão)</option>
                      {(linkedToOrg.length > 0 || fallbackPersonSector) && (
                        <optgroup label="Setores já vinculados a este órgão">
                          {linkedToOrg.map((s) => (
                            <option key={s.sectorId} value={`sector:${s.sectorId}`}>
                              {s.code} — {s.name}
                            </option>
                          ))}
                          {fallbackPersonSector && (
                            <option
                              key={fallbackPersonSector.sectorId}
                              value={`sector:${fallbackPersonSector.sectorId}`}
                            >
                              {fallbackPersonSector.label}
                            </option>
                          )}
                        </optgroup>
                      )}
                      {catalogOthers.length > 0 && (
                        <optgroup
                          label={
                            organizationId
                              ? 'Outros setores do catálogo único (será vinculado ao órgão)'
                              : 'Setores do catálogo único'
                          }
                        >
                          {catalogOthers.map((s) => (
                            <option key={s.catalogId} value={`catalog:${s.catalogId}`}>
                              {s.code} — {s.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      expand_more
                    </span>
                  </div>
                  <span className="v4-event-meta">
                    {sectorChoice.startsWith('catalog:') && organizationId
                      ? 'Este setor do catálogo único será automaticamente vinculado ao órgão ao salvar.'
                      : 'Caso o stakeholder atue em um setor específico, selecione-o acima ou cadastre um novo.'}
                  </span>
                </div>
              </div>
            </div>

            {/* Card 3: Nível do cargo e monitoramento DOE */}
            <div className="v4-sec-card">
              <div className="v4-sec-card-head">
                <h2>Nível do cargo e monitoramento DOE</h2>
              </div>

              <div className="v4-sec-grid-12">
                <div className="v4-sec-field v4-sec-col-12">
                  <label id="v4-st-role-level-label">Nível / Cargo</label>
                  <div
                    className="v4-st-role-grid"
                    role="group"
                    aria-labelledby="v4-st-role-level-label"
                  >
                    {STAKEHOLDER_ROLE_LEVELS.map((lvl) => {
                      const active = roleLevel === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          aria-pressed={active}
                          className={'v4-st-role-btn' + (active ? ' is-active' : '')}
                          disabled={busy}
                          onClick={() => setRoleLevel(active ? '' : lvl)}
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">
                            {ROLE_ICONS[lvl]}
                          </span>
                          <span>{lvl}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="v4-sec-field v4-sec-col-12">
                  <label htmlFor="v4-st-job-title">Cargo / Função complementar (opcional)</label>
                  <input
                    id="v4-st-job-title"
                    type="text"
                    maxLength={120}
                    className="v4-sec-input"
                    placeholder="Ex.: Diretor de Governança Digital, Ponto Focal LGPD"
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    disabled={busy}
                  />
                </div>

                <div className="v4-sec-field v4-sec-col-12">
                  <label className="v4-st-doe-toggle-card" htmlFor="v4-st-create-doe">
                    <input
                      id="v4-st-create-doe"
                      type="checkbox"
                      checked={doeMonitored}
                      onChange={(e) => setDoeMonitored(e.target.checked)}
                      disabled={busy}
                    />
                    <div className="v4-st-doe-toggle-copy">
                      <strong>Monitorar nomeações e exonerações no Diário Oficial (DOE-PE)</strong>
                      <span>
                        Acompanha automaticamente publicações diárias relacionadas a este nome.
                      </span>
                    </div>
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* Right (4 cols): Sticky Live Preview & Actions */}
          <aside className="v4-sec-aside" aria-label="Prévia do stakeholder">
            <div className="v4-sec-detail-card">
              <div className="v4-sec-navy-head">
                <div className="v4-sec-navy-left">
                  <span className="v4-sec-navy-code">{selectedOrg?.code || 'ORG'}</span>
                  <span style={{ fontSize: '13px', fontWeight: 600 }}>Prévia do stakeholder</span>
                </div>
                <span className={doeMonitored ? 'v4-sec-badge-active' : 'v4-sec-badge-inactive'}>
                  {doeMonitored ? 'Monitorado DOE' : 'Sem DOE'}
                </span>
              </div>

              <div className="v4-sec-detail-body" style={{ gap: '12px' }}>
                <div>
                  <h3
                    style={{
                      margin: 0,
                      fontFamily: 'var(--v4-font-display)',
                      fontSize: '18px',
                      fontWeight: 600,
                      color: 'var(--v4-on-surface)',
                    }}
                  >
                    {previewName}
                  </h3>
                  {(roleLevel || jobTitle.trim()) && (
                    <span
                      style={{
                        display: 'inline-block',
                        marginTop: '4px',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        color: 'var(--v4-primary)',
                      }}
                    >
                      {[roleLevel, jobTitle.trim()]
                        .filter((v, i, arr) => v && arr.indexOf(v) === i)
                        .join(' · ')}
                    </span>
                  )}
                </div>

                <div className="v4-ficha-kv">
                  <div className="v4-ficha-kv-row">
                    <span className="v4-ficha-kv-label">Órgão</span>
                    <span className="v4-ficha-kv-value">
                      {selectedOrg ? `${selectedOrg.code} — ${selectedOrg.name}` : 'Não selecionado'}
                    </span>
                  </div>
                  <div className="v4-ficha-kv-row">
                    <span className="v4-ficha-kv-label">Setor</span>
                    <span className="v4-ficha-kv-value">
                      {selectedSectorLabel || 'Nível do órgão'}
                    </span>
                  </div>
                  <div className="v4-ficha-kv-row">
                    <span className="v4-ficha-kv-label">Nível / Cargo</span>
                    <span className="v4-ficha-kv-value">{roleLevel || 'Não informado'}</span>
                  </div>
                  <div className="v4-ficha-kv-row">
                    <span className="v4-ficha-kv-label">E-mail</span>
                    <span className="v4-ficha-kv-value">{previewEmail || 'Não informado'}</span>
                  </div>
                  <div className="v4-ficha-kv-row">
                    <span className="v4-ficha-kv-label">Telefone</span>
                    <span className="v4-ficha-kv-value is-mono">
                      {phone.trim() ? formatPhone(phone) : 'Não informado'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="v4-sec-card" style={{ padding: '16px', gap: '10px' }}>
              <button type="submit" className="v4-sec-btn-primary" disabled={busy}>
                <span className="material-symbols-outlined" aria-hidden="true">
                  check_circle
                </span>
                <span>{busy ? 'Salvando…' : 'Cadastrar stakeholder'}</span>
              </button>
              <button
                type="button"
                className="v4-sec-btn-neutral"
                disabled={busy}
                onClick={handleBack}
              >
                Cancelar e voltar
              </button>
            </div>
          </aside>
        </form>
      )}

      {/* Quick-Create Organization Dialog */}
      {orgModalOpen && (
        <V4Dialog
          title="Cadastrar novo órgão"
          subtitle="Adicione o órgão à base oficial e selecione-o automaticamente neste cadastro."
          icon="account_balance"
          size="sm"
          busy={quickOrgBusy}
          dismissOnBackdrop
          onClose={() => setOrgModalOpen(false)}
        >
          <ErrorNotice message={quickOrgError} />
          <form
            onSubmit={(e) => void handleQuickCreateOrg(e)}
            style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            <div className="v4-form-field">
              <label htmlFor="v4-quick-org-code">Sigla *</label>
              <input
                id="v4-quick-org-code"
                type="text"
                required
                minLength={2}
                maxLength={30}
                autoFocus
                className="v4-field-input"
                placeholder="Ex.: SEAD"
                value={quickOrgCode}
                onChange={(e) => setQuickOrgCode(e.target.value.toUpperCase())}
                disabled={quickOrgBusy}
              />
            </div>
            <div className="v4-form-field">
              <label htmlFor="v4-quick-org-name">Nome oficial do órgão *</label>
              <input
                id="v4-quick-org-name"
                type="text"
                required
                minLength={3}
                maxLength={160}
                className="v4-field-input"
                placeholder="Ex.: Secretaria de Administração"
                value={quickOrgName}
                onChange={(e) => setQuickOrgName(e.target.value)}
                disabled={quickOrgBusy}
              />
            </div>
            <div className="v4-form-field">
              <label htmlFor="v4-quick-org-nature">Natureza jurídica (opcional)</label>
              <select
                id="v4-quick-org-nature"
                className="v4-field-input"
                value={quickOrgNature}
                onChange={(e) => setQuickOrgNature(e.target.value)}
                disabled={quickOrgBusy}
              >
                <option value="">Selecione…</option>
                {legalNatures.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div className="v4-dialog-actions">
              <button
                type="button"
                className="v4-btn-secondary"
                disabled={quickOrgBusy}
                onClick={() => setOrgModalOpen(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="v4-btn-primary" disabled={quickOrgBusy}>
                {quickOrgBusy ? 'Salvando…' : 'Salvar e selecionar'}
              </button>
            </div>
          </form>
        </V4Dialog>
      )}

      {/* Quick-Create Sector Dialog */}
      {sectorModalOpen && (
        <V4Dialog
          title="Cadastrar novo setor"
          subtitle={
            selectedOrg
              ? `Será criado no catálogo único e vinculado a ${selectedOrg.code || selectedOrg.name}.`
              : 'Adicione um setor ao catálogo único do PRGD.'
          }
          icon="hub"
          size="sm"
          busy={quickSecBusy}
          dismissOnBackdrop
          onClose={() => setSectorModalOpen(false)}
        >
          <ErrorNotice message={quickSecError} />
          <form
            onSubmit={(e) => void handleQuickCreateSector(e)}
            style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            <div className="v4-modal-grid-2">
              <div className="v4-form-field">
                <label htmlFor="v4-quick-sec-code">Sigla única *</label>
                <input
                  id="v4-quick-sec-code"
                  type="text"
                  required
                  minLength={2}
                  maxLength={16}
                  autoFocus
                  className="v4-field-input"
                  placeholder="Ex.: LGPD"
                  value={quickSecCode}
                  onChange={(e) => setQuickSecCode(e.target.value.toUpperCase())}
                  disabled={quickSecBusy}
                />
              </div>
              <div className="v4-form-field">
                <label htmlFor="v4-quick-sec-area">Eixo de atuação</label>
                <select
                  id="v4-quick-sec-area"
                  className="v4-field-input"
                  value={quickSecArea}
                  onChange={(e) => setQuickSecArea(e.target.value)}
                  disabled={quickSecBusy}
                >
                  {SECTOR_AREAS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="v4-form-field">
              <label htmlFor="v4-quick-sec-name">Nome completo do setor *</label>
              <input
                id="v4-quick-sec-name"
                type="text"
                required
                minLength={3}
                maxLength={120}
                className="v4-field-input"
                placeholder="Ex.: Diretoria de Governança Digital"
                value={quickSecName}
                onChange={(e) => setQuickSecName(e.target.value)}
                disabled={quickSecBusy}
              />
            </div>
            <div className="v4-form-field">
              <label htmlFor="v4-quick-sec-desc">Descrição resumida *</label>
              <textarea
                id="v4-quick-sec-desc"
                required
                minLength={5}
                maxLength={600}
                rows={3}
                className="v4-field-input"
                placeholder="Competência e papel do setor nos órgãos…"
                value={quickSecDesc}
                onChange={(e) => setQuickSecDesc(e.target.value)}
                disabled={quickSecBusy}
              />
            </div>
            <div className="v4-dialog-actions">
              <button
                type="button"
                className="v4-btn-secondary"
                disabled={quickSecBusy}
                onClick={() => setSectorModalOpen(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="v4-btn-primary" disabled={quickSecBusy}>
                {quickSecBusy ? 'Salvando…' : 'Salvar e selecionar'}
              </button>
            </div>
          </form>
        </V4Dialog>
      )}

      {/* Discard Changes Dialog */}
      {discardOpen && (
        <V4Dialog
          title="Descartar cadastro?"
          subtitle="As informações preenchidas para este stakeholder ainda não foram salvas."
          icon="warning"
          size="sm"
          dismissOnBackdrop
          onClose={() => setDiscardOpen(false)}
        >
          <div className="v4-dialog-actions">
            <button
              type="button"
              className="v4-btn-secondary"
              onClick={() => setDiscardOpen(false)}
            >
              Continuar editando
            </button>
            <button
              type="button"
              className="v4-btn-danger"
              onClick={() => {
                setDiscardOpen(false);
                onCancel();
              }}
            >
              Descartar e voltar
            </button>
          </div>
        </V4Dialog>
      )}

      {toast && (
        <div className="v4-sec-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
