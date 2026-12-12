import { useId, useRef, useState } from 'react';
import DoeAlerts from './DoeAlerts';
import DoeHistory, { type PublicationFilter } from './DoeHistory';

const tabs = [
  { label: 'Lista de alertas', icon: 'notifications_active' },
  { label: 'Histórico do DOE', icon: 'history' },
];

export default function DoeWorkspace() {
  const id = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const toastTimer = useRef<number | null>(null);
  const [active, setActive] = useState(0);
  const [visited, setVisited] = useState(false);
  const [documentHash, setDocumentHash] = useState<string>();
  const [publication, setPublication] = useState<PublicationFilter>();
  const [alertsRevision, setAlertsRevision] = useState(0);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [toast, setToast] = useState('');

  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3200);
  }

  function activate(index: number) {
    setActive(index);
    if (index === 1) setVisited(true);
  }

  function openAlerts(filter?: PublicationFilter, hash?: string) {
    setDocumentHash(hash);
    setPublication(filter);
    setAlertsRevision((previous) => previous + 1);
    activate(0);
    tabRefs.current[0]?.focus();
  }

  function refreshCurrent() {
    if (active === 0) {
      setAlertsRevision((previous) => previous + 1);
    } else {
      setHistoryRevision((previous) => previous + 1);
    }
    showToast('Verificação do DOE-PE atualizada');
  }

  return (
    <div className="v4-doe-hub">
      <header className="v4-editorial-header">
        <div className="v4-editorial-left">
          <div className="v4-editorial-badges">
            <span className="v4-org-pill">Diário Oficial · PE</span>
            <span className="v4-role-label">Monitoramento DOE</span>
          </div>
          <h1 className="v4-editorial-title">Alertas DOE</h1>
          <p className="v4-editorial-subtitle">
            Leia e valide as publicações oficiais para vincular designações ao histórico dos órgãos.
          </p>
        </div>

        <div className="v4-editorial-actions">
          <button type="button" className="v4-doe-sync-btn" onClick={refreshCurrent}>
            <span className="material-symbols-outlined" aria-hidden="true">
              sync
            </span>
            <span>Atualizar leitura</span>
          </button>
        </div>
      </header>

      <div className="v4-doe-subtabs" role="tablist" aria-label="Alertas e histórico">
        {tabs.map((tab, index) => (
          <button
            key={tab.label}
            type="button"
            ref={(button) => {
              tabRefs.current[index] = button;
            }}
            id={id + '-tab-' + index}
            role="tab"
            aria-controls={id + '-panel-' + index}
            aria-selected={active === index}
            tabIndex={active === index ? 0 : -1}
            className={`v4-doe-subtab${active === index ? ' active' : ''}`}
            onClick={() => activate(index)}
            onKeyDown={(event) => {
              if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - index;
              activate(next);
              tabRefs.current[next]?.focus();
            }}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              {tab.icon}
            </span>
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={id + '-panel-0'}
        aria-labelledby={id + '-tab-0'}
        hidden={active !== 0}
      >
        <DoeAlerts
          key={alertsRevision}
          documentHash={documentHash}
          publicationFilter={publication}
          onClearDocument={() => setDocumentHash(undefined)}
          active={active === 0}
          onClearPublication={() => setPublication(undefined)}
          onToast={showToast}
        />
      </div>

      <div
        role="tabpanel"
        id={id + '-panel-1'}
        aria-labelledby={id + '-tab-1'}
        hidden={active !== 1}
      >
        {visited && (
          <DoeHistory
            key={historyRevision}
            active={active === 1}
            onAlerts={(filter) => openAlerts(filter)}
            onDocument={(hash) => openAlerts(undefined, hash)}
          />
        )}
      </div>

      {toast && (
        <div className="v4-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
