import { useEffect, useId, useRef, useState } from 'react';
import type { EffectivePermissions } from '../types';

type NavigationItem = {
  id: string;
  name: string;
  icon: string;
  allow?: (p: EffectivePermissions) => boolean;
};

const workspace: NavigationItem[] = [
  {
    id: 'overview',
    name: 'Visão geral',
    icon: 'grid_view',
    allow: (p) => p.homeView !== 'operator' && p.homeView !== 'participant',
  },
];

const monitoring: NavigationItem = {
  id: 'alertas-doe',
  name: 'Monitoramento DOE',
  icon: 'notifications_active',
  allow: (p) => p.doe.view,
};

const events: NavigationItem[] = [
  { id: 'eventos', name: 'Agenda de eventos', icon: 'event_note', allow: (p) => p.eventos.view },
  { id: 'locais', name: 'Locais', icon: 'apartment', allow: (p) => p.eventos.edit },
  {
    id: 'inscricoes',
    name: 'Inscrições',
    icon: 'badge',
    allow: (p) => p.eventos.view && p.homeView !== 'participant',
  },
  {
    id: 'relatorios',
    name: 'Relatórios',
    icon: 'analytics',
    allow: (p) => p.eventos.export || p.eventos.approve || p.checkin.export,
  },
  {
    id: 'participantes',
    name: 'Participantes e Perfis',
    icon: 'groups',
    allow: (p) => p.eventos.edit || p.orgaos.view,
  },
];

const organizations: NavigationItem[] = [
  { id: 'orgaos', name: 'Cadastro de órgãos', icon: 'domain', allow: (p) => p.orgaos.view },
  { id: 'setores', name: 'Setores', icon: 'account_tree', allow: (p) => p.orgaos.view },
];

const administration: NavigationItem[] = [
  {
    id: 'contas',
    name: 'Contas e permissões',
    icon: 'manage_accounts',
    allow: (p) => p.acessos.view,
  },
  {
    id: 'acessos-perfis',
    name: 'Perfis e matriz',
    icon: 'tune',
    allow: (p) => p.acessos.view,
  },
];

const personal: NavigationItem[] = [
  { id: 'cadastro', name: 'Meu cadastro', icon: 'person' },
  { id: 'sessoes', name: 'Minhas sessões', icon: 'devices' },
];

export function navigationLocation(view: string) {
  const item = [
    ...workspace,
    ...events,
    ...organizations,
    monitoring,
    ...administration,
    ...personal,
  ].find((item) => item.id === view);
  if (view === 'acessos-nova') {
    return { name: 'Nova conta e permissões', group: 'Acessos e segurança' };
  }
  if (view === 'acessos-perfis') {
    return { name: 'Perfis e matriz de permissões', group: 'Acessos e segurança' };
  }
  if (view === 'setores-novo') {
    return { name: 'Novo setor', group: 'Órgãos' };
  }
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
  permissions,
  view,
  onNavigate,
}: {
  permissions: EffectivePermissions;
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
  const location = navigationLocation(view);
  const submenuId = useId();
  const eventsId = useId();
  const organizationsId = useId();

  const allowedWorkspace = workspace.filter((i) => !i.allow || i.allow(permissions));
  const allowedEvents = events.filter((i) => !i.allow || i.allow(permissions));
  const allowedOrgs = organizations.filter((i) => !i.allow || i.allow(permissions));
  const allowedAdmin = administration.filter((i) => !i.allow || i.allow(permissions));
  const showDoe = !monitoring.allow || monitoring.allow(permissions);

  if (permissions.homeView === 'operator') {
    return (
      <nav ref={nav} className="v4-nav" aria-label="Navegação principal">
        <button type="button" className="v4-nav-item active" onClick={() => onNavigate('overview')}>
          <span className="material-symbols-outlined" aria-hidden="true">qr_code_scanner</span>
          <span>Validador</span>
        </button>
      </nav>
    );
  }

  function itemButton(item: NavigationItem, nested = false) {
    return (
      <button
        type="button"
        key={item.id}
        className={(nested ? 'v4-nav-subitem' : 'v4-nav-item') + (view === item.id ? ' active' : '')}
        aria-current={view === item.id ? 'page' : undefined}
        onClick={() => {
          setOpenGroup('');
          onNavigate(item.id);
        }}
      >
        <span className="material-symbols-outlined" aria-hidden="true">
          {item.icon}
        </span>
        <span>{item.name}</span>
      </button>
    );
  }

  return (
    <nav ref={nav} className="v4-nav" aria-label="Navegação principal">
      {allowedWorkspace.map((item) => itemButton(item))}

      {allowedEvents.length > 0 && (
        <div className="v4-nav-group">
          <button
            type="button"
            className={'v4-nav-group-btn' + (location.group === 'Eventos' ? ' group-active' : '')}
            aria-expanded={eventsOpen}
            aria-controls={eventsId}
            onClick={() => toggle('events')}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              calendar_month
            </span>
            <span>Eventos</span>
            <span className="material-symbols-outlined" aria-hidden="true">
              expand_more
            </span>
          </button>
          <div id={eventsId} className="v4-nav-dropdown" hidden={!eventsOpen}>
            {allowedEvents.map((item) => itemButton(item, true))}
          </div>
        </div>
      )}

      {allowedOrgs.length > 0 && (
        <div className="v4-nav-group">
          <button
            type="button"
            className={'v4-nav-group-btn' + (location.group === 'Órgãos' ? ' group-active' : '')}
            aria-expanded={organizationsOpen}
            aria-controls={organizationsId}
            onClick={() => toggle('organizations')}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              account_balance
            </span>
            <span>Órgãos</span>
            <span className="material-symbols-outlined" aria-hidden="true">
              expand_more
            </span>
          </button>
          <div id={organizationsId} className="v4-nav-dropdown" hidden={!organizationsOpen}>
            {allowedOrgs.map((item) => itemButton(item, true))}
          </div>
        </div>
      )}

      {showDoe && itemButton(monitoring)}

      <div className="v4-nav-group">
        <button
          type="button"
          className={
            'v4-nav-group-btn' + (location.group === 'Acessos e segurança' ? ' group-active' : '')
          }
          aria-expanded={accessOpen}
          aria-controls={submenuId}
          onClick={() => toggle('access')}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            shield_person
          </span>
          <span>Acessos e segurança</span>
          <span className="material-symbols-outlined" aria-hidden="true">
            expand_more
          </span>
        </button>
        <div id={submenuId} className="v4-nav-dropdown" hidden={!accessOpen}>
          {allowedAdmin.length > 0 && (
            <>
              <span className="v4-nav-subsection">Administração</span>
              {allowedAdmin.map((item) => itemButton(item, true))}
            </>
          )}
          <span className="v4-nav-subsection">Minha conta</span>
          {personal.map((item) => itemButton(item, true))}
        </div>
      </div>
    </nav>
  );
}
