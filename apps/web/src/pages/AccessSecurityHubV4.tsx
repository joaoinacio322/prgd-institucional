import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { AccessBadges, activeProfileLabels } from '../components/AccessProfiles';
import AccountInvitation from '../components/AccountInvitation';
import {
  Empty,
  ErrorNotice,
  Form,
  Modal,
  Success,
  formatDate,
  inputValue,
  roleLabel,
} from '../components/Interface';
import { DateInput, PhoneInput } from '../components/LocalizedInputs';
import MonitorStakeholder from '../components/MonitorStakeholder';
import PermissionChangeModal from '../components/PermissionChangeModal';
import Reauthentication from '../components/Reauthentication';
import SearchSelect from '../components/SearchSelect';
import { usePagedSearch } from '../components/usePagedSearch';
import type {
  AccessAccount,
  AccessProfile,
  AccessSession,
  AccountDetails,
  Audit,
  Context,
  Organization,
  Sector,
  Session,
} from '../types';
import AccessReviews from './AccessReviews';
import Memberships from './Memberships';
import Sessions from './Sessions';

const actionLabels: Record<string, string> = {
  'venue.created': 'Local para eventos cadastrado',
  'venue.updated': 'Local para eventos atualizado',
  'venue.imported': 'Planilha de locais importada',
  'venue.exported': 'Comparativo de locais exportado',
  'attendance.configured': 'Código e período de presença configurados',
  'attendance.confirmed': 'Presença confirmada pelo participante',
  'attendance.manual_confirmed': 'Check-in confirmado manualmente',
  'attendance.manual_undone': 'Check-in manual desfeito',
  'attendance.finalized': 'Presença encerrada',
  'attendance.pdf_exported': 'PDF de participação exportado',
  'attendance.printed': 'Relatório preparado para impressão',
  'attendance.exported': 'Relatório de presença exportado',
  'account.profile_changed': 'Perfil de acesso alterado',
  'access_change.submitted': 'Alteração de acesso solicitada',
  'access_change.approved': 'Alteração de acesso aprovada',
  'access_change.rejected': 'Alteração de acesso reprovada',
  'access_change.cancelled': 'Alteração de acesso cancelada',
  'nsi.approved': 'Gestor de TIC ou substituto autorizado',
  'stakeholder.created': 'Stakeholder cadastrado',
  'stakeholder.identity_linked': 'Login institucional vinculado ao stakeholder',
  'account.institutional_registered': 'Primeiro acesso institucional',
  'profile.updated': 'Cadastro profissional atualizado',
  'registration.self_confirmed': 'Inscrição realizada pela própria pessoa',
  'registration.self_cancelled': 'Inscrição cancelada pela própria pessoa',
  'registration_request.submitted': 'Solicitação de cadastro enviada',
  'registration_request.cancelled': 'Solicitação de cadastro cancelada',
  'registration_request.rejected': 'Solicitação de cadastro não aprovada',
  'registration_request.approved': 'Solicitação de cadastro aprovada',
  'account.created': 'Conta de acesso cadastrada',
  'account.google_registered': 'Conta cadastrada com Google',
  'account.blocked': 'Conta de acesso bloqueada',
  'account.reactivated': 'Conta de acesso reativada',
  'account.sessions_ended': 'Sessões encerradas pela administração',
  'session.ended': 'Sessão encerrada pela pessoa',
  'sessions.others_ended': 'Outras sessões encerradas pela pessoa',
  'membership.approved': 'Vínculo aprovado',
  'membership.revoked': 'Vínculo revogado',
  'membership.renewed': 'Vínculo renovado',
  'organization.updated': 'Órgão atualizado',
  'organization.deleted': 'Órgão excluído dos ativos',
  'sector.updated': 'Setor atualizado',
  'sector.deleted': 'Setor excluído dos ativos',
  'catalog_change.submitted': 'Revisão cadastral solicitada',
  'catalog_change.approved': 'Revisão cadastral aprovada',
  'catalog_change.rejected': 'Revisão cadastral reprovada',
  'catalog_change.cancelled': 'Revisão cadastral cancelada',
  'organization.created': 'Órgão cadastrado',
  'sector.created': 'Setor cadastrado',
  'sectors.created_all': 'Setor cadastrado em todos os órgãos',
  'participant.created': 'Colaborador cadastrado',
  'participant.job_updated': 'Cargo do colaborador atualizado',
  'event.created': 'Evento criado',
  'event.updated': 'Evento atualizado',
  'event.credentialing_operator.created': 'Perfil de credenciamento criado',
  'event.credentialing_operator.revoked': 'Perfil de credenciamento revogado',
  'event.published': 'Evento publicado',
  'event.cancelled': 'Evento cancelado',
  'event.closed': 'Evento encerrado',
  'event.program_updated': 'Programação do evento atualizada',
  'event.showcase.saved': 'Rascunho da divulgação salvo',
  'event.showcase.published': 'Página do evento publicada',
  'event.showcase.withdrawn': 'Divulgação do evento retirada',
  'registration.confirmed': 'Inscrição confirmada',
  'registration.cancelled': 'Inscrição cancelada',
  'registration.receipt_resend_requested': 'Reenvio de comprovante solicitado',
  'registration.receipt_delivery': 'Processamento do e-mail de comprovante',
  'registrations.exported': 'Lista exportada',
  'bootstrap.admin': 'Administrador inicial provisionado',
  'identity.provisioned': 'Identidade provisionada',
};

type SectionKey = 'contas' | 'auditoria' | 'cadastro' | 'sessoes';
type OriginFilter = 'all' | 'ldap' | 'padrao' | 'blocked';

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'PR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function originInfo(account: AccessAccount) {
  const methods = account.login_methods ?? [];
  if (methods.includes('institutional')) return { key: 'ldap' as const, short: 'LDAP', full: 'LDAP · ATI' };
  if (methods.includes('google')) return { key: 'ldap' as const, short: 'Google', full: 'Institucional' };
  if (methods.includes('password')) return { key: 'padrao' as const, short: 'Conta PRGD', full: 'Padrão · Perfil' };
  if (methods.includes('development')) return { key: 'padrao' as const, short: 'Teste', full: 'Ambiente de testes' };
  return { key: 'padrao' as const, short: 'Sem login', full: 'Sem identidade' };
}

function primaryEmail(account: AccessAccount) {
  return account.institutional_email || account.password_email || account.google_email || 'Sem e-mail vinculado';
}

function primaryProfileBadge(account: AccessAccount) {
  if (account.status === 'blocked') return { label: 'Bloqueada', cls: 'v4-acc-pill-blocked' };
  if (account.invitation_pending) return { label: 'Convite pendente', cls: 'v4-acc-pill-muted' };
  const profiles = account.access_profiles ?? [];
  if (profiles.includes('admin')) return { label: 'Admin PRGD', cls: 'v4-acc-pill-role' };
  if (profiles.includes('grgd')) return { label: 'Equipe GRGD', cls: 'v4-acc-pill-role' };
  if (profiles.includes('nsi_manager')) return { label: 'Gestor de TIC', cls: 'v4-acc-pill-role' };
  if (profiles.includes('sector_manager')) return { label: 'Gestor de setor', cls: 'v4-acc-pill-role' };
  return { label: 'Eventos públicos', cls: 'v4-acc-pill-muted' };
}

function modulePermissionsFor(account: AccessAccount) {
  const blocked = account.status === 'blocked' || !account.person_active || !account.identity_active;
  const profiles = new Set<AccessProfile>(account.access_profiles ?? []);
  const isAdmin = !blocked && profiles.has('admin');
  const isGrgd = !blocked && (isAdmin || profiles.has('grgd'));
  const isManager = !blocked && (isGrgd || profiles.has('nsi_manager') || profiles.has('sector_manager'));

  return [
    {
      label: 'Eventos e Agenda',
      allowed: !blocked,
      level: isAdmin ? 'Total' : isGrgd ? 'Gerenciar' : isManager ? 'Escopo órgão' : blocked ? 'Suspenso' : 'Públicos',
    },
    {
      label: 'Órgãos e Setores',
      allowed: isManager,
      level: isAdmin ? 'Total' : isGrgd ? 'Propor / Gerir' : isManager ? 'Leitura' : 'Restrito',
    },
    {
      label: 'Monitoramento DOE',
      allowed: isGrgd,
      level: isGrgd ? 'Conferência' : 'Restrito',
    },
    {
      label: 'Acessos e Auditoria',
      allowed: isGrgd,
      level: isAdmin ? 'Total' : isGrgd ? 'Propor / Consultar' : 'Restrito',
    },
  ];
}

function auditCategory(action: string) {
  if (action.startsWith('event.') || action.startsWith('registration.') || action.startsWith('attendance.') || action.startsWith('venue.')) {
    return { label: 'Evento', cls: 'v4-acc-pill-role' };
  }
  if (action.startsWith('organization.') || action.startsWith('sector.') || action.startsWith('catalog_change.')) {
    return { label: 'Órgão', cls: 'v4-acc-pill-role' };
  }
  if (action.startsWith('session')) {
    return { label: 'Sessão', cls: 'v4-acc-pill-muted' };
  }
  if (action.startsWith('account.') || action.startsWith('access_change.') || action.startsWith('membership.') || action.startsWith('nsi.')) {
    return { label: 'Permissão', cls: 'v4-acc-pill-origin' };
  }
  return { label: 'Sistema', cls: 'v4-acc-pill-muted' };
}

function AccountSummaryDl({ account }: { account: AccessAccount }) {
  return (
    <dl className="permission-summary">
      <dt>Pessoa</dt>
      <dd>{account.full_name}</dd>
      <dt>Situação da conta</dt>
      <dd>{account.status === 'active' ? 'Liberada' : 'Bloqueada no PRGD'}</dd>
      <dt>Vínculos válidos</dt>
      <dd>{account.valid_memberships}</dd>
      <dt>Sessões registradas não expiradas</dt>
      <dd>{account.active_sessions}</dd>
      <dt>Cadastro da pessoa</dt>
      <dd>{account.person_active ? 'Ativo' : 'Inativo'}</dd>
      <dt>Identidade</dt>
      <dd>{account.identity_active ? 'Há identidade ativa' : 'Sem identidade ativa'}</dd>
      <dt>Última alteração da conta</dt>
      <dd>
        {formatDate(account.status_changed_at)} ·{' '}
        {account.changed_by_name || 'Provisionamento inicial'}
      </dd>
      {account.change_reason && (
        <>
          <dt>Motivo registrado</dt>
          <dd>{account.change_reason}</dd>
        </>
      )}
    </dl>
  );
}

function EmbeddedMyRegistration({
  onToast,
}: {
  onToast: (message: string) => void;
}) {
  const [fields, setFields] = useState({
    name: '',
    phone: '',
    workEmail: '',
    registrationNumber: '',
  });
  const [org, setOrg] = useState<Organization | null>(null);
  const [sector, setSector] = useState<Sector | null>(null);
  const [initialState, setInitialState] = useState<{
    fields: { name: string; phone: string; workEmail: string; registrationNumber: string };
    org: Organization | null;
    sector: Sector | null;
  } | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    api<{
      name: string;
      googleEmail: string | null;
      profile: {
        full_name: string;
        phone: string;
        work_email: string;
        registration_number: string;
        organization_id: string;
        organization_name: string;
        sector_id: string;
        sector_name: string;
      } | null;
      firstAccess: {
        email: string;
        phone: string;
        registration_number: string | null;
        affiliation: string;
      } | null;
    }>('/api/meu-cadastro')
      .then((r) => {
        if (!active) return;
        const loadedFields = {
          name: r.profile?.full_name || r.name,
          phone: r.profile?.phone || r.firstAccess?.phone || '',
          workEmail: r.profile?.work_email || r.firstAccess?.email || r.googleEmail || '',
          registrationNumber:
            r.profile?.registration_number || r.firstAccess?.registration_number || '',
        };
        const loadedOrg = r.profile
          ? { id: r.profile.organization_id, name: r.profile.organization_name, code: '' }
          : null;
        const loadedSector = r.profile
          ? {
              id: r.profile.sector_id,
              name: r.profile.sector_name,
              organization_id: r.profile.organization_id,
              organization_name: r.profile.organization_name,
            }
          : null;
        setFields(loadedFields);
        setOrg(loadedOrg);
        setSector(loadedSector);
        setInitialState({ fields: loadedFields, org: loadedOrg, sector: loadedSector });
        setReady(true);
      })
      .catch((e) => active && setError((e as Error).message));
    return () => {
      active = false;
    };
  }, []);

  const isDirty =
    editing &&
    initialState !== null &&
    (fields.name !== initialState.fields.name ||
      fields.phone !== initialState.fields.phone ||
      fields.workEmail !== initialState.fields.workEmail ||
      fields.registrationNumber !== initialState.fields.registrationNumber ||
      (org?.id ?? '') !== (initialState.org?.id ?? '') ||
      (sector?.id ?? '') !== (initialState.sector?.id ?? ''));

  function startEdit() {
    setError('');
    setSuccess('');
    setInitialState({ fields: { ...fields }, org, sector });
    setEditing(true);
  }

  function revertAndLock() {
    if (initialState) {
      setFields({ ...initialState.fields });
      setOrg(initialState.org);
      setSector(initialState.sector);
    }
    setDiscardOpen(false);
    setEditing(false);
    setError('');
  }

  function requestCancel() {
    if (isDirty) {
      setDiscardOpen(true);
      return;
    }
    revertAndLock();
  }

  function requestSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing || !isDirty || busy) return;
    if (!org || !sector) {
      setError('Selecione o órgão e o setor de atuação antes de salvar.');
      return;
    }
    setError('');
    setConfirmSaveOpen(true);
  }

  async function confirmSave() {
    if (!org || !sector || busy) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await api('/api/meu-cadastro/salvar', {
        ...fields,
        organizationId: org.id,
        sectorId: sector.id,
      });
      setInitialState({ fields: { ...fields }, org, sector });
      setConfirmSaveOpen(false);
      setEditing(false);
      const msg = 'Cadastro salvo com sucesso.';
      setSuccess(msg);
      onToast(msg);
    } catch (err) {
      setConfirmSaveOpen(false);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article id="sec-cadastro" className="v4-card">
      <div className="v4-card-head">
        <div className="v4-card-title-group">
          <span className="v4-accent-bar" aria-hidden="true" />
          <h2 className="v4-profile-card-title">Meu cadastro</h2>
        </div>
        {ready && !editing && (
          <button
            type="button"
            className="v4-btn-secondary"
            style={{ padding: '6px 12px', fontSize: '13px', color: 'var(--v4-primary)' }}
            onClick={startEdit}
          >
            <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '17px' }}>
              edit
            </span>
            <span>Editar</span>
          </button>
        )}
      </div>

      <ErrorNotice message={error} />
      <Success message={success} />

      {!ready && !error ? (
        <p className="v4-event-meta" role="status">
          Carregando seu cadastro…
        </p>
      ) : (
        <form onSubmit={requestSave} className="v4-form-grid-12">
          <div className="v4-col-6 v4-form-field">
            <label htmlFor="sec-cad-nome">Nome completo</label>
            <input
              id="sec-cad-nome"
              className={`v4-field-input${editing ? ' is-editing' : ''}`}
              disabled={!editing}
              required
              minLength={3}
              maxLength={150}
              value={fields.name}
              onChange={(e) => setFields({ ...fields, name: e.target.value })}
            />
          </div>

          <div className="v4-col-6 v4-form-field">
            <label htmlFor="sec-cad-tel">Telefone profissional</label>
            <PhoneInput
              id="sec-cad-tel"
              className={`v4-field-input is-mono${editing ? ' is-editing' : ''}`}
              disabled={!editing}
              required
              value={fields.phone}
              onValueChange={(next) => setFields({ ...fields, phone: next })}
            />
          </div>

          <div className="v4-col-6 v4-form-field">
            <label htmlFor="sec-cad-mail">E-mail institucional</label>
            <input
              id="sec-cad-mail"
              className={`v4-field-input${editing ? ' is-editing' : ''}`}
              disabled={!editing}
              required
              type="email"
              maxLength={200}
              value={fields.workEmail}
              onChange={(e) => setFields({ ...fields, workEmail: e.target.value })}
            />
          </div>

          <div className="v4-col-6 v4-form-field">
            <label htmlFor="sec-cad-mat">Matrícula (se houver)</label>
            <input
              id="sec-cad-mat"
              className={`v4-field-input is-mono${editing ? ' is-editing' : ''}`}
              disabled={!editing}
              maxLength={40}
              value={fields.registrationNumber}
              onChange={(e) => setFields({ ...fields, registrationNumber: e.target.value })}
            />
          </div>

          {editing ? (
            <>
              <div className="v4-col-6">
                <SearchSelect<Organization>
                  label="Órgão de atuação"
                  endpoint="/api/meu-cadastro/orgaos"
                  value={org}
                  required
                  onChange={(v) => {
                    setOrg(v);
                    setSector(null);
                  }}
                  getLabel={(v) => (v.code ? v.code + ' · ' + v.name : v.name)}
                />
              </div>

              <div className="v4-col-6">
                {org ? (
                  <SearchSelect<Sector>
                    key={org.id}
                    label="Setor de atuação"
                    endpoint={'/api/meu-cadastro/setores?organizationId=' + org.id}
                    value={sector}
                    required
                    onChange={setSector}
                    getLabel={(v) => v.name}
                  />
                ) : (
                  <div className="v4-form-field">
                    <label>Setor de atuação</label>
                    <div className="v4-field-input" style={{ color: 'var(--v4-outline)' }}>
                      Selecione o órgão primeiro
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="v4-col-6 v4-form-field">
                <label htmlFor="sec-cad-org-ro">Órgão de atuação</label>
                <input
                  id="sec-cad-org-ro"
                  className="v4-field-input"
                  disabled
                  value={org ? (org.code ? `${org.code} · ${org.name}` : org.name) : 'Não informado'}
                />
              </div>

              <div className="v4-col-6 v4-form-field">
                <label htmlFor="sec-cad-sec-ro">Setor de atuação</label>
                <input
                  id="sec-cad-sec-ro"
                  className="v4-field-input"
                  disabled
                  value={sector?.name || 'Não informado'}
                />
              </div>
            </>
          )}

          {editing && (
            <div
              className="v4-col-12"
              style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '4px' }}
            >
              <button
                type="button"
                className="v4-btn-secondary"
                disabled={busy}
                onClick={requestCancel}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="v4-btn-primary"
                disabled={busy || !isDirty}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  save
                </span>
                <span>{busy ? 'Salvando…' : 'Salvar cadastro'}</span>
              </button>
            </div>
          )}
        </form>
      )}

      {confirmSaveOpen && (
        <div
          className="v4-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="v4-myprof-confirm-title"
        >
          <div className="v4-confirm-sheet">
            <div className="v4-ficha-header-card">
              <span className="v4-route-icon" aria-hidden="true">
                <span className="material-symbols-outlined">help</span>
              </span>
              <h2 id="v4-myprof-confirm-title" className="v4-agenda-row-title">
                Salvar meu cadastro
              </h2>
            </div>
            <p className="v4-event-meta">Confirma a atualização dos seus dados cadastrais?</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="v4-btn-secondary"
                disabled={busy}
                onClick={() => setConfirmSaveOpen(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="v4-btn-primary"
                disabled={busy}
                onClick={() => void confirmSave()}
              >
                {busy ? 'Salvando…' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {discardOpen && (
        <div
          className="v4-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="v4-myprof-discard-title"
        >
          <div className="v4-confirm-sheet">
            <div className="v4-ficha-header-card">
              <span className="v4-warning-badge" aria-hidden="true">
                <span className="material-symbols-outlined">warning</span>
              </span>
              <h2 id="v4-myprof-discard-title" className="v4-agenda-row-title">
                Descartar alterações?
              </h2>
            </div>
            <p className="v4-event-meta">
              Você editou dados do seu cadastro. Se cancelar agora, as informações alteradas serão
              perdidas.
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
                onClick={revertAndLock}
              >
                Descartar alterações
              </button>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

function EmbeddedMySessions({
  authMode,
  onCurrentEnded,
  onToast,
}: {
  authMode: Session['authMode'];
  onCurrentEnded?: () => Promise<void>;
  onToast: (message: string) => void;
}) {
  const [revision, setRevision] = useState(0);
  const [target, setTarget] = useState<AccessSession | 'others' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reauth, setReauth] = useState(false);
  const result = usePagedSearch<AccessSession>('/api/sessoes', revision);

  const currentSession = result.items.find((s) => s.is_current) ?? null;
  const otherSessions = result.items.filter((s) => !s.is_current);

  const authBadge =
    authMode === 'ldap'
      ? 'LDAP ATI · Ativo'
      : authMode === 'oidc'
        ? 'OIDC · Ativo'
        : authMode === 'development'
          ? 'Ambiente de testes'
          : 'Conta Padrão · Ativo';

  async function confirmEnd() {
    if (!target || busy) return;
    setBusy(true);
    setError('');
    try {
      const path =
        target === 'others'
          ? '/api/sessoes/outras/encerrar'
          : `/api/sessoes/${target.id}/encerrar`;
      const r = await api<{ currentSession?: boolean; closedSessions?: number }>(path, {});
      setTarget(null);
      setRevision((v) => v + 1);
      onToast(
        r.currentSession
          ? 'Sessão encerrada.'
          : `${r.closedSessions ?? 1} sessão(ões) encerrada(s).`,
      );
      if (r.currentSession && onCurrentEnded) await onCurrentEnded();
    } catch (e) {
      setError((e as Error).message);
      setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
    } finally {
      setBusy(false);
    }
  }

  return (
    <article id="sec-sessoes" className="v4-card">
      <div className="v4-card-head">
        <div className="v4-card-title-group">
          <span className="v4-accent-bar" aria-hidden="true" />
          <h2 className="v4-profile-card-title">Minhas sessões</h2>
        </div>
        <span className="v4-pill-tonal">{authBadge}</span>
      </div>

      <ErrorNotice message={result.error || (!target ? error : '')} />

      {result.loading && !result.items.length ? (
        <p className="v4-event-meta" role="status">
          Carregando sessões…
        </p>
      ) : (
        <>
          {currentSession && (
            <div className="v4-session-current">
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                <span
                  className="material-symbols-outlined"
                  aria-hidden="true"
                  style={{ fontSize: '24px', color: 'var(--v4-primary)', flexShrink: 0 }}
                >
                  computer
                </span>
                <div className="v4-event-info">
                  <span className="v4-event-name">
                    Sessão atual · {currentSession.organization_name || 'Área pessoal'}
                  </span>
                  <span className="v4-mono-meta">
                    Entrada: {formatDate(currentSession.created_at)} · Expira:{' '}
                    {formatDate(currentSession.expires_at)}
                  </span>
                </div>
              </div>
              <span className="v4-acc-pill-origin">Ativa agora</span>
            </div>
          )}

          {otherSessions.map((s) => (
            <div key={s.id} className="v4-session-other">
              <div className="v4-event-info">
                <span className="v4-event-name" style={{ fontSize: '13.5px' }}>
                  {s.organization_name || 'Sem vínculo selecionado'}
                  {s.role ? ` · ${roleLabel[s.role]}` : ''}
                </span>
                <span className="v4-mono-meta">
                  Entrada: {formatDate(s.created_at)} · Expira: {formatDate(s.expires_at)}
                </span>
              </div>
              <button
                type="button"
                className="v4-btn-danger-outline"
                style={{ padding: '6px 10px' }}
                onClick={() => {
                  setError('');
                  setReauth(false);
                  setTarget(s);
                }}
              >
                Encerrar
              </button>
            </div>
          ))}

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              paddingTop: '4px',
            }}
          >
            <span className="v4-event-meta">
              {otherSessions.length === 0
                ? 'Nenhuma outra sessão ativa detectada.'
                : `${otherSessions.length} outra(s) sessão(ões) não expirada(s).`}
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <button
                type="button"
                className="v4-btn-secondary"
                onClick={() => setRevision((v) => v + 1)}
              >
                Atualizar
              </button>
              <button
                type="button"
                className="v4-btn-secondary"
                onClick={() => {
                  setError('');
                  setReauth(false);
                  setTarget('others');
                }}
              >
                Encerrar outras sessões
              </button>
            </div>
          </div>
        </>
      )}

      {target && (
        <Modal
          title={target === 'others' ? 'Encerrar outras sessões?' : 'Encerrar esta sessão?'}
          onClose={() => {
            if (!busy) setTarget(null);
          }}
        >
          <ErrorNotice message={error} />
          <Reauthentication needed={reauth} authMode={authMode} />
          <p style={{ margin: '0 0 14px', fontSize: '14px', color: 'var(--v4-on-surface-variant)' }}>
            {target === 'others'
              ? 'Esta sessão continuará aberta. Todas as outras sessões desta conta no PRGD serão desconectadas.'
              : 'Essa sessão será desconectada imediatamente; sua conta e vínculos continuam preservados.'}
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button
              type="button"
              className="v4-btn-secondary"
              disabled={busy}
              onClick={() => setTarget(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="v4-btn-primary"
              disabled={busy}
              onClick={() => void confirmEnd()}
            >
              {busy ? 'Encerrando…' : 'Confirmar encerramento'}
            </button>
          </div>
        </Modal>
      )}
    </article>
  );
}

function EmbeddedAuditSection() {
  const [q, setQ] = useState('');
  const [action, setAction] = useState('');
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [dateFilterReset, setDateFilterReset] = useState(0);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [showFull, setShowFull] = useState(false);
  const [detail, setDetail] = useState<Audit | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const query = new URLSearchParams({ q });
  if (action) query.set('action', action);
  if (organization) query.set('organizationId', organization.id);
  if (from && Number.isFinite(new Date(from).getTime()))
    query.set('from', new Date(from).toISOString());
  if (to && Number.isFinite(new Date(to).getTime())) query.set('to', new Date(to).toISOString());

  const result = usePagedSearch<Audit>('/api/auditoria?' + query.toString());

  async function openDetail(a: Audit) {
    setBusy(true);
    setError('');
    try {
      setDetail(await api<Audit>('/api/auditoria/' + a.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="sec-historico" className="v4-card">
      <div className="v4-card-head">
        <div className="v4-card-title-group">
          <span className="v4-accent-bar" aria-hidden="true" />
          <h2 className="v4-profile-card-title">Histórico de ações e auditoria</h2>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
          <span className="v4-mono-meta">Últimos registros</span>
          <button
            type="button"
            className="v4-btn-secondary"
            style={{ padding: '6px 12px', fontSize: '12.5px' }}
            aria-expanded={showFull}
            onClick={() => setShowFull((open) => !open)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              {showFull ? 'expand_less' : 'tune'}
            </span>
            <span>{showFull ? 'Recolher filtros e tabela' : 'Filtrar histórico completo'}</span>
          </button>
        </div>
      </div>

      <ErrorNotice message={error || result.error} />

      {/* 3-col Stitch highlight cards */}
      {result.items.length > 0 && (
        <div className="v4-audit-grid-3">
          {result.items.slice(0, 3).map((item) => {
            const cat = auditCategory(item.action);
            return (
              <button
                key={item.id}
                type="button"
                className="v4-audit-card"
                disabled={busy}
                onClick={() => void openDetail(item)}
              >
                <div className="v4-audit-card-top">
                  <span className={cat.cls}>{cat.label}</span>
                  <span className="v4-mono-meta">{formatDate(item.created_at)}</span>
                </div>
                <span className="v4-event-name" style={{ fontSize: '14px' }}>
                  {actionLabels[item.action] || item.action}
                </span>
                <span className="v4-event-meta">
                  {[item.actor_name || 'Operação técnica', item.organization_name || 'PRGD']
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {result.loading && !result.items.length && (
        <p className="v4-event-meta" role="status">
          Carregando histórico de ações…
        </p>
      )}

      {!result.loading && !result.error && !result.items.length && (
        <Empty>Nenhum registro encontrado para estes filtros.</Empty>
      )}

      {/* Expandable full filters + complete audit table */}
      {showFull && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', paddingTop: '8px', borderTop: '1px solid var(--v4-outline-variant)' }}>
          <div className="v4-doe-filters-drawer" style={{ borderTop: 0, paddingTop: 0 }}>
            <div className="v4-doe-filter-field">
              <label htmlFor="sec-aud-q">Buscar responsável ou pessoa</label>
              <input
                id="sec-aud-q"
                type="search"
                className="v4-field-input"
                maxLength={100}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Digite parte do nome..."
              />
            </div>

            <div className="v4-doe-filter-field">
              <label htmlFor="sec-aud-act">Ação registrada</label>
              <span className="v4-doe-select-wrap">
                <select
                  id="sec-aud-act"
                  className="v4-doe-select"
                  value={action}
                  onChange={(e) => setAction(e.target.value)}
                >
                  <option value="">Todas as ações</option>
                  {Object.entries(actionLabels).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
                <span className="material-symbols-outlined" aria-hidden="true">
                  expand_more
                </span>
              </span>
            </div>

            <div className="v4-doe-filter-field">
              <label>
                Desde
                <DateInput withTime key={`f-${dateFilterReset}`} value={from} onValueChange={setFrom} />
              </label>
            </div>

            <div className="v4-doe-filter-field">
              <label>
                Até
                <DateInput withTime key={`t-${dateFilterReset}`} value={to} onValueChange={setTo} />
              </label>
            </div>

            <div className="v4-doe-filter-field">
              <SearchSelect
                label="Órgão de referência"
                endpoint="/api/orgaos"
                value={organization}
                getLabel={(o) => o.code + ' · ' + o.name}
                onChange={setOrganization}
                emptyLabel="Todos os órgãos"
              />
            </div>

            <div className="v4-doe-filter-field" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="v4-btn-secondary"
                onClick={() => {
                  setQ('');
                  setAction('');
                  setOrganization(null);
                  setDateFilterReset((r) => r + 1);
                  setFrom('');
                  setTo('');
                }}
              >
                Limpar filtros
              </button>
            </div>
          </div>

          {result.items.length > 0 && (
            <div className="v4-table-card">
              <div className="v4-doe-table-scroll">
                <table aria-label="Histórico completo de auditoria">
                  <thead>
                    <tr>
                      <th>Ação</th>
                      <th>Responsável</th>
                      <th>Pessoa / registro</th>
                      <th>Data e hora</th>
                      <th>Detalhes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.items.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <strong>{actionLabels[a.action] || a.action}</strong>
                          <div className="v4-event-meta">
                            {a.organization_name || 'Sem órgão de referência'}
                          </div>
                        </td>
                        <td>{a.actor_name || 'Operação técnica'}</td>
                        <td>{a.person_name || a.resource_type}</td>
                        <td className="v4-mono-meta">{formatDate(a.created_at)}</td>
                        <td>
                          <button
                            type="button"
                            className="v4-text-link"
                            disabled={busy}
                            onClick={() => void openDetail(a)}
                          >
                            Ver detalhes
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {result.nextOffset !== null && (
            <button
              type="button"
              className="v4-btn-secondary"
              style={{ width: 'fit-content' }}
              disabled={result.loading}
              onClick={result.loadMore}
            >
              Carregar mais registros
            </button>
          )}
        </div>
      )}

      {detail && (
        <Modal title="Detalhes da ação" onClose={() => setDetail(null)}>
          <dl className="permission-summary">
            <dt>Ação</dt>
            <dd>{actionLabels[detail.action] || detail.action}</dd>
            <dt>Responsável</dt>
            <dd>{detail.actor_name || 'Operação técnica'}</dd>
            <dt>Pessoa</dt>
            <dd>{detail.person_name || 'Não informada neste registro'}</dd>
            <dt>Data e hora</dt>
            <dd>{formatDate(detail.created_at)}</dd>
            <dt>Órgão de referência</dt>
            <dd>{detail.organization_name || 'Sem órgão de referência'}</dd>
            {typeof detail.details.reason === 'string' && (
              <>
                <dt>Motivo registrado</dt>
                <dd>{detail.details.reason}</dd>
              </>
            )}
            {typeof detail.details.closedSessions === 'number' && (
              <>
                <dt>Sessões encerradas</dt>
                <dd>{detail.details.closedSessions}</dd>
              </>
            )}
          </dl>
          <details className="account-technical">
            <summary>Dados técnicos do registro</summary>
            <dl className="permission-summary">
              <dt>Identificador da ação</dt>
              <dd>{detail.id}</dd>
              <dt>Registro afetado</dt>
              <dd>
                {detail.resource_type} · {detail.resource_id}
              </dd>
            </dl>
            <pre className="audit-data">{JSON.stringify(detail.details, null, 2)}</pre>
          </details>
        </Modal>
      )}
    </section>
  );
}

export default function AccessSecurityHubV4({
  ctx,
  personId,
  authMode,
  passwordLogin,
  initialSection = 'contas',
  onRefreshAccess,
  onNavigate,
}: {
  ctx: Context;
  personId: string;
  authMode: Session['authMode'];
  passwordLogin?: boolean;
  initialSection?: SectionKey;
  onRefreshAccess?: () => Promise<void>;
  onNavigate?: (view: string, subHash?: string) => void;
}) {
  const [subView, setSubView] = useState<'hub' | 'reviews' | 'memberships'>('hub');
  const [originFilter, setOriginFilter] = useState<OriginFilter>('all');
  const [q, setQ] = useState('');
  const [accessProfile, setAccessProfile] = useState('');
  const [revision, setRevision] = useState(0);
  const [selectedId, setSelectedId] = useState('');
  const [invite, setInvite] = useState<true | { id: string; email: string } | null>(null);
  const [monitor, setMonitor] = useState<{ id: string; name: string } | null>(null);
  const [permissionPerson, setPermissionPerson] = useState('');
  const [sessionsAccount, setSessionsAccount] = useState<AccessAccount | null>(null);
  const [detail, setDetail] = useState<AccountDetails | null>(null);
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

  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3400);
  }

  function scrollToSection(sectionId: string) {
    setSubView('hub');
    requestAnimationFrame(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  useEffect(() => {
    const map: Record<SectionKey, string> = {
      contas: 'sec-contas',
      auditoria: 'sec-historico',
      cadastro: 'sec-cadastro',
      sessoes: 'sec-sessoes',
    };
    if (initialSection !== 'contas') {
      scrollToSection(map[initialSection]);
    }
  }, [initialSection]);

  const query = new URLSearchParams({ q });
  if (accessProfile) query.set('accessProfile', accessProfile);
  const result = usePagedSearch<AccessAccount>('/api/contas?' + query.toString(), revision);

  const ldapCount = result.items.filter((a) => originInfo(a).key === 'ldap').length;
  const padraoCount = result.items.filter((a) => originInfo(a).key === 'padrao').length;
  const blockedCount = result.items.filter((a) => a.status === 'blocked').length;

  const filteredItems = result.items.filter((a) => {
    if (originFilter === 'ldap') return originInfo(a).key === 'ldap';
    if (originFilter === 'padrao') return originInfo(a).key === 'padrao';
    if (originFilter === 'blocked') return a.status === 'blocked';
    return true;
  });

  const activeAccount =
    filteredItems.find((a) => a.person_id === selectedId) ?? filteredItems[0] ?? null;

  function clearNotice() {
    setError('');
    setSuccess('');
    setReauth(false);
  }

  async function openDetails(account: AccessAccount) {
    clearNotice();
    setBusy(true);
    try {
      setDetail(await api<AccountDetails>('/api/contas/' + account.person_id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function unifyAccounts(data: FormData) {
    const pair = detail?.consolidation;
    if (!pair?.keepId || busy) return;
    setBusy(true);
    clearNotice();
    try {
      await api('/api/contas/' + pair.sourceId + '/unificar', {
        targetId: pair.targetId,
        keepId: pair.keepId,
        reason: inputValue(data, 'reason'),
        confirmed: data.has('confirmed'),
      });
      setDetail(null);
      const msg = 'Contas unificadas com sucesso.';
      setSuccess(msg);
      showToast(msg);
      setRevision((r) => r + 1);
    } catch (e) {
      setError((e as Error).message);
      setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(data: FormData) {
    if (!action || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/contas/' + action.account.person_id + '/' + action.operation, {
        reason: inputValue(data, 'reason'),
      });
      const msg =
        action.operation === 'bloquear'
          ? 'Conta bloqueada e sessões encerradas.'
          : 'Conta reativada com sucesso.';
      setSuccess(msg);
      showToast(msg);
      setAction(null);
      setReauth(false);
      setRevision((r) => r + 1);
    } catch (e) {
      setError((e as Error).message);
      setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
    } finally {
      setBusy(false);
    }
  }

  const notice = (
    <>
      <ErrorNotice message={error} />
      {reauth &&
        (authMode === 'development' ? (
          <p className="field-help">
            Feche esta janela, saia e entre novamente como administrador. Depois repita a operação.
          </p>
        ) : (
          <a className="v4-btn-secondary" href="/auth/login?reauth=1">
            Confirmar novamente minha identidade
          </a>
        ))}
    </>
  );

  return (
    <div className="v4-sec-hub">
      {/* Clean Editorial Header */}
      <header className="v4-editorial-header">
        <div className="v4-editorial-left">
          <div className="v4-editorial-badges">
            <span className="v4-pill-tonal">
              Governança · {authMode === 'ldap' ? 'LDAP ativo' : 'Sessão segura'}
            </span>
            <span className="v4-role-label">Acessos e segurança</span>
          </div>
          <h1 className="v4-editorial-title">Acessos e segurança</h1>
          <p className="v4-editorial-subtitle">
            Gerencie contas, perfis de permissão por módulo, cadastro pessoal, sessões ativas e
            histórico de auditoria em um só lugar.
          </p>
        </div>

        <div className="v4-editorial-actions">
          {passwordLogin && (
            <button
              type="button"
              className="v4-btn-secondary"
              onClick={() => {
                clearNotice();
                setInvite(true);
              }}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                mail
              </span>
              <span>Criar usuário padrão</span>
            </button>
          )}
          {ctx.role === 'admin' && authMode !== 'google' && (
            <button
              type="button"
              className="v4-btn-primary"
              onClick={() => {
                clearNotice();
                onNavigate?.('acessos-nova');
              }}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                person_add
              </span>
              <span>Nova conta</span>
            </button>
          )}
        </div>
      </header>

      {/* Sub-view Switcher (Hub Unificado / Revisões de acesso / Histórico de vínculos) */}
      <div className="v4-doe-subtabs" role="tablist" aria-label="Visões de acessos e segurança">
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'hub'}
          className={`v4-doe-subtab${subView === 'hub' ? ' active' : ''}`}
          onClick={() => {
            setSubView('hub');
            setRevision((v) => v + 1);
          }}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            shield_person
          </span>
          <span>Contas e segurança</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'reviews'}
          className={`v4-doe-subtab${subView === 'reviews' ? ' active' : ''}`}
          onClick={() => setSubView('reviews')}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            fact_check
          </span>
          <span>Revisões de acesso</span>
        </button>
        {ctx.role === 'admin' && (
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'memberships'}
            className={`v4-doe-subtab${subView === 'memberships' ? ' active' : ''}`}
            onClick={() => setSubView('memberships')}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              badge
            </span>
            <span>Histórico de vínculos</span>
          </button>
        )}
      </div>

      {subView === 'reviews' ? (
        <AccessReviews ctx={ctx} authMode={authMode} />
      ) : subView === 'memberships' && ctx.role === 'admin' ? (
        <Memberships personId={personId} authMode={authMode} />
      ) : (
        <>
          <Success message={success} />
          {!action && !detail && notice}

          {/* Quick Jump + Filter Pills + Search */}
          <section className="v4-doe-control-card" aria-label="Filtros e atalhos de segurança">
            <div className="v4-doe-control-row">
              <div className="v4-sec-toolbar-pills">
                <button
                  type="button"
                  className={`v4-sec-filter-pill${originFilter === 'all' ? ' active' : ''}`}
                  aria-pressed={originFilter === 'all'}
                  onClick={() => setOriginFilter('all')}
                >
                  Todas ({result.items.length})
                </button>
                <button
                  type="button"
                  className={`v4-sec-filter-pill${originFilter === 'ldap' ? ' active' : ''}`}
                  aria-pressed={originFilter === 'ldap'}
                  onClick={() => setOriginFilter('ldap')}
                >
                  Autenticados LDAP ({ldapCount})
                </button>
                <button
                  type="button"
                  className={`v4-sec-filter-pill${originFilter === 'padrao' ? ' active' : ''}`}
                  aria-pressed={originFilter === 'padrao'}
                  onClick={() => setOriginFilter('padrao')}
                >
                  Padrão · Perfil ({padraoCount})
                </button>
                <button
                  type="button"
                  className={`v4-sec-filter-pill${originFilter === 'blocked' ? ' active' : ''}`}
                  aria-pressed={originFilter === 'blocked'}
                  onClick={() => setOriginFilter('blocked')}
                >
                  Bloqueadas ({blockedCount})
                </button>

                <span className="v4-sec-divider" aria-hidden="true" />

                <button
                  type="button"
                  className="v4-sec-jump-pill"
                  onClick={() => scrollToSection('sec-permissoes')}
                >
                  Matriz de permissões
                </button>
                <button
                  type="button"
                  className="v4-sec-jump-pill"
                  onClick={() => scrollToSection('sec-cadastro')}
                >
                  Cadastro &amp; Sessões
                </button>
                <button
                  type="button"
                  className="v4-sec-jump-pill"
                  onClick={() => scrollToSection('sec-historico')}
                >
                  Auditoria
                </button>
              </div>

              <div className="v4-doe-control-right">
                <span className="v4-doe-select-wrap" style={{ width: '175px' }}>
                  <select
                    aria-label="Filtrar por perfil"
                    className="v4-doe-select"
                    value={accessProfile}
                    onChange={(e) => setAccessProfile(e.target.value)}
                  >
                    <option value="">Todos os perfis</option>
                    {Object.entries(activeProfileLabels).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    expand_more
                  </span>
                </span>

                <div className="v4-doe-search-wrap">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    search
                  </span>
                  <input
                    type="search"
                    className="v4-doe-search-input"
                    aria-label="Buscar conta por nome ou e-mail"
                    value={q}
                    maxLength={100}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Buscar login, nome ou e-mail..."
                  />
                </div>
              </div>
            </div>
          </section>

          <ErrorNotice message={result.error} />

          {/* Block 1: Contas & Usuários Autenticados LDAP + Sticky Inspector (8+4) */}
          <section id="sec-contas" className="v4-bento-grid" aria-busy={result.loading}>
            {/* Left (8 cols) */}
            <div className="v4-agenda-list">
              <div className="v4-sec-list-head">
                <h2 className="v4-profile-card-title">
                  Usuários autenticados LDAP e contas padrão
                </h2>
                <span className="v4-event-meta">
                  Clique para alterar perfil, consultar detalhes, sessões ou monitorar stakeholder
                </span>
              </div>

              {filteredItems.map((account) => {
                const selected = activeAccount?.person_id === account.person_id;
                const origin = originInfo(account);
                const roleBadge = primaryProfileBadge(account);
                return (
                  <button
                    key={account.person_id}
                    type="button"
                    className={`v4-acc-card${selected ? ' is-selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => setSelectedId(account.person_id)}
                  >
                    <div className="v4-org-card-left">
                      <span className="v4-acc-avatar" aria-hidden="true">
                        {initialsOf(account.full_name)}
                      </span>
                      <div className="v4-event-info">
                        <div className="v4-org-title-row">
                          <span className="v4-event-name">{account.full_name}</span>
                          <span className="v4-acc-pill-origin">{origin.short}</span>
                          <span className={roleBadge.cls}>{roleBadge.label}</span>
                        </div>
                        <span className="v4-event-meta">
                          {primaryEmail(account)} · {account.valid_memberships}{' '}
                          {account.valid_memberships === 1 ? 'vínculo válido' : 'vínculos válidos'} ·{' '}
                          {account.active_sessions}{' '}
                          {account.active_sessions === 1 ? 'sessão ativa' : 'sessões ativas'}
                        </span>
                      </div>
                    </div>
                    <span
                      className="material-symbols-outlined"
                      aria-hidden="true"
                      style={{ color: selected ? 'var(--v4-primary)' : 'var(--v4-outline)', flexShrink: 0 }}
                    >
                      chevron_right
                    </span>
                  </button>
                );
              })}

              {result.loading && (
                <div className="v4-empty-card" role="status">
                  <p className="v4-event-meta">Carregando contas de acesso…</p>
                </div>
              )}

              {!result.loading && !result.error && !filteredItems.length && (
                <div className="v4-empty-card">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    manage_accounts
                  </span>
                  <strong>Nenhuma conta encontrada para estes filtros</strong>
                  <p className="v4-event-meta">
                    Altere o filtro de origem ou limpe a busca para visualizar todas as contas.
                  </p>
                </div>
              )}

              {result.nextOffset !== null && (
                <button
                  type="button"
                  className="v4-btn-secondary"
                  disabled={result.loading}
                  onClick={result.loadMore}
                >
                  Carregar mais contas
                </button>
              )}
            </div>

            {/* Right (4 cols): Sticky Perfil e Permissões Inspector */}
            {activeAccount && (
              <aside className="v4-inspector" aria-label="Perfil e permissões">
                <div className="v4-inspector-head">
                  <div className="v4-inspector-head-title">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      shield_person
                    </span>
                    <span>Perfil e permissões</span>
                  </div>
                  <span className="v4-inspector-status">{originInfo(activeAccount).full}</span>
                </div>

                <div className="v4-inspector-body">
                  <div className="v4-ficha-header-card">
                    <div className="v4-acc-avatar is-solid" aria-hidden="true">
                      {initialsOf(activeAccount.full_name)}
                    </div>
                    <div className="v4-event-info">
                      <h3 className="v4-profile-card-title" style={{ fontSize: '17px' }}>
                        {activeAccount.full_name}
                      </h3>
                      <span className="v4-event-meta">{primaryEmail(activeAccount)}</span>
                      <span className="v4-mono-meta" style={{ color: 'var(--v4-primary)' }}>
                        {activeAccount.status === 'active'
                          ? activeAccount.invitation_pending
                            ? 'Aguardando primeiro acesso'
                            : 'Conta liberada'
                          : 'Conta bloqueada no PRGD'}
                      </span>
                    </div>
                  </div>

                  <div className="v4-ficha-kv">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <span className="v4-ficha-kv-label" style={{ fontWeight: 600 }}>
                        Perfil de acesso ativo
                      </span>
                      <AccessBadges
                        status={activeAccount.access_status}
                        profiles={activeAccount.access_profiles}
                      />
                    </div>

                    <div className="v4-perm-list">
                      <span className="v4-role-label" style={{ fontSize: '12px' }}>
                        Permissões efetivas por módulo
                      </span>
                      {modulePermissionsFor(activeAccount).map((perm) => (
                        <div className="v4-perm-row" key={perm.label}>
                          <span>{perm.label}</span>
                          <span
                            className={`v4-perm-state ${perm.allowed ? 'is-allowed' : 'is-restricted'}`}
                          >
                            <span className="material-symbols-outlined" aria-hidden="true">
                              {perm.allowed ? 'check_circle' : 'lock'}
                            </span>
                            <span>{perm.level}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="v4-ficha-btn-stack">
                    {activeAccount.person_id !== personId ? (
                      <button
                        type="button"
                        className="v4-btn-primary"
                        style={{ width: '100%', justifyContent: 'center' }}
                        disabled={busy}
                        onClick={() => setPermissionPerson(activeAccount.person_id)}
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">
                          admin_panel_settings
                        </span>
                        <span>
                          {ctx.role === 'admin'
                            ? 'Alterar perfil e vínculos'
                            : 'Solicitar alteração de perfil'}
                        </span>
                      </button>
                    ) : (
                      <div className="v4-empty-box" style={{ padding: '10px' }}>
                        Sua conta · alterações de perfil exigem outro administrador.
                      </div>
                    )}

                    <div className="v4-ficha-btn-row">
                      <button
                        type="button"
                        className="v4-btn-secondary"
                        style={{ justifyContent: 'center', fontSize: '12.5px', padding: '8px 10px' }}
                        disabled={busy}
                        onClick={() => void openDetails(activeAccount)}
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">
                          badge
                        </span>
                        <span>Detalhes</span>
                      </button>

                      <button
                        type="button"
                        className="v4-btn-secondary"
                        style={{ justifyContent: 'center', fontSize: '12.5px', padding: '8px 10px' }}
                        onClick={() => {
                          clearNotice();
                          setMonitor({
                            id: activeAccount.person_id,
                            name: activeAccount.full_name,
                          });
                        }}
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">
                          groups
                        </span>
                        <span>Stakeholder</span>
                      </button>
                    </div>

                    {ctx.role === 'admin' && (
                      <div className="v4-ficha-btn-row">
                        <button
                          type="button"
                          className="v4-btn-secondary"
                          style={{
                            justifyContent: 'center',
                            fontSize: '12.5px',
                            padding: '8px 10px',
                          }}
                          disabled={busy}
                          onClick={() => setSessionsAccount(activeAccount)}
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">
                            devices
                          </span>
                          <span>Sessões ({activeAccount.active_sessions})</span>
                        </button>

                        {activeAccount.person_id !== personId && (
                          <button
                            type="button"
                            className={
                              activeAccount.status === 'active'
                                ? 'v4-btn-danger-outline'
                                : 'v4-btn-secondary'
                            }
                            style={{
                              justifyContent: 'center',
                              fontSize: '12.5px',
                              padding: '8px 10px',
                            }}
                            disabled={busy}
                            onClick={() => {
                              clearNotice();
                              setAction({
                                account: activeAccount,
                                operation:
                                  activeAccount.status === 'active' ? 'bloquear' : 'reativar',
                              });
                            }}
                          >
                            {activeAccount.status === 'active' ? 'Bloquear conta' : 'Reativar conta'}
                          </button>
                        )}
                      </div>
                    )}

                    {passwordLogin &&
                      activeAccount.invitation_pending &&
                      activeAccount.password_email &&
                      activeAccount.status === 'active' && (
                        <button
                          type="button"
                          className="v4-btn-tonal"
                          style={{ width: '100%' }}
                          onClick={() => {
                            clearNotice();
                            setInvite({
                              id: activeAccount.person_id,
                              email: activeAccount.password_email!,
                            });
                          }}
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">
                            forward_to_inbox
                          </span>
                          <span>Reenviar convite de primeiro acesso</span>
                        </button>
                      )}
                  </div>
                </div>
              </aside>
            )}
          </section>

          {/* Block 2: Matriz de Perfis e Permissões */}
          <section id="sec-permissoes" className="v4-matrix-card">
            <div className="v4-matrix-head">
              <div className="v4-card-title-group">
                <span className="v4-accent-bar" aria-hidden="true" />
                <div>
                  <h2 className="v4-profile-card-title">Matriz de perfis e permissões</h2>
                  <p className="v4-event-meta" style={{ margin: '2px 0 0' }}>
                    Visão consolidada do que cada perfil institucional pode visualizar, editar ou
                    aprovar na plataforma.
                  </p>
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                {onNavigate && (
                  <button
                    type="button"
                    className="v4-btn-primary"
                    onClick={() => onNavigate('acessos-perfis')}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      tune
                    </span>
                    <span>Configurar perfis</span>
                  </button>
                )}
                <button
                  type="button"
                  className="v4-btn-primary"
                  onClick={() => setSubView('reviews')}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    fact_check
                  </span>
                  <span>Revisões de acesso</span>
                </button>
              </div>
            </div>

            <div className="v4-doe-table-scroll">
              <table className="v4-matrix-table" aria-label="Matriz de perfis e permissões">
                <thead>
                  <tr>
                    <th>Módulo do sistema</th>
                    <th>Administrador PRGD</th>
                    <th>Equipe GRGD</th>
                    <th>Gestor de TIC</th>
                    <th>Acesso Inicial LDAP / Padrão</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <strong>Eventos, Locais e Inscrições</strong>
                    </td>
                    <td>
                      <span className="v4-acc-pill-origin">Total</span>
                    </td>
                    <td>
                      <span className="v4-acc-pill-role">Gerenciar</span>
                    </td>
                    <td>
                      <span className="v4-acc-pill-muted">Escopo órgão</span>
                    </td>
                    <td>
                      <span className="v4-acc-pill-role">Eventos públicos</span>
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Órgãos, Setores e Stakeholders</strong>
                    </td>
                    <td>
                      <span className="v4-acc-pill-origin">Total</span>
                    </td>
                    <td>
                      <span className="v4-acc-pill-role">Propor edição</span>
                    </td>
                    <td>
                      <span className="v4-acc-pill-muted">Leitura</span>
                    </td>
                    <td>
                      <span className="v4-acc-pill-muted">Restrito</span>
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Monitoramento DOE e Validação</strong>
                    </td>
                    <td>
                      <span className="v4-acc-pill-origin">Total</span>
                    </td>
                    <td>
                      <span className="v4-acc-pill-role">Conferência</span>
                    </td>
                    <td>
                      <span className="v4-acc-pill-muted">Restrito</span>
                    </td>
                    <td>
                      <span className="v4-acc-pill-muted">Restrito</span>
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Contas, Permissões e Auditoria</strong>
                    </td>
                    <td>
                      <span className="v4-acc-pill-origin">Total</span>
                    </td>
                    <td>
                      <span className="v4-acc-pill-role">Propor perfil</span>
                    </td>
                    <td>
                      <span className="v4-acc-pill-muted">Restrito</span>
                    </td>
                    <td>
                      <span className="v4-acc-pill-muted">Restrito</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* Block 3: Meu Cadastro + Minhas Sessões (6+6) */}
          <section className="v4-sec-split-6">
            <EmbeddedMyRegistration onToast={showToast} />
            <EmbeddedMySessions
              authMode={authMode}
              onCurrentEnded={onRefreshAccess}
              onToast={showToast}
            />
          </section>

          {/* Block 4: Histórico de Ações e Auditoria */}
          <EmbeddedAuditSection />
        </>
      )}

      {/* Existing Real Modals Preserved */}
      {invite && (
        <AccountInvitation
          authMode={authMode}
          resend={invite === true ? undefined : invite}
          onClose={() => setInvite(null)}
          onSaved={() => {
            setInvite(null);
            setSuccess('Convite enviado por e-mail.');
            showToast('Convite enviado por e-mail.');
            setRevision((v) => v + 1);
          }}
        />
      )}

      {monitor && (
        <MonitorStakeholder
          authMode={authMode}
          person={monitor}
          onClose={() => setMonitor(null)}
          onSaved={() => {
            setMonitor(null);
            setSuccess('Pessoa incluída em Stakeholders.');
            showToast('Pessoa incluída em Stakeholders.');
            setRevision((v) => v + 1);
          }}
        />
      )}

      {permissionPerson && (
        <PermissionChangeModal
          personId={permissionPerson}
          ctx={ctx}
          onClose={() => setPermissionPerson('')}
          onSaved={(s) => {
            setPermissionPerson('');
            setSuccess(s);
            showToast(s);
            setRevision((v) => v + 1);
          }}
        />
      )}

      {sessionsAccount && (
        <Modal
          title="Sessões da conta"
          onClose={() => {
            setSessionsAccount(null);
            setRevision((v) => v + 1);
          }}
        >
          <Sessions
            authMode={authMode}
            account={{
              id: sessionsAccount.person_id,
              name: sessionsAccount.full_name,
              self: sessionsAccount.person_id === personId,
            }}
          />
        </Modal>
      )}

      {detail && (
        <Modal title="Detalhes da conta de acesso" onClose={() => !busy && setDetail(null)}>
          {notice}
          <AccountSummaryDl account={detail} />
          <h3>Formas de acesso</h3>
          <dl className="permission-summary">
            {detail.login_methods?.includes('institutional') && (
              <>
                <dt>Institucional · LDAP</dt>
                <dd>{detail.institutional_email || 'Identidade ativa'}</dd>
              </>
            )}
            {detail.login_methods?.includes('password') && (
              <>
                <dt>Padrão · E-mail e senha</dt>
                <dd>
                  {detail.password_email}
                  {detail.invitation_pending && ' · Aguardando primeiro acesso'}
                </dd>
              </>
            )}
            {detail.login_methods?.includes('google') && (
              <>
                <dt>Institucional · Google</dt>
                <dd>{detail.google_email || 'Identidade ativa'}</dd>
              </>
            )}
            {detail.login_methods?.includes('development') && (
              <>
                <dt>Login de desenvolvimento</dt>
                <dd>Identidade ativa</dd>
              </>
            )}
            {!detail.login_methods?.length && <dd>Sem forma de acesso ativa.</dd>}
          </dl>
          {detail.consolidation && (
            <details className="account-technical">
              <summary>Unificar contas com o mesmo e-mail</summary>
              <p>
                <strong>{detail.consolidation.email}</strong>
              </p>
              {detail.consolidation.blocked && (
                <p className="notice">{detail.consolidation.blocked}</p>
              )}
              {detail.consolidation.keepId && (
                <Form busy={busy} onSubmit={unifyAccounts} submitLabel="Confirmar unificação">
                  <label>
                    <input type="checkbox" name="confirmed" required /> Confirmei que as contas são
                    da mesma pessoa
                  </label>
                  <label>
                    Motivo da unificação
                    <textarea name="reason" required minLength={5} maxLength={300} rows={2} />
                  </label>
                </Form>
              )}
            </details>
          )}
          {detail.identities && (
            <details className="account-technical">
              <summary>Identificação técnica do login</summary>
              {detail.identities.map((identity) => (
                <dl className="permission-summary" key={identity.id}>
                  <dt>Serviço de identidade</dt>
                  <dd>{identity.issuer}</dd>
                  <dt>Identificador estável</dt>
                  <dd>{identity.subject}</dd>
                  <dt>Identidade</dt>
                  <dd>{identity.active ? 'Ativa' : 'Inativa'}</dd>
                </dl>
              ))}
            </details>
          )}
        </Modal>
      )}

      {action && (
        <Modal
          title={
            action.operation === 'bloquear' ? 'Bloquear conta no PRGD' : 'Reativar conta no PRGD'
          }
          onClose={() => {
            if (!busy) setAction(null);
          }}
        >
          <AccountSummaryDl account={action.account} />
          {notice}
          <p className="field-help">
            {action.operation === 'bloquear'
              ? 'A pessoa não poderá entrar ou executar novas operações no PRGD. O cadastro, inscrições e vínculos serão preservados.'
              : 'Será necessário entrar novamente. A reativação não recupera sessões antigas nem permissões revogadas.'}
          </p>
          <Form
            busy={busy}
            onSubmit={changeStatus}
            submitLabel={
              action.operation === 'bloquear' ? 'Confirmar bloqueio' : 'Confirmar reativação'
            }
          >
            <label>
              Motivo da alteração
              <textarea
                name="reason"
                required
                minLength={3}
                maxLength={300}
                rows={3}
                placeholder="Registre o motivo, sem senhas ou códigos de acesso"
              />
            </label>
          </Form>
        </Modal>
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
