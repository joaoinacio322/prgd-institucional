import { useEffect, useState } from 'react';
import { api } from '../api';
import EventShowcaseView, {
  type ShowcasePage,
  type ShowcaseEvent,
} from '../components/EventShowcaseView';
import type { Session } from '../types';

type Publication = ShowcaseEvent & ShowcasePage;

export default function PublicEvent({ slug }: { slug: string }) {
  const [page, setPage] = useState<Publication>();
  const [registered, setRegistered] = useState(false);
  const [registrationId, setRegistrationId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const theme = localStorage.getItem('prgd-theme');
    if (theme) document.documentElement.dataset.theme = theme;
    if (!/^[a-z0-9][a-z0-9-]{0,71}$/.test(slug)) {
      setError('Página do evento indisponível.');
      return;
    }
    let active = true;
    api<Publication>('/api/divulgacao/eventos/' + slug)
      .then(async (publication) => {
        if (!active) return;
        setPage(publication);
        document.title = publication.title + ' · PRGD';
        try {
          const session = await api<Session>('/api/session');
          if (session.authenticated && active) {
            const registration = await api<{ registration: { id: string; status: string } | null }>(
              '/api/area-eventos/' + publication.id,
            );
            if (active) {
              const confirmed = registration.registration?.status === 'confirmed';
              setRegistered(confirmed);
              setRegistrationId(confirmed ? registration.registration!.id : null);
            }
          }
        } catch {
          // Visitante anônimo ou sessão expirada: mantém botão padrão de inscrição.
        }
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  if (page) {
    return (
      <EventShowcaseView
        event={page}
        page={page}
        registered={registered}
        registrationId={registrationId ?? undefined}
        publicSlug={slug}
        onRegistered={(id) => {
          setRegistered(true);
          setRegistrationId(id);
        }}
      />
    );
  }

  return (
    <main className="v4-pub-fallback-page">
      {error ? (
        <div className="v4-pub-fallback-card">
          <span className="material-symbols-outlined v4-pub-fallback-icon" aria-hidden="true">
            event_busy
          </span>
          <h1>{error}</h1>
          <p>Verifique se o link foi digitado corretamente ou se o evento ainda está disponível.</p>
          <a href="/" className="v4-pub-cta-btn">
            <span>Ir para o PRGD</span>
            <span className="material-symbols-outlined" aria-hidden="true">
              arrow_forward
            </span>
          </a>
        </div>
      ) : (
        <p className="v4-pub-loading" role="status">
          Carregando evento…
        </p>
      )}
    </main>
  );
}
