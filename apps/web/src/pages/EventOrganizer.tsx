import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import {
  ArrowLeft,
  CalendarDays,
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
import EventSchedule from '../components/EventSchedule';
import { Empty, ErrorNotice, Success, formatDate } from '../components/Interface';
import type { Context, Event } from '../types';

type Section = 'visao-geral' | 'configuracao';
export function eventOrganizerRoute() {
  if (location.hash === '#eventos/criar') return 'criar' as const;
  const route = /^#eventos\/([0-9a-f-]{36})\/(visao-geral|configuracao)$/i.exec(location.hash);
  return route ? { id: route[1], section: route[2] as Section } : null;
}

export default function EventOrganizer({
  id,
  section,
  revision,
  ctx,
  message,
  onBack,
  onSection,
  onSaved,
  onParticipation,
  onAttendance,
  children,
}: {
  id: string;
  section: Section;
  revision: number;
  ctx: Context;
  message: string;
  onBack: () => void;
  onSection: (section: Section) => void;
  onSaved: (message: string, id: string) => void;
  onParticipation: (event: Event) => void;
  onAttendance: () => void;
  children: ReactNode;
}) {
  const [event, setEvent] = useState<Event>();
  const [present, setPresent] = useState<number>();
  const [menuExpanded, setMenuExpanded] = useState(true);
  const [error, setError] = useState('');
  const [overview, setOverview] = useState<'planejamento' | 'acompanhamento'>();
  useEffect(() => {
    let active = true;
    api<Event>('/api/eventos/' + id + '/edicao')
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
  }, [id, revision]);
  const activeOverview =
    overview ?? (event?.status === 'draft' ? 'planejamento' : 'acompanhamento');
  const status =
    event?.status === 'draft'
      ? 'Não publicado'
      : event?.lifecycle === 'cancelled'
        ? 'Cancelado'
        : event?.lifecycle === 'finished'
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
                <span>Link público ainda indisponível</span>
              </div>
            </header>
            {section === 'configuracao' ? (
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
                      <div className="event-organizer-actions">
                        <button className="secondary" onClick={() => onParticipation(event)}>
                          Ver inscrições do evento
                        </button>
                        <button className="secondary" onClick={onAttendance}>
                          <ScanLine size={17} aria-hidden="true" /> Gerenciar presença
                        </button>
                        <a
                          className="secondary attendance-project-link"
                          href={'/?projetarPresenca=' + id}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Gerar código do evento
                        </a>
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
