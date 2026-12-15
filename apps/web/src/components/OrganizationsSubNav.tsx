import type { ReactNode } from 'react';
import type { Context } from '../types';

export type OrganizationTab = 'orgaos' | 'setores' | 'stakeholders' | 'revisoes';

const tabTitles: Record<OrganizationTab, string> = {
  orgaos: 'Órgãos',
  setores: 'Setores',
  stakeholders: 'Stakeholders',
  revisoes: 'Revisões cadastrais',
};

export default function OrganizationsSubNav({
  active,
  role,
  canOpenOrganizationRecords = role !== 'manager',
  onNavigate,
  action,
  toolbarRight,
  subtitle = 'Consulte secretarias, setores vinculados, stakeholders de TIC e revisões cadastrais.',
}: {
  active: OrganizationTab;
  role: Context['role'];
  canOpenOrganizationRecords?: boolean;
  onNavigate?: (view: string) => void;
  action?: ReactNode;
  toolbarRight?: ReactNode;
  subtitle?: string;
}) {
  const tabs: { id: OrganizationTab; label: string; show: boolean }[] = [
    { id: 'orgaos', label: 'Órgãos', show: true },
    { id: 'setores', label: 'Setores', show: true },
    { id: 'stakeholders', label: 'Stakeholders', show: canOpenOrganizationRecords },
    { id: 'revisoes', label: 'Revisões cadastrais', show: canOpenOrganizationRecords },
  ];

  return (
    <>
      <header className="v4-editorial-header">
        <div className="v4-editorial-left">
          <div className="v4-editorial-badges">
            <span className="v4-org-pill">Rede institucional</span>
            <span className="v4-role-label">Órgãos · Cadastros</span>
          </div>
          <h1 className="v4-editorial-title">{tabTitles[active]}</h1>
          <p className="v4-editorial-subtitle">{subtitle}</p>
        </div>
        {action && <div className="v4-editorial-actions">{action}</div>}
      </header>

      <div className="v4-agenda-toolbar">
        <nav className="v4-agenda-tabs" aria-label="Cadastros de órgãos">
          {tabs
            .filter((t) => t.show)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                className="v4-agenda-tab"
                aria-pressed={active === t.id}
                onClick={() => onNavigate?.(t.id)}
              >
                {t.label}
              </button>
            ))}
        </nav>
        {toolbarRight && <div className="v4-agenda-toolbar-right">{toolbarRight}</div>}
      </div>
    </>
  );
}
