import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import EventEditor from '../components/EventEditor';
import EventSchedule from '../components/EventSchedule';
import { Empty, ErrorNotice, Success } from '../components/Interface';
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
  const [error, setError] = useState('');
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
  return (
    <section aria-label="Gerenciar evento">
      <button type="button" className="text-button event-organizer-back" onClick={onBack}>
        Voltar à Agenda
      </button>
      <ErrorNotice message={error} />
      <Success message={message} />
      {!event && !error && <p role="status">Carregando evento…</p>}
      {event && (
        <>
          <header className="section-heading">
            <div>
              <h1>{event.title}</h1>
              <p>
                {event.status === 'draft'
                  ? 'Não publicado'
                  : event.lifecycle === 'cancelled'
                    ? 'Cancelado'
                    : event.lifecycle === 'finished'
                      ? 'Encerrado'
                      : event.lifecycle === 'in_progress' ? 'Em andamento' : 'Publicado'}{' '}
                · Sem página de divulgação
              </p>
            </div>
          </header>
          <div className="event-organizer-layout">
            <details className="event-organizer-menu" open>
              <summary>Menu do evento</summary>
              <nav aria-label="Menu do evento">
                <button
                  className="secondary"
                  aria-current={section === 'visao-geral' ? 'page' : undefined}
                  onClick={() => onSection('visao-geral')}
                >
                  Visão geral
                </button>
                <button
                  className="secondary"
                  aria-current={section === 'configuracao' ? 'page' : undefined}
                  onClick={() => onSection('configuracao')}
                >
                  Configuração
                </button>
              </nav>
            </details>
            <div className="event-organizer-content">
              {section === 'configuracao' ? (
                <EventEditor
                  id={id}
                  ctx={ctx}
                  onClose={() => onSection('visao-geral')}
                  onSaved={onSaved}
                />
              ) : (
                <>
                  <h2>Visão geral</h2>
                  <section className="panel event-organizer-panel">
                    <h3>Planejamento</h3>
                    <p>
                      {event.audience === 'all' ? 'Evento público' : 'Evento privado'} ·{' '}
                      {event.location}
                    </p>
                    <EventSchedule event={event} />
                    <button className="secondary" onClick={() => onSection('configuracao')}>
                      {event.status === 'draft' ? 'Editar ou publicar' : 'Editar evento'}
                    </button>
                  </section>
                  <section className="panel event-organizer-panel">
                    <h3>Acompanhamento</h3>
                    <p>
                      {event.occupied ?? 0} inscrições confirmadas
                      {event.capacity == null
                        ? ' · Sem limite global'
                        : ` · ${event.capacity} vagas`}
                    </p>
                    {present !== undefined && <p>{present} presenças registradas</p>}
                    {event.status === 'draft' ? (
                      <Empty>Publique o evento para receber inscrições.</Empty>
                    ) : (
                      <div className="event-organizer-actions">
                        <button className="secondary" onClick={() => onParticipation(event)}>
                          Ver inscrições do evento
                        </button>
                        <button className="secondary" onClick={onAttendance}>
                          Gerenciar presença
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
                  </section>
                </>
              )}
            </div>
          </div>
        </>
      )}
      {children}
    </section>
  );
}
