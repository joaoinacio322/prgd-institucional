import { useEffect, useState } from 'react';
import { CalendarDays, ArrowRight, Users } from 'lucide-react';
import { api } from '../api';
import type { Context, Event, Page } from '../types';
import { ErrorNotice, formatDate } from './Interface';
import { participantEventState } from './participant-event-state';

export default function ManagerEventCards({
  ctx,
  onOpenEvents,
}: {
  ctx: Context;
  onOpenEvents: () => void;
}) {
  const [events, setEvents] = useState<Event[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    api<Page<Event>>('/api/eventos?limit=6&publication=published')
      .then((result) => { if (active) setEvents(result.items); })
      .catch((e) => { if (active) setError((e as Error).message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [ctx.membershipId]);
  return (
    <section className="manager-events-home" aria-label="Eventos elegíveis para sua gestão">
      <div className="manager-events-heading">
        <div>
          <h2>Eventos para sua equipe</h2>
          <p className="field-help">
            {ctx.sectorId
              ? 'Consulte somente as vagas reservadas ao seu setor.'
              : 'Acompanhe as cotas do órgão e distribua vagas entre seus setores.'}
          </p>
        </div>
        <button type="button" className="secondary" onClick={onOpenEvents}>Ver agenda completa <ArrowRight size={15} /></button>
      </div>
      <ErrorNotice message={error} />
      {loading && <p role="status">Carregando eventos elegíveis…</p>}
      {!loading && !error && events.length === 0 && (
        <p className="field-help">Nenhum evento elegível disponível neste momento.</p>
      )}
      <div className="manager-events-grid">
        {events.map((event) => {
          const quota = event.organization_quota_enabled;
          const assigned = quota ? event.quota_capacity : null;
          const occupied = quota ? (event.quota_occupied ?? 0) : null;
          return (
            <article className="manager-events-tile" key={event.id}>
              <div className="manager-events-date"><CalendarDays size={16} /> {formatDate(event.starts_at)}</div>
              <h3>{event.title}</h3>
              <span className="badge gray">{participantEventState(event)}</span>
              <p className="field-help">
                {quota ? (ctx.sectorId
                  ? assigned == null ? 'Uso livre no órgão' : 'Reserva do setor'
                  : 'Cota do próprio órgão') : 'Evento sem cota por órgão'}
              </p>
              {assigned != null && occupied != null && (
                <div className="manager-events-numbers">
                  <span><strong>{assigned}</strong> atribuídas</span>
                  <span><strong>{occupied}</strong> ocupadas</span>
                  <span><strong>{Math.max(0,assigned-occupied)}</strong> disponíveis</span>
                </div>
              )}
              {!ctx.sectorId && quota && (
                <p className="field-help">
                  Saldo para inscrição direta do NSI: {event.direct_available ?? 0}
                </p>
              )}
              <button type="button" className="text-button" onClick={onOpenEvents}>
                <Users size={15} /> {quota && !ctx.sectorId ? 'Distribuir vagas ou inscrever' : 'Gerenciar inscrições'}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
