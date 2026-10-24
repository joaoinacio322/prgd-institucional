import { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  CalendarDays,
  Users,
  Building2,
  GitBranch,
  ClipboardList,
  ShieldCheck,
  History,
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
import Events from './pages/Events';
import Registrations from './pages/Registrations';
import Governance from './pages/Governance';
import Accounts from './pages/Accounts';
import Sessions from './pages/Sessions';
import MyRegistration from './pages/MyRegistration';
import RegistrationRequests from './pages/RegistrationRequests';
const navigation = [
  { id: 'overview', name: 'Visão geral', icon: LayoutDashboard },
  { id: 'eventos', name: 'Eventos', icon: CalendarDays },
  { id: 'colaboradores', name: 'Colaboradores', icon: Users },
  { id: 'inscricoes', name: 'Inscrições', icon: ClipboardList },
  { id: 'orgaos', name: 'Órgãos', icon: Building2 },
  { id: 'setores', name: 'Setores', icon: GitBranch },
  { id: 'vinculos', name: 'Vínculos e permissões', icon: ShieldCheck },
  { id: 'contas', name: 'Contas de acesso', icon: Users },
  { id: 'solicitacoes', name: 'Solicitações de cadastro', icon: ClipboardList },
  { id: 'cadastro', name: 'Meu cadastro', icon: Users },
  { id: 'auditoria', name: 'Histórico de ações', icon: History },
  { id: 'sessoes', name: 'Minhas sessões', icon: ShieldCheck },
];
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
  const [session, setSession] = useState<Session | null>(null),
    [ctx, setCtx] = useState<Context | null>(null),
    [view, setView] = useState('overview'),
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
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function choose(membershipId: string) {
    try {
      await api('/api/context', { membershipId });
      setView('overview');
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function navigate(value: string) {
    setView(value);
    setMobile(false);
  }
  const admin = ctx?.role === 'admin';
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
      ) : !ctx && view === 'cadastro' ? (
        <main className="onboarding-page">
          <button className="secondary" onClick={() => setView('overview')}>
            Voltar ao acesso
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
            Voltar aos vínculos
          </button>
        </main>
      ) : !ctx ? (
        <main className="membership-page">
          <div className="logo">
            P<span>•</span>
          </div>
          <h1>
            {session.memberships.length
              ? 'Escolha seu vínculo institucional'
              : session.registrationStatus?.status === 'approved' &&
                  session.registrationStatus.approved_kind === 'participant'
                ? 'Cadastro de participante aprovado'
                : 'Seu acesso aguarda aprovação'}
          </h1>
          <p>
            Olá, {session.person?.name}.{' '}
            {session.memberships.length
              ? 'Selecione o órgão e a função para esta sessão.'
              : session.registrationStatus?.status === 'approved' &&
                  session.registrationStatus.approved_kind === 'participant'
                ? 'Seu cadastro de participante foi aprovado. A inscrição em eventos é feita separadamente; este cadastro não concede acesso de gestor.'
                : 'Sua identidade foi confirmada, mas não há vínculo ativo aprovado para acessar os dados.'}
          </p>
          <ErrorNotice message={error} />
          {session.memberships.map((m) => (
            <button className="membership-option" key={m.id} onClick={() => choose(m.id)}>
              <Building2 />
              <span>
                <strong>{m.organization_name}</strong>
                <small>
                  {roleLabel[m.role]} · {m.sector_name || 'Escopo do órgão'}
                </small>
              </span>
              <ArrowRight size={18} />
            </button>
          ))}
          <button className="secondary" onClick={() => setView('sessoes')}>
            Minhas sessões
          </button>
          <button className="primary" onClick={() => setView('cadastro')}>
            Completar cadastro e acompanhar solicitação
          </button>
          <button className="secondary" onClick={reload}>
            Atualizar acesso
          </button>
          <button className="secondary" onClick={logout}>
            Sair
          </button>
        </main>
      ) : (
        <div className="app-shell">
          <aside className={'sidebar ' + (mobile ? 'open' : '')}>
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
            <nav aria-label="Navegação principal">
              {navigation
                .filter(
                  (n) =>
                    admin || !['vinculos', 'auditoria', 'contas', 'solicitacoes'].includes(n.id),
                )
                .map((n) => (
                  <button
                    className={view === n.id ? 'active' : ''}
                    key={n.id}
                    onClick={() => navigate(n.id)}
                  >
                    <n.icon size={19} />
                    {n.name}
                  </button>
                ))}
            </nav>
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
                onClick={() => setMobile(true)}
              >
                <Menu />
              </button>
              <span className="breadcrumb">
                PRGD <span>/</span> {navigation.find((n) => n.id === view)?.name}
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
              ) : view === 'inscricoes' ? (
                <Registrations key={ctx.membershipId} />
              ) : view === 'contas' ? (
                <Accounts
                  key={ctx.membershipId}
                  personId={ctx.personId}
                  authMode={session.authMode}
                  onMemberships={() => navigate('vinculos')}
                />
              ) : view === 'cadastro' ? (
                <MyRegistration key={ctx.personId} onRefreshAccess={reload} />
              ) : view === 'solicitacoes' ? (
                <RegistrationRequests
                  key={ctx.membershipId}
                  personId={ctx.personId}
                  authMode={session.authMode}
                />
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
                  kind={view as 'orgaos' | 'setores' | 'colaboradores'}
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
