import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { ErrorNotice } from '../components/Interface';
import { formatPhone } from '../components/LocalizedInputs';
import type { Organization, Page, Sector } from '../types';
import './access-permissions-v4.css';

export type AccessRoleProfile = {
  id: string;
  slug: string;
  name: string;
  scopeLabel: string;
  description: string;
  baseRole: 'admin' | 'grgd' | 'manager' | 'operator' | 'none';
  isSystem: boolean;
  matrix: {
    eventos: [boolean, boolean, boolean, boolean];
    checkin: [boolean, boolean, boolean, boolean];
    orgaos: [boolean, boolean, boolean, boolean];
    doe: [boolean, boolean, boolean, boolean];
    acessos: [boolean, boolean, boolean, boolean];
  };
  usersCount: number;
};

type GrantResponse = {
  personId: string;
  fullName: string;
  email: string;
  authMode: 'ldap' | 'padrao';
  organizationCode: string;
  profileName: string;
  membershipRole: string | null;
  emailSent: boolean;
  provisionalCode?: string;
};

function modulesFromProfile(p: AccessRoleProfile) {
  return {
    eventos: p.slug === 'credenciamento' ? false : (p.matrix.eventos?.some(Boolean) ?? false),
    checkin: p.matrix.checkin?.some(Boolean) ?? false,
    orgaos: p.matrix.orgaos?.some(Boolean) ?? false,
    doe: p.matrix.doe?.some(Boolean) ?? false,
    acessos: p.matrix.acessos?.some(Boolean) ?? false,
    stakeholder: p.slug === 'admin' || p.slug === 'pontofocal',
  };
}

function availableProfiles(profiles: AccessRoleProfile[], authMode: 'ldap' | 'padrao') {
  return profiles.filter((profile) =>
    authMode === 'ldap'
      ? !['ldap', 'padrao', 'usuario-padrao'].includes(profile.slug)
      : !['ldap', 'padrao'].includes(profile.slug),
  );
}

export default function AccountGrantV4({
  onBack,
  onOpenProfilesMatrix,
}: {
  onBack: () => void;
  onOpenProfilesMatrix: () => void;
}) {
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [profiles, setProfiles] = useState<AccessRoleProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [grantedResult, setGrantedResult] = useState<GrantResponse | null>(null);

  const [authMode, setAuthMode] = useState<'ldap' | 'padrao'>('ldap');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [sectorId, setSectorId] = useState('');
  const [phone, setPhone] = useState('');
  const [sendEmail, setSendEmail] = useState(true);

  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [scope, setScope] = useState<'global' | 'organization' | 'sector'>('global');
  const [modules, setModules] = useState({
    eventos: true,
    checkin: true,
    orgaos: false,
    doe: false,
    acessos: false,
    stakeholder: false,
  });

  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3600);
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      api<Page<Organization>>('/api/orgaos?limit=100'),
      api<{ canManage: boolean; profiles: AccessRoleProfile[] }>('/api/perfis-acesso'),
    ])
      .then(([orgPage, profRes]) => {
        if (!active) return;
        const activeOrgs = orgPage.items;
        setOrgs(activeOrgs);
        if (activeOrgs.length > 0) {
          const ati = activeOrgs.find((o) => o.code.toUpperCase() === 'ATI') ?? activeOrgs[0];
          setOrganizationId(ati.id);
        }
        setProfiles(profRes.profiles);
        const defaultProf =
          availableProfiles(profRes.profiles, authMode).find((p) => p.slug === 'gestor') ??
          availableProfiles(profRes.profiles, authMode)[0];
        if (defaultProf) {
          setSelectedProfileId(defaultProf.id);
          setScope(
            defaultProf.scopeLabel.toLowerCase().includes('global') ? 'global' :
            defaultProf.scopeLabel.toLowerCase().includes('setor') ? 'sector' : 'organization',
          );
          setModules(modulesFromProfile(defaultProf));
        }
      })
      .catch((err) => {
        if (active) setError((err as Error).message || 'Não foi possível carregar dados de acesso.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    api<Page<Sector>>(`/api/setores?organizationId=${encodeURIComponent(organizationId)}&limit=100`)
      .then((result) => {
        if (!active) return;
        setSectors(result.items);
        setSectorId((old) => result.items.some((sector) => sector.id === old) ? old : (result.items[0]?.id ?? ''));
      })
      .catch(() => { if (active) { setSectors([]); setSectorId(''); } });
    return () => { active = false; };
  }, [organizationId]);

  const selectedOrg = useMemo(
    () => orgs.find((o) => o.id === organizationId) ?? null,
    [orgs, organizationId],
  );
  const selectedProfile = useMemo(
    () => profiles.find((p) => p.id === selectedProfileId) ?? null,
    [profiles, selectedProfileId],
  );

  function handleSelectProfile(p: AccessRoleProfile) {
    setSelectedProfileId(p.id);
    setScope(p.scopeLabel.toLowerCase().includes('global') ? 'global' :
      p.scopeLabel.toLowerCase().includes('setor') ? 'sector' : 'organization');
    setModules(modulesFromProfile(p));
  }

  function handleAuthMode(mode: 'ldap' | 'padrao') {
    setAuthMode(mode);
    const compatible = availableProfiles(profiles, mode);
    const next = compatible.find((p) => p.slug === (mode === 'ldap' ? 'gestor' : 'usuario-padrao'))
      ?? compatible[0];
    if (next) handleSelectProfile(next);
  }

  const enabledModuleLabels = useMemo(() => {
    const list: string[] = [];
    if (modules.eventos) list.push('Eventos e Agenda');
    if (modules.checkin) list.push('Validador QR');
    if (modules.orgaos) list.push('Órgãos e Setores');
    if (modules.doe) list.push('Monitoramento DOE');
    if (modules.acessos) list.push('Acessos e Auditoria');
    if (modules.stakeholder) list.push('Stakeholder monitorado');
    return list;
  }, [modules]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedProfileId || !organizationId || (scope === 'sector' && !sectorId) || saving) return;
    setSaving(true);
    setError('');
    setGrantedResult(null);
    try {
      const res = await api<GrantResponse>('/api/contas/conceder', {
        authMode,
        fullName: fullName.trim(),
        email: email.trim(),
        organizationId,
        ...(scope === 'sector' ? { sectorId } : {}),
        phone: phone.trim(),
        profileId: selectedProfileId,
        scope,
        modules,
        sendEmail,
      });
      setGrantedResult(res);
      showToast(`Acesso concedido para ${res.fullName} (${res.profileName})!`);
      if (!res.provisionalCode) {
        window.setTimeout(() => onBack(), 1200);
      }
    } catch (err) {
      setError((err as Error).message || 'Não foi possível conceder o acesso.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="v4-ap-page">
      {/* Contextual Back Bar & Header */}
      <section className="v4-ap-header-wrap">
        <a
          href="#acessos"
          className="v4-ap-backlink"
          onClick={(e) => {
            e.preventDefault();
            onBack();
          }}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar para Acessos e segurança</span>
        </a>

        <div className="v4-ap-header-row">
          <div className="v4-ap-header-copy">
            <div className="v4-ap-eyebrow-row">
              <span className="v4-ap-eyebrow-pill">Concessão de acesso</span>
              <span className="v4-ap-eyebrow-meta">LDAP · ATI ou Conta Padrão</span>
            </div>
            <h1 className="v4-ap-title">Nova conta e concessão de permissões</h1>
            <p className="v4-ap-sub">
              Defina a origem da autenticação, o tipo de perfil de usuário, o escopo de órgão e as
              permissões granulares por módulo.
            </p>
          </div>
          <span className="v4-ap-status-badge">Novo usuário</span>
        </div>
      </section>

      <ErrorNotice message={error} />

      {grantedResult && (
        <div className="v4-ap-success-box" role="status">
          <strong>
            Conta criada para {grantedResult.fullName} ({grantedResult.profileName} ·{' '}
            {grantedResult.organizationCode})
          </strong>
          {grantedResult.provisionalCode ? (
            <>
              <span>
                {sendEmail
                  ? 'Não foi possível enviar o convite por e-mail. Compartilhe o código provisório abaixo para o primeiro acesso:'
                  : 'Envio por e-mail desmarcado. Compartilhe o código provisório abaixo para o primeiro acesso:'}
                {' '}Uso único, válido por 24h.
              </span>
              <div className="v4-ap-success-code">
                <span>{grantedResult.provisionalCode}</span>
                <button
                  type="button"
                  className="v4-ap-btn-outline"
                  style={{ height: '32px', padding: '0 12px', fontSize: '12px' }}
                  onClick={() => {
                    void navigator.clipboard?.writeText(grantedResult.provisionalCode ?? '');
                    showToast('Código provisório copiado!');
                  }}
                >
                  Copiar código
                </button>
              </div>
              <div style={{ paddingTop: '4px' }}>
                <button type="button" className="v4-ap-btn-primary" onClick={onBack}>
                  Voltar para Acessos e segurança
                </button>
              </div>
            </>
          ) : (
            <span>
              {grantedResult.authMode === 'ldap'
                ? 'Identidade LDAP vinculada e permissões registradas na auditoria.'
                : 'Instruções de primeiro acesso enviadas ao e-mail institucional.'}
            </span>
          )}
        </div>
      )}

      {loading ? (
        <div className="v4-ap-card" role="status">
          <p className="v4-ap-sub">Carregando órgãos e perfis de permissão…</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="v4-ap-grid-8-4">
          {/* Left (8 cols) */}
          <div className="v4-ap-stack">
            {/* Step 1: Origem e Dados do Usuário */}
            <div className="v4-ap-card">
              <div className="v4-ap-card-head">
                <h2>1. Origem de autenticação e identificação</h2>
              </div>

              <div className="v4-ap-two-col">
                <label className={`v4-ap-radio-card${authMode === 'ldap' ? ' is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="auth-mode"
                    value="ldap"
                    checked={authMode === 'ldap'}
                    onChange={() => handleAuthMode('ldap')}
                  />
                  <div className="v4-ap-radio-copy">
                    <span className="v4-ap-radio-title">Delegar para usuário LDAP · ATI</span>
                    <span className="v4-ap-radio-desc">
                      Não exige cadastro prévio: você pode delegar permissões mesmo antes do 1º
                      login LDAP. Ao acessar pela 1ª vez, ele completa os dados faltantes e já entra
                      com as permissões.
                    </span>
                  </div>
                </label>

                <label className={`v4-ap-radio-card${authMode === 'padrao' ? ' is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="auth-mode"
                    value="padrao"
                    checked={authMode === 'padrao'}
                    onChange={() => handleAuthMode('padrao')}
                  />
                  <div className="v4-ap-radio-copy">
                    <span className="v4-ap-radio-title">Criar Conta Padrão · Sem LDAP</span>
                    <span className="v4-ap-radio-desc">
                      Conta criada manualmente para quem não possui LDAP. Gera senha provisória
                      local e não autentica via LDAP.
                    </span>
                  </div>
                </label>
              </div>

              <div className="v4-ap-fields-grid">
                <div className="v4-ap-field v4-ap-col-6">
                  <label htmlFor="u-nome">Nome completo</label>
                  <input
                    id="u-nome"
                    type="text"
                    required
                    minLength={3}
                    maxLength={150}
                    className="v4-ap-input"
                    placeholder="Ex.: Camila Ferreira"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </div>

                <div className="v4-ap-field v4-ap-col-6">
                  <label htmlFor="u-email">E-mail / Login institucional</label>
                  <input
                    id="u-email"
                    type="email"
                    required
                    maxLength={200}
                    className="v4-ap-input"
                    placeholder="camila.ferreira@ati.pe.gov.br"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <div className="v4-ap-field v4-ap-col-6">
                  <label htmlFor="u-orgao">Órgão de lotação</label>
                  <div className="v4-ap-select-wrap">
                    <select
                      id="u-orgao"
                      className="v4-ap-select"
                      value={organizationId}
                      onChange={(e) => setOrganizationId(e.target.value)}
                    >
                      {orgs.map((org) => (
                        <option key={org.id} value={org.id}>
                          {org.code ? `${org.code} — ${org.name}` : org.name}
                        </option>
                      ))}
                    </select>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      expand_more
                    </span>
                  </div>
                </div>

                <div className="v4-ap-field v4-ap-col-6">
                  <label htmlFor="u-tel">Telefone / WhatsApp</label>
                  <input
                    id="u-tel"
                    type="tel"
                    maxLength={15}
                    className="v4-ap-input is-mono"
                    placeholder="(81) 99999-0000"
                    value={phone}
                    onChange={(e) => setPhone(formatPhone(e.target.value))}
                  />
                </div>
                {scope === 'sector' && (
                  <div className="v4-ap-field v4-ap-col-6">
                    <label htmlFor="u-setor">Setor de lotação</label>
                    <select id="u-setor" className="v4-ap-select" value={sectorId}
                      onChange={(e) => setSectorId(e.target.value)} required>
                      {sectors.length === 0 && <option value="">Nenhum setor ativo neste órgão</option>}
                      {sectors.map((sector) => <option key={sector.id} value={sector.id}>{sector.name}</option>)}
                    </select>
                  </div>
                )}
              </div>

              {authMode === 'padrao' && (
                <div className="v4-ap-prov-box">
                  <div className="v4-ap-prov-copy">
                    <span className="v4-ap-prov-title">Senha provisória automática</span>
                    <label className="v4-ap-prov-check">
                      <input
                        id="u-send-email"
                        type="checkbox"
                        checked={sendEmail}
                        onChange={(e) => setSendEmail(e.target.checked)}
                      />
                      <span>Enviar instruções de primeiro acesso por e-mail</span>
                    </label>
                  </div>
                  <span className="v4-ap-prov-code" aria-label="Exemplo de código provisório">PRGD-0000-PE</span>
                </div>
              )}
            </div>

            {/* Step 2: Tipo de Perfil de Usuário */}
            <div className="v4-ap-card">
              <div className="v4-ap-card-head">
                <h2>2. Tipo de perfil de usuário</h2>
                <a
                  href="#acessos/perfis"
                  className="v4-ap-inline-link"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenProfilesMatrix();
                  }}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    tune
                  </span>
                  <span>Configurar perfis</span>
                </a>
              </div>

              <div className="v4-ap-two-col">
                {availableProfiles(profiles, authMode)
                  .map((p) => {
                  const isSel = p.id === selectedProfileId;
                  return (
                    <label
                      key={p.id}
                      className={`v4-ap-radio-card${isSel ? ' is-selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name="user-role"
                        value={p.id}
                        checked={isSel}
                        onChange={() => handleSelectProfile(p)}
                      />
                      <div className="v4-ap-radio-copy">
                        <span className="v4-ap-radio-title">{p.name}</span>
                        <span className="v4-ap-radio-desc">{p.description}</span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Step 3: Concessão granular por módulo */}
            <div className="v4-ap-card">
              <div className="v4-ap-card-head">
                <div>
                  <h2>3. Concessão granular por módulo</h2>
                  <p>Pré-preenchido pelo perfil escolhido; personalize exceções se necessário.</p>
                </div>
                <div className="v4-ap-select-wrap is-compact">
                  <select
                    id="u-escopo"
                    aria-label="Escopo da concessão"
                    className="v4-ap-select"
                    value={scope}
                    onChange={(e) => setScope(e.target.value as 'global' | 'organization' | 'sector')}
                  >
                    <option value="global">Escopo: Global (Todos os órgãos)</option>
                    <option value="organization">Escopo: Somente órgão de lotação</option>
                    <option value="sector">Escopo: Somente setor de lotação</option>
                  </select>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    expand_more
                  </span>
                </div>
              </div>

              <div className="v4-ap-two-col">
                <label className="v4-ap-mod-card">
                  <div className="v4-ap-mod-copy">
                    <span className="v4-ap-mod-title">Eventos, Locais e Inscrições</span>
                    <span className="v4-ap-mod-sub">Criar, editar e gerenciar inscritos</span>
                  </div>
                  <input
                    id="p-eventos"
                    type="checkbox"
                    checked={modules.eventos}
                    onChange={(e) => setModules((m) => ({ ...m, eventos: e.target.checked }))}
                  />
                </label>

                <label className="v4-ap-mod-card">
                  <div className="v4-ap-mod-copy">
                    <span className="v4-ap-mod-title">Validador QR e Etiquetas</span>
                    <span className="v4-ap-mod-sub">Realizar check-in e imprimir crachás</span>
                  </div>
                  <input
                    id="p-checkin"
                    type="checkbox"
                    checked={modules.checkin}
                    onChange={(e) => setModules((m) => ({ ...m, checkin: e.target.checked }))}
                  />
                </label>

                <label className="v4-ap-mod-card">
                  <div className="v4-ap-mod-copy">
                    <span className="v4-ap-mod-title">Órgãos, Setores e Stakeholders</span>
                    <span className="v4-ap-mod-sub">Cadastrar e vincular responsáveis</span>
                  </div>
                  <input
                    id="p-orgaos"
                    type="checkbox"
                    checked={modules.orgaos}
                    onChange={(e) => setModules((m) => ({ ...m, orgaos: e.target.checked }))}
                  />
                </label>

                <label className="v4-ap-mod-card">
                  <div className="v4-ap-mod-copy">
                    <span className="v4-ap-mod-title">Monitoramento DOE</span>
                    <span className="v4-ap-mod-sub">Acompanhar nomeações e alertas</span>
                  </div>
                  <input
                    id="p-doe"
                    type="checkbox"
                    checked={modules.doe}
                    onChange={(e) => setModules((m) => ({ ...m, doe: e.target.checked }))}
                  />
                </label>

                <label className="v4-ap-mod-card">
                  <div className="v4-ap-mod-copy">
                    <span className="v4-ap-mod-title">Acessos, Perfis e Auditoria</span>
                    <span className="v4-ap-mod-sub">Conceder acessos e ver logs</span>
                  </div>
                  <input
                    id="p-acessos"
                    type="checkbox"
                    checked={modules.acessos}
                    onChange={(e) => setModules((m) => ({ ...m, acessos: e.target.checked }))}
                  />
                </label>

                <label className="v4-ap-mod-card is-tonal">
                  <div className="v4-ap-mod-copy">
                    <span className="v4-ap-mod-title">Monitorar como Stakeholder</span>
                    <span className="v4-ap-mod-sub">Destacar usuário no radar de TIC</span>
                  </div>
                  <input
                    id="p-stakeholder"
                    type="checkbox"
                    checked={modules.stakeholder}
                    onChange={(e) =>
                      setModules((m) => ({ ...m, stakeholder: e.target.checked }))
                    }
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Right (4 cols): Sticky Summary & Submit */}
          <aside className="v4-ap-aside" aria-label="Resumo da concessão">
            <div className="v4-ap-summary-card">
              <div className="v4-ap-navy-head">
                <span className="v4-ap-navy-head-title">Resumo da concessão</span>
                <span className="v4-ap-navy-pill">
                  {authMode === 'ldap'
                    ? `LDAP · ${selectedOrg?.code || 'ATI'}`
                    : 'Padrão · Perfil'}
                </span>
              </div>

              <div className="v4-ap-summary-body">
                <div>
                  <h3 className="v4-ap-summary-name">{fullName.trim() || 'Nova conta'}</h3>
                  <span className="v4-ap-summary-email">
                    {email.trim() || 'email@orgao.pe.gov.br'}
                  </span>
                </div>

                <div className="v4-ap-chip-row">
                  <span className="v4-ap-chip-role">
                    {selectedProfile?.name || 'Selecione um perfil'}
                  </span>
                  <span className="v4-ap-chip-org">{selectedOrg?.code || '—'}</span>
                </div>

                <span className="v4-ap-summary-email">
                  Escopo:{' '}
                  {scope === 'global' ? 'Global (Todos os órgãos)' : scope === 'sector' ? 'Somente setor de lotação' : 'Somente órgão de lotação'}
                </span>

                <div className="v4-ap-summary-section">
                  <span className="v4-ap-summary-section-label">Módulos liberados</span>
                  <div className="v4-ap-chip-row">
                    {enabledModuleLabels.length > 0 ? (
                      enabledModuleLabels.map((lbl) => (
                        <span key={lbl} className="v4-ap-chip-mod">
                          {lbl}
                        </span>
                      ))
                    ) : (
                      <span className="v4-ap-summary-email">Apenas acesso público</span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="v4-ap-actions-card">
              <button
                type="submit"
                className="v4-ap-btn-primary"
                disabled={saving || !selectedProfileId || !organizationId || (scope === 'sector' && !sectorId)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  verified_user
                </span>
                <span>{saving ? 'Concedendo acesso…' : 'Conceder acesso'}</span>
              </button>

              <a
                href="#acessos"
                className="v4-ap-btn-outline"
                onClick={(e) => {
                  e.preventDefault();
                  onBack();
                }}
              >
                Cancelar e voltar
              </a>
            </div>
          </aside>
        </form>
      )}

      {toast && (
        <div className="v4-ap-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
