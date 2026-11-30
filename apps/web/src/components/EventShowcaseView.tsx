import { ArrowRight, CalendarDays, ExternalLink, MapPin, Ticket } from 'lucide-react';
import type { ReactNode } from 'react';
import { useLayoutEffect, useRef } from 'react';
import type { Event } from '../types';
import BrandLogo from './BrandLogo';
import EventSchedule from './EventSchedule';
import { formatDate } from './Interface';
import { eventMapEmbed, eventMapLink, eventMapSearch, type EventPin } from './event-map';
import './event-showcase.css';

export type ShowcaseDraft = {
  description: string;
  organizer: string;
  contact: string;
  accent: string;
  cover: string | null;
  logo: string | null;
  useCardCover: boolean;
  map: EventPin | null;
};
export type ShowcasePage = Omit<ShowcaseDraft, 'useCardCover'> & {
  location: string;
  address: string | null;
};
export type ShowcaseState = {
  slug: string;
  draft: ShowcaseDraft;
  revision: number;
  eventVersion: number;
  published: boolean;
  canPublish: boolean;
};
export type ShowcaseEvent = Pick<
  Event,
  'id' | 'title' | 'starts_at' | 'day_schedule' | 'additional_days' | 'event_format'
> & {
  registration_opens_at: string;
  registration_state: 'upcoming' | 'open' | 'closed' | 'full';
};

const formats = { presencial: 'Presencial', online: 'Online', hibrido: 'Híbrido' };

export default function EventShowcaseView({
  event,
  page,
  registered,
  preview = false,
}: {
  event: ShowcaseEvent;
  page: ShowcasePage;
  registered?: boolean;
  preview?: boolean;
}) {
  const surface = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    surface.current?.style.setProperty('--showcase-accent', page.accent);
  }, [page.accent]);
  const Title = preview ? 'h3' : 'h1';
  const Heading = preview ? 'h4' : 'h2';
  const registration: Record<ShowcaseEvent['registration_state'], ReactNode> = {
    open: 'Inscrições abertas',
    upcoming: <>Inscrições abrem em {formatDate(event.registration_opens_at)}</>,
    full: 'Vagas esgotadas',
    closed: 'Inscrições encerradas',
  };
  const mapLink = page.map
    ? eventMapLink(page.map)
    : page.address
      ? eventMapSearch(page.location, page.address)
      : null;
  return (
    <div className="event-showcase" ref={surface}>
      <div className="showcase-brand">
        <BrandLogo />
        <span>Plataforma de Relacionamento do Governo Digital</span>
      </div>
      {page.cover && <img className="showcase-cover" src={page.cover} alt="" />}
      <section className="showcase-summary">
        <div className="showcase-intro">
          {event.event_format && <p className="showcase-format">{formats[event.event_format]}</p>}
          <Title>{event.title}</Title>
          <div className="showcase-detail-line">
            <CalendarDays size={19} aria-hidden="true" />
            <div>
              <EventSchedule event={event} />
              <small>Horário de Recife</small>
            </div>
          </div>
          {(page.location || page.address) && (
            <div className="showcase-detail-line">
              <MapPin size={19} aria-hidden="true" />
              <div>
                {page.location && <strong>{page.location}</strong>}
                {page.address && <p>{page.address}</p>}
              </div>
            </div>
          )}
        </div>
        <div className="showcase-cta">
          <span>
            <Ticket size={18} aria-hidden="true" /> {registration[event.registration_state]}
          </span>
          {registered || event.registration_state === 'open' ? (
            preview ? (
              <span className="primary">
                Fazer inscrição <ArrowRight size={17} aria-hidden="true" />
              </span>
            ) : (
              <a className="primary" href={'/?evento=' + event.id}>
                {registered ? 'Ver minha inscrição' : 'Fazer inscrição'}{' '}
                <ArrowRight size={17} aria-hidden="true" />
              </a>
            )
          ) : null}
        </div>
      </section>
      {page.description && (
        <section className="showcase-about">
          <Heading>Sobre o evento</Heading>
          <p>{page.description}</p>
        </section>
      )}
      {event.event_format !== 'online' && mapLink && (
        <section className="showcase-map">
          <div className="showcase-map-header">
            <Heading>Como chegar</Heading>
            <a href={mapLink} target="_blank" rel="noopener noreferrer">
              {page.map ? 'Abrir mapa' : 'Buscar endereço no mapa'}{' '}
              <ExternalLink size={15} aria-hidden="true" />
            </a>
          </div>
          {page.map && (
            <iframe
              title="Mapa com o local do evento marcado"
              src={eventMapEmbed(page.map)}
              loading="lazy"
              referrerPolicy="no-referrer"
              sandbox="allow-scripts allow-same-origin"
            />
          )}
        </section>
      )}
      {(page.logo || page.organizer || page.contact) && (
        <footer className="showcase-organizer">
          {page.logo && (
            <img className="showcase-logo" src={page.logo} alt="Logomarca do organizador" />
          )}
          <div>
            <Heading>Organizado por</Heading>
            {page.organizer && <p>{page.organizer}</p>}
          </div>
          {page.contact && (
            <a href={preview ? undefined : 'mailto:' + page.contact}>{page.contact}</a>
          )}
        </footer>
      )}
    </div>
  );
}
