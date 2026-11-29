import { CalendarDays, MapPin, ArrowRight, ExternalLink, ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, ApiError } from '../api';
import BrandLogo from '../components/BrandLogo';
import EventSchedule from '../components/EventSchedule';
import { formatDate } from '../components/Interface';
import type { PublicEvent } from '../components/public-event-types';
import type { Session } from '../types';

const statusLabels = {
  open: 'Inscrições abertas',
  upcoming: 'Inscrições ainda não abertas',
  full: 'Vagas esgotadas',
  closed: 'Inscrições encerradas',
};

export function EventPresentation({ event, action }: { event: PublicEvent; action?: ReactNode }) {
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    page.current?.style.setProperty('--event-accent', event.accent);
  }, [event.accent]);
  return (
    <article className="event-public" ref={page}>
      <header className="event-public-hero">
        <div className="event-public-intro">
          {event.logoImage && (
            <img className="event-public-logo" src={event.logoImage} alt="Marca do evento" />
          )}
          <h1>{event.title}</h1>
          <ul className="event-public-facts">
            <li>
              <CalendarDays size={20} aria-hidden="true" />
              {formatDate(event.starts_at)}
            </li>
            {event.location && (
              <li>
                <MapPin size={20} aria-hidden="true" />
                {event.location}
              </li>
            )}
          </ul>
          <div className="event-public-action">
            <span>{statusLabels[event.registrationState]}</span>
            {action}
          </div>
        </div>
        {event.coverImage && <img className="event-public-cover" src={event.coverImage} alt="" />}
      </header>
      <div className="event-public-sections">
        {event.description && (
          <section>
            <h2>Sobre o evento</h2>
            <p className="event-public-description">{event.description}</p>
          </section>
        )}
        <aside className="event-public-side">
          <section>
            <h2>Programação</h2>
            <EventSchedule event={event} />
          </section>
          {event.location && (
            <section>
              <h2>Como chegar</h2>
              <p>{event.location}</p>
              <a
                href={
                  'https://www.google.com/maps/search/?api=1&query=' +
                  encodeURIComponent(event.location)
                }
                target="_blank"
                rel="noopener noreferrer"
              >
                Abrir no mapa <ExternalLink size={14} aria-hidden="true" />
              </a>
            </section>
          )}
        </aside>
        {(event.organizer || event.contact) && (
          <section className="event-public-organization">
            <h2>Organização</h2>
            {event.organizer && <p>{event.organizer}</p>}
            {event.contact && <a href={'mailto:' + event.contact}>{event.contact}</a>}
          </section>
        )}
      </div>
    </article>
  );
}

export default function PublicEventLanding({ slug }: { slug: string }) {
  const [event, setEvent] = useState<PublicEvent>();
  const [state, setState] = useState<'loading' | 'unavailable' | 'error' | 'ready'>('loading');
  const [alreadyRegistered, setAlreadyRegistered] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const e = await api<PublicEvent>('/api/divulgacao/eventos/' + encodeURIComponent(slug));
        if (!active) return;
        setEvent(e);
        setState('ready');
        const session = await api<Session>('/api/session').catch(() => null);
        if (session?.authenticated && active) {
          const detail = await api<{ registration: { status: string } | null }>(
            '/api/area-eventos/' + e.id,
          ).catch(() => null);
          if (active) setAlreadyRegistered(detail?.registration?.status === 'confirmed');
        }
      } catch (error) {
        if (active)
          setState(error instanceof ApiError && error.status === 404 ? 'unavailable' : 'error');
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [slug]);
  useEffect(() => {
    if (event) document.title = event.title + ' · PRGD';
  }, [event]);
  return (
    <main className="event-public-shell">
      <nav className="event-public-nav" aria-label="Navegação do evento">
        <a href="/" aria-label="Início do PRGD">
          <BrandLogo />
        </a>
        <a href="/">
          <ArrowLeft size={16} aria-hidden="true" /> Ir para o PRGD
        </a>
      </nav>
      {event ? (
        <EventPresentation
          event={event}
          action={
            event.registrationState === 'open' || alreadyRegistered ? (
              <a className="event-public-cta" href={'/?evento=' + event.id}>
                {alreadyRegistered ? 'Ver minha inscrição' : 'Inscrever-se'}{' '}
                <ArrowRight size={18} aria-hidden="true" />
              </a>
            ) : undefined
          }
        />
      ) : (
        <section className="event-public-unavailable">
          {state === 'loading' ? (
            <p role="status">Carregando evento…</p>
          ) : (
            <>
              <h1>
                {state === 'unavailable'
                  ? 'Página do evento indisponível'
                  : 'Não foi possível carregar o evento'}
              </h1>
              {state === 'error' && (
                <button className="primary" onClick={() => window.location.reload()}>
                  Tentar novamente
                </button>
              )}
            </>
          )}
        </section>
      )}
      <footer className="event-public-footer">
        PRGD · Gerência de Relacionamento do Governo Digital · ATI/PE
      </footer>
    </main>
  );
}
