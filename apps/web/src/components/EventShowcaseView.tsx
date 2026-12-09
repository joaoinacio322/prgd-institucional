import { ArrowRight, CalendarDays, Copy, ExternalLink, Mail, MapPin, Share2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Event } from '../types';
import BrandLogo from './BrandLogo';
import EventSchedule from './EventSchedule';
import EventProgramView from './EventProgramView';
import type { ProgramItem } from './event-program';
import { eventMapEmbed, type EventPin } from './event-map';
import { api } from '../api';
import './event-showcase.css';

export type ShowcaseDraft = {
  description: string;
  organizer: string;
  contact: string;
  accent: string;
  backgroundColor: string;
  backgroundImage: string | null;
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
  registration_state: 'upcoming' | 'open' | 'closed' | 'full';
  program?: ProgramItem[];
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
  const mapUrl = pin ? `https://www.openstreetmap.org/?mlat=${pin.latitude}&mlon=${pin.longitude}#map=17/${pin.latitude}/${pin.longitude}` : null;
  return (
    <section className="showcase-map">
      <div className="showcase-map-header">
        <div><Heading>Como chegar</Heading>{address && <p className="showcase-map-address">{address}</p>}</div>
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
      <div className="showcase-map-actions">
        {mapUrl && <a className="secondary" href={mapUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={17} aria-hidden="true" /> Abrir no mapa</a>}
        {address && <button type="button" className="secondary" onClick={() => void navigator.clipboard?.writeText(address)}><Copy size={17} aria-hidden="true" /> Copiar endereço</button>}
      </div>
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
  const registrationLabel = registered ? 'Ver minha inscrição' : 'Fazer inscrição';
  async function shareEvent() {
    if (preview || typeof window === 'undefined') return;
    if (navigator.share) {
      try { await navigator.share({ title: event.title, url: window.location.href }); } catch { /* Compartilhamento cancelado. */ }
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(window.location.href);
    }
  }
  return (
    <div className="event-showcase" ref={surface}>
      <div className="showcase-brand">
        <div className="showcase-brand-identity"><span className="showcase-government">Governo de Pernambuco</span><span className="showcase-brand-divider" aria-hidden="true" /><BrandLogo /><span>Plataforma de Relacionamento do Governo Digital</span></div>
        {!preview && <button type="button" className="showcase-share" onClick={() => void shareEvent()} aria-label="Compartilhar evento"><Share2 size={18} aria-hidden="true" /><span>Compartilhar</span></button>}
      </div>
      {page.cover && <div className="showcase-cover-frame"><img className="showcase-cover" src={page.cover} alt="" /></div>}
      <section className="showcase-summary">
        {event.event_format && <p className="showcase-format">{formats[event.event_format]}</p>}
        <Title>{event.title}</Title>
        <div className="showcase-details">
          <div className="showcase-detail-line">
            <span className="showcase-detail-icon"><CalendarDays size={21} aria-hidden="true" /></span>
            <div><span className="showcase-detail-label">Datas e horários</span><EventSchedule event={event} /><small>Horário de Recife</small></div>
          </div>
          {(page.location || page.address) && (
            <div className="showcase-detail-line">
              <span className="showcase-detail-icon"><MapPin size={21} aria-hidden="true" /></span>
              <div><span className="showcase-detail-label">Local</span>{page.location && <strong>{page.location}</strong>}{page.address && <p>{page.address}</p>}</div>
            </div>
          )}
        </div>
        {event.registration_state === 'open' &&
          (preview ? (
            <span className="primary showcase-register-button">
              {registrationLabel} <ArrowRight size={17} aria-hidden="true" />
            </span>
          ) : (
            <a className="primary showcase-register-button" href={'/?evento=' + event.id}>
              {registrationLabel} <ArrowRight size={17} aria-hidden="true" />
            </a>
          ))}
      </section>
      {page.description && (
        <section className="showcase-about">
          <Heading>Sobre o evento</Heading>
          <p>{page.description}</p>
        </section>
      )}
      <EventProgramView activities={event.program ?? []} preview={preview} />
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
          {page.organizer && <span className="showcase-organizer-eyebrow">Organizado por</span>}
          {page.logo ? (
            <img className="showcase-logo" src={page.logo} alt="Logomarca do organizador" />
          ) : (
            <BrandLogo />
          )}
          {page.organizer && (
            <div>
              <Heading>{page.organizer}</Heading>
              <p>PRGD · Plataforma de Relacionamento do Governo Digital · Governo de Pernambuco</p>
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
