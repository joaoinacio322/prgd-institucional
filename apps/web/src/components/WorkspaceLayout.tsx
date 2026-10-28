import BrandLogo from './BrandLogo';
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
import { Menu, SlidersHorizontal } from 'lucide-react';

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
  renderNavigation: (go: (view: string) => void) => ReactNode;
  className?: string;
}) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const [filterCount, setFilterCount] = useState(0);
  const [mobile, setMobile] = useState(false);
  const menuId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const hasFilters = filterCount > 0;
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
          (hasFilters ? 'with-filters ' : 'without-filters ') +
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
            <BrandLogo />
            <span>
              <strong>PRGD</strong>
              <small>Relacionamento do Governo Digital</small>
            </span>
          </a>
          <div
            ref={menu}
            id={menuId}
            className={'workspace-navigation horizontal ' + (mobile ? 'open' : '')}
            role="group"
            aria-label="Menu superior"
          >
            {renderNavigation(go)}
          </div>
          {account}
        </header>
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
