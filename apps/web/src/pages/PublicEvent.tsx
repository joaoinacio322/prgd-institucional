import { useEffect, useState } from 'react';
import { api } from '../api';
import EventShowcaseView, {
  type ShowcasePage,
  type ShowcaseEvent,
} from '../components/EventShowcaseView';
import { GovernmentBar } from '../components/Interface';
import type { Session } from '../types';
import { showcaseBackgroundStyle } from '../components/ShowcaseBackgroundField';

type Publication = ShowcaseEvent & ShowcasePage;

export default function PublicEvent({ slug }: { slug: string }) {
  const [page, setPage] = useState<Publication>();
  const [registered, setRegistered] = useState(false);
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
        const session = await api<Session>('/api/session');
        if (session.authenticated && active) {
          const registration = await api<{ registration: { status: string } | null }>(
            '/api/area-eventos/' + publication.id,
          );
          if (active) setRegistered(registration.registration?.status === 'confirmed');
        }
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [slug]);
  return (
    <>
      <GovernmentBar />
      <main
        className="public-event-page"
        style={showcaseBackgroundStyle(page?.backgroundColor, page?.backgroundImage)}
      >
        {page ? (
          <EventShowcaseView event={page} page={page} registered={registered} publicSlug={slug} />
        ) : error ? (
          <div className="showcase-unavailable">
            <h1>{error}</h1>
            <a href="/">Ir para o PRGD</a>
          </div>
        ) : (
          <p className="showcase-unavailable" role="status">
            Carregando evento…
          </p>
        )}
      </main>
    </>
  );
}
