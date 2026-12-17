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
import { SlidersHorizontal } from 'lucide-react';
import grgdLogo from '../assets/grgd-logo.png';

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
          'v4-workspace-shell ' +
          (hasFilters ? 'with-filters ' : 'without-filters ') +
          className
        }
      >
        <header className="v4-header">
          <div className="v4-header-inner">
            <div className="v4-header-left">
              <button
                ref={trigger}
                type="button"
                className="v4-menu-toggle"
                aria-label={mobile ? 'Recolher menu' : 'Abrir menu'}
                aria-expanded={mobile}
                aria-controls={menuId}
                onClick={() => setMobile((v) => !v)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  {mobile ? 'close' : 'menu'}
                </span>
              </button>

              <a
                href="#"
                className="v4-brand-link"
                onClick={(e) => {
                  e.preventDefault();
                  go('overview');
                }}
              >
                <span className="v4-brand-pill">
                  <img
                    src={grgdLogo}
                    width={322}
                    height={216}
                    alt="GRGD — Gerência de Relacionamento do Governo Digital"
                  />
                </span>
                <span className="v4-brand-text">
                  <strong>PRGD</strong>
                  <small>Relacionamento do Governo Digital</small>
                </span>
              </a>

              <div
                ref={menu}
                id={menuId}
                className={'v4-nav-wrap workspace-navigation ' + (mobile ? 'open' : '')}
                role="group"
                aria-label="Menu superior"
              >
                {renderNavigation(go)}
              </div>
            </div>

            {account}
          </div>
        </header>

        <div className="v4-content-shell">
          <div className="v4-page-body">
            <aside className="page-filter-rail" aria-label="Filtros da página" hidden={!hasFilters}>
              <h2>
                <SlidersHorizontal size={18} aria-hidden="true" /> Filtrar
              </h2>
              <div ref={setTarget} />
            </aside>
            <div className="v4-workspace-content">{children}</div>
          </div>
        </div>
      </div>
    </FilterContext.Provider>
  );
}
