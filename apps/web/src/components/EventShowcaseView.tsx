import { ArrowRight, CalendarDays, MapPin, Ticket } from 'lucide-react';
import type { ReactNode } from 'react';
import { useLayoutEffect, useRef } from 'react';
import type { Event } from '../types';
import BrandLogo from './BrandLogo';
import EventSchedule from './EventSchedule';
import { formatDate } from './Interface';
import './event-showcase.css';

export type ShowcaseDraft = {
  description: string;
  location: string;
  contact: string;
  accent: string;
  cover: string | null;
  logo: string | null;
  useCardCover: boolean;
};
export type ShowcaseState = {
  slug: string;
  draft: ShowcaseDraft;
  revision: number;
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
  page: Omit<ShowcaseDraft, 'useCardCover'>;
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
  return (
    <div className="event-showcase" ref={surface}>
      <div className="showcase-brand">
        <BrandLogo />
        <span>Plataforma de Relacionamento do Governo Digital</span>
      </div>
      <div className="showcase-hero">
        <div className="showcase-intro">
          {page.logo && <img className="showcase-logo" src={page.logo} alt="Logomarca do evento" />}
          {event.event_format && <p className="showcase-format">{formats[event.event_format]}</p>}
          <Title>{event.title}</Title>
          <div className="showcase-cta">
            <span>
              <Ticket size={19} aria-hidden="true" /> {registration[event.registration_state]}
            </span>
            {registered || event.registration_state === 'open' ? (
              preview ? (
                <span className="primary">
                  Fazer inscrição <ArrowRight size={17} aria-hidden="true" />
                </span>
              ) : (
                <a className="primary" href={'/?evento=' + event.id}>
                  {registered ? 'Ver minha inscrição' : 'Fazer inscrição'}
                  <ArrowRight size={17} aria-hidden="true" />
                </a>
              )
            ) : null}
          </div>
        </div>
        {page.cover && <img className="showcase-cover" src={page.cover} alt="" />}
      </div>
      <div className="showcase-content">
        {page.description && (
          <section className="showcase-about">
            <Heading>Sobre o evento</Heading>
            <p>{page.description}</p>
          </section>
        )}
        <section className="showcase-date">
          <Heading>
            <CalendarDays size={21} aria-hidden="true" /> Data e horário
          </Heading>
          <EventSchedule event={event} />
          <small>Horário de Recife</small>
        </section>
        {page.location && (
          <section className="showcase-location">
            <Heading>
              <MapPin size={21} aria-hidden="true" /> Local
            </Heading>
            <p>{page.location}</p>
          </section>
        )}
        {page.contact && (
          <section className="showcase-contact">
            <Heading>Contato institucional</Heading>
            <a href={preview ? undefined : 'mailto:' + page.contact}>{page.contact}</a>
          </section>
        )}
      </div>
    </div>
  );
}
