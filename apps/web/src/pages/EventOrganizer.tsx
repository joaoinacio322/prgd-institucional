import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import { ErrorNotice, Success } from '../components/Interface';
import type { Context, Event } from '../types';
import EventManageV4 from './EventManageV4';
import EventOrganizerReport from './EventOrganizerReport';
import Registrations from './Registrations';

type Section =
  | 'visao-geral'
  | 'configuracao'
  | 'programacao'
  | 'pagina'
  | 'inscricoes'
  | 'credenciamento'
  | 'relatorios';

export function eventOrganizerRoute() {
  if (location.hash === '#eventos/criar') return 'criar' as const;
  const route =
    /^#eventos\/([0-9a-f-]{36})\/(visao-geral|configuracao|programacao|pagina|inscricoes|credenciamento|relatorios)$/i.exec(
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
  const [error, setError] = useState('');
  const [statsRevision, setStatsRevision] = useState(0);

  const needsSecondaryEvent = section === 'inscricoes' || section === 'relatorios';

  useEffect(() => {
    if (!needsSecondaryEvent) return;
    let active = true;
    api<Event & { version: number }>('/api/eventos/' + id + '/edicao')
      .then((data) => {
        if (active) setEvent(data);
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [id, needsSecondaryEvent, registrationsRevision, statsRevision]);

  if (section === 'inscricoes') {
    return (
      <>
        <ErrorNotice message={error} />
        {event ? (
          <Registrations
            ctx={ctx}
            fixedEvent={event}
            initialMessage={message}
            key={registrationsRevision}
            onBack={onBack}
            onManage={() => onSection('visao-geral')}
            onChanged={() => setStatsRevision((value) => value + 1)}
            canAddParticipant={canAddParticipant(event)}
            onAddParticipant={() => onAddParticipant(event)}
          />
        ) : (
          !error && (
            <div className="v4-evatt-page">
              <p className="v4-event-meta" role="status">
                Carregando inscritos…
              </p>
            </div>
          )
        )}
        {children}
      </>
    );
  }

  if (section === 'relatorios') {
    return (
      <div className="v4-evcreate-hub">
        <section className="v4-evcreate-head-wrap">
          <button
            type="button"
            className="v4-back-link"
            onClick={() => onSection('visao-geral')}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              arrow_back
            </span>
            <span>Voltar para Gerenciar evento</span>
          </button>
          <header className="v4-editorial-header">
            <div className="v4-editorial-left">
              <div className="v4-editorial-badges">
                <span className="v4-org-pill">Eventos · Relatório</span>
              </div>
              <h1 className="v4-editorial-title">{event?.title || 'Relatório do evento'}</h1>
            </div>
            <div className="v4-editorial-actions">
              <button
                type="button"
                className="v4-btn-secondary"
                onClick={() => onSection('inscricoes')}
              >
                Inscritos
              </button>
              <button
                type="button"
                className="v4-btn-secondary"
                onClick={() => onSection('visao-geral')}
              >
                Gerenciar evento
              </button>
            </div>
          </header>
        </section>
        <ErrorNotice message={error} />
        <EventOrganizerReport eventId={id} />
        {children}
      </div>
    );
  }

  return (
    <>
      <EventManageV4
        key={id}
        id={id}
        ctx={ctx}
        focusSection={section}
        initialMessage={message}
        onBack={onBack}
        onOpenInscritos={() => onSection('inscricoes')}
        onOpenRelatorios={() => onSection('relatorios')}
      />
      {children}
    </>
  );
}
