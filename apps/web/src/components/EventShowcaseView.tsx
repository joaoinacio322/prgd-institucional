import { ArrowRight, CalendarDays, Mail, MapPin, Ticket } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Event } from '../types';
import BrandLogo from './BrandLogo';
import EventSchedule from './EventSchedule';
import { formatDate } from './Interface';
import { eventMapEmbed, type EventPin } from './event-map';
import { api } from '../api';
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

type MapResult =
  | { status: 'ready'; pin: EventPin }
  | { status: 'pending' | 'not_found' | 'unavailable' };

function ShowcaseMap({
  slug,
  manualPin,
  address,
}: {
  slug?: string;
  manualPin: EventPin | null;
  address: string | null;
}) {
  const [result, setResult] = useState<MapResult>({ status: 'pending' });
  useEffect(() => {
    if (manualPin || !slug || !address) return;
    let active = true;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const response = await api<MapResult>('/api/divulgacao/eventos/' + slug + '/mapa');
        if (!active) return;
        if (response.status === 'pending' && ++attempts < 6) timer = setTimeout(load, 2000);
        else setResult(response.status === 'pending' ? { status: 'unavailable' } : response);
      } catch {
        if (active) setResult({ status: 'unavailable' });
      }
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [address, manualPin, slug]);
  if (!manualPin && !address) return null;
  const pin = manualPin ?? (result.status === 'ready' ? result.pin : null);
  const Heading = slug ? 'h2' : 'h4';
  return (
    <section className="showcase-map">
      <div className="showcase-map-header">
        <Heading>Como chegar</Heading>
      </div>
      {pin ? (
        <iframe
          title="Mapa com o local do evento marcado"
          src={eventMapEmbed(pin)}
          loading="lazy"
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin"
        />
      ) : (
        <p className="showcase-map-status" role="status">
          {!slug
            ? 'O mapa automático fica disponível na página publicada.'
            : result.status === 'pending'
              ? 'Localizando o endereço no OpenStreetMap…'
              : result.status === 'not_found'
                ? 'O OpenStreetMap ainda não confirmou esse endereço.'
                : 'O mapa está temporariamente indisponível.'}
        </p>
      )}
    </section>
  );
}

export default function EventShowcaseView({
  event,
  page,
  registered,
  preview = false,
  publicSlug,
}: {
  event: ShowcaseEvent;
  page: ShowcasePage;
  registered?: boolean;
  preview?: boolean;
  publicSlug?: string;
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
      {event.event_format !== 'online' && (
        <ShowcaseMap
          key={publicSlug ?? 'previa'}
          slug={publicSlug}
          address={page.address}
          manualPin={page.map}
        />
      )}
      {(page.logo || page.organizer || page.contact) && (
        <footer className="showcase-organizer">
          {page.logo ? (
            <img className="showcase-logo" src={page.logo} alt="Logomarca do organizador" />
          ) : (
            <BrandLogo />
          )}
          {page.organizer && (
            <div>
              <Heading>Organizado por</Heading>
              <p>{page.organizer}</p>
            </div>
          )}
          {page.contact && (
            <a
              className="secondary showcase-contact-button"
              href={
                preview
                  ? undefined
                  : 'mailto:' + encodeURIComponent(page.contact).replace('%40', '@')
              }
            >
              <Mail size={17} aria-hidden="true" /> Entrar em contato
            </a>
          )}
        </footer>
      )}
    </div>
  );
}
