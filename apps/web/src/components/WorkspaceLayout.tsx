import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Menu, SlidersHorizontal, X } from 'lucide-react';

const FilterContext = createContext<{
  target: HTMLDivElement | null;
  register: () => () => void;
} | null>(null);

// Os controles continuam pertencendo à página; somente sua posição visual muda.
export function PageFilters({ children }: { children: ReactNode }) {
  const context = useContext(FilterContext);
  const register = context?.register;
  useLayoutEffect(() => register?.(), [register]);
  return context?.target ? createPortal(children, context.target) : children;
}

export default function WorkspaceLayout({
  children,
  account,
  navigate,
  renderNavigation,
  className = '',
}: {
  children: ReactNode;
  account: ReactNode;
  navigate: (view: string) => void;
  renderNavigation: (
    horizontal: boolean,
    go: (view: string) => void,
    compact: boolean,
  ) => ReactNode;
  className?: string;
}) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const [filterCount, setFilterCount] = useState(0);
  const [mobile, setMobile] = useState(false);
  const menuId = useId();
  const menu = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const hasFilters = filterCount > 0;
  const compact = !hasFilters && !mobile;
  const register = useCallback(() => {
    setFilterCount((n) => n + 1);
    return () => setFilterCount((n) => n - 1);
  }, []);
  const context = useMemo(() => ({ target, register }), [target, register]);
  useEffect(() => {
    if (!mobile) return;
    function close(event: KeyboardEvent | MouseEvent) {
      if (event instanceof KeyboardEvent) {
        if (event.key !== 'Escape') return;
        setMobile(false);
        trigger.current?.focus();
      } else if (
        !menu.current?.contains(event.target as Node) &&
        !trigger.current?.contains(event.target as Node)
      )
        setMobile(false);
    }
    document.addEventListener('keydown', close);
    document.addEventListener('click', close);
    return () => {
      document.removeEventListener('keydown', close);
      document.removeEventListener('click', close);
    };
  }, [mobile]);
  function go(view: string) {
    setMobile(false);
    navigate(view);
  }
  return (
    <FilterContext.Provider value={context}>
      <div
        className={
          'app-shell adaptive-workspace ' +
          (hasFilters ? 'with-filters ' : 'with-sidebar ') +
          className
        }
      >
        <header className="app-header workspace-header">
          <button
            ref={trigger}
            className="menu-toggle icon"
            aria-label={mobile ? 'Recolher menu' : 'Abrir menu'}
            aria-expanded={mobile}
            aria-controls={menuId}
            onClick={() => setMobile((v) => !v)}
          >
            <Menu aria-hidden="true" />
          </button>
          <a
            href="#"
            className="workspace-brand"
            onClick={(e) => {
              e.preventDefault();
              go('overview');
            }}
          >
            <span className="logo small">
              P<span>•</span>
            </span>
            <span>
              <strong>PRGD</strong>
              <small>Relacionamento do Governo Digital</small>
            </span>
          </a>
          <aside
            ref={menu}
            id={menuId}
            className={
              'sidebar workspace-navigation ' +
              (hasFilters ? 'horizontal ' : 'floating ') +
              (mobile ? 'open' : 'compact')
            }
            aria-label={hasFilters ? 'Menu superior' : 'Menu lateral'}
            tabIndex={0}
            onClickCapture={() => {
              if (compact) setMobile(true);
            }}
          >
            <button
              className="mobile-close icon"
              aria-label="Fechar menu"
              onClick={() => setMobile(false)}
            >
              <X aria-hidden="true" />
            </button>
            <span className="nav-label">ESPAÇO DE TRABALHO</span>
            {renderNavigation(hasFilters, go, compact)}
          </aside>
          {account}
        </header>
        {mobile && !hasFilters && <div className="overlay" onClick={() => setMobile(false)} />}
        <div className="content-shell">
          <div className="page-body">
            <aside className="page-filter-rail" aria-label="Filtros da página" hidden={!hasFilters}>
              <h2>
                <SlidersHorizontal size={18} aria-hidden="true" /> Filtrar
              </h2>
              <div ref={setTarget} />
            </aside>
            <div className="page-workspace-content">{children}</div>
          </div>
        </div>
      </div>
    </FilterContext.Provider>
  );
}
