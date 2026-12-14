import DoeWorkspace from './pages/DoeWorkspace';
import BrandLogo from './components/BrandLogo';
import Overview from './pages/Overview';
import atiLogo from './assets/ati-logo.png';
import { lazy, Suspense, useEffect, useState } from 'react';
const Venues = lazy(() => import('./pages/Venues'));
import { Settings } from 'lucide-react';
import { api, setCsrf } from './api';
import type { Session, Context } from './types';
import { GovernmentBar, ErrorNotice, roleLabel } from './components/Interface';
import Access from './pages/Access';
import Catalogs from './pages/Catalogs';
import CatalogRevisions from './pages/CatalogRevisions';
import Events from './pages/Events';
import Registrations from './pages/Registrations';
import AttendanceReport from './pages/AttendanceReport';
import ParticipantsProfilesV4 from './pages/ParticipantsProfilesV4';
import ParticipantProfileDetailV4 from './pages/ParticipantProfileDetailV4';
import AccessSecurityHubV4 from './pages/AccessSecurityHubV4';
import AccountGrantV4 from './pages/AccountGrantV4';
import AccessProfilesMatrixV4 from './pages/AccessProfilesMatrixV4';
import SectorsV4 from './pages/SectorsV4';
import SectorCreateV4 from './pages/SectorCreateV4';
import Collaborators from './pages/Collaborators';
import Sessions from './pages/Sessions';
import MyRegistration from './pages/MyRegistration';
import EventArea from './pages/EventArea';
import {
  clearEventRegistrationDestination,
  eventRegistrationDestination,
} from './components/event-registration-destination';
import CommonWorkspace from './components/CommonWorkspace';
import AttendanceProjection from './pages/AttendanceProjection';
import AttendanceLanding from './pages/AttendanceLanding';
import {
  attendanceDestination,
  clearAttendanceDestination,
} from './components/attendance-destination';
import Stakeholders from './pages/Stakeholders';
import WorkspaceLayout from './components/WorkspaceLayout';
import SidebarNavigation from './components/SidebarNavigation';
function participantIdFromHash(hash: string): string | null {
  const m = /^#participantes\/([0-9a-f-]{36})$/i.exec(hash.trim());
  return m ? m[1] : null;
}

function viewFromHash(hash: string): string | null {
  if (hash.startsWith('#eventos/')) return 'eventos';
  if (hash === '#relatorios') return 'relatorios';
  if (hash === '#participantes' || hash.startsWith('#participantes/')) return 'participantes';
  if (hash === '#acessos/nova-conta') return 'acessos-nova';
  if (hash === '#acessos/perfis') return 'acessos-perfis';
  if (hash === '#acessos') return 'contas';
  if (hash === '#setores/novo') return 'setores-novo';
  if (hash === '#setores') return 'setores';
  if (hash === '#orgaos') return 'orgaos';
  if (hash === '#locais') return 'locais';
  return null;
}

export default function App() {
  const [registrationTarget, setRegistrationTarget] = useState(eventRegistrationDestination);
  const [personalEvents, setPersonalEvents] = useState(!!registrationTarget);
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
      if (s.authenticated && s.memberships.some((m) => m.id === s.activeMembershipId))
        setCtx(await api<Context>('/api/me'));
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
    // O servidor informa o prazo restante; a tela não depende do relógio local.
    const timer = window.setTimeout(
      () => window.dispatchEvent(new Event('prgd:access-changed')),
      Math.max(1, session.expiresInSeconds) * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [session]);
  useEffect(() => {
    if (session?.authenticated && registrationTarget) clearEventRegistrationDestination();
  }, [session?.authenticated, registrationTarget]);

  function navigatePersonal(next: string) {
    if (next !== 'cadastro' && next !== 'inscricao-publica') setRegistrationTarget(undefined);
    setView(next);
  }
  async function logout() {
    try {
      await api('/auth/logout', {});
      setPersonalEvents(false);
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
      setPersonalEvents(false);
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
    } else if (value === 'setores') {
      history.replaceState(null, '', location.pathname + location.search + '#setores');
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
      ) : !ctx || personalEvents ? (
        <CommonWorkspace
          name={session.person!.name}
          view={view}
          navigate={navigatePersonal}
          logout={logout}
        >
          {ctx && personalEvents && (
            <div className="showcase-workspace-back">
              <button className="text-button" onClick={() => {
                setPersonalEvents(false);
                navigatePersonal('overview');
              }}>
                Voltar à gestão do PRGD
              </button>
            </div>
          )}
          {view === 'cadastro' ? (
            <main className="onboarding-page">
              {registrationTarget && (
                <button className="text-button" onClick={() => navigatePersonal('inscricao-publica')}>
                  Voltar à inscrição
                </button>
              )}
              <MyRegistration onRefreshAccess={reload} />
            </main>
          ) : view === 'sessoes' ? (
            <main className="membership-page">
              <Sessions authMode={session.authMode} onCurrentEnded={reload} />
            </main>
          ) : (
            <EventArea
              session={session}
              initialEventId={registrationTarget}
              tab={view === 'minhas-inscricoes' ? 'mine' : 'events'}
              onProfile={() => setView('cadastro')}
              onSessions={() => navigatePersonal('sessoes')}
              onChoose={choose}
              onLogout={logout}
            />
          )}
        </CommonWorkspace>
      ) : (
        <WorkspaceLayout
          navigate={navigate}
          renderNavigation={(go) => (
            <SidebarNavigation role={ctx.role} view={view} onNavigate={go} />
          )}
          account={
            <div className="v4-account-area">
              <div className="v4-account-info">
                <strong>{ctx.name}</strong>
                <small>{roleLabel[ctx.role]}</small>
              </div>
              {session.memberships.length > 1 && (
                <details className="common-settings">
                  <summary aria-label="Alterar acesso" title="Alterar acesso">
                    <Settings size={20} />
                  </summary>
                  <nav aria-label="Escolha de acesso">
                    <select
                      aria-label="Alterar vínculo institucional"
                      value={ctx.membershipId}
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
              <Overview key={ctx.membershipId} ctx={ctx} navigate={navigate} />
            ) : view === 'alertas-doe' ? (
              ctx.role !== 'manager' ? (
                <DoeWorkspace key={ctx.membershipId} />
              ) : (
                <ErrorNotice message="Acesso restrito à administração e GRGD." />
              )
            ) : view === 'locais' ? (
              ['admin', 'grgd'].includes(ctx.role) ? (
                <Suspense fallback={<p role="status">Carregando locais…</p>}>
                  <Venues key={ctx.membershipId} />
                </Suspense>
              ) : (
                <ErrorNotice message="Acesso restrito à administração e GRGD." />
              )
            ) : view === 'eventos' ? (
              <Events key={ctx.membershipId} ctx={ctx} onNavigate={navigate} />
            ) : view === 'revisoes' ? (
              <CatalogRevisions key={ctx.membershipId} ctx={ctx} onNavigate={navigate} />
            ) : view === 'relatorios' ? (
              <AttendanceReport key={ctx.membershipId} onNavigate={navigate} />
            ) : view === 'participantes' ? (
              selectedParticipantId ? (
                <ParticipantProfileDetailV4
                  key={`${ctx.membershipId}-${selectedParticipantId}`}
                  personId={selectedParticipantId}
                  onBack={() => navigate('participantes')}
                  onNavigate={navigate}
                />
              ) : (
                <ParticipantsProfilesV4
                  key={ctx.membershipId}
                  onNavigate={navigate}
                  onSelectPerson={(pid) => navigate('participantes', pid)}
                />
              )
            ) : view === 'inscricoes' ? (
              <Registrations key={ctx.membershipId} ctx={ctx} onNavigate={navigate} />
            ) : view === 'acessos-nova' && ctx.role === 'admin' ? (
              <AccountGrantV4
                key={ctx.membershipId}
                onBack={() => navigate('contas')}
                onOpenProfilesMatrix={() => navigate('acessos-perfis')}
              />
            ) : view === 'acessos-perfis' && ctx.role !== 'manager' ? (
              <AccessProfilesMatrixV4
                key={ctx.membershipId}
                onBack={() => navigate('contas')}
              />
            ) : (view === 'contas' ||
                view === 'auditoria' ||
                view === 'cadastro' ||
                view === 'sessoes') &&
              ctx.role !== 'manager' ? (
              <AccessSecurityHubV4
                key={ctx.membershipId}
                ctx={ctx}
                personId={ctx.personId}
                authMode={session.authMode}
                passwordLogin={session.passwordLogin}
                initialSection={view}
                onRefreshAccess={reload}
                onNavigate={navigate}
              />
            ) : view === 'cadastro' ? (
              <MyRegistration key={ctx.personId} onRefreshAccess={reload} />
            ) : view === 'stakeholders' && ctx.role !== 'manager' ? (
              <Stakeholders
                key={ctx.membershipId}
                ctx={ctx}
                authMode={session.authMode}
                passwordLogin={session.passwordLogin}
                onPeople={() => navigate('colaboradores')}
                onNavigate={navigate}
              />
            ) : view === 'colaboradores' ? (
              <>
                {ctx.role !== 'manager' && (
                  <button className="text-button" onClick={() => navigate('stakeholders')}>
                    Voltar para Stakeholders
                  </button>
                )}
                <Collaborators key={ctx.membershipId} ctx={ctx} />
              </>
            ) : view === 'sessoes' ? (
              <Sessions
                key={ctx.membershipId}
                authMode={session.authMode}
                onCurrentEnded={reload}
              />
            ) : view === 'setores-novo' && ctx.role !== 'manager' ? (
              <SectorCreateV4 key={ctx.membershipId} onBack={() => navigate('setores')} />
            ) : view === 'setores' ? (
              <SectorsV4 key={ctx.membershipId} onNavigate={navigate} />
            ) : (
              <Catalogs key={ctx.membershipId} ctx={ctx} onNavigate={navigate} />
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
      )}
    </>
  );
}
