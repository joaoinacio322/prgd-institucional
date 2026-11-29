import { useId, useRef, useState } from 'react';
import DoeAlerts from './DoeAlerts';
import DoeHistory, { type PublicationFilter } from './DoeHistory';

const labels = ['Lista de alertas', 'Histórico do DOE'];

export default function DoeWorkspace() {
  const id = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [active, setActive] = useState(0);
  const [visited, setVisited] = useState(false);
  const [documentHash, setDocumentHash] = useState<string>();
  const [publication, setPublication] = useState<PublicationFilter>();
  const [alertsRevision, setAlertsRevision] = useState(0);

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
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">DIÁRIO OFICIAL DO ESTADO</span>
          <h1>Alertas DOE</h1>
        </div>
      </div>
      <div className="doe-history-tabs" role="tablist" aria-label="Alertas e histórico">
        {labels.map((label, index) => (
          <button
            key={label}
            ref={(button) => {
              tabRefs.current[index] = button;
            }}
            id={id + '-tab-' + index}
            role="tab"
            aria-controls={id + '-panel-' + index}
            aria-selected={active === index}
            tabIndex={active === index ? 0 : -1}
            onClick={() => activate(index)}
            onKeyDown={(event) => {
              if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - index;
              activate(next);
              tabRefs.current[next]?.focus();
            }}
          >
            {label}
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
            active={active === 1}
            onAlerts={(filter) => openAlerts(filter)}
            onDocument={(hash) => openAlerts(undefined, hash)}
          />
        )}
      </div>
    </>
  );
}
