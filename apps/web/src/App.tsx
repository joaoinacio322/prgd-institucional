import { useEffect, useState } from 'react';
import {
  CalendarDays,
  Users,
  Building2,
  ClipboardList,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  ArrowRight,
  Info,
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
import Governance from './pages/Governance';
import Accounts from './pages/Accounts';
import Collaborators from './pages/Collaborators';
import Sessions from './pages/Sessions';
import MyRegistration from './pages/MyRegistration';
import EventArea from './pages/EventArea';
import AttendanceProjection from './pages/AttendanceProjection';
import AttendanceLanding from './pages/AttendanceLanding';
import {
  attendanceDestination,
  clearAttendanceDestination,
} from './components/attendance-destination';
import NsiManagers from './pages/NsiManagers';
import SidebarNavigation, { navigationLocation } from './components/SidebarNavigation';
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
          <p>Organize pessoas, eventos e participação institucional em um só lugar.</p>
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
  const [attendanceTarget, setAttendanceTarget] = useState(attendanceDestination);
  const [session, setSession] = useState<Session | null>(null),
    [ctx, setCtx] = useState<Context | null>(null),
    [view, setView] = useState('overview'),
    [accessExpanded, setAccessExpanded] = useState(false),
    [organizationsExpanded, setOrganizationsExpanded] = useState(false),
    [eventsExpanded, setEventsExpanded] = useState(false),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [mobile, setMobile] = useState(false);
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
      setAccessExpanded(false);
      setOrganizationsExpanded(false);
      setEventsExpanded(false);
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
  async function logout() {
    try {
      await api('/auth/logout', {});
      setView('overview');
      setAccessExpanded(false);
      setOrganizationsExpanded(false);
      setEventsExpanded(false);
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function choose(membershipId: string) {
    try {
      await api('/api/context', { membershipId });
      setView('overview');
      setAccessExpanded(false);
      setOrganizationsExpanded(false);
      setEventsExpanded(false);
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function navigate(value: string) {
    if (navigationLocation(value).group === 'Eventos') setEventsExpanded(true);
    if (navigationLocation(value).group === 'Acessos e segurança') setAccessExpanded(true);
    if (navigationLocation(value).group === 'Órgãos') setOrganizationsExpanded(true);
    setView(value);
    setMobile(false);
  }
  const currentLocation = navigationLocation(view);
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
          <div className="logo">
            P<span>•</span>
          </div>
          <p>Carregando o ambiente institucional…</p>
        </div>
      ) : !session ? (
        <div className="loading">
          <ErrorNotice message={error} />
          <button className="primary" onClick={reload}>
            Tentar novamente
          </button>
        </div>
      ) : !session.authenticated ? (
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
      ) : !ctx && view === 'cadastro' ? (
        <main className="onboarding-page">
          <button className="secondary" onClick={() => setView('overview')}>
            Voltar aos eventos
          </button>
          <MyRegistration onRefreshAccess={reload} />
          <button className="secondary" onClick={logout}>
            Sair
          </button>
        </main>
      ) : !ctx && view === 'sessoes' ? (
        <main className="membership-page">
          <Sessions authMode={session.authMode} onCurrentEnded={reload} />
          <button className="secondary" onClick={() => setView('overview')}>
            Voltar aos eventos
          </button>
        </main>
      ) : !ctx ? (
        <EventArea
          session={session}
          onProfile={() => setView('cadastro')}
          onSessions={() => setView('sessoes')}
          onChoose={choose}
          onRefresh={reload}
          onLogout={logout}
        />
      ) : (
        <div className="app-shell">
          <aside
            id="workspace-sidebar"
            className={'sidebar ' + (mobile ? 'open' : '')}
            aria-label="Menu lateral"
            tabIndex={0}
          >
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                navigate('overview');
              }}
              className="brand"
            >
              <span className="logo small">
                P<span>•</span>
              </span>
              <div>
                <strong>PRGD</strong>
                <small>Governo Digital</small>
              </div>
            </a>
            <button
              className="mobile-close icon"
              aria-label="Fechar menu"
              onClick={() => setMobile(false)}
            >
              <X />
            </button>
            <div className="workspace">
              <Building2 size={21} />
              <span>
                <strong>{ctx.organizationName}</strong>
                <small>{roleLabel[ctx.role]}</small>
              </span>
            </div>
            <div className="nav-label">ESPAÇO DE TRABALHO</div>
            <SidebarNavigation
              role={ctx.role}
              view={view}
              expanded={accessExpanded}
              onToggle={() => setAccessExpanded((value) => !value)}
              organizationsExpanded={organizationsExpanded}
              onToggleOrganizations={() => setOrganizationsExpanded((value) => !value)}
              eventsExpanded={eventsExpanded}
              onToggleEvents={() => setEventsExpanded((value) => !value)}
              onNavigate={navigate}
            />
            <div className="sidebar-footer">
              <ShieldCheck size={20} />
              <span>
                Permissões por vínculo
                <br />
                Histórico preservado
              </span>
            </div>
          </aside>
          {mobile && <div className="overlay" onClick={() => setMobile(false)} />}
          <div className="content-shell">
            <header className="app-header">
              <button
                className="menu-toggle icon"
                aria-label="Abrir menu"
                aria-expanded={mobile}
                aria-controls="workspace-sidebar"
                onClick={() => setMobile(true)}
              >
                <Menu />
              </button>
              <span className="breadcrumb" aria-label="Localização atual">
                <span className="breadcrumb-path">
                  {ctx.role === 'manager' ? 'Painel do Órgão' : 'Painel Gerencial'}
                  <span aria-hidden="true">/</span>
                  {currentLocation.group && (
                    <>
                      {currentLocation.group}
                      <span aria-hidden="true">/</span>
                    </>
                  )}
                </span>
                <span
                  className="breadcrumb-current"
                  aria-current="page"
                  title={currentLocation.name}
                >
                  {currentLocation.name}
                </span>
              </span>
              <div className="user-menu">
                <span>
                  <strong>{ctx.name}</strong>
                  <small>{roleLabel[ctx.role]}</small>
                </span>
                <button className="icon" onClick={logout} aria-label="Sair do sistema">
                  <LogOut size={18} />
                </button>
              </div>
            </header>
            {session.authMode === 'development' && (
              <div className="development-banner">
                <Info size={15} />
                Desenvolvimento local · dados fictícios · identidade institucional ainda não
                conectada
              </div>
            )}
            <main className="main-content">
              <div className="context-line">
                <ShieldCheck size={16} />
                <span>
                  {ctx.organizationName}
                  {ctx.sectorId ? ' · Acesso delegado a um setor' : ''}
                </span>
                {session.memberships.length > 1 && (
                  <select
                    aria-label="Alterar vínculo institucional"
                    value={ctx.membershipId}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {session.memberships.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.organization_name} · {roleLabel[m.role]}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <ErrorNotice message={error} />
              {view === 'overview' ? (
                <Overview key={ctx.membershipId} ctx={ctx} navigate={navigate} />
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
                  onMemberships={() => navigate('vinculos')}
                />
              ) : view === 'cadastro' ? (
                <MyRegistration key={ctx.personId} onRefreshAccess={reload} />
              ) : view === 'gestores-nsi' ? (
                <NsiManagers
                  key={ctx.membershipId}
                  authMode={session.authMode}
                  role={ctx.role}
                  onManage={() => navigate('contas')}
                />
              ) : view === 'colaboradores' ? (
                <Collaborators key={ctx.membershipId} ctx={ctx} authMode={session.authMode} />
              ) : view === 'sessoes' ? (
                <Sessions
                  key={ctx.membershipId}
                  authMode={session.authMode}
                  onCurrentEnded={reload}
                />
              ) : view === 'vinculos' || view === 'auditoria' ? (
                <Governance
                  key={view + ctx.membershipId}
                  kind={view}
                  personId={ctx.personId}
                  authMode={session.authMode}
                />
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
          </div>
        </div>
      )}
    </>
  );
}
