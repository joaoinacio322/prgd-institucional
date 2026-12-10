import AgendaFilters, { defaultAgenda, agendaQuery } from '../components/AgendaFilters';
import { PageFilters } from '../components/WorkspaceLayout';
import { useEffect, useRef, useState } from 'react';
import { CalendarDays, ArrowRight, MapPin, Clock } from 'lucide-react';
import { api, ApiError } from '../api';
import type { Session, Event, ReceiptEmailStatus } from '../types';
import { ErrorNotice, Success, Empty, Modal, formatDate, roleLabel } from '../components/Interface';
import { usePagedSearch } from '../components/usePagedSearch';
import AttendanceConfirmation from '../components/AttendanceConfirmation';
import EventSchedule from '../components/EventSchedule';
import RegistrationReceiptActions from '../components/RegistrationReceiptActions';
import { participantEventState } from '../components/participant-event-state';
type MyRegistration = {
  attended_at: string | null;
  attendance_closed: boolean;
  rotating_attendance_enabled?: boolean;
  id: string;
  event_id: string;
  event_title: string;
  starts_at: string;
  ends_at: string | null;
  lifecycle: string;
  event_status: string;
  location: string;
  organization_name: string;
  sector_name: string;
  status: 'confirmed' | 'cancelled';
  receipt_email_status: ReceiptEmailStatus | null;
};
type Details = {
  event: Event;
  registration:
    | (Pick<MyRegistration, 'id' | 'status' | 'attended_at' | 'attendance_closed' | 'rotating_attendance_enabled'> & {
        created_at: string;
      })
    | null;
};
export default function EventArea({
  session,
  onProfile,
  onChoose,
  tab,
  initialEventId,
}: {
  session: Session;
  onProfile: () => void;
  onSessions: () => void;
  onChoose: (id: string) => Promise<void>;
  tab: 'events' | 'mine';
  initialEventId?: string;
  onLogout: () => Promise<void>;
}) {
  const [revision, setRevision] = useState(0),
    [selected, setSelected] = useState<string | null>(null),
    [detail, setDetail] = useState<Details | null>(null),
    [detailLoading, setDetailLoading] = useState(false),
    [cancel, setCancel] = useState<{ id: string; event_title: string } | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [profileNeeded, setProfileNeeded] = useState(false),
    [search, setSearch] = useState(''),
    [period, setPeriod] = useState('all');
  const [agenda, setAgenda] = useState(defaultAgenda);
  const events = usePagedSearch<Event>(
      '/api/area-eventos?' +
        agendaQuery(agenda) +
        '&q=' +
        encodeURIComponent(tab === 'events' ? search : ''),
      revision,
    ),
    mine = usePagedSearch<MyRegistration, { receiptEmailEnabled: boolean }>(
      '/api/minhas-inscricoes?period=' +
        period +
        '&q=' +
        encodeURIComponent(tab === 'mine' ? search : ''),
      revision,
    );
  const keys = useRef(new Map<string, string>());
  // Reconsulta ao retornar à aba e durante o uso: eventos recém-encerrados saem da agenda.
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) setRevision((v) => v + 1);
    };
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  useEffect(() => {
    setSearch('');
    setSelected(tab === 'events' ? initialEventId ?? null : null);
    setError('');
    setSuccess('');
  }, [tab, initialEventId]);
  useEffect(() => {
    if (!selected) {
      setDetail(null);
      return;
    }
    let active = true;
    setDetailLoading(true);
    api<Details>('/api/area-eventos/' + selected)
      .then((d) => {
        if (active) setDetail(d);
      })
      .catch((e) => {
        if (active) {
          setDetail(null);
          setError(e.message);
        }
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selected, revision]);
  function open(id: string) {
    setDetail(null);
    setError('');
    setSuccess('');
    setProfileNeeded(false);
    setSelected(id);
  }
  async function register() {
    if (!detail || busy) return;
    setBusy(true);
    setError('');
    setProfileNeeded(false);
    const id = detail.event.id;
    try {
      if (!keys.current.has(id)) keys.current.set(id, crypto.randomUUID());
      await api('/api/area-eventos/' + id + '/inscricao', { requestKey: keys.current.get(id) });
      keys.current.delete(id);
      setSelected(null);
      setSuccess('Sua inscrição foi confirmada. Consulte Minhas inscrições.');
      setRevision((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
      setProfileNeeded(e instanceof ApiError && e.code === 'PROFILE_REQUIRED');
      setRevision((v) => v + 1);
    } finally {
      setBusy(false);
    }
  }
  async function cancelMine() {
    if (!cancel || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/minhas-inscricoes/' + cancel.id + '/cancelar', {});
      setCancel(null);
      setSelected(null);
      setSuccess('Inscrição cancelada. A vaga foi liberada.');
      setRevision((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function presence(
    r: Pick<MyRegistration, 'id' | 'status' | 'attended_at' | 'attendance_closed' | 'rotating_attendance_enabled'>,
  ) {
    if (r.status !== 'confirmed') return null;
    if (r.attended_at)
      return <p className="notice success">Presença registrada em {formatDate(r.attended_at)}.</p>;
    if (r.rotating_attendance_enabled === false) return null;
    if (r.attendance_closed)
      return (
        <p className="field-help">
          Presença não registrada. O período de confirmação foi encerrado.
        </p>
      );
    return (
      <AttendanceConfirmation registrationId={r.id} onConfirmed={() => setRevision((v) => v + 1)} />
    );
  }
  const e = detail?.event,
    own = detail?.registration;
  return (
    <main className="onboarding-page">
      <div className="section-heading">
        <div>
          <span className="eyebrow">ÁREA DE EVENTOS</span>
          <h1>{tab === 'events' ? 'Eventos públicos' : 'Minhas inscrições'}</h1>
        </div>
      </div>
      {session.memberships.length > 0 && (
        <section className="panel registration-panel">
          <h2>Acessos institucionais aprovados</h2>
          {session.memberships.map((m) => (
            <button className="membership-option" key={m.id} onClick={() => onChoose(m.id)}>
              <span>
                <strong>
                  {m.role === 'manager' ? 'Painel do Órgão' : 'Painel Gerencial'} ·{' '}
                  {m.organization_name}
                </strong>
                <small>
                  {roleLabel[m.role]} · {m.sector_name || 'Escopo do órgão'}
                </small>
              </span>
              <ArrowRight size={18} />
            </button>
          ))}
        </section>
      )}
      <ErrorNotice
        message={selected || cancel ? '' : error || (tab === 'events' ? events.error : mine.error)}
      />
      <Success message={success} />
      <PageFilters>
        <div className="participant-filters">
          <label>
            Buscar evento
            <input
              type="search"
              value={search}
              maxLength={100}
              onChange={(ev) => setSearch(ev.target.value)}
              placeholder="Digite o nome do evento"
            />
          </label>
          {tab === 'events' && <AgendaFilters value={agenda} onChange={setAgenda} />}
          {tab === 'mine' && (
            <label>
              Período dos eventos
              <select
                aria-label="Período dos eventos"
                value={period}
                onChange={(ev) => setPeriod(ev.target.value)}
              >
                <option value="all">Todos os períodos</option>
                <option value="upcoming">Próximos e em andamento</option>
                <option value="past">Eventos anteriores</option>
              </select>
            </label>
          )}
        </div>
      </PageFilters>
      {tab === 'events' ? (
        <>
          <div className="event-grid">
            {events.items.map((event) => {
              const state = participantEventState(event);
              return (
                <article className="event-card" key={event.id}>
                  <div className="event-cover cover-0">
                    {event.cover_image ? <img src={event.cover_image} alt="" loading="lazy" /> : <CalendarDays size={42} aria-hidden="true" />}
                  </div>
                  <div className="event-content">
                    <span
                      className={'badge ' + (state === 'Inscrições abertas' ? 'green' : 'gray')}
                    >
                      {state}
                    </span>
                    {event.registration_status === 'confirmed' && (
                      <span className="badge green">Você está inscrito</span>
                    )}
                    <h2>{event.title}</h2>
                    <p>{event.description}</p>
                    <div className="event-details">
                      <span>
                        <Clock size={15} />
                        {formatDate(event.starts_at)}
                        {!!event.additional_days?.length && ` · +${event.additional_days.length} ${event.additional_days.length === 1 ? 'dia' : 'dias'}`}
                      </span>
                      <span>
                        <MapPin size={15} />
                        {event.location}
                      </span>
                    </div>
                    <button className="secondary wide" onClick={() => open(event.id)}>
                      Ver evento <ArrowRight size={17} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          {events.loading && <p role="status">Carregando eventos públicos…</p>}
          {!events.loading && !events.error && !events.items.length && (
            <Empty>
              {search || agenda.period !== 'all' || agenda.registration !== 'all'
                ? 'Nenhum evento encontrado com esses filtros.'
                : 'Nenhum evento público disponível.'}
            </Empty>
          )}
          <p className="field-help">
            Eventos encerrados ficam disponíveis apenas no histórico de quem se inscreveu.
          </p>
          {events.nextOffset !== null && (
            <button className="secondary more" disabled={events.loading} onClick={events.loadMore}>
              Carregar mais eventos
            </button>
          )}
        </>
      ) : (
        <section className="panel registration-panel">
          {mine.loading && <p role="status">Carregando suas inscrições…</p>}
          {!mine.loading && !mine.error && !mine.items.length && (
            <Empty>
              {search || period !== 'all'
                ? 'Nenhuma inscrição encontrada com esses filtros.'
                : 'Você ainda não possui inscrições.'}
            </Empty>
          )}
          {mine.items.map((r) => (
            <article className="request-card participant-registration" key={r.id}>
              <div className="participant-registration-heading">
                <h2>{r.event_title}</h2>
                <span className="badge gray">
                  {r.event_status === 'cancelled'
                    ? 'Evento cancelado'
                    : r.lifecycle === 'finished'
                      ? 'Evento encerrado'
                      : r.lifecycle === 'in_progress'
                        ? 'Em andamento'
                        : 'Próximo evento'}
                </span>
              </div>
              <p>
                {formatDate(r.starts_at)} · {r.location}
              </p>
              <p>
                {r.organization_name} · {r.sector_name}
              </p>
              <p className={'badge ' + (r.status === 'confirmed' ? 'green' : 'gray')}>
                {r.status === 'confirmed' ? 'Inscrição confirmada' : 'Inscrição cancelada'}
              </p>
              {presence(r)}
              <div className="participant-actions">
                <button className="secondary" onClick={() => open(r.event_id)}>
                  Detalhes do evento
                </button>
                {r.status === 'confirmed' && r.event_status !== 'cancelled' && (
                  <RegistrationReceiptActions
                    id={r.id}
                    scope="mine"
                    status={r.receipt_email_status}
                    emailEnabled={Boolean(mine.meta?.receiptEmailEnabled)}
                    onQueued={() => setRevision((value) => value + 1)}
                  />
                )}
                {r.status === 'confirmed' &&
                  !r.attended_at &&
                  !r.attendance_closed &&
                  r.event_status !== 'cancelled' && (
                    <button
                      className="text-button danger"
                      onClick={() => {
                        setError('');
                        setCancel(r);
                      }}
                    >
                      Cancelar minha inscrição
                    </button>
                  )}
              </div>
            </article>
          ))}
          {mine.nextOffset !== null && (
            <button className="secondary more" disabled={mine.loading} onClick={mine.loadMore}>
              Carregar mais inscrições
            </button>
          )}
        </section>
      )}
      {selected && !cancel && (
        <Modal title={e?.title || 'Detalhes do evento'} onClose={() => !busy && setSelected(null)}>
          {detailLoading && <p role="status">Atualizando os dados do evento…</p>}
          {e && (
            <>
              <span className="badge gray">{participantEventState(e)}</span>
              <p className="participant-description">{e.description}</p>
              <dl className="participant-event-details">
                <div>
                  <dt>Programação</dt>
                  <dd><EventSchedule event={e} /></dd>
                </div>
                <div>
                  <dt>Local</dt>
                  <dd>{e.location}{e.venue_address && <><br />{e.venue_address}</>}</dd>
                </div>
                <div>
                  <dt>Período de inscrições</dt>
                  <dd>
                    {formatDate(e.registration_opens_at)} até {formatDate(e.registration_closes_at)}
                  </dd>
                </div>
                <div>
                  <dt>Inscrições</dt>
                  <dd>{e.full ? 'Vagas esgotadas' : 'Sujeitas à disponibilidade'}</dd>
                </div>
                {e.responsible_name !== undefined && (
                  <div>
                    <dt>Responsável GRGD</dt>
                    <dd>{e.responsible_name}</dd>
                  </div>
                )}
              </dl>
              <p className="field-help">Datas e horários de Pernambuco (Brasília).</p>
              <section className="personal-event-section">
                <h3>Minha participação</h3>
                {own?.status === 'confirmed' ? (
                  <>
                    <p className="notice success">Sua inscrição está confirmada neste evento.</p>
                    {e.status !== 'cancelled' && <RegistrationReceiptActions id={own.id} scope="mine" />}
                    {presence(own)}
                  </>
                ) : (
                  <>
                    {own && <p className="notice">Sua inscrição anterior foi cancelada.</p>}
                    {participantEventState(e) === 'Inscrições abertas' ? (
                      <>
                        <p className="field-help">Esta inscrição será feita somente para você.</p>
                        <button
                          className="primary"
                          disabled={busy || detailLoading}
                          onClick={() => void register()}
                        >
                          {busy ? 'Confirmando…' : 'Confirmar minha inscrição'}
                        </button>
                      </>
                    ) : (
                      <p className="notice">
                        {participantEventState(e)}. Este evento não está recebendo inscrições nesta
                        área.
                      </p>
                    )}
                  </>
                )}
              </section>
            </>
          )}
          <ErrorNotice message={error} />
          {profileNeeded && (
            <button className="secondary" onClick={onProfile}>
              Completar meu cadastro
            </button>
          )}
          {!detail && !detailLoading && (
            <button className="secondary" onClick={() => setRevision((v) => v + 1)}>
              Tentar novamente
            </button>
          )}
        </Modal>
      )}
      {cancel && (
        <Modal title="Cancelar minha inscrição" onClose={() => !busy && setCancel(null)}>
          <p>Confirma o cancelamento da sua inscrição em {cancel.event_title}?</p>
          <ErrorNotice message={error} />
          <div className="form-actions">
            <button className="secondary" disabled={busy} onClick={() => setCancel(null)}>
              Manter inscrição
            </button>
            <button className="primary red" disabled={busy} onClick={() => void cancelMine()}>
              {busy ? 'Cancelando…' : 'Confirmar cancelamento'}
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
