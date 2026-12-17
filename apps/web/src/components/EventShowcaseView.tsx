import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Event } from '../types';
import grgdLogo from '../assets/grgd-logo.png';
import { formatPhone } from './LocalizedInputs';
import type { ContactEntry } from './ContactsRepeater';
import EventProgramView from './EventProgramView';
import type { ProgramItem } from './event-program';
import { eventMapEmbed, type EventPin } from './event-map';
import PublicRegistrationModal from './PublicRegistrationModal';
import { api } from '../api';
import './event-showcase.css';

export type ShowcaseDraft = {
  description: string;
  organizer: string;
  contact: string;
  contactWhatsapp?: string;
  contacts?: ContactEntry[];
  streamUrl?: string;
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
  registration_opens_at?: string;
  program?: ProgramItem[];
};

const formats: Record<string, string> = {
  presencial: 'Presencial',
  online: 'Online',
  hibrido: 'Híbrido',
};

const dayMonthFormatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  day: '2-digit',
  month: '2-digit',
});

const timeFormatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  hour: '2-digit',
  minute: '2-digit',
});

const fullDateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function formatScheduleLines(event: ShowcaseEvent): string[] {
  if (event.day_schedule?.length) {
    return event.day_schedule.map((slot, idx) => {
      const start = new Date(slot.startsAt);
      const dayLabel = dayMonthFormatter.format(start);
      const startTime = timeFormatter.format(start);
      const endTime = slot.endsAt ? ` às ${timeFormatter.format(new Date(slot.endsAt))}` : '';
      const prefix = event.day_schedule!.length > 1 ? `Dia ${idx + 1} · ` : '';
      return `${prefix}${dayLabel} · ${startTime}${endTime}`;
    });
  }
  const start = new Date(event.starts_at);
  const lines = [`${dayMonthFormatter.format(start)} · ${timeFormatter.format(start)}`];
  if (event.additional_days?.length) {
    const startTime = timeFormatter.format(start);
    event.additional_days.forEach((isoDay, idx) => {
      const [, mm, dd] = isoDay.split('-');
      if (dd && mm) lines.push(`Dia ${idx + 2} · ${dd}/${mm} · ${startTime}`);
    });
  }
  return lines;
}

function extractCep(address: string | null): string | null {
  if (!address) return null;
  const match = /\b(\d{5})-?(\d{3})\b/.exec(address);
  return match ? `CEP ${match[1]}-${match[2]}` : null;
}

function extractLead(description: string): string {
  const firstParagraph = description
    .split(/\n+/)
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstParagraph) return '';
  if (firstParagraph.length <= 210) return firstParagraph;
  const cut = firstParagraph.slice(0, 207);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 120 ? cut.slice(0, lastSpace) : cut) + '…';
}

function whatsappHref(raw: string, title: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const international = digits.startsWith('55') && digits.length >= 12 ? digits : '55' + digits;
  const text = encodeURIComponent(`Olá! Gostaria de informações sobre o evento ${title}.`);
  return `https://wa.me/${international}?text=${text}`;
}

type MapResult =
  | { status: 'ready'; pin: EventPin }
  | { status: 'pending' | 'not_found' | 'unavailable' };

function ShowcaseMap({
  slug,
  manualPin,
  location,
  address,
  preview,
  onCopied,
}: {
  slug?: string;
  manualPin: EventPin | null;
  location: string;
  address: string | null;
  preview: boolean;
  onCopied: (msg: string) => void;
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

  if (!manualPin && !address && !location) return null;

  const pin = manualPin ?? (result.status === 'ready' ? result.pin : null);
  const Heading = preview ? 'h4' : 'h2';
  const cepBadge = extractCep(address);
  const mapsQuery = pin
    ? `${pin.latitude},${pin.longitude}`
    : [location, address].filter(Boolean).join(' ');
  const mapUrl = mapsQuery
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`
    : null;
  const fullLine = [location, address].filter(Boolean).join(' — ');

  return (
    <section id="como-chegar" aria-label="Como chegar" className="v4-pub-card">
      <header className="v4-pub-map-head">
        <div className="v4-pub-sec-title">
          <span className="v4-pub-accent-bar" aria-hidden="true" />
          <div>
            <Heading className="v4-pub-h2">Como chegar</Heading>
            {fullLine && <p className="v4-pub-map-addr">{fullLine}</p>}
          </div>
        </div>
        {cepBadge && <span className="v4-pub-cep-pill">{cepBadge}</span>}
      </header>

      <div className="v4-pub-map-frame">
        {pin ? (
          <iframe
            title="Mapa com o local do evento marcado"
            src={eventMapEmbed(pin)}
            loading="lazy"
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin"
          />
        ) : (
          <div className="v4-pub-map-placeholder">
            <div className="v4-pub-map-pin-chip">
              <span className="material-symbols-outlined" aria-hidden="true">
                location_on
              </span>
              <span>{location || 'Local do evento'}</span>
            </div>
            <span className="v4-pub-map-pin-dot" aria-hidden="true" />
            <p className="v4-pub-map-status" role="status">
              {!slug
                ? 'O mapa automático fica disponível na página publicada.'
                : !address
                  ? 'Consulte o endereço no Google Maps.'
                  : result.status === 'pending'
                    ? 'Localizando o endereço no mapa…'
                    : 'Visualize a rota diretamente no Google Maps.'}
            </p>
          </div>
        )}

        {mapUrl && (
          <a
            href={mapUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Abrir localização no Google Maps"
            className="v4-pub-map-float-btn"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 2C8.13 2 5 5.13 5 9c0 1.74.5 3.37 1.41 4.84.95 1.54 2.2 2.86 3.16 4.4.47.75.81 1.45 1.17 2.26.26.55.47 1.5 1.26 1.5s1-.95 1.26-1.5c.37-.81.7-1.51 1.17-2.26.96-1.53 2.21-2.85 3.16-4.4C18.5 12.37 19 10.74 19 9c0-3.87-3.13-7-7-7z"
                fill="#EA4335"
              />
              <path d="M12 2v7h7c0-3.87-3.13-7-7-7z" fill="#4285F4" />
              <path d="M5 9c0 1.74.5 3.37 1.41 4.84L12 9H5z" fill="#FBBC04" />
              <path
                d="M12 9l-5.59 4.84c.95 1.54 2.2 2.86 3.16 4.4.47.75.81 1.45 1.17 2.26.26.55.47 1.5 1.26 1.5V9z"
                fill="#34A853"
              />
              <circle cx="12" cy="9" r="2.7" fill="#FFFFFF" />
            </svg>
            <span>Abrir no mapa</span>
          </a>
        )}
      </div>

      {(address || mapUrl) && !preview && (
        <div className="v4-pub-map-foot">
          {mapUrl && (
            <a
              href={mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="v4-pub-copy-btn"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                open_in_new
              </span>
              <span>Abrir no Google Maps</span>
            </a>
          )}
          {address && (
            <button
              type="button"
              className="v4-pub-copy-btn"
              onClick={() => {
                void navigator.clipboard?.writeText(address);
                onCopied('Endereço copiado!');
              }}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                content_copy
              </span>
              <span>Copiar endereço</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export default function EventShowcaseView({
  event,
  page,
  registered,
  registrationId,
  preview = false,
  publicSlug,
  onRegistered,
}: {
  event: ShowcaseEvent;
  page: ShowcasePage;
  registered?: boolean;
  registrationId?: string;
  preview?: boolean;
  publicSlug?: string;
  onRegistered?: (registrationId: string) => void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const [toast, setToast] = useState('');
  const [regModalOpen, setRegModalOpen] = useState(false);
  const [dark, setDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark',
  );

  useLayoutEffect(() => {
    const accent = page.accent && /^#[0-9a-f]{6}$/i.test(page.accent) ? page.accent : '#0A2558';
    surface.current?.style.setProperty('--showcase-accent', accent);
  }, [page.accent]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3000);
  }

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    const value = next ? 'dark' : 'light';
    document.documentElement.dataset.theme = value;
    localStorage.setItem('prgd-theme', value);
  }

  async function shareEvent() {
    if (preview || typeof window === 'undefined') return;
    if (navigator.share) {
      try {
        await navigator.share({ title: event.title, url: window.location.href });
        return;
      } catch {
        // Fallback para copiar link se compartilhamento nativo for cancelado ou indisponível.
      }
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(window.location.href).catch(() => {});
      showToast('Link da página copiado!');
    }
  }

  const Title = preview ? 'h3' : 'h1';
  const Heading = preview ? 'h4' : 'h2';
  const paragraphs = (page.description || '')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const leadText = extractLead(page.description || '');
  const scheduleLines = formatScheduleLines(event);

  const statusMeta =
    event.registration_state === 'open'
      ? { heroLabel: 'Inscrições abertas', cardLabel: 'Vagas abertas', open: true }
      : event.registration_state === 'upcoming'
        ? {
            heroLabel: event.registration_opens_at
              ? `Abre em ${fullDateTimeFormatter.format(new Date(event.registration_opens_at))}`
              : 'Inscrições em breve',
            cardLabel: 'Em breve',
            open: false,
          }
        : event.registration_state === 'full'
          ? { heroLabel: 'Vagas esgotadas', cardLabel: 'Lotado', open: false }
          : { heroLabel: 'Inscrições encerradas', cardLabel: 'Encerradas', open: false };

  const ctaHref =
    registered && registrationId
      ? `/inscricoes/${registrationId}/comprovante`
      : publicSlug
        ? `/eventos/${publicSlug}/inscricao`
        : '/?evento=' + event.id;
  const ctaLabel = registered ? 'Ver minha inscrição' : 'Fazer inscrição';
  const canClickCta = registered || statusMeta.open;
  const waUrl = page.contactWhatsapp ? whatsappHref(page.contactWhatsapp, event.title) : null;
  const formattedWa = page.contactWhatsapp ? formatPhone(page.contactWhatsapp) : '';
  const hasContact = Boolean(page.contact || waUrl);
  const organizerTitle = page.organizer || 'GRGD · Governo Digital de Pernambuco';
  const isSolidHero = Boolean(page.backgroundColor && !page.cover);

  return (
    <div
      className={'v4-pub-shell' + (preview ? ' is-preview' : '')}
      ref={surface}
    >
      {/* 1. Discreet Institutional Top Bar */}
      <div className="v4-pub-topbar">
        <div className="v4-pub-topbar-inner">
          <div className="v4-pub-brand-row">
            <div className="v4-pub-gov-chip">
              <span className="v4-pub-gov-dot" aria-hidden="true" />
              <span>Governo de Pernambuco</span>
            </div>
            <span className="v4-pub-vsep" aria-hidden="true" />
            <a href="/" className="v4-pub-prgd-link">
              <span className="v4-pub-grgd-mini">
                <img src={grgdLogo} alt="" aria-hidden="true" />
              </span>
              <strong className="v4-pub-prgd-code">PRGD</strong>
              <span className="v4-pub-prgd-sub">
                Plataforma de Relacionamento do Governo Digital
              </span>
            </a>
          </div>

          {!preview && (
            <div className="v4-pub-top-actions">
              <a href="/#minhas-inscricoes" className="v4-pub-my-regs-btn">
                <span className="material-symbols-outlined" aria-hidden="true">
                  qr_code_2
                </span>
                <span className="v4-pub-my-regs-desktop">Minhas inscrições</span>
                <span className="v4-pub-my-regs-mobile">Inscrições</span>
              </a>
              <button
                type="button"
                className="v4-pub-theme-btn"
                onClick={toggleTheme}
                aria-label="Alternar tema claro e escuro"
                title="Alternar tema"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  {dark ? 'light_mode' : 'dark_mode'}
                </span>
              </button>
              <button
                type="button"
                className="v4-pub-share-btn"
                onClick={() => void shareEvent()}
                aria-label="Compartilhar página do evento"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  share
                </span>
                <span>Compartilhar</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 2. Full-Bleed Cover-Image Hero */}
      <header
        className="v4-pub-hero"
        style={
          isSolidHero
            ? { background: `linear-gradient(135deg, #071A3F 0%, ${page.accent || '#0A2558'} 100%)` }
            : !page.cover
              ? { background: `linear-gradient(135deg, #071A3F 0%, ${page.accent || '#0A2558'} 100%)` }
              : undefined
        }
      >
        {page.cover && (
          <>
            <img src={page.cover} alt="" aria-hidden="true" className="v4-pub-hero-img" />
            <div className="v4-pub-hero-scrim" aria-hidden="true" />
          </>
        )}

        <div className="v4-pub-hero-inner">
          <div className="v4-pub-hero-badges">
            {event.event_format && formats[event.event_format] && (
              <span className="v4-pub-format-pill">{formats[event.event_format]}</span>
            )}
            <span className="v4-pub-status-pill" role="status">
              <span
                className={'v4-pub-status-dot' + (statusMeta.open ? ' is-open' : '')}
                aria-hidden="true"
              />
              <span>{statusMeta.heroLabel}</span>
            </span>
            <span className="v4-pub-official-note">Evento oficial · Gratuito</span>
          </div>

          <Title className="v4-pub-hero-title">{event.title}</Title>

          {leadText && <p className="v4-pub-hero-lead">{leadText}</p>}
        </div>
      </header>

      {/* 3. Two-Column Main Body + Sticky Registration Card */}
      <main className="v4-pub-main">
        <div className="v4-pub-left">
          {/* Sobre o evento */}
          {paragraphs.length > 0 && (
            <section id="sobre" aria-label="Sobre o evento" className="v4-pub-card">
              <div className="v4-pub-sec-title">
                <span className="v4-pub-accent-bar" aria-hidden="true" />
                <Heading className="v4-pub-h2">Sobre o evento</Heading>
              </div>
              <div className="v4-pub-about-copy">
                {paragraphs.map((text, idx) => (
                  <p key={idx} className={idx === 0 ? 'is-lead' : undefined}>
                    {text}
                  </p>
                ))}
              </div>
            </section>
          )}

          {/* Programação por dia */}
          <EventProgramView activities={event.program ?? []} preview={preview} />

          {/* Transmissão online (Online / Híbrido) */}
          {event.event_format !== 'presencial' && page.streamUrl && (
            <section aria-label="Transmissão online" className="v4-pub-card">
              <div className="v4-pub-sec-title">
                <span className="v4-pub-accent-bar" aria-hidden="true" />
                <div>
                  <Heading className="v4-pub-h2">Transmissão online</Heading>
                  <p className="v4-pub-sec-sub">
                    Acompanhe a transmissão oficial no horário programado.
                  </p>
                </div>
              </div>
              <div>
                <a
                  href={preview ? undefined : page.streamUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="v4-pub-stream-btn"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    videocam
                  </span>
                  <span>Acessar sala de transmissão</span>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    open_in_new
                  </span>
                </a>
              </div>
            </section>
          )}

          {/* Como chegar */}
          {event.event_format !== 'online' && (
            <ShowcaseMap
              key={publicSlug ?? 'previa'}
              slug={publicSlug}
              manualPin={page.map}
              location={page.location}
              address={page.address}
              preview={preview}
              onCopied={showToast}
            />
          )}
        </div>

        {/* Right Column: Sticky Registration & Summary Card */}
        <aside className="v4-pub-aside" aria-label="Informações e inscrição">
          <article className="v4-pub-aside-card">
            <div className="v4-pub-mobile-summary-head">
              <div className="v4-pub-mobile-badges">
                {event.event_format && formats[event.event_format] && (
                  <span className="v4-pub-format-pill">{formats[event.event_format]}</span>
                )}
                <span className="v4-pub-mobile-status-pill" role="status">
                  <span
                    className={'v4-pub-status-dot' + (statusMeta.open ? ' is-open' : '')}
                    aria-hidden="true"
                  />
                  <span>{statusMeta.heroLabel}</span>
                </span>
              </div>
              <p className="v4-pub-mobile-title">{event.title}</p>
            </div>

            <div className="v4-pub-aside-head">
              <span className="v4-pub-aside-title">Informações e inscrição</span>
              <span className="v4-pub-aside-pill">{statusMeta.cardLabel}</span>
            </div>

            {/* Datas e horários */}
            <div className="v4-pub-info-row">
              <div className="v4-pub-info-icon" aria-hidden="true">
                <span className="material-symbols-outlined">calendar_today</span>
              </div>
              <div className="v4-pub-info-copy">
                <span className="v4-pub-info-label">Datas e horários</span>
                {scheduleLines.map((line) => (
                  <span key={line} className="v4-pub-info-value is-tabular">
                    {line}
                  </span>
                ))}
                <span className="v4-pub-info-muted">Horário de Recife</span>
              </div>
            </div>

            {/* Local / Transmissão */}
            {(page.location || page.address || event.event_format === 'online') && (
              <div className="v4-pub-info-row">
                <div className="v4-pub-info-icon" aria-hidden="true">
                  <span className="material-symbols-outlined">
                    {event.event_format === 'online' ? 'videocam' : 'location_on'}
                  </span>
                </div>
                <div className="v4-pub-info-copy">
                  <span className="v4-pub-info-label">
                    {event.event_format === 'online' ? 'Modalidade' : 'Local'}
                  </span>
                  <span className="v4-pub-info-value">
                    {page.location ||
                      (event.event_format === 'online' ? 'Evento online' : 'Local a confirmar')}
                  </span>
                  {page.address && <span className="v4-pub-info-muted">{page.address}</span>}
                </div>
              </div>
            )}

            {/* Primary CTA */}
            <div className="v4-pub-cta-wrap">
              {canClickCta ? (
                preview ? (
                  <span className="v4-pub-cta-btn">
                    <span>{ctaLabel}</span>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      arrow_forward
                    </span>
                  </span>
                ) : registered && registrationId ? (
                  <a href={ctaHref} className="v4-pub-cta-btn">
                    <span>{ctaLabel}</span>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      arrow_forward
                    </span>
                  </a>
                ) : (
                  <button
                    type="button"
                    className="v4-pub-cta-btn"
                    onClick={() => setRegModalOpen(true)}
                  >
                    <span>{ctaLabel}</span>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                )
              ) : (
                <button type="button" className="v4-pub-cta-btn" disabled>
                  <span>{statusMeta.heroLabel}</span>
                </button>
              )}
              <span className="v4-pub-cta-caption">
                Participação gratuita · Comprovante digital PRGD
              </span>
            </div>
          </article>
        </aside>
      </main>

      {/* 4. Footer: Organizado por + Entrar em contato */}
      <footer className="v4-pub-footer">
        <div className="v4-pub-footer-inner">
          <div className="v4-pub-org-box">
            <div className="v4-pub-org-logo">
              <img
                src={page.logo || grgdLogo}
                alt={page.logo ? 'Logomarca do organizador' : 'GRGD — Governo Digital'}
              />
            </div>
            <div className="v4-pub-org-copy">
              <span className="v4-pub-org-eyebrow">Organizado por</span>
              <strong className="v4-pub-org-name">{organizerTitle}</strong>
              <span className="v4-pub-org-sub">
                Agência Estadual de Tecnologia da Informação (ATI-PE)
              </span>
            </div>
          </div>

          {(hasContact || (page.contacts && page.contacts.some((c) => c.name || c.phone || c.email))) && (
            <div className="v4-pub-contact-box">
              <span className="v4-pub-contact-label">Entrar em contato</span>
              {page.contacts && page.contacts.some((c) => c.name || c.phone || c.email) ? (
                <div className="v4-pub-contact-multi">
                  {page.contacts
                    .filter((c) => c.name || c.phone || c.email)
                    .map((c, idx) => {
                      const cWa = c.phone ? whatsappHref(c.phone, event.title) : null;
                      const cPhoneFmt = c.phone ? formatPhone(c.phone) : '';
                      return (
                        <div key={idx} className="v4-pub-contact-group">
                          {c.name && <strong className="v4-pub-contact-person">{c.name}</strong>}
                          <div className="v4-pub-contact-links">
                            {c.email && (
                              <a
                                href={
                                  preview
                                    ? undefined
                                    : `mailto:${encodeURIComponent(c.email).replace('%40', '@')}?subject=${encodeURIComponent('Dúvida sobre ' + event.title)}`
                                }
                                className="v4-pub-contact-mail"
                              >
                                <span className="material-symbols-outlined" aria-hidden="true">
                                  mail
                                </span>
                                <span>{c.email}</span>
                              </a>
                            )}
                            {cWa && (
                              <a
                                href={preview ? undefined : cWa}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="v4-pub-contact-wa"
                              >
                                <svg
                                  width="16"
                                  height="16"
                                  viewBox="0 0 24 24"
                                  fill="currentColor"
                                  aria-hidden="true"
                                >
                                  <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.79 14.01c-.24.68-1.42 1.31-1.97 1.39-.51.07-1.15.1-1.85-.12-.43-.14-.98-.32-1.69-.63-2.97-1.28-4.91-4.27-5.06-4.47-.15-.2-1.21-1.61-1.21-3.07 0-1.46.77-2.18 1.04-2.48.27-.3.59-.37.79-.37.2 0 .4 0 .57.01.18.01.43-.07.67.51.24.59.83 2.02.9 2.17.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.18-.31.4-.45.54-.15.15-.31.31-.13.61.18.3.8 1.32 1.71 2.13 1.18 1.05 2.17 1.38 2.47 1.53.3.15.48.13.66-.08.18-.2.76-.88.96-1.19.2-.3.4-.25.67-.15.27.1 1.73.82 2.03.97.3.15.5.22.57.34.07.12.07.7-.17 1.38z" />
                                </svg>
                                <span>{cPhoneFmt || c.phone}</span>
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              ) : (
                <div className="v4-pub-contact-links">
                  {page.contact && (
                    <a
                      href={
                        preview
                          ? undefined
                          : `mailto:${encodeURIComponent(page.contact).replace('%40', '@')}?subject=${encodeURIComponent('Dúvida sobre ' + event.title)}`
                      }
                      className="v4-pub-contact-mail"
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        mail
                      </span>
                      <span>{page.contact}</span>
                    </a>
                  )}
                  {waUrl && (
                    <a
                      href={preview ? undefined : waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="v4-pub-contact-wa"
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.79 14.01c-.24.68-1.42 1.31-1.97 1.39-.51.07-1.15.1-1.85-.12-.43-.14-.98-.32-1.69-.63-2.97-1.28-4.91-4.27-5.06-4.47-.15-.2-1.21-1.61-1.21-3.07 0-1.46.77-2.18 1.04-2.48.27-.3.59-.37.79-.37.2 0 .4 0 .57.01.18.01.43-.07.67.51.24.59.83 2.02.9 2.17.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.18-.31.4-.45.54-.15.15-.31.31-.13.61.18.3.8 1.32 1.71 2.13 1.18 1.05 2.17 1.38 2.47 1.53.3.15.48.13.66-.08.18-.2.76-.88.96-1.19.2-.3.4-.25.67-.15.27.1 1.73.82 2.03.97.3.15.5.22.57.34.07.12.07.7-.17 1.38z" />
                      </svg>
                      <span>WhatsApp {formattedWa || page.contactWhatsapp}</span>
                    </a>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </footer>

      {!preview && (
        <PublicRegistrationModal
          open={regModalOpen}
          event={event}
          onClose={() => setRegModalOpen(false)}
          onRegistered={(id) => onRegistered?.(id)}
          onToast={showToast}
        />
      )}

      {toast && (
        <div className="v4-pub-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
