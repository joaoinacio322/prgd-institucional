import DoeWorkspace from './pages/DoeWorkspace';
import BrandLogo from './components/BrandLogo';
import Overview from './pages/Overview';
import atiLogo from './assets/ati-logo.png';
import { lazy, Suspense, useEffect, useState } from 'react';
const Venues = lazy(() => import('./pages/Venues'));
import { Settings } from 'lucide-react';
import { api, setCsrf } from './api';
import type { Session, Context, EffectivePermissions } from './types';
import { GovernmentBar, ErrorNotice, roleLabel } from './components/Interface';
import Access from './pages/Access';
import Catalogs from './pages/Catalogs';
import CatalogRevisions from './pages/CatalogRevisions';
import Events from './pages/Events';
import Stakeholders from './pages/Stakeholders';
import Registrations from './pages/Registrations';
import AttendanceReport from './pages/AttendanceReport';
import ParticipantsProfilesV4 from './pages/ParticipantsProfilesV4';
import ParticipantProfileDetailV4 from './pages/ParticipantProfileDetailV4';
import AccessSecurityHubV4 from './pages/AccessSecurityHubV4';
import AccountGrantV4 from './pages/AccountGrantV4';
import AccessProfilesMatrixV4 from './pages/AccessProfilesMatrixV4';
import SectorsV4 from './pages/SectorsV4';
import SectorCreateV4 from './pages/SectorCreateV4';
import OrganizationsSectorsTab from './pages/OrganizationsSectorsTab';
import FirstAccessLdapV4 from './pages/FirstAccessLdapV4';
import AgencyManagerHomeV4 from './pages/AgencyManagerHomeV4';
import SectorManagerHomeV4 from './pages/SectorManagerHomeV4';
import ParticipantHomeV4 from './pages/ParticipantHomeV4';
import {
  clearEventRegistrationDestination,
  eventRegistrationDestination,
} from './components/event-registration-destination';
import AttendanceProjection from './pages/AttendanceProjection';
import AttendanceLanding from './pages/AttendanceLanding';
import {
  attendanceDestination,
  clearAttendanceDestination,
} from './components/attendance-destination';
import WorkspaceLayout from './components/WorkspaceLayout';
import SidebarNavigation from './components/SidebarNavigation';

const DEFAULT_PARTICIPANT_PERMISSIONS: EffectivePermissions = {
  profileSlug: 'acesso-inicial-ldap',
  profileName: 'Somente Eventos',
  scope: 'public',
  homeView: 'participant',
  eventos: { view: true, edit: false, approve: false, export: false },
  checkin: { view: false, edit: false, approve: false, export: false },
  orgaos: { view: false, edit: false, approve: false, export: false },
  doe: { view: false, edit: false, approve: false, export: false },
  acessos: { view: false, edit: false, approve: false, export: false },
};

function participantIdFromHash(hash: string): string | null {
  const m = /^#participantes\/([0-9a-f-]{36})$/i.exec(hash.trim());
  return m ? m[1] : null;
}

function viewFromHash(hash: string): string | null {
  if (hash === '#primeiro-acesso') return 'primeiro-acesso';
  if (hash.startsWith('#eventos/')) return 'eventos';
  if (hash === '#eventos') return 'eventos';
  if (hash === '#minhas-inscricoes') return 'minhas-inscricoes';
  if (hash === '#inscricoes') return 'inscricoes';
  if (hash === '#relatorios') return 'relatorios';
  if (hash === '#participantes' || hash.startsWith('#participantes/')) return 'participantes';
  if (hash === '#acessos/nova-conta') return 'acessos-nova';
  if (hash === '#acessos/perfis') return 'acessos-perfis';
  if (hash === '#acessos') return 'contas';
  if (hash === '#setores/novo') return 'setores-novo';
  if (hash === '#setores/gerenciar') return 'setores-gerenciar';
  if (hash === '#setores') return 'setores';
  if (hash === '#stakeholders') return 'stakeholders';
  if (hash === '#revisoes') return 'revisoes';
  if (hash === '#orgaos') return 'orgaos';
  if (hash === '#locais') return 'locais';
  if (hash === '#cadastro') return 'cadastro';
  if (hash === '#sessoes') return 'sessoes';
  return null;
}

export default function App() {
  const [registrationTarget, setRegistrationTarget] = useState(eventRegistrationDestination);
  const [attendanceTarget, setAttendanceTarget] = useState(() =>
    registrationTarget ? null : attendanceDestination(),
  );
  const [session, setSession] = useState<Session | null>(null),
    [ctx, setCtx] = useState<Context | null>(null),
    [view, setView] = useState(() =>
      !registrationTarget ? (viewFromHash(location.hash) ?? 'overview') : 'overview',
    ),
    [selectedParticipantId, setSelectedParticipantId] = useState<string | null>(() =>
      !registrationTarget ? participantIdFromHash(location.hash) : null,
    ),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);

  async function reload() {
    setLoading(true);
    setError('');
    try {
      const s = await api<Session>('/api/session');
      setSession(s);
      setCsrf(s.csrfToken);
      setCtx(null);
      if (s.authenticated && s.memberships.some((m) => m.id === s.activeMembershipId)) {
        setCtx(await api<Context>('/api/me'));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const theme = localStorage.getItem('prgd-theme');
    if (theme) document.documentElement.dataset.theme = theme;
    void reload();
    function accessChanged() {
      setCtx(null);
      setView('overview');
      void reload();
    }
    function onHashChange() {
      const target = viewFromHash(location.hash);
      setSelectedParticipantId(participantIdFromHash(location.hash));
      if (target) setView(target);
    }
    window.addEventListener('prgd:access-changed', accessChanged);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('prgd:access-changed', accessChanged);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  useEffect(() => {
    if (!session?.authenticated || session.expiresInSeconds == null) return;
    const timer = window.setTimeout(
      () => window.dispatchEvent(new Event('prgd:access-changed')),
      Math.max(1, session.expiresInSeconds) * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [session]);

  useEffect(() => {
    if (session?.authenticated && registrationTarget) clearEventRegistrationDestination();
  }, [session?.authenticated, registrationTarget]);

  async function logout() {
    try {
      await api('/auth/logout', {});
      setRegistrationTarget(undefined);
      setView('overview');
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function choose(membershipId: string) {
    try {
      await api('/api/context', { membershipId });
      setRegistrationTarget(undefined);
      setView('overview');
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function navigate(value: string, subHash?: string) {
    if (value === 'eventos' && subHash) {
      history.replaceState(null, '', location.pathname + location.search + '#eventos/' + subHash);
      setSelectedParticipantId(null);
      window.dispatchEvent(new Event('hashchange'));
    } else if (value === 'participantes') {
      const hash = subHash ? `#participantes/${subHash}` : '#participantes';
      history.replaceState(null, '', location.pathname + location.search + hash);
      setSelectedParticipantId(subHash ?? null);
    } else if (value === 'relatorios') {
      history.replaceState(null, '', location.pathname + location.search + '#relatorios');
      setSelectedParticipantId(null);
    } else if (value === 'acessos-nova') {
      history.replaceState(null, '', location.pathname + location.search + '#acessos/nova-conta');
      setSelectedParticipantId(null);
    } else if (value === 'acessos-perfis') {
      history.replaceState(null, '', location.pathname + location.search + '#acessos/perfis');
      setSelectedParticipantId(null);
    } else if (value === 'contas') {
      history.replaceState(null, '', location.pathname + location.search + '#acessos');
      setSelectedParticipantId(null);
    } else if (value === 'setores-novo') {
      history.replaceState(null, '', location.pathname + location.search + '#setores/novo');
      setSelectedParticipantId(null);
    } else if (value === 'setores-gerenciar') {
      history.replaceState(null, '', location.pathname + location.search + '#setores/gerenciar');
      setSelectedParticipantId(null);
    } else if (value === 'setores') {
      history.replaceState(null, '', location.pathname + location.search + '#setores');
      setSelectedParticipantId(null);
    } else if (value === 'stakeholders') {
      history.replaceState(null, '', location.pathname + location.search + '#stakeholders');
      setSelectedParticipantId(null);
    } else if (value === 'revisoes') {
      history.replaceState(null, '', location.pathname + location.search + '#revisoes');
      setSelectedParticipantId(null);
    } else if (value === 'primeiro-acesso') {
      history.replaceState(null, '', location.pathname + location.search + '#primeiro-acesso');
      setSelectedParticipantId(null);
    } else if (location.hash) {
      history.replaceState(null, '', location.pathname + location.search);
      setSelectedParticipantId(null);
      window.dispatchEvent(new Event('hashchange'));
    } else {
      setSelectedParticipantId(null);
    }
    setView(value);
  }

  function leaveAttendance() {
    clearAttendanceDestination();
    setAttendanceTarget(null);
  }

  if (!loading && session?.authenticated && attendanceTarget?.mode === 'projector') {
    if (ctx && ctx.role !== 'manager')
      return <AttendanceProjection eventId={attendanceTarget.eventId} onBack={leaveAttendance} />;
    const staff = session.memberships.filter((m) => m.role !== 'manager');
    return (
      <main className="attendance-landing">
        <section className="panel registration-panel">
          <h1>Projeção de presença</h1>
          <p>
            {staff.length
              ? 'Selecione o acesso da equipe GRGD ou administração PRGD para exibir o código.'
              : 'A geração e projeção do código são exclusivas da equipe GRGD e administração PRGD.'}
          </p>
          {staff.map((m) => (
            <button className="membership-option" key={m.id} onClick={() => void choose(m.id)}>
              {roleLabel[m.role]} · {m.organization_name}
            </button>
          ))}
          <button className="secondary" onClick={leaveAttendance}>
            Voltar ao sistema
          </button>
        </section>
      </main>
    );
  }

  const isLoginScreen =
    !loading &&
    !!session &&
    (!session.authenticated ||
      ((session.passwordLogin || session.ldapEnabled) &&
        new URLSearchParams(location.search).has('reconfirmar')));

  const permissions: EffectivePermissions =
    ctx?.permissions ?? session?.permissions ?? DEFAULT_PARTICIPANT_PERMISSIONS;

  const unifiedCtx: Context | null =
    ctx ??
    (session?.authenticated && session.person
      ? {
          personId: session.person.id,
          name: session.person.name,
          membershipId: 'participant',
          organizationId: '',
          organizationName: 'PRGD',
          sectorId: null,
          role: 'manager',
          permissions,
        }
      : null);

  function renderHome() {
    if (!unifiedCtx) return null;
    if (permissions.homeView === 'agency_manager' && ctx) {
      return <AgencyManagerHomeV4 key={unifiedCtx.membershipId} onNavigate={navigate} />;
    }
    if (permissions.homeView === 'sector_manager' && ctx) {
      return <SectorManagerHomeV4 key={unifiedCtx.membershipId} onNavigate={navigate} />;
    }
    if (permissions.homeView === 'participant' || !ctx) {
      return <ParticipantHomeV4 key={unifiedCtx.personId} />;
    }
    return <Overview key={ctx.membershipId} ctx={ctx} navigate={navigate} />;
  }

  return (
    <>
      {!isLoginScreen && <GovernmentBar />}
      {loading ? (
        <div className="loading">
          <BrandLogo />
          <p>Carregando o ambiente institucional…</p>
        </div>
      ) : !session ? (
        <div className="loading">
          <ErrorNotice message={error} />
          <button className="primary" onClick={reload}>
            Tentar novamente
          </button>
        </div>
      ) : isLoginScreen ? (
        <Access session={session} reload={reload} />
      ) : attendanceTarget?.mode === 'participant' ? (
        <AttendanceLanding
          eventId={attendanceTarget.eventId}
          name={session.person!.name}
          onBack={leaveAttendance}
          onLogout={logout}
        />
      ) : view === 'primeiro-acesso' ? (
        <FirstAccessLdapV4
          onCompleted={async () => {
            await reload();
            navigate('overview');
          }}
          onLogout={logout}
        />
      ) : unifiedCtx ? (
        <WorkspaceLayout
          navigate={navigate}
          renderNavigation={(go) => (
            <SidebarNavigation permissions={permissions} view={view} onNavigate={go} />
          )}
          account={
            <div className="v4-account-area">
              <div className="v4-account-info">
                <strong>{unifiedCtx.name}</strong>
                <small>{permissions.profileName}</small>
              </div>
              {session.memberships.length > 1 && (
                <details className="common-settings">
                  <summary aria-label="Alterar acesso" title="Alterar acesso">
                    <Settings size={20} />
                  </summary>
                  <nav aria-label="Escolha de acesso">
                    <select
                      aria-label="Alterar vínculo institucional"
                      value={ctx?.membershipId ?? ''}
                      onChange={(e) => {
                        e.currentTarget.closest('details')?.removeAttribute('open');
                        void choose(e.target.value);
                      }}
                    >
                      {session.memberships.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.organization_name} · {roleLabel[m.role]}
                        </option>
                      ))}
                    </select>
                  </nav>
                </details>
              )}
              <button
                type="button"
                className="v4-icon-btn"
                onClick={logout}
                aria-label="Sair do sistema"
                title="Sair do sistema"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  logout
                </span>
              </button>
            </div>
          }
        >
          <main className="main-content">
            <ErrorNotice message={error} />
            {view === 'overview' ? (
              renderHome()
            ) : view === 'alertas-doe' ? (
              permissions.doe.view ? (
                <DoeWorkspace key={unifiedCtx.membershipId} />
              ) : (
                <ErrorNotice message="Monitoramento DOE não delegado para o seu perfil." />
              )
            ) : view === 'locais' ? (
              permissions.eventos.edit ? (
                <Suspense fallback={<p role="status">Carregando locais…</p>}>
                  <Venues key={unifiedCtx.membershipId} />
                </Suspense>
              ) : (
                <ErrorNotice message="Acesso ao cadastro de locais não delegado para o seu perfil." />
              )
            ) : view === 'eventos' ? (
              !ctx || permissions.homeView === 'participant' ? (
                <ParticipantHomeV4 key={unifiedCtx.personId} />
              ) : (
                <Events key={ctx.membershipId} ctx={ctx} onNavigate={navigate} />
              )
            ) : view === 'relatorios' ? (
              permissions.eventos.export || permissions.eventos.approve || permissions.checkin.view ? (
                <AttendanceReport key={unifiedCtx.membershipId} onNavigate={navigate} />
              ) : (
                <ErrorNotice message="Relatórios não delegados para o seu perfil." />
              )
            ) : view === 'participantes' ? (
              permissions.eventos.edit || permissions.orgaos.view ? (
                selectedParticipantId ? (
                  <ParticipantProfileDetailV4
                    key={`${unifiedCtx.membershipId}-${selectedParticipantId}`}
                    personId={selectedParticipantId}
                    onBack={() => navigate('participantes')}
                    onNavigate={navigate}
                  />
                ) : (
                  <ParticipantsProfilesV4
                    key={unifiedCtx.membershipId}
                    onNavigate={navigate}
                    onSelectPerson={(pid) => navigate('participantes', pid)}
                  />
                )
              ) : (
                <ErrorNotice message="Acesso a participantes não delegado para o seu perfil." />
              )
            ) : view === 'minhas-inscricoes' ? (
              <ParticipantHomeV4 key={unifiedCtx.personId} />
            ) : view === 'inscricoes' ? (
              ctx ? (
                <Registrations key={ctx.membershipId} ctx={ctx} onNavigate={navigate} />
              ) : (
                <ParticipantHomeV4 key={unifiedCtx.personId} />
              )
            ) : view === 'acessos-nova' && permissions.acessos.edit ? (
              <AccountGrantV4
                key={unifiedCtx.membershipId}
                onBack={() => navigate('contas')}
                onOpenProfilesMatrix={() => navigate('acessos-perfis')}
              />
            ) : view === 'acessos-perfis' && permissions.acessos.view ? (
              <AccessProfilesMatrixV4
                key={unifiedCtx.membershipId}
                onBack={() => navigate('contas')}
              />
            ) : view === 'contas' ||
              view === 'auditoria' ||
              view === 'cadastro' ||
              view === 'sessoes' ? (
              <AccessSecurityHubV4
                key={unifiedCtx.membershipId}
                ctx={unifiedCtx}
                personId={unifiedCtx.personId}
                authMode={session.authMode}
                passwordLogin={session.passwordLogin}
                initialSection={view}
                canViewAccounts={permissions.acessos.view}
                onRefreshAccess={reload}
                onNavigate={navigate}
              />
            ) : view === 'stakeholders' && permissions.orgaos.view && permissions.scope === 'global' && ctx ? (
              <Stakeholders
                key={ctx.membershipId}
                ctx={ctx}
                authMode={session.authMode}
                passwordLogin={Boolean(session.passwordLogin)}
                onPeople={() => navigate('participantes')}
                onNavigate={navigate}
              />
            ) : view === 'revisoes' && permissions.orgaos.edit && permissions.scope === 'global' && ctx ? (
              <CatalogRevisions key={ctx.membershipId} ctx={ctx} onNavigate={navigate} />
            ) : view === 'setores-novo' && permissions.orgaos.edit ? (
              <SectorCreateV4 key={unifiedCtx.membershipId} onBack={() => navigate('setores')} />
            ) : view === 'setores-gerenciar' ? (
              permissions.orgaos.view ? (
                <SectorsV4 key={unifiedCtx.membershipId} onNavigate={navigate} />
              ) : (
                <ErrorNotice message="Acesso ao módulo de setores não delegado para o seu perfil." />
              )
            ) : view === 'setores' ? (
              permissions.orgaos.view && ctx ? (
                <OrganizationsSectorsTab key={ctx.membershipId} ctx={ctx} onNavigate={navigate} />
              ) : (
                <ErrorNotice message="Acesso ao módulo de setores não delegado para o seu perfil." />
              )
            ) : permissions.orgaos.view && ctx ? (
              <Catalogs key={ctx.membershipId} ctx={ctx} onNavigate={navigate} />
            ) : (
              renderHome()
            )}
            <footer className="v4-footer">
              <div className="v4-footer-inner">
                <span className="v4-footer-text">
                  PRGD · Plataforma de Relacionamento do Governo Digital
                </span>
                <div className="v4-footer-right">
                  <img
                    src={atiLogo}
                    width={191}
                    height={222}
                    alt="ATI — Agência Estadual de Tecnologia da Informação"
                  />
                  <span className="v4-footer-version">ATI/PE · v0.1.0</span>
                </div>
              </div>
            </footer>
          </main>
        </WorkspaceLayout>
      ) : null}
    </>
  );
}
