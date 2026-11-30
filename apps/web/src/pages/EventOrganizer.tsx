import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import {
  ArrowLeft,
  CalendarDays,
  ListOrdered,
  Copy,
  ExternalLink,
  Globe,
  ClipboardCheck,
  LayoutDashboard,
  Link2,
  MapPin,
  ScanLine,
  Settings2,
  Ticket,
  Users,
} from 'lucide-react';
import EventEditor from '../components/EventEditor';
import EventShowcaseEditor from './EventShowcaseEditor';
import EventProgramEditor from './EventProgramEditor';
import Registrations from './Registrations';
import type { ShowcaseState } from '../components/EventShowcaseView';
import EventSchedule from '../components/EventSchedule';
import { Empty, ErrorNotice, Success, formatDate } from '../components/Interface';
import type { Context, Event } from '../types';

type Section = 'visao-geral' | 'configuracao' | 'programacao' | 'pagina' | 'inscricoes';
export function eventOrganizerRoute() {
  if (location.hash === '#eventos/criar') return 'criar' as const;
  const route =
    /^#eventos\/([0-9a-f-]{36})\/(visao-geral|configuracao|programacao|pagina|inscricoes)$/i.exec(
      location.hash,
    );
  return route ? { id: route[1], section: route[2] as Section } : null;
}

export default function EventOrganizer({
  id,
  section,
  ctx,
  message,
  onBack,
  onSection,
  onSaved,
  onAddParticipant,
  canAddParticipant,
  registrationsRevision,
  children,
}: {
  id: string;
  section: Section;
  ctx: Context;
  message: string;
  onBack: () => void;
  onSection: (section: Section) => void;
  onSaved: (message: string, id: string) => void;
  onAddParticipant: (event: Event) => void;
  canAddParticipant: (event: Event) => boolean;
  registrationsRevision: number;
  children: ReactNode;
}) {
  const [event, setEvent] = useState<Event & { version: number }>();
  const [showcase, setShowcase] = useState<ShowcaseState>();
  const [showcaseError, setShowcaseError] = useState('');
  const [showcaseReload, setShowcaseReload] = useState(0);
  const [copyState, setCopyState] = useState('');
  const [startingQr, setStartingQr] = useState(false);
  const [qrError, setQrError] = useState('');
  async function startQr() {
    setQrError('');
    setStartingQr(true);
    try {
      await api('/api/eventos/' + id + '/presenca/iniciar-projecao', {});
      window.location.assign('/?projetarPresenca=' + id + '#eventos/' + id + '/visao-geral');
    } catch (error) {
      setQrError((error as Error).message);
      setStartingQr(false);
    }
  }
  const showcasePath = '/api/eventos/' + id + '/divulgacao';
  useEffect(() => {
    let active = true;
    setShowcaseError('');
    api<ShowcaseState>(showcasePath)
      .then((value) => {
        if (active) setShowcase(value);
      })
      .catch((cause: Error) => {
        if (active) {
          setShowcase(undefined);
          setShowcaseError(cause.message);
        }
      });
    return () => {
      active = false;
    };
  }, [showcasePath]);
  const publicUrl = showcase?.published ? location.origin + '/eventos/' + showcase.slug : null;
  const [present, setPresent] = useState<number>();
  const [menuExpanded, setMenuExpanded] = useState(true);
  const [error, setError] = useState('');
  const [statsRevision, setStatsRevision] = useState(0);
  const [overview, setOverview] = useState<'planejamento' | 'acompanhamento'>();
  useEffect(() => {
    let active = true;
    api<Event & { version: number }>('/api/eventos/' + id + '/edicao')
      .then((data) => {
        if (!active) return;
        setEvent(data);
        if (data.status !== 'draft') {
          return api<{ present: number }>('/api/eventos/' + id + '/presenca')
            .then((stats) => {
              if (active) setPresent(stats.present);
            })
            .catch(() => {});
        }
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [id, registrationsRevision, statsRevision]);
  const activeOverview =
    overview ?? (event?.status === 'draft' ? 'planejamento' : 'acompanhamento');
  const status =
    event?.status === 'draft'
      ? 'Não publicado'
      : event?.lifecycle === 'cancelled'
        ? 'Cancelado'
        : event?.status === 'closed' || event?.lifecycle === 'finished'
          ? 'Encerrado'
          : 'Publicado';
  return (
    <section className="event-organizer-layout" aria-label="Gerenciar evento">
      <aside className="event-organizer-menu" data-expanded={menuExpanded}>
        <button
          className="event-organizer-menu-toggle"
          type="button"
          aria-expanded={menuExpanded}
          aria-controls="event-organizer-nav"
          onClick={() => setMenuExpanded((expanded) => !expanded)}
        >
          <LayoutDashboard size={18} aria-hidden="true" /> Menu do evento
        </button>
        <div className="event-organizer-navbody" id="event-organizer-nav">
          <button type="button" className="text-button event-organizer-back" onClick={onBack}>
            <ArrowLeft size={17} aria-hidden="true" /> Voltar à Agenda
          </button>
          <nav aria-label="Menu do evento">
            <button
              type="button"
              aria-current={section === 'visao-geral' ? 'page' : undefined}
              onClick={() => onSection('visao-geral')}
            >
              <LayoutDashboard size={19} aria-hidden="true" /> Visão geral
            </button>
            <button
              type="button"
              aria-current={section === 'configuracao' ? 'page' : undefined}
              onClick={() => onSection('configuracao')}
            >
              <Settings2 size={19} aria-hidden="true" /> Configuração
            </button>
            <button
              type="button"
              aria-current={section === 'programacao' ? 'page' : undefined}
              onClick={() => onSection('programacao')}
            >
              <ListOrdered size={19} aria-hidden="true" /> Programação
            </button>
            <button
              type="button"
              aria-current={section === 'pagina' ? 'page' : undefined}
              onClick={() => onSection('pagina')}
            >
              <Globe size={19} aria-hidden="true" /> Página do evento
            </button>
            <button
              type="button"
              aria-current={section === 'inscricoes' ? 'page' : undefined}
              onClick={() => onSection('inscricoes')}
            >
              <Ticket size={19} aria-hidden="true" /> Inscrições
            </button>
          </nav>
        </div>
      </aside>
      <div className="event-organizer-content">
        <ErrorNotice message={error} />
        <Success message={message} />
        {!event && !error && <p role="status">Carregando evento…</p>}
        {event && (
          <>
            <header className="event-organizer-heading">
              <span className={'organizer-status ' + (event.status === 'draft' ? 'is-draft' : '')}>
                {status}
              </span>
              <h1>{event.title}</h1>
              <div className="event-organizer-facts">
                <span>
                  <CalendarDays size={17} aria-hidden="true" /> {formatDate(event.starts_at)}
                </span>
                {event.location && (
                  <span>
                    <MapPin size={17} aria-hidden="true" /> {event.location}
                  </span>
                )}
              </div>
              <div className="event-organizer-link-state">
                <Link2 size={18} aria-hidden="true" />
                <strong>Página do evento</strong>
                {publicUrl ? (
                  <>
                    <a href={publicUrl} target="_blank" rel="noopener noreferrer">
                      Abrir página <ExternalLink size={15} aria-hidden="true" />
                    </a>
                    <button
                      className="text-button"
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(publicUrl);
                          setCopyState('Link copiado.');
                        } catch {
                          setCopyState('Abra a página para copiar o link pela barra de endereço.');
                        }
                      }}
                    >
                      <Copy size={15} aria-hidden="true" /> Copiar link
                    </button>
                    <span role="status">{copyState}</span>
                    <span className="showcase-address">{publicUrl}</span>
                  </>
                ) : (
                  <span>Link público ainda indisponível</span>
                )}
              </div>
            </header>
            {section === 'inscricoes' ? (
              <section className="event-organizer-overview">
                <Registrations
                  ctx={ctx}
                  fixedEvent={event}
                  key={registrationsRevision}
                  onChanged={() => setStatsRevision((value) => value + 1)}
                  onAddParticipant={
                    canAddParticipant(event) ? () => onAddParticipant(event) : undefined
                  }
                />
              </section>
            ) : section === 'programacao' ? (
              <EventProgramEditor key={id} eventId={id} isPublic={event.audience === 'all'} />
            ) : section === 'pagina' ? (
              showcase ? (
                <EventShowcaseEditor
                  key={showcaseReload}
                  event={event}
                  state={showcase}
                  onSave={setShowcase}
                  onReload={async () => {
                    const [next, record] = await Promise.all([
                      api<ShowcaseState>(showcasePath),
                      api<Event & { version: number }>('/api/eventos/' + id + '/edicao'),
                    ]);
                    setShowcase(next);
                    setEvent(record);
                    setShowcaseReload((count) => count + 1);
                  }}
                />
              ) : showcaseError ? (
                <ErrorNotice message={showcaseError} />
              ) : (
                <p role="status">Carregando página do evento…</p>
              )
            ) : section === 'configuracao' ? (
              <EventEditor
                id={id}
                ctx={ctx}
                onClose={() => onSection('visao-geral')}
                onSaved={onSaved}
              />
            ) : (
              <section className="event-organizer-overview" aria-label="Visão geral">
                <h2>Visão geral</h2>
                <nav className="organizer-view-switch" aria-label="Visão geral do evento">
                  <button
                    type="button"
                    aria-pressed={activeOverview === 'planejamento'}
                    onClick={() => setOverview('planejamento')}
                  >
                    Planejamento
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeOverview === 'acompanhamento'}
                    onClick={() => setOverview('acompanhamento')}
                  >
                    Acompanhamento
                  </button>
                </nav>
                {activeOverview === 'planejamento' ? (
                  <div className="event-planning">
                    <section>
                      <h3>
                        <CalendarDays size={19} aria-hidden="true" /> Data e horário
                      </h3>
                      <EventSchedule event={event} />
                    </section>
                    <section>
                      <h3>
                        <Users size={19} aria-hidden="true" /> Público
                      </h3>
                      <p>{event.audience === 'all' ? 'Evento público' : 'Evento privado'}</p>
                      <button className="secondary" onClick={() => onSection('configuracao')}>
                        {event.status === 'draft' ? 'Editar ou publicar' : 'Editar evento'}
                      </button>
                    </section>
                  </div>
                ) : (
                  <>
                    <div className="event-organizer-metrics">
                      <div className="event-organizer-metric">
                        <Users size={21} aria-hidden="true" />
                        <strong>{event.occupied ?? 0}</strong>
                        <span>Inscrições confirmadas</span>
                      </div>
                      {event.capacity != null && (
                        <div className="event-organizer-metric">
                          <Ticket size={21} aria-hidden="true" />
                          <strong>{Math.max(0, event.capacity - (event.occupied ?? 0))}</strong>
                          <span>Vagas disponíveis</span>
                        </div>
                      )}
                      {present !== undefined && (
                        <div className="event-organizer-metric">
                          <ClipboardCheck size={21} aria-hidden="true" />
                          <strong>{present}</strong>
                          <span>Presenças registradas</span>
                        </div>
                      )}
                    </div>
                    {event.status === 'draft' ? (
                      <Empty>Publique o evento para receber inscrições.</Empty>
                    ) : (
                      <div>
                        <ErrorNotice message={qrError} />
                        <div className="event-organizer-actions">
                          <button
                            className="primary"
                            type="button"
                            disabled={
                              startingQr ||
                              event.status !== 'open' ||
                              event.lifecycle === 'finished'
                            }
                            onClick={() => void startQr()}
                          >
                            <ScanLine size={17} aria-hidden="true" />
                            {startingQr ? 'Gerando QR…' : 'Gerar QR de presença'}
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}
          </>
        )}
        {children}
      </div>
    </section>
  );
}
