import DoeWorkspace from './pages/DoeWorkspace';
import BrandLogo from './components/BrandLogo';
import { lazy, Suspense, useEffect, useState } from 'react';
const Venues = lazy(() => import('./pages/Venues'));
import {
  CalendarDays,
  Users,
  ClipboardList,
  ShieldCheck,
  LogOut,
  ArrowRight,
  Settings,
} from 'lucide-react';
import { api, setCsrf } from './api';
import type { Session, Context, Page, Event } from './types';
import { GovernmentBar, ErrorNotice, roleLabel } from './components/Interface';
import Access from './pages/Access';
import Catalogs from './pages/Catalogs';
import CatalogRevisions from './pages/CatalogRevisions';
import Events from './pages/Events';
import Registrations from './pages/Registrations';
import AttendanceReport from './pages/AttendanceReport';
import AuditHistory from './pages/AuditHistory';
import Accounts from './pages/Accounts';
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
import ManagerEventCards from './components/ManagerEventCards';
import SidebarNavigation from './components/SidebarNavigation';
function Overview({ ctx, navigate }: { ctx: Context; navigate: (view: string) => void }) {
  const [summary, setSummary] = useState<{
      participants: number;
      events: number;
      registrations: number;
    } | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    api<{ participants: number; events: number; registrations: number }>('/api/resumo')
      .then(setSummary)
      .catch((e) => setError(e.message));
  }, []);
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">RELACIONAMENTO DO GOVERNO DIGITAL</span>
          <h1>Bem-vindo à PRGD</h1>
        </div>
        <button className="primary" onClick={() => navigate('eventos')}>
          Explorar eventos
          <ArrowRight size={17} />
        </button>
      </div>
      <ErrorNotice message={error} />
      <div className="metrics">
        {[
          { label: 'Eventos no seu escopo', value: summary?.events, icon: CalendarDays },
          { label: 'Colaboradores ativos', value: summary?.participants, icon: Users },
          { label: 'Inscrições confirmadas', value: summary?.registrations, icon: ClipboardList },
        ].map((x) => (
          <div className="metric" key={x.label}>
            <span className="metric-label">
              <x.icon size={21} />
              {x.label}
            </span>
            <strong>{x.value ?? '—'}</strong>
          </div>
        ))}
      </div>
      {ctx.role === 'manager' && (
        <ManagerEventCards ctx={ctx} onOpenEvents={() => navigate('eventos')} />
      )}
      <section className="welcome-panel">
        <div>
          <span className="eyebrow">SEU ESPAÇO INSTITUCIONAL</span>
          <h2>{ctx.organizationName}</h2>
          <p>
            O vínculo aprovado determina quais informações você pode consultar e gerenciar. O
            servidor confere essas permissões em cada operação.
          </p>
          <div className="badge green">
            <ShieldCheck size={14} />
            {roleLabel[ctx.role]}
          </div>
        </div>
        <ol>
          <li>
            <b>1</b>
            <span>
              <strong>Organize os colaboradores</strong>Cadastre as pessoas e seus setores.
            </span>
          </li>
          <li>
            <b>2</b>
            <span>
              <strong>Escolha um evento</strong>Confira o público e o período de inscrição.
            </span>
          </li>
          <li>
            <b>3</b>
            <span>
              <strong>Acompanhe a participação</strong>Consulte os inscritos e o responsável pela
              inscrição.
            </span>
          </li>
        </ol>
      </section>
    </>
  );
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
      !registrationTarget && location.hash.startsWith('#eventos/') ? 'eventos' : 'overview',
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
    window.addEventListener('prgd:access-changed', accessChanged);
    return () => window.removeEventListener('prgd:access-changed', accessChanged);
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
  function navigate(value: string) {
    if (location.hash.startsWith('#eventos/')) {
      history.replaceState(null, '', location.pathname + location.search);
      window.dispatchEvent(new Event('hashchange'));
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
  return (
    <>
      <GovernmentBar />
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
      ) : !session.authenticated ||
        (session.passwordLogin && new URLSearchParams(location.search).has('reconfirmar')) ? (
        <>
          <Access session={session} reload={reload} />
          {new URLSearchParams(location.search).has('loginError') && (
            <div className="login-message">
              <ErrorNotice message="Não foi possível concluir o login ou sua identidade ainda não está vinculada. Procure a administração da PRGD." />
            </div>
          )}
        </>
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
            <div className="user-menu">
              <span>
                <strong>{ctx.name}</strong>
                <small>{roleLabel[ctx.role]}</small>
              </span>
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
              <button className="icon" onClick={logout} aria-label="Sair do sistema">
                <LogOut size={18} />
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
              <Events key={ctx.membershipId} ctx={ctx} />
            ) : view === 'revisoes' ? (
              <CatalogRevisions key={ctx.membershipId} ctx={ctx} />
            ) : view === 'relatorios' ? (
              <AttendanceReport key={ctx.membershipId} />
            ) : view === 'inscricoes' ? (
              <Registrations key={ctx.membershipId} ctx={ctx} />
            ) : view === 'contas' ? (
              <Accounts
                key={ctx.membershipId}
                ctx={ctx}
                personId={ctx.personId}
                authMode={session.authMode}
                passwordLogin={session.passwordLogin}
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
            ) : view === 'auditoria' ? (
              <AuditHistory key={ctx.membershipId} />
            ) : (
              <Catalogs
                key={view + ctx.membershipId}
                kind={view as 'orgaos' | 'setores'}
                ctx={ctx}
              />
            )}
            <footer className="page-footer">
              <span>PRGD · Plataforma de Relacionamento do Governo Digital</span>
              <span>ATI/PE · v0.1.0</span>
            </footer>
          </main>
        </WorkspaceLayout>
      )}
    </>
  );
}
