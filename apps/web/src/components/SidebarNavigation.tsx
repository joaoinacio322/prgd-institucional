import { useEffect, useId, useRef, useState } from 'react';
import {
  Bell,
  Building2,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  GitBranch,
  History,
  LayoutDashboard,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { Context } from '../types';

type NavigationItem = {
  id: string;
  name: string;
  icon: LucideIcon;
  roles?: Context['role'][];
};
const workspace: NavigationItem[] = [
  { id: 'overview', name: 'Visão geral', icon: LayoutDashboard },
];
const monitoring: NavigationItem[] = [
  { id: 'alertas-doe', name: 'Alertas DOE', icon: Bell, roles: ['admin', 'grgd'] },
  { id: 'monitoramento-doe', name: 'Acompanhamento', icon: History, roles: ['admin', 'grgd'] },
];
const events: NavigationItem[] = [
  { id: 'eventos', name: 'Agenda de eventos', icon: CalendarDays },
  { id: 'locais', name: 'Locais', icon: Building2, roles: ['admin', 'grgd'] },
  { id: 'inscricoes', name: 'Inscrições', icon: ClipboardList },
  { id: 'relatorios', name: 'Relatórios', icon: History },
];
const organizations: NavigationItem[] = [
  { id: 'orgaos', name: 'Cadastro de órgãos', icon: Building2 },
  { id: 'setores', name: 'Setores', icon: GitBranch },
  { id: 'stakeholders', name: 'Stakeholders', icon: Users, roles: ['admin', 'grgd'] },
  { id: 'colaboradores', name: 'Pessoas do órgão', icon: Users, roles: ['manager'] },
  { id: 'revisoes', name: 'Revisões cadastrais', icon: History, roles: ['admin', 'grgd'] },
];
const administration: NavigationItem[] = [
  { id: 'contas', name: 'Contas de acesso', icon: Users, roles: ['admin', 'grgd'] },
  { id: 'auditoria', name: 'Histórico de ações', icon: History, roles: ['admin'] },
];
const personal: NavigationItem[] = [
  { id: 'cadastro', name: 'Meu cadastro', icon: Users },
  { id: 'sessoes', name: 'Minhas sessões', icon: ShieldCheck },
];
export function navigationLocation(view: string) {
  const item = [
    ...workspace,
    ...events,
    ...organizations,
    ...monitoring,
    ...administration,
    ...personal,
  ].find((item) => item.id === view);
  return {
    name: view === 'vinculos' ? 'Vínculos e permissões' : (item?.name ?? ''),
    group: events.some((item) => item.id === view)
      ? 'Eventos'
      : organizations.some((item) => item.id === view)
        ? 'Órgãos'
        : monitoring.some((item) => item.id === view)
          ? 'Monitoramento DOE'
          : [...administration, ...personal].some((item) => item.id === view)
            ? 'Acessos e segurança'
            : view === 'vinculos'
              ? 'Acessos e segurança'
              : null,
  };
}

export default function SidebarNavigation({
  role,
  view,
  onNavigate,
}: {
  role: Context['role'];
  view: string;
  onNavigate: (view: string) => void;
}) {
  const [openGroup, setOpenGroup] = useState('');
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!openGroup) return;
    function close(e: MouseEvent | KeyboardEvent) {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        nav.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
      } else if (nav.current?.contains(e.target as Node)) return;
      setOpenGroup('');
    }
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', close);
    };
  }, [openGroup]);
  function toggle(group: string) {
    setOpenGroup((old) => (old === group ? '' : group));
  }
  const accessOpen = openGroup === 'access';
  const eventsOpen = openGroup === 'events';
  const organizationsOpen = openGroup === 'organizations';
  const monitoringOpen = openGroup === 'monitoring';
  const location = navigationLocation(view);
  const submenuId = useId();
  const eventsId = useId();
  const organizationsId = useId();
  const monitoringId = useId();
  const allowedMonitoring = monitoring.filter((item) => item.roles?.includes(role));
  const allowed = administration.filter((item) => item.roles?.includes(role));

  function itemButton(item: NavigationItem, nested = false) {
    return (
      <button
        type="button"
        key={item.id}
        className={view === item.id ? 'active' : ''}
        aria-current={view === item.id ? 'page' : undefined}
        onClick={() => {
          setOpenGroup('');
          onNavigate(item.id);
        }}
      >
        <item.icon size={nested ? 16 : 19} aria-hidden="true" />
        <span>{item.name}</span>
      </button>
    );
  }
  return (
    <nav ref={nav} aria-label="Navegação principal">
      {workspace
        .filter((item) => !item.roles || item.roles.includes(role))
        .map((item) => itemButton(item))}
      <div className="nav-group">
        <button
          type="button"
          className={'nav-group-toggle' + (location.group === 'Eventos' ? ' group-active' : '')}
          aria-expanded={eventsOpen}
          aria-controls={eventsId}
          onClick={() => toggle('events')}
        >
          <CalendarDays size={19} aria-hidden="true" />
          <span>Eventos</span>
          <ChevronDown size={15} className="nav-chevron" aria-hidden="true" />
        </button>
        <div id={eventsId} className="nav-submenu" hidden={!eventsOpen}>
          {events
            .filter((item) => !item.roles || item.roles.includes(role))
            .map((item) => itemButton(item, true))}
        </div>
      </div>
      <div className="nav-group">
        <button
          type="button"
          className={'nav-group-toggle' + (location.group === 'Órgãos' ? ' group-active' : '')}
          aria-expanded={organizationsOpen}
          aria-controls={organizationsId}
          onClick={() => toggle('organizations')}
        >
          <Building2 size={19} aria-hidden="true" />
          <span>Órgãos</span>
          <ChevronDown size={15} className="nav-chevron" aria-hidden="true" />
        </button>
        <div id={organizationsId} className="nav-submenu" hidden={!organizationsOpen}>
          {organizations
            .filter((item) => !item.roles || item.roles.includes(role))
            .map((item) => itemButton(item, true))}
        </div>
      </div>
      {allowedMonitoring.length > 0 && (
        <div className="nav-group">
          <button
            type="button"
            className={
              'nav-group-toggle' + (location.group === 'Monitoramento DOE' ? ' group-active' : '')
            }
            aria-expanded={monitoringOpen}
            aria-controls={monitoringId}
            onClick={() => toggle('monitoring')}
          >
            <Bell size={19} aria-hidden="true" />
            <span>Monitoramento DOE</span>
            <ChevronDown size={15} className="nav-chevron" aria-hidden="true" />
          </button>
          <div id={monitoringId} className="nav-submenu" hidden={!monitoringOpen}>
            {allowedMonitoring.map((item) => itemButton(item, true))}
          </div>
        </div>
      )}
      <div className="nav-group">
        <button
          type="button"
          className={
            'nav-group-toggle' + (location.group === 'Acessos e segurança' ? ' group-active' : '')
          }
          aria-expanded={accessOpen}
          aria-controls={submenuId}
          onClick={() => toggle('access')}
        >
          <ShieldCheck size={19} aria-hidden="true" />
          <span>Acessos e segurança</span>
          <ChevronDown size={15} className="nav-chevron" aria-hidden="true" />
        </button>
        <div id={submenuId} className="nav-submenu" hidden={!accessOpen}>
          {allowed.length > 0 && (
            <>
              <span className="nav-subsection">Administração</span>
              {allowed.map((item) => itemButton(item, true))}
            </>
          )}
          <span className="nav-subsection">Minha conta</span>
          {personal.map((item) => itemButton(item, true))}
        </div>
      </div>
    </nav>
  );
}
