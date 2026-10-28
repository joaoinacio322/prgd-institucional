import WorkspaceLayout from './WorkspaceLayout';
import { useEffect, useRef, type ReactNode } from 'react';
import {
  Settings,
  LogOut,
  CalendarDays,
  ClipboardList,
  UserRound,
  ShieldCheck,
} from 'lucide-react';
export default function CommonWorkspace({
  name,
  view,
  navigate,
  logout,
  children,
}: {
  name: string;
  view: string;
  navigate: (view: string) => void;
  logout: () => Promise<void>;
  children: ReactNode;
}) {
  const settings = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function close(e: MouseEvent | KeyboardEvent) {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape' || !settings.current?.open) return;
        settings.current.open = false;
        settings.current.querySelector('summary')?.focus();
      } else if (!settings.current?.contains(e.target as Node) && settings.current)
        settings.current.open = false;
    }
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  function go(value: string) {
    if (settings.current) settings.current.open = false;
    navigate(value);
  }
  return (
    <WorkspaceLayout
      className="common-workspace"
      navigate={go}
      account={
        <div className="common-account">
          <span className="common-name">{name}</span>
          <details className="common-settings" ref={settings}>
            <summary aria-label="Configurações da minha conta" title="Configurações da minha conta">
              <Settings size={22} />
            </summary>
            <nav aria-label="Configurações da minha conta">
              <button
                onClick={() => go('cadastro')}
                aria-current={view === 'cadastro' ? 'page' : undefined}
              >
                <UserRound size={18} />
                Meu cadastro
              </button>
              <button
                onClick={() => go('sessoes')}
                aria-current={view === 'sessoes' ? 'page' : undefined}
              >
                <ShieldCheck size={18} />
                Minhas sessões
              </button>
            </nav>
          </details>
          <button className="icon" aria-label="Sair do sistema" onClick={() => void logout()}>
            <LogOut size={20} />
          </button>
        </div>
      }
      renderNavigation={(horizontal, navigatePage, compact) => (
        <nav className="common-events" aria-label="Navegação de eventos">
          <details key={horizontal ? 'horizontal' : 'vertical'} open>
            <summary>
              <CalendarDays size={18} />
              Eventos
            </summary>
            <div>
              <button
                className="secondary"
                title={compact ? 'Eventos públicos' : undefined}
                aria-current={view === 'overview' ? 'page' : undefined}
                onClick={() => navigatePage('overview')}
              >
                <CalendarDays size={18} aria-hidden="true" />
                <span>Eventos públicos</span>
              </button>
              <button
                className="secondary"
                title={compact ? 'Minhas inscrições' : undefined}
                aria-current={view === 'minhas-inscricoes' ? 'page' : undefined}
                onClick={() => navigatePage('minhas-inscricoes')}
              >
                <ClipboardList size={18} aria-hidden="true" />
                <span>Minhas inscrições</span>
              </button>
            </div>
          </details>
        </nav>
      )}
    >
      {children}
    </WorkspaceLayout>
  );
}
