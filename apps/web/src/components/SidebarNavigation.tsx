import { useEffect, useId, useRef, useState } from 'react';
import {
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
const events: NavigationItem[] = [
  { id: 'eventos', name: 'Agenda de eventos', icon: CalendarDays },
  { id: 'inscricoes', name: 'Inscrições', icon: ClipboardList },
  { id: 'relatorios', name: 'Relatórios', icon: History },
];
const organizations: NavigationItem[] = [
  { id: 'orgaos', name: 'Cadastro de órgãos', icon: Building2 },
  { id: 'setores', name: 'Setores', icon: GitBranch },
  { id: 'colaboradores', name: 'Colaboradores', icon: Users },
  { id: 'revisoes', name: 'Revisões cadastrais', icon: History, roles: ['admin', 'grgd'] },
];
const administration: NavigationItem[] = [
  { id: 'contas', name: 'Contas de acesso', icon: Users, roles: ['admin', 'grgd'] },
  { id: 'vinculos', name: 'Vínculos e permissões', icon: ShieldCheck, roles: ['admin'] },
  { id: 'gestores-nsi', name: 'Gestores de NSI', icon: Users, roles: ['admin', 'grgd'] },
  { id: 'auditoria', name: 'Histórico de ações', icon: History, roles: ['admin'] },
];
const personal: NavigationItem[] = [
  { id: 'cadastro', name: 'Meu cadastro', icon: Users },
  { id: 'sessoes', name: 'Minhas sessões', icon: ShieldCheck },
];
export function navigationLocation(view: string) {
  const item = [...workspace, ...events, ...organizations, ...administration, ...personal].find(
    (item) => item.id === view,
  );
  return {
    name: item?.name ?? '',
    group: events.some((item) => item.id === view)
      ? 'Eventos'
      : organizations.some((item) => item.id === view)
        ? 'Órgãos'
        : [...administration, ...personal].some((item) => item.id === view)
          ? 'Acessos e segurança'
          : null,
  };
}

export default function SidebarNavigation({
  role,
  view,
  horizontal = false,
  compact = false,
  expanded,
  onToggle,
  eventsExpanded,
  onToggleEvents,
  organizationsExpanded,
  onToggleOrganizations,
  onNavigate,
}: {
  horizontal?: boolean;
  compact?: boolean;
  role: Context['role'];
  view: string;
  expanded: boolean;
  onToggle: () => void;
  eventsExpanded: boolean;
  onToggleEvents: () => void;
  organizationsExpanded: boolean;
  onToggleOrganizations: () => void;
  onNavigate: (view: string) => void;
}) {
  const [openGroup, setOpenGroup] = useState('');
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!horizontal || !openGroup) return;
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
  }, [horizontal, openGroup]);
  function toggle(group: string, fallback: () => void) {
    if (horizontal) setOpenGroup((old) => (old === group ? '' : group));
    else {
      const storedOpen =
        group === 'events'
          ? eventsExpanded
          : group === 'organizations'
            ? organizationsExpanded
            : expanded;
      if (!compact || !storedOpen) fallback();
    }
  }
  const accessOpen = !compact && (horizontal ? openGroup === 'access' : expanded);
  const eventsOpen = !compact && (horizontal ? openGroup === 'events' : eventsExpanded);
  const organizationsOpen =
    !compact && (horizontal ? openGroup === 'organizations' : organizationsExpanded);
  const location = navigationLocation(view);
  const submenuId = useId();
  const eventsId = useId();
  const organizationsId = useId();
  const allowed = administration.filter((item) => item.roles?.includes(role));

  function itemButton(item: NavigationItem, nested = false) {
    return (
      <button
        type="button"
        key={item.id}
        title={compact ? item.name : undefined}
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
      {workspace.map((item) => itemButton(item))}
      <div className="nav-group">
        <button
          type="button"
          className={'nav-group-toggle' + (location.group === 'Eventos' ? ' group-active' : '')}
          title={compact ? 'Eventos' : undefined}
          aria-expanded={eventsOpen}
          aria-controls={eventsId}
          onClick={() => toggle('events', onToggleEvents)}
        >
          <CalendarDays size={19} aria-hidden="true" />
          <span>Eventos</span>
          <ChevronDown size={15} className="nav-chevron" aria-hidden="true" />
        </button>
        <div id={eventsId} className="nav-submenu" hidden={!eventsOpen}>
          {events.map((item) => itemButton(item, true))}
        </div>
      </div>
      <div className="nav-group">
        <button
          type="button"
          className={'nav-group-toggle' + (location.group === 'Órgãos' ? ' group-active' : '')}
          title={compact ? 'Órgãos' : undefined}
          aria-expanded={organizationsOpen}
          aria-controls={organizationsId}
          onClick={() => toggle('organizations', onToggleOrganizations)}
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
      <div className="nav-group">
        <button
          type="button"
          className={
            'nav-group-toggle' + (location.group === 'Acessos e segurança' ? ' group-active' : '')
          }
          title={compact ? 'Acessos e segurança' : undefined}
          aria-expanded={accessOpen}
          aria-controls={submenuId}
          onClick={() => toggle('access', onToggle)}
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
