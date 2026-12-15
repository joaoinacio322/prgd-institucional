import { useEffect, useState } from 'react';
import { api } from '../api';
import { ErrorNotice } from '../components/Interface';
import './portal-views-v4.css';

type ValidatorEvent = { id: string; title: string; starts_at: string; location: string };

export default function CredentialingHomeV4() {
  const [events, setEvents] = useState<ValidatorEvent[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api<{ items: ValidatorEvent[] }>('/api/portal/validador-eventos')
      .then((result) => { if (active) setEvents(result.items); })
      .catch((reason) => { if (active) setError((reason as Error).message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  return (
    <div className="v4-pv-page">
      <header className="v4-pv-head">
        <div className="v4-pv-head-copy">
          <span className="v4-pv-pill">Credenciamento</span>
          <h1 className="v4-pv-title">Validador de eventos</h1>
          <p className="v4-pv-sub">Escolha o evento para abrir o validador QR Code.</p>
        </div>
      </header>
      <ErrorNotice message={error} />
      {loading && <p role="status">Carregando eventos…</p>}
      {!loading && !error && !events.length && <p>Nenhum evento disponível para credenciamento.</p>}
      <div className="v4-pv-col">
        {events.map((event) => (
          <article className="v4-pv-card" key={event.id}>
            <h2 className="v4-pv-card-title">{event.title}</h2>
            <p className="v4-pv-card-meta">
              {new Date(event.starts_at).toLocaleDateString('pt-BR')} · {event.location}
            </p>
            <a className="v4-pv-btn-primary" href={`/validador/${event.id}`}>
              Abrir validador
            </a>
          </article>
        ))}
      </div>
    </div>
  );
}
