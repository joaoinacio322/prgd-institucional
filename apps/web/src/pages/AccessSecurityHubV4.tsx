import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { Empty, ErrorNotice, Success, formatDate, inputValue } from '../components/Interface';
import { PhoneInput } from '../components/LocalizedInputs';
import V4Dialog from '../components/V4Dialog';
import { usePagedSearch } from '../components/usePagedSearch';
import PaginationBar, { usePagination } from '../components/PaginationBar';
import type { AccessAccount, AccessSession, Audit, Context, Session } from '../types';
import './access-security-v4.css';

type SectionKey = 'contas' | 'auditoria' | 'cadastro' | 'sessoes';
type OriginFilter = 'all' | 'ldap' | 'padrao' | 'inactive';

type PermTuple = [boolean, boolean, boolean, boolean];
type MatrixPayload = {
  eventos: PermTuple;
  checkin: PermTuple;
  orgaos: PermTuple;
  doe: PermTuple;
  acessos: PermTuple;
};

type RoleProfileItem = {
  id: string;
  slug: string;
  name: string;
  scopeLabel: string;
  description: string;
  baseRole: string;
  matrix: MatrixPayload;
  active: boolean;
};

type ModuleFlags = {
  eventos: boolean;
  checkin: boolean;
  orgaos: boolean;
  doe: boolean;
  acessos: boolean;
  stakeholder: boolean;
};

type MyProfile = {
  full_name: string;
  email: string;
  phone: string;
  registration_number: string;
  job_title: string;
  organization_id: string | null;
  sector_id: string | null;
  organizations?: { id: string; name: string; code: string }[];
};

const actionLabels: Record<string, string> = {
  'venue.created': 'Local cadastrado',
  'venue.updated': 'Local atualizado',
  'attendance.configured': 'Presença configurada',
  'attendance.confirmed': 'Presença confirmada',
  'attendance.manual_confirmed': 'Check-in manual confirmado',
  'attendance.manual_undone': 'Check-in manual desfeito',
  'attendance.finalized': 'Presença encerrada',
  'attendance.pdf_exported': 'PDF institucional exportado',
  'account.profile_changed': 'Perfil de acesso atualizado',
  'account.updated': 'Conta de acesso atualizada',
  'account.created': 'Conta de acesso criada',
  'account.granted': 'Conta e permissões concedidas',
  'account.blocked': 'Conta bloqueada',
  'account.reactivated': 'Conta reativada',
  'account.sessions_ended': 'Sessões encerradas',
  'access_profile.created': 'Perfil de permissão criado',
  'access_profile.updated': 'Matriz de permissões atualizada',
  'session.ended': 'Sessão encerrada',
  'sessions.others_ended': 'Outras sessões encerradas',
  'profile.updated': 'Cadastro pessoal atualizado',
  'organization.created': 'Órgão cadastrado',
  'organization.updated': 'Órgão atualizado',
  'sector.created': 'Setor cadastrado',
  'sector.updated': 'Setor atualizado',
  'sector_catalog.created': 'Setor criado no catálogo único',
  'sector_catalog.updated': 'Setor atualizado no catálogo',
  'sector_catalog.linked': 'Órgão vinculado ao setor',
  'sector_catalog.linked_all': 'Setor vinculado a todos os órgãos',
  'sector_catalog.unlinked': 'Órgão desvinculado do setor',
  'event.created': 'Evento criado',
  'event.updated': 'Evento atualizado',
  'event.published': 'Evento publicado',
  'event.program_updated': 'Programação do evento atualizada',
  'event.showcase.published': 'Página do evento publicada',
  'registration.confirmed': 'Inscrição confirmada',
  'registration.cancelled': 'Inscrição cancelada',
  'stakeholder.created': 'Stakeholder cadastrado',
};

const MODULE_ROWS: { key: keyof MatrixPayload; label: string }[] = [
  { key: 'eventos', label: 'Eventos, Locais e Inscrições' },
  { key: 'checkin', label: 'Credenciamento e Validador QR' },
  { key: 'orgaos', label: 'Órgãos, Setores e Stakeholders' },
  { key: 'doe', label: 'Monitoramento DOE e Validação' },
  { key: 'acessos', label: 'Contas, Permissões e Auditoria' },
];

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'PR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function primaryEmail(a: AccessAccount) {
  return a.institutional_email || a.password_email || a.google_email || 'E-mail não informado';
}

function isLdapOrigin(a: AccessAccount) {
  const methods = a.login_methods || [];
  return methods.includes('institutional') || methods.includes('google') || methods.includes('development');
}

function formatShortDateTime(iso?: string | null) {
  if (!iso) return 'Sem acesso recente';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Sem acesso recente';
  const now = new Date();
  const hhmm = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (sameDay) return `Hoje, ${hhmm}`;
  const ddmm = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  return `${ddmm} · ${hhmm}`;
}

function formatAuditStamp(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return formatDate(iso);
  const ddmm = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  const hhmm = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${ddmm} · ${hhmm}`;
}

function auditCategory(action: string) {
  if (action.startsWith('event.showcase')) return 'Publicação';
  if (action.startsWith('event.') || action.startsWith('venue.') || action.startsWith('attendance.'))
    return 'Evento';
  if (
    action.startsWith('account.') ||
    action.startsWith('membership.') ||
    action.startsWith('access_')
  )
    return 'Permissão';
  if (action.startsWith('session')) return 'Sessão';
  if (
    action.startsWith('organization.') ||
    action.startsWith('sector') ||
    action.startsWith('stakeholder.')
  )
    return 'Cadastro';
  return 'Auditoria';
}

function matrixCellBadge(
  modKey: keyof MatrixPayload,
  tuple: PermTuple,
  profile: RoleProfileItem,
): { text: string; tone: 'total' | 'active' | 'muted' } {
  const [view, createEdit, approve, exportData] = tuple;
  if (view && createEdit && approve && exportData) {
    return { text: 'Total', tone: 'total' };
  }
  if (modKey === 'doe') {
    if (!view && !createEdit && !approve && !exportData) {
      if (profile.slug === 'pontofocal' || profile.slug === 'ponto-focal-tic' || profile.baseRole === 'manager') {
        return { text: 'Restrito (Delegável)', tone: 'muted' };
      }
      return { text: 'Restrito', tone: 'muted' };
    }
  }
  if (!view && !createEdit && !approve && !exportData) {
    return { text: 'Restrito', tone: 'muted' };
  }
  if (modKey === 'eventos') {
    if (createEdit || approve) return { text: 'Gerenciar', tone: 'active' };
    if (profile.slug === 'ldap' || profile.slug === 'acesso-inicial-ldap' || profile.baseRole === 'none') {
      return { text: 'Eventos públicos', tone: 'active' };
    }
    return { text: 'Leitura', tone: 'muted' };
  }
  if (modKey === 'checkin') {
    if (createEdit && exportData) return { text: 'Operar + Etiquetas', tone: 'active' };
    if (createEdit || approve) return { text: 'Operar', tone: 'active' };
    return { text: 'Leitura', tone: 'muted' };
  }
  if (modKey === 'orgaos') {
    if (createEdit) return { text: 'Atualizar órgão', tone: 'active' };
    return { text: 'Leitura', tone: 'muted' };
  }
  if (createEdit || approve) return { text: 'Gerenciar', tone: 'active' };
  return { text: 'Leitura', tone: 'muted' };
}

function flagsFromProfile(profile: RoleProfileItem | undefined, stakeholder = false): ModuleFlags {
  if (!profile) {
    return {
      eventos: true,
      checkin: false,
      orgaos: false,
      doe: false,
      acessos: false,
      stakeholder,
    };
  }
  return {
    eventos: profile.matrix.eventos.some(Boolean),
    checkin: profile.matrix.checkin.some(Boolean),
    orgaos: profile.matrix.orgaos.some(Boolean),
    doe: profile.matrix.doe.some(Boolean),
    acessos: profile.matrix.acessos.some(Boolean),
    stakeholder,
  };
}

function resolveProfileForAccount(a: AccessAccount, profiles: RoleProfileItem[]): RoleProfileItem | undefined {
  if (a.custom_profile_id) {
    const exact = profiles.find((p) => p.id === a.custom_profile_id);
    if (exact) return exact;
  }
  if (a.access_profiles.includes('admin')) {
    return profiles.find((p) => p.baseRole === 'admin') ?? profiles[0];
  }
  if (a.access_profiles.includes('grgd')) {
    return profiles.find((p) => p.baseRole === 'grgd') ?? profiles[0];
  }
  if (a.access_profiles.includes('nsi_manager') || a.access_profiles.includes('sector_manager')) {
    return profiles.find((p) => p.baseRole === 'manager') ?? profiles[0];
  }
  return profiles.find((p) => p.baseRole === 'none') ?? profiles[profiles.length - 1];
}

function accountPrimaryRoleBadge(a: AccessAccount): { label: string; muted?: boolean } {
  if (a.status === 'blocked') return { label: 'Inativa', muted: true };
  if (a.custom_profile_name) return { label: a.custom_profile_name };
  if (a.access_profiles.includes('admin')) return { label: 'Admin PRGD' };
  if (a.access_profiles.includes('grgd')) return { label: 'Equipe GRGD' };
  if (a.stakeholder_monitored) return { label: 'Monitorar stakeholder' };
  if (a.access_profiles.includes('nsi_manager')) return { label: 'Ponto Focal TIC' };
  return {
    label: isLdapOrigin(a) ? 'Somente Eventos' : 'Usuário Padrão (Sem LDAP)',
    muted: true,
  };
}

export default function AccessSecurityHubV4({
  ctx,
  authMode,
  initialSection = 'contas',
  canViewAccounts = true,
  onRefreshAccess,
  onNavigate,
}: {
  ctx: Context;
  personId: string;
  authMode: Session['authMode'];
  passwordLogin?: boolean;
  initialSection?: SectionKey;
  canViewAccounts?: boolean;
  onRefreshAccess: () => void | Promise<void>;
  onNavigate?: (view: string) => void;
}) {
  const [originFilter, setOriginFilter] = useState<OriginFilter>('all');
  const [q, setQ] = useState('');
  const [revision, setRevision] = useState(0);
  const [selectedId, setSelectedId] = useState('');
  const [profiles, setProfiles] = useState<RoleProfileItem[]>([]);
  const [myProfile, setMyProfile] = useState<MyProfile | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profilePhone, setProfilePhone] = useState('');
  const [sessions, setSessions] = useState<AccessSession[]>([]);
  const [sessionsBusy, setSessionsBusy] = useState(false);
  const [audits, setAudits] = useState<Audit[]>([]);
  const [auditDetail, setAuditDetail] = useState<Audit | null>(null);

  // Inspector state
  const [inspProfileId, setInspProfileId] = useState('');
  const [inspFlags, setInspFlags] = useState<ModuleFlags>({
    eventos: true,
    checkin: false,
    orgaos: false,
    doe: false,
    acessos: false,
    stakeholder: false,
  });
  const [inspDirty, setInspDirty] = useState(false);
  const [inspSaving, setInspSaving] = useState(false);

  // Account modals
  const [editModal, setEditModal] = useState<{
    personId: string;
    originLabel: string;
    initialName: string;
    initialEmail: string;
    initialProfileId: string;
    initialStakeholder: boolean;
    fullName: string;
    email: string;
    profileId: string;
    stakeholder: boolean;
  } | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    desc: string;
    onConfirm: () => void | Promise<void>;
  } | null>(null);
  const [action, setAction] = useState<{
    account: AccessAccount;
    operation: 'bloquear' | 'reativar';
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [reauth, setReauth] = useState(false);
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3400);
  }

  function scrollToSection(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  useEffect(() => {
    const map: Record<SectionKey, string> = {
      contas: 'sec-contas',
      auditoria: 'sec-historico',
      cadastro: 'sec-cadastro',
      sessoes: 'sec-sessoes',
    };
    if (initialSection !== 'contas') {
      requestAnimationFrame(() => scrollToSection(map[initialSection]));
    }
  }, [initialSection]);

  // Load real accounts only when user has delegated permission to view accounts
  const query = new URLSearchParams({ q });
  const accountsResult = usePagedSearch<AccessAccount>(
    canViewAccounts ? '/api/contas?' + query.toString() : '',
    revision,
    100,
  );

  // Load real role profiles, my profile, my sessions, and recent audit logs
  useEffect(() => {
    let active = true;
    if (canViewAccounts) {
      api<{ profiles?: RoleProfileItem[]; items?: RoleProfileItem[] }>('/api/perfis-acesso')
        .then((res) => active && setProfiles(res.profiles || res.items || []))
        .catch(() => {});
    }
    api<MyProfile>('/api/meu-cadastro')
      .then((p) => {
        if (!active) return;
        setMyProfile(p);
        setProfilePhone(p.phone || '');
      })
      .catch(() => {});
    api<{ items: AccessSession[] }>('/api/sessoes?limit=20')
      .then((res) => active && setSessions(res.items || []))
      .catch(() => {});
    if (canViewAccounts && ctx.role === 'admin') {
      api<{ items: Audit[] }>('/api/auditoria?limit=60')
        .then((res) => active && setAudits(res.items || []))
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [revision, ctx.role, canViewAccounts]);

  const ldapCount = accountsResult.items.filter(isLdapOrigin).length;
  const padraoCount = accountsResult.items.filter((a) => !isLdapOrigin(a)).length;
  const inactiveCount = accountsResult.items.filter((a) => a.status === 'blocked').length;

  const filteredItems = accountsResult.items.filter((a) => {
    if (originFilter === 'ldap') return isLdapOrigin(a);
    if (originFilter === 'padrao') return !isLdapOrigin(a);
    if (originFilter === 'inactive') return a.status === 'blocked';
    return true;
  });

  const accPag = usePagination(filteredItems, [q, originFilter, revision], 10);
  const auditPag = usePagination(audits, [revision], 10);

  const activeAccount =
    filteredItems.find((a) => a.person_id === selectedId) ?? accPag.pageItems[0] ?? filteredItems[0] ?? null;

  // Sync inspector controls whenever selected account or profiles change
  useEffect(() => {
    if (!activeAccount) return;
    const matched = resolveProfileForAccount(activeAccount, profiles);
    setInspProfileId(matched?.id ?? '');
    const base = flagsFromProfile(matched, Boolean(activeAccount.stakeholder_monitored));
    const ov = activeAccount.module_overrides;
    if (ov && typeof ov === 'object') {
      setInspFlags({
        eventos: ov.eventos ?? base.eventos,
        checkin: ov.checkin ?? base.checkin,
        orgaos: ov.orgaos ?? base.orgaos,
        doe: ov.doe ?? base.doe,
        acessos: ov.acessos ?? base.acessos,
        stakeholder: activeAccount.stakeholder_monitored ?? ov.stakeholder ?? base.stakeholder,
      });
    } else {
      setInspFlags(base);
    }
    setInspDirty(false);
  }, [activeAccount?.person_id, activeAccount?.custom_profile_id, activeAccount?.stakeholder_monitored, profiles]);

  function handleSelectProfile(profileId: string) {
    setInspProfileId(profileId);
    const p = profiles.find((item) => item.id === profileId);
    setInspFlags((old) => flagsFromProfile(p, old.stakeholder));
    setInspDirty(true);
  }

  function toggleFlag(key: keyof ModuleFlags) {
    setInspFlags((old) => ({ ...old, [key]: !old[key] }));
    setInspDirty(true);
  }

  async function saveInspectorPermissions() {
    if (!activeAccount || !inspProfileId || inspSaving) return;
    setInspSaving(true);
    setError('');
    try {
      await api(
        `/api/contas/${activeAccount.person_id}/permissoes-v4`,
        { profileId: inspProfileId, modules: inspFlags },
        'PUT',
      );
      setInspDirty(false);
      setRevision((r) => r + 1);
      showToast(`Permissões de ${activeAccount.full_name} salvas.`);
    } catch (e) {
      setError((e as Error).message || 'Não foi possível salvar permissões.');
    } finally {
      setInspSaving(false);
    }
  }

  function openEditAccountModal(account: AccessAccount) {
    setError('');
    const resolved = resolveProfileForAccount(account, profiles);
    const profId = resolved?.id ?? profiles[0]?.id ?? '';
    const email = primaryEmail(account);
    const initialEmail = email === 'E-mail não informado' ? '' : email;
    const stakeholder = Boolean(account.stakeholder_monitored);
    setEditModal({
      personId: account.person_id,
      originLabel: isLdapOrigin(account) ? 'LDAP · ATI (Credenciais ATI)' : 'Padrão · Perfil (Local)',
      initialName: account.full_name,
      initialEmail,
      initialProfileId: profId,
      initialStakeholder: stakeholder,
      fullName: account.full_name,
      email: initialEmail,
      profileId: profId,
      stakeholder,
    });
  }

  const editModalDirty = Boolean(
    editModal &&
      (editModal.fullName.trim() !== editModal.initialName.trim() ||
        editModal.email.trim().toLowerCase() !== editModal.initialEmail.trim().toLowerCase() ||
        editModal.profileId !== editModal.initialProfileId ||
        editModal.stakeholder !== editModal.initialStakeholder),
  );

  function requestCloseEditModal() {
    if (!editModal) return;
    if (editModalDirty) {
      setConfirmModal({
        title: 'Descartar alterações?',
        desc: 'Você alterou informações desta conta. Se fechar agora sem salvar, as alterações serão perdidas.',
        onConfirm: () => {
          setConfirmModal(null);
          setEditModal(null);
        },
      });
    } else {
      setEditModal(null);
    }
  }

  async function submitEditAccountConfirmed(payload: NonNullable<typeof editModal>) {
    setBusy(true);
    setError('');
    try {
      await api(
        `/api/contas/${payload.personId}/editar-v4`,
        {
          fullName: payload.fullName.trim(),
          email: payload.email.trim().toLowerCase(),
          profileId: payload.profileId,
          stakeholder: payload.stakeholder,
        },
        'PUT',
      );
      setConfirmModal(null);
      setEditModal(null);
      setRevision((r) => r + 1);
      showToast(`Dados de ${payload.fullName.trim()} atualizados`);
    } catch (e) {
      setConfirmModal(null);
      setError((e as Error).message || 'Não foi possível atualizar a conta.');
    } finally {
      setBusy(false);
    }
  }

  async function changeAccountStatus(data: FormData) {
    if (!action || busy) return;
    setBusy(true);
    setError('');
    try {
      await api(`/api/contas/${action.account.person_id}/${action.operation}`, {
        reason: inputValue(data, 'reason'),
      });
      const msg =
        action.operation === 'bloquear' ? 'Conta inativada com sucesso.' : 'Conta reativada com sucesso.';
      setAction(null);
      setRevision((r) => r + 1);
      showToast(msg);
    } catch (e) {
      setError((e as Error).message);
      setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
    } finally {
      setBusy(false);
    }
  }

  async function saveMyProfile(data: FormData) {
    if (!myProfile || profileSaving) return;
    setProfileSaving(true);
    setError('');
    try {
      const updated = await api<MyProfile>(
        '/api/meu-cadastro',
        {
          fullName: inputValue(data, 'fullName'),
          phone: profilePhone,
          registrationNumber: inputValue(data, 'registrationNumber'),
          jobTitle: myProfile.job_title || '',
          organizationId: myProfile.organization_id,
          sectorId: myProfile.sector_id,
        },
        'PUT',
      );
      setMyProfile(updated);
      setProfilePhone(updated.phone || '');
      setEditingProfile(false);
      showToast('Cadastro pessoal atualizado.');
      await onRefreshAccess();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProfileSaving(false);
    }
  }

  async function closeOtherSessions() {
    if (sessionsBusy) return;
    setSessionsBusy(true);
    setError('');
    try {
      const r = await api<{ closedSessions?: number }>('/api/sessoes/outras/encerrar', {});
      setRevision((v) => v + 1);
      showToast(`${r.closedSessions ?? 0} outra(s) sessão(ões) encerrada(s).`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSessionsBusy(false);
    }
  }

  async function openAuditDetail(item: Audit) {
    try {
      setAuditDetail(await api<Audit>('/api/auditoria/' + item.id));
    } catch {
      setAuditDetail(item);
    }
  }

  const currentSession = sessions.find((s) => s.is_current) ?? sessions[0] ?? null;
  const otherSessionsCount = sessions.filter((s) => !s.is_current).length;
  const preferredOrder = ['admin', 'gestor', 'pontofocal', 'credenciamento', 'ldap'];
  const matrixProfiles = [
    ...preferredOrder
      .map((slug) => profiles.find((p) => p.slug === slug))
      .filter((p): p is RoleProfileItem => Boolean(p)),
    ...profiles.filter((p) => !preferredOrder.includes(p.slug) && p.slug !== 'padrao'),
  ].slice(0, 5);

  const authBadgeText =
    authMode === 'oidc' || authMode === 'ldap' ? 'LDAP ATI · Ativo' : 'LDAP ATI · Ativo';

  return (
    <div className="v4-as-page">
      {/* Editorial Header */}
      <header className="v4-as-head">
        <div className="v4-as-head-copy">
          <div className="v4-as-eyebrow-row">
            <span className="v4-as-eyebrow-pill">Governança · MFA ativo</span>
            <span className="v4-as-eyebrow-meta">
              {canViewAccounts ? 'Acessos e segurança' : 'Minha conta e segurança'}
            </span>
          </div>
          <h1 className="v4-as-title">
            {canViewAccounts ? 'Acessos e segurança' : 'Meu cadastro e sessões'}
          </h1>
          <p className="v4-as-sub">
            {canViewAccounts
              ? 'Gerencie contas, perfis de permissão por módulo, cadastro pessoal, sessões ativas e histórico de auditoria em um só lugar.'
              : 'Consulte e atualize seus dados pessoais e gerencie suas sessões ativas no PRGD.'}
          </p>
        </div>

        {canViewAccounts && ctx.role === 'admin' && (
          <button
            type="button"
            className="v4-as-btn-primary"
            onClick={() => onNavigate?.('acessos-nova')}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              person_add
            </span>
            <span>Nova conta</span>
          </button>
        )}
      </header>

      <Success message={success} />
      {!action && !editModal && <ErrorNotice message={error} />}

      {canViewAccounts && (
        <>
          {/* Filter Pills + Quick Jump + Search (1 Clean Row) */}
          <section className="v4-as-toolbar" aria-label="Filtros e atalhos de segurança">
        <div className="v4-as-pills">
          <button
            type="button"
            className={`v4-as-pill${originFilter === 'all' ? ' active' : ''}`}
            aria-pressed={originFilter === 'all'}
            onClick={() => setOriginFilter('all')}
          >
            Todas ({accountsResult.items.length})
          </button>
          <button
            type="button"
            className={`v4-as-pill${originFilter === 'ldap' ? ' active' : ''}`}
            aria-pressed={originFilter === 'ldap'}
            onClick={() => setOriginFilter('ldap')}
          >
            Autenticados LDAP ({ldapCount})
          </button>
          <button
            type="button"
            className={`v4-as-pill${originFilter === 'padrao' ? ' active' : ''}`}
            aria-pressed={originFilter === 'padrao'}
            onClick={() => setOriginFilter('padrao')}
          >
            Usuário Padrão ({padraoCount})
          </button>
          <button
            type="button"
            className={`v4-as-pill${originFilter === 'inactive' ? ' active' : ''}`}
            aria-pressed={originFilter === 'inactive'}
            onClick={() => setOriginFilter('inactive')}
          >
            Inativas ({inactiveCount})
          </button>

          <span className="v4-as-divider" aria-hidden="true" />

          <button
            type="button"
            className="v4-as-jump"
            onClick={() => scrollToSection('sec-permissoes')}
          >
            Matriz de permissões
          </button>
          <button
            type="button"
            className="v4-as-jump"
            onClick={() => scrollToSection('sec-cadastro')}
          >
            Cadastro &amp; Sessões
          </button>
          {ctx.role === 'admin' && (
            <button
              type="button"
              className="v4-as-jump"
              onClick={() => scrollToSection('sec-historico')}
            >
              Auditoria
            </button>
          )}
        </div>

        <div className="v4-as-search">
          <span className="material-symbols-outlined" aria-hidden="true">
            search
          </span>
          <input
            type="search"
            aria-label="Buscar login LDAP, nome ou órgão"
            placeholder="Buscar login LDAP, nome ou órgão..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </section>

      {/* Block 1: Contas & Usuários Autenticados LDAP + Sticky Inspector (8+4) */}
      <section id="sec-contas" className="v4-as-grid" aria-label="Contas e permissões">
        <div className="v4-as-list-col">
          <div className="v4-as-list-head">
            <h2>Usuários autenticados LDAP e usuários padrão</h2>
            <span>Clique para editar dados, alterar permissões ou monitorar stakeholder</span>
          </div>

          <ErrorNotice message={accountsResult.error} />

          {accountsResult.loading && !accountsResult.items.length ? (
            <Empty>Carregando contas de acesso…</Empty>
          ) : !filteredItems.length ? (
            <Empty>Nenhuma conta encontrada para os filtros aplicados.</Empty>
          ) : (
            accPag.pageItems.map((acc) => {
              const selected = activeAccount?.person_id === acc.person_id;
              const ldap = isLdapOrigin(acc);
              const roleBadge = accountPrimaryRoleBadge(acc);
              const metaParts = [
                primaryEmail(acc),
                acc.last_login_at
                  ? `Último login: ${formatShortDateTime(acc.last_login_at)}`
                  : 'Pré-cadastrada no perfil',
                acc.stakeholder_monitored
                  ? 'Stakeholder monitorado'
                  : acc.organization_code || (acc.valid_memberships ? `${acc.valid_memberships} vínculo(s)` : 'Eventos públicos'),
              ];

              return (
                <button
                  key={acc.person_id}
                  type="button"
                  className={`v4-as-acc-card${selected ? ' is-selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => setSelectedId(acc.person_id)}
                >
                  <div className="v4-as-acc-left">
                    <span className="v4-as-avatar" aria-hidden="true">
                      {initialsOf(acc.full_name)}
                    </span>
                    <div className="v4-as-acc-info">
                      <div className="v4-as-acc-top">
                        <span className="v4-as-acc-name">{acc.full_name}</span>
                        <span className={`v4-as-tag-origin${ldap ? '' : ' is-padrao'}`}>
                          {ldap
                            ? acc.last_login_at
                              ? 'LDAP'
                              : 'LDAP · Pré-delegado'
                            : 'Usuário Padrão · Sem LDAP'}
                        </span>
                        <span className={`v4-as-tag-role${roleBadge.muted ? ' is-muted' : ''}`}>
                          {roleBadge.label}
                        </span>
                      </div>
                      <span className="v4-as-acc-meta">{metaParts.join(' · ')}</span>
                    </div>
                  </div>
                  <span className="material-symbols-outlined v4-as-chevron" aria-hidden="true">
                    chevron_right
                  </span>
                </button>
              );
            })
          )}

          <PaginationBar
            id="acc-pagination"
            variant="card"
            page={accPag.page}
            total={accPag.total}
            onPageChange={accPag.setPage}
            emptyText="Nenhuma conta encontrada"
            hasMore={accountsResult.nextOffset !== null}
            loadingMore={accountsResult.loading}
            onLoadMore={accountsResult.loadMore}
          />
        </div>

        {/* Sticky Inspector: Perfil e permissões */}
        {activeAccount && (
          <aside className="v4-as-inspector" aria-label="Perfil e permissões">
            <div className="v4-as-insp-head">
              <div className="v4-as-insp-head-left">
                <span className="material-symbols-outlined" aria-hidden="true">
                  admin_panel_settings
                </span>
                <span>Perfil e permissões</span>
              </div>
              <span className="v4-as-insp-badge">
                {isLdapOrigin(activeAccount) ? 'LDAP' : 'Padrão'} ·{' '}
                {activeAccount.organization_code || 'PRGD'}
              </span>
            </div>

            <div className="v4-as-insp-body">
              <div className="v4-as-insp-user">
                <span className="v4-as-insp-avatar" aria-hidden="true">
                  {initialsOf(activeAccount.full_name)}
                </span>
                <div className="v4-as-insp-user-copy">
                  <strong>{activeAccount.full_name}</strong>
                  <span>{primaryEmail(activeAccount)}</span>
                  <small>
                    Último login: {formatShortDateTime(activeAccount.last_login_at)}
                  </small>
                </div>
              </div>

              <div className="v4-as-perm-box">
                <div className="v4-as-perm-label-row">
                  <label htmlFor="insp-profile-select">Perfil de acesso</label>
                  <button
                    type="button"
                    className="v4-as-perm-link"
                    onClick={() => onNavigate?.('acessos-perfis')}
                  >
                    Configurar perfis
                  </button>
                </div>

                <div className="v4-as-select-wrap">
                  <select
                    id="insp-profile-select"
                    value={inspProfileId}
                    disabled={ctx.role !== 'admin'}
                    onChange={(e) => handleSelectProfile(e.target.value)}
                  >
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    expand_more
                  </span>
                </div>

                <span className="v4-as-perm-section-title">Permissões e monitoramento</span>

                <div className="v4-as-checks">
                  {(
                    [
                      ['eventos', 'Eventos e Agenda'],
                      ['checkin', 'Validador QR e Etiquetas'],
                      ['orgaos', 'Órgãos e Setores'],
                      ['doe', 'Monitoramento DOE'],
                      ['acessos', 'Acessos e Auditoria'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="v4-as-check-row">
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={inspFlags[key]}
                        disabled={ctx.role !== 'admin'}
                        onChange={() => toggleFlag(key)}
                      />
                      <span className="v4-as-check-circle" aria-hidden="true">
                        <span className="material-symbols-outlined">check</span>
                      </span>
                    </label>
                  ))}

                  <label className="v4-as-check-row is-separated">
                    <span>Monitorar Stakeholder</span>
                    <input
                      type="checkbox"
                      checked={inspFlags.stakeholder}
                      disabled={ctx.role !== 'admin'}
                      onChange={() => toggleFlag('stakeholder')}
                    />
                    <span className="v4-as-check-circle" aria-hidden="true">
                      <span className="material-symbols-outlined">check</span>
                    </span>
                  </label>
                </div>
              </div>

              <div className="v4-as-insp-actions">
                <button
                  type="button"
                  className={`v4-as-insp-save${inspDirty ? ' is-dirty' : ''}`}
                  disabled={ctx.role !== 'admin' || inspSaving || !inspProfileId || !inspDirty}
                  onClick={() => void saveInspectorPermissions()}
                >
                  {inspSaving ? 'Salvando…' : 'Salvar permissões'}
                </button>

                <div className="v4-as-insp-subactions">
                  <button
                    type="button"
                    className="v4-as-btn-outline"
                    disabled={ctx.role !== 'admin' || busy}
                    onClick={() => openEditAccountModal(activeAccount)}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      edit
                    </span>
                    <span>Editar conta</span>
                  </button>
                  <button
                    type="button"
                    className="v4-as-btn-outline"
                    disabled={ctx.role !== 'admin' || busy}
                    onClick={() => {
                      setError('');
                      setReauth(false);
                      setAction({
                        account: activeAccount,
                        operation: activeAccount.status === 'active' ? 'bloquear' : 'reativar',
                      });
                    }}
                  >
                    <span>
                      {activeAccount.status === 'active' ? 'Bloquear / Ativar' : 'Reativar conta'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </aside>
        )}
      </section>

      {/* Block 2: Matriz de perfis e permissões */}
      <section id="sec-permissoes" className="v4-as-card" aria-label="Matriz de perfis e permissões">
        <div className="v4-as-card-head">
          <div className="v4-as-card-title-wrap">
            <span className="v4-as-accent-bar" aria-hidden="true" />
            <div>
              <h2 className="v4-as-card-title">Matriz de perfis e permissões</h2>
              <p className="v4-as-card-sub">
                Visão consolidada do que cada perfil pode visualizar, editar ou aprovar na plataforma.
              </p>
            </div>
          </div>

          <button
            type="button"
            className="v4-as-btn-primary"
            onClick={() => onNavigate?.('acessos-perfis')}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              tune
            </span>
            <span>Novo perfil / Editar matriz</span>
          </button>
        </div>

        <div className="v4-as-matrix-wrap">
          <table className="v4-as-matrix">
            <thead>
              <tr>
                <th>Módulo do sistema</th>
                {matrixProfiles.map((p) => (
                  <th key={p.id}>
                    {p.slug === 'ldap' || p.slug === 'acesso-inicial-ldap'
                      ? 'Somente Eventos'
                      : p.slug === 'credenciamento' || p.slug === 'operador-credenciamento'
                        ? 'Operador QR'
                        : p.slug === 'pontofocal' || p.slug === 'ponto-focal-tic'
                          ? 'Ponto Focal TIC'
                          : p.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {MODULE_ROWS.map((mod) => (
                <tr key={mod.key}>
                  <td>{mod.label}</td>
                  {matrixProfiles.map((p) => {
                    const badge = matrixCellBadge(mod.key, p.matrix[mod.key], p);
                    return (
                      <td key={p.id}>
                        <span className={`v4-as-level-pill is-${badge.tone}`}>{badge.text}</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
        </>
      )}

      {/* Block 3: Meu cadastro + Minhas sessões (2 equal columns) */}
      <div className="v4-as-two-col">
        <section id="sec-cadastro" className="v4-as-card" aria-label="Meu cadastro">
          <div className="v4-as-card-head">
            <div className="v4-as-card-title-wrap">
              <span className="v4-as-accent-bar" aria-hidden="true" />
              <h2 className="v4-as-card-title">Meu cadastro</h2>
            </div>

            {!editingProfile ? (
              <button
                type="button"
                className="v4-as-btn-outline"
                onClick={() => setEditingProfile(true)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  edit
                </span>
                <span>Editar</span>
              </button>
            ) : (
              <button
                type="button"
                className="v4-as-btn-outline"
                onClick={() => {
                  setEditingProfile(false);
                  setProfilePhone(myProfile?.phone || '');
                }}
              >
                Cancelar
              </button>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void saveMyProfile(new FormData(e.currentTarget));
            }}
          >
            <div className="v4-as-profile-grid">
              <div className="v4-as-field">
                <label htmlFor="my-full-name">Nome completo</label>
                <input
                  id="my-full-name"
                  name="fullName"
                  defaultValue={myProfile?.full_name ?? ctx.name}
                  key={myProfile?.full_name ?? ctx.name}
                  readOnly={!editingProfile}
                  required
                />
              </div>

              <div className="v4-as-field">
                <label htmlFor="my-phone">Telefone profissional</label>
                {editingProfile ? (
                  <PhoneInput
                    id="my-phone"
                    name="phone"
                    value={profilePhone}
                    onValueChange={setProfilePhone}
                    placeholder="(81) 99999-0000"
                  />
                ) : (
                  <input
                    id="my-phone"
                    className="is-mono"
                    value={myProfile?.phone || 'Não informado'}
                    readOnly
                  />
                )}
              </div>

              <div className="v4-as-field">
                <label htmlFor="my-email">E-mail institucional</label>
                <input
                  id="my-email"
                  value={myProfile?.email || 'Não informado'}
                  readOnly
                />
              </div>

              <div className="v4-as-field">
                <label htmlFor="my-reg">Matrícula</label>
                <input
                  id="my-reg"
                  name="registrationNumber"
                  className="is-mono"
                  defaultValue={myProfile?.registration_number || ''}
                  key={myProfile?.registration_number || 'empty'}
                  placeholder="Não informada"
                  readOnly={!editingProfile}
                />
              </div>
            </div>

            {editingProfile && (
              <div style={{ marginTop: '14px', display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="v4-as-btn-primary" disabled={profileSaving}>
                  {profileSaving ? 'Salvando…' : 'Salvar alterações'}
                </button>
              </div>
            )}
          </form>
        </section>

        <section id="sec-sessoes" className="v4-as-card" aria-label="Minhas sessões">
          <div className="v4-as-card-head">
            <div className="v4-as-card-title-wrap">
              <span className="v4-as-accent-bar" aria-hidden="true" />
              <h2 className="v4-as-card-title">Minhas sessões</h2>
            </div>
            <span className="v4-as-eyebrow-pill">{authBadgeText}</span>
          </div>

          <div className="v4-as-session-box">
            <div className="v4-as-session-left">
              <span className="material-symbols-outlined" aria-hidden="true">
                computer
              </span>
              <div className="v4-as-session-copy">
                <strong>
                  Sessão atual · {currentSession?.organization_name || 'ATI-PE'}
                </strong>
                <small>
                  {currentSession
                    ? `Entrada: ${formatAuditStamp(currentSession.created_at)} · Expira: ${formatAuditStamp(currentSession.expires_at)}`
                    : 'Sessão institucional ativa'}
                </small>
              </div>
            </div>
            <span className="v4-as-session-pill">Ativa agora</span>
          </div>

          <div className="v4-as-session-foot">
            <span>
              {otherSessionsCount === 0
                ? 'Nenhuma outra sessão suspeita detectada.'
                : `${otherSessionsCount} outra(s) sessão(ões) ativa(s) encontrada(s).`}
            </span>
            <button
              type="button"
              className="v4-as-btn-outline"
              disabled={sessionsBusy || otherSessionsCount === 0}
              onClick={() => void closeOtherSessions()}
            >
              {sessionsBusy ? 'Encerrando…' : 'Encerrar outras sessões'}
            </button>
          </div>
        </section>
      </div>

      {/* Block 4: Histórico de ações e auditoria */}
      {canViewAccounts && ctx.role === 'admin' && (
        <section id="sec-historico" className="v4-as-card" aria-label="Histórico de ações e auditoria">
          <div className="v4-as-card-head">
            <div className="v4-as-card-title-wrap">
              <span className="v4-as-accent-bar" aria-hidden="true" />
              <h2 className="v4-as-card-title">Histórico de ações e auditoria</h2>
            </div>
            <span className="v4-as-audit-tag-right">Últimos registros</span>
          </div>

          {!audits.length ? (
            <Empty>Nenhum registro de auditoria recente.</Empty>
          ) : (
            <>
              <div className="v4-as-audit-grid">
                {auditPag.pageItems.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className="v4-as-audit-card"
                    onClick={() => void openAuditDetail(a)}
                  >
                    <div className="v4-as-audit-top">
                      <span className="v4-as-audit-cat">{auditCategory(a.action)}</span>
                      <span className="v4-as-audit-time">{formatAuditStamp(a.created_at)}</span>
                    </div>
                    <strong>{actionLabels[a.action] || a.action}</strong>
                    <small>
                      {a.actor_name || 'Sistema'}
                      {a.organization_name ? ` · ${a.organization_name}` : ''}
                    </small>
                  </button>
                ))}
              </div>
              <PaginationBar
                id="audit-pagination"
                variant="compact"
                page={auditPag.page}
                total={auditPag.total}
                onPageChange={auditPag.setPage}
                emptyText="Nenhum registro de auditoria"
              />
            </>
          )}
        </section>
      )}

      {/* Modal: Editar conta (Stitch V4) */}
      {editModal && (
        <div
          id="modal-conta"
          className="v4-as-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-conta-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) requestCloseEditModal();
          }}
        >
          <div className="v4-as-modal">
            <div className="v4-as-modal-head">
              <h2 id="modal-conta-title">Editar conta · {editModal.initialName}</h2>
              <button
                type="button"
                className="v4-as-modal-close"
                onClick={requestCloseEditModal}
                disabled={busy}
                aria-label="Fechar"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <form
              className="v4-as-modal-body"
              onSubmit={(e) => {
                e.preventDefault();
                if (!editModalDirty || busy) return;
                const snapshot = editModal;
                setConfirmModal({
                  title: 'Confirmar edição da conta',
                  desc: `Confirma a atualização dos dados de ${snapshot.fullName.trim()}?`,
                  onConfirm: () => submitEditAccountConfirmed(snapshot),
                });
              }}
            >
              <div className="v4-as-modal-field">
                <label htmlFor="m-acc-nome">Nome completo</label>
                <input
                  id="m-acc-nome"
                  type="text"
                  required
                  minLength={3}
                  value={editModal.fullName}
                  onChange={(e) =>
                    setEditModal((prev) => (prev ? { ...prev, fullName: e.target.value } : prev))
                  }
                />
              </div>

              <div className="v4-as-modal-field">
                <label htmlFor="m-acc-email">E-mail / Login institucional</label>
                <input
                  id="m-acc-email"
                  type="text"
                  required
                  minLength={3}
                  value={editModal.email}
                  onChange={(e) =>
                    setEditModal((prev) => (prev ? { ...prev, email: e.target.value } : prev))
                  }
                />
              </div>

              <div className="v4-as-modal-grid">
                <div className="v4-as-modal-field">
                  <label htmlFor="m-acc-origem">Origem de autenticação</label>
                  <select id="m-acc-origem" value={editModal.originLabel} disabled>
                    <option value={editModal.originLabel}>{editModal.originLabel}</option>
                  </select>
                </div>

                <div className="v4-as-modal-field">
                  <label htmlFor="m-acc-role">Perfil atribuído</label>
                  <select
                    id="m-acc-role"
                    value={editModal.profileId}
                    onChange={(e) =>
                      setEditModal((prev) =>
                        prev ? { ...prev, profileId: e.target.value } : prev,
                      )
                    }
                  >
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="v4-as-modal-stakeholder">
                <span>Monitorar como Stakeholder de TIC</span>
                <input
                  id="m-acc-stakeholder"
                  type="checkbox"
                  checked={editModal.stakeholder}
                  onChange={(e) =>
                    setEditModal((prev) =>
                      prev ? { ...prev, stakeholder: e.target.checked } : prev,
                    )
                  }
                />
              </label>

              <div className="v4-as-modal-foot">
                <button
                  type="button"
                  className="v4-as-btn-outline"
                  onClick={requestCloseEditModal}
                  disabled={busy}
                >
                  Cancelar
                </button>
                <button
                  id="btn-submit-acc-modal"
                  type="submit"
                  className="v4-as-btn-primary"
                  disabled={!editModalDirty || busy}
                >
                  {busy ? 'Salvando…' : 'Salvar alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Confirmação obrigatória (Stitch V4) */}
      {confirmModal && (
        <div
          id="modal-confirmacao"
          className="v4-as-modal-backdrop is-confirm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setConfirmModal(null);
          }}
        >
          <div className="v4-as-modal is-confirm">
            <div className="v4-as-modal-head is-confirm">
              <div className="v4-as-confirm-head-left">
                <span className="material-symbols-outlined" aria-hidden="true">
                  help
                </span>
                <h2 id="confirm-title">{confirmModal.title}</h2>
              </div>
            </div>
            <div className="v4-as-modal-body">
              <p className="v4-as-confirm-desc">{confirmModal.desc}</p>
              <div className="v4-as-modal-foot">
                <button
                  type="button"
                  className="v4-as-btn-outline"
                  onClick={() => setConfirmModal(null)}
                  disabled={busy}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="v4-as-btn-primary"
                  onClick={() => void confirmModal.onConfirm()}
                  disabled={busy}
                >
                  {busy ? 'Confirmando…' : 'Confirmar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Bloquear / Reativar conta */}
      {action && (
        <V4Dialog
          title={action.operation === 'bloquear' ? 'Inativar / bloquear conta' : 'Reativar conta'}
          icon={action.operation === 'bloquear' ? 'block' : 'check_circle'}
          tone={action.operation === 'bloquear' ? 'danger' : 'default'}
          size="sm"
          busy={busy}
          onClose={() => {
            setAction(null);
            setError('');
            setReauth(false);
          }}
        >
          <ErrorNotice message={error} />
          {reauth && (
            <div className="v4-info-banner">
              <span className="material-symbols-outlined" aria-hidden="true">
                verified_user
              </span>
              {authMode === 'development' ? (
                <span>
                  No teste local, feche esta janela, saia e entre novamente com a mesma conta.
                  Depois repita a operação.
                </span>
              ) : (
                <a className="v4-link-btn" href="/auth/login?reauth=1">
                  Confirmar novamente minha identidade
                </a>
              )}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void changeAccountStatus(new FormData(e.currentTarget));
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
          >
            <p className="v4-dialog-note">
              {action.operation === 'bloquear'
                ? `Informe o motivo para bloquear o acesso de ${action.account.full_name}. As sessões ativas serão encerradas imediatamente.`
                : `Informe o motivo para reativar o acesso de ${action.account.full_name}.`}
            </p>
            <div className="v4-form-field">
              <label htmlFor="v4-as-action-reason">Motivo</label>
              <input
                id="v4-as-action-reason"
                name="reason"
                className="v4-field-input"
                required
                minLength={5}
                disabled={busy}
                placeholder="Ex.: Solicitação do gestor da unidade"
              />
            </div>
            <div className="v4-dialog-actions">
              <button
                type="button"
                className="v4-btn-secondary"
                disabled={busy}
                onClick={() => setAction(null)}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className={
                  action.operation === 'bloquear' ? 'v4-btn-danger-solid' : 'v4-btn-primary'
                }
                disabled={busy}
              >
                {busy
                  ? 'Salvando…'
                  : action.operation === 'bloquear'
                    ? 'Confirmar bloqueio'
                    : 'Confirmar reativação'}
              </button>
            </div>
          </form>
        </V4Dialog>
      )}

      {/* Modal: Detalhes de auditoria */}
      {auditDetail && (
        <V4Dialog
          title="Detalhe do registro de auditoria"
          icon="history"
          size="sm"
          onClose={() => setAuditDetail(null)}
        >
          <div className="v4-ficha-kv-list">
            <div className="v4-ficha-kv-row">
              <span className="v4-ficha-kv-label">Ação</span>
              <span className="v4-ficha-kv-value">
                {actionLabels[auditDetail.action] || auditDetail.action}
              </span>
            </div>
            <div className="v4-ficha-kv-row">
              <span className="v4-ficha-kv-label">Responsável</span>
              <span className="v4-ficha-kv-value">{auditDetail.actor_name || 'Sistema'}</span>
            </div>
            <div className="v4-ficha-kv-row">
              <span className="v4-ficha-kv-label">Data e hora</span>
              <span className="v4-ficha-kv-value is-mono">{formatDate(auditDetail.created_at)}</span>
            </div>
            {auditDetail.organization_name && (
              <div className="v4-ficha-kv-row">
                <span className="v4-ficha-kv-label">Órgão</span>
                <span className="v4-ficha-kv-value">{auditDetail.organization_name}</span>
              </div>
            )}
          </div>
        </V4Dialog>
      )}

      {toast && (
        <div className="v4-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
