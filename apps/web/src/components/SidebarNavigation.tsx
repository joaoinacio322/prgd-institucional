import { useEffect, useId, useRef, useState } from 'react';
import type { Context } from '../types';

type NavigationItem = {
  id: string;
  name: string;
  icon: string;
  roles?: Context['role'][];
};

const workspace: NavigationItem[] = [
  { id: 'overview', name: 'Visão geral', icon: 'grid_view' },
];

const monitoring: NavigationItem = {
  id: 'alertas-doe',
  name: 'Monitoramento DOE',
  icon: 'notifications_active',
  roles: ['admin', 'grgd'],
};

const events: NavigationItem[] = [
  { id: 'eventos', name: 'Agenda de eventos', icon: 'event_note' },
  { id: 'locais', name: 'Locais', icon: 'apartment', roles: ['admin', 'grgd'] },
  { id: 'inscricoes', name: 'Inscrições', icon: 'badge' },
  { id: 'relatorios', name: 'Relatórios', icon: 'analytics' },
  { id: 'participantes', name: 'Participantes e Perfis', icon: 'groups' },
];

const organizations: NavigationItem[] = [
  { id: 'orgaos', name: 'Cadastro de órgãos', icon: 'domain' },
  { id: 'setores', name: 'Setores', icon: 'account_tree' },
  { id: 'stakeholders', name: 'Stakeholders', icon: 'groups', roles: ['admin', 'grgd'] },
  { id: 'colaboradores', name: 'Pessoas do órgão', icon: 'groups', roles: ['manager'] },
  { id: 'revisoes', name: 'Revisões cadastrais', icon: 'fact_check', roles: ['admin', 'grgd'] },
];

const administration: NavigationItem[] = [
  { id: 'contas', name: 'Contas de acesso', icon: 'manage_accounts', roles: ['admin', 'grgd'] },
  { id: 'auditoria', name: 'Histórico de ações', icon: 'history', roles: ['admin'] },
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
      {workspace
        .filter((item) => !item.roles || item.roles.includes(role))
        .map((item) => itemButton(item))}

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
          {events
            .filter((item) => !item.roles || item.roles.includes(role))
            .map((item) => itemButton(item, true))}
        </div>
      </div>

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
          {organizations
            .filter((item) => !item.roles || item.roles.includes(role))
            .map((item) => itemButton(item, true))}
        </div>
      </div>

      {monitoring.roles?.includes(role) && itemButton(monitoring)}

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
          {allowed.length > 0 && (
            <>
              <span className="v4-nav-subsection">Administração</span>
              {allowed.map((item) => itemButton(item, true))}
            </>
          )}
          <span className="v4-nav-subsection">Minha conta</span>
          {personal.map((item) => itemButton(item, true))}
        </div>
      </div>
    </nav>
  );
}
