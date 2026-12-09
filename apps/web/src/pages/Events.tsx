import AgendaFilters, { defaultAgenda, agendaQuery } from '../components/AgendaFilters';
import { PageFilters } from '../components/WorkspaceLayout';
import { useEffect, useState, useRef } from 'react';
import {
  CalendarDays,
  MapPin,
  Users,
  Plus,
  ArrowRight,
  Clock,
  Search,
  SlidersHorizontal,
  FilePenLine,
  ChevronRight,
  ExternalLink,
} from 'lucide-react';
import './event-organizer.css';
import EventOrganizer, { eventOrganizerRoute } from './EventOrganizer';
import EventEditor from '../components/EventEditor';
import EventSchedule from '../components/EventSchedule';
import SectorDistribution from '../components/SectorDistribution';
import AttendanceConfirmation from '../components/AttendanceConfirmation';
import RegistrationReceiptActions from '../components/RegistrationReceiptActions';
import { participantEventState } from '../components/participant-event-state';
import { profileLabels } from '../components/AccessProfiles';
import { api } from '../api';
import type { Context, Event, Participant, Page } from '../types';
import {
  Modal,
  Form,
  inputValue,
  ErrorNotice,
  Success,
  Empty,
  formatDate,
} from '../components/Interface';
export default function Events({ ctx }: { ctx: Context }) {
  const [events, setEvents] = useState<Event[]>([]),
    [publication, setPublication] = useState<'all' | 'published' | 'unpublished'>('all'),
    [loading, setLoading] = useState(false),
    [next, setNext] = useState<number | null>(null),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<Event | null>(null),
    [route, setRoute] = useState(eventOrganizerRoute),
    [participants, setParticipants] = useState<Participant[]>([]),
    [personal, setPersonal] = useState<{
      eligible: boolean;
      reason: string;
      registration: { id: string; status: string } | null;
    } | null>(null);
  const [agenda, setAgenda] = useState(defaultAgenda);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<'all' | 'public' | 'private'>('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const listRequest = useRef(0);
  const [participantSearch, setParticipantSearch] = useState('');
  const [registrationsRevision, refreshRegistrations] = useState(0);
  const requestKeys = useRef(new Map<string, string>());
  const staff = ['admin', 'grgd'].includes(ctx.role);
  function go(target = '') {
    const url = location.pathname + location.search + (target ? '#eventos/' + target : '');
    if (url !== location.pathname + location.search + location.hash)
      history.pushState(null, '', url);
    setRoute(eventOrganizerRoute());
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    const restore = () => setRoute(eventOrganizerRoute());
    window.addEventListener('popstate', restore);
    window.addEventListener('hashchange', restore);
    return () => {
      window.removeEventListener('popstate', restore);
      window.removeEventListener('hashchange', restore);
    };
  }, []);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    const timer = setTimeout(() => {
      api<Page<Participant>>(
        '/api/colaboradores?limit=100&eventId=' +
          selected.id +
          '&q=' +
          encodeURIComponent(participantSearch),
      )
        .then((d) => {
          if (active) setParticipants(d.items);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [selected?.id, participantSearch]);
  async function load(offset = 0) {
    const request = ++listRequest.current;
    setLoading(true);
    setError('');
    if (!offset) {
      setEvents([]);
      setNext(null);
    }
    try {
      const d = await api<Page<Event>>(
        '/api/eventos?limit=50&offset=' +
          offset +
          '&publication=' +
          publication +
          '&' +
          agendaQuery(agenda) +
          '&q=' +
          encodeURIComponent(query),
      );
      if (request !== listRequest.current) return;
      setEvents((old) => (offset ? [...old, ...d.items] : d.items));
      setNext(d.nextOffset);
    } catch (e) {
      if (request === listRequest.current) setError((e as Error).message);
    } finally {
      if (request === listRequest.current) setLoading(false);
    }
  }
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    void load();
    return () => {
      listRequest.current++;
    };
  }, [query, publication, agenda]);
  async function open(event: Event) {
    setError('');
    setParticipants([]);
    setParticipantSearch('');
    requestKeys.current.clear();
    setSelected(event);
  }
  function newEvent() {
    setError('');
    go('criar');
  }
  useEffect(() => {
    let active = true;
    setPersonal(null);
    if (selected) {
      if (selected.status === 'draft')
        setPersonal({
          eligible: false,
          reason: 'Publique o evento antes de realizar inscrições.',
          registration: null,
        });
      else
        api<{
          eligible: boolean;
          reason: string;
          registration: { id: string; status: string } | null;
        }>('/api/eventos/' + selected.id + '/minha-inscricao')
          .then((d) => active && setPersonal(d))
          .catch((e) => active && setError(e.message));
    }
    return () => {
      active = false;
    };
  }, [selected?.id]);
  async function registerSelf() {
    if (!selected || busy) return;
    setBusy(true);
    setError('');
    try {
      const key = 'self:' + selected.id;
      if (!requestKeys.current.has(key)) requestKeys.current.set(key, crypto.randomUUID());
      await api('/api/eventos/' + selected.id + '/inscricao-pessoal', {
        requestKey: requestKeys.current.get(key),
      });
      setSelected(null);
      refreshRegistrations((value) => value + 1);
      setSuccess('Sua inscrição foi confirmada.');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function register(data: FormData) {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      const participantId = inputValue(data, 'participantId'),
        key = selected.id + ':' + participantId;
      if (!requestKeys.current.has(key)) requestKeys.current.set(key, crypto.randomUUID());
      await api(`/api/eventos/${selected.id}/inscricoes`, {
        participantId,
        requestKey: requestKeys.current.get(key),
      });
      setSelected(null);
      refreshRegistrations((value) => value + 1);
      setSuccess(
        'Inscrição confirmada. O histórico registra o participante e quem realizou a inscrição.',
      );
      await load();
    } catch (e) {
      setError((e as Error).message);
      await load();
    } finally {
      setBusy(false);
    }
  }
  function openNow(event: Event) {
    const now = Date.now();
    return (
      new Date(event.starts_at).getTime() > now &&
      event.status === 'open' &&
      new Date(event.registration_opens_at).getTime() <= now &&
      new Date(event.registration_closes_at).getTime() > now
    );
  }
  function afterSave(message: string, id: string) {
    setSuccess(message);
    go(id + '/visao-geral');
    void load();
  }
  if (route && !staff) {
    return (
      <>
        <ErrorNotice message="A gestão do evento é restrita à Administração e à GRGD." />
        <button className="secondary" onClick={() => go()}>
          Voltar à Agenda
        </button>
      </>
    );
  }
  if (route === 'criar') {
    return <EventEditor ctx={ctx} onClose={() => go()} onSaved={afterSave} />;
  }
  if (route) {
    return (
      <EventOrganizer
        key={route.id + route.section}
        id={route.id}
        section={route.section}
        ctx={ctx}
        message={success}
        onBack={() => {
          setSuccess('');
          go();
        }}
        onSection={(section) => go(route.id + '/' + section)}
        onSaved={afterSave}
        canAddParticipant={(event) => openNow(event) && !event.organization_quota_enabled}
        onAddParticipant={open}
        registrationsRevision={registrationsRevision}
      >
        {participationDialogs()}
      </EventOrganizer>
    );
  }
  function clearFilters() {
    setSearch('');
    setPublication('all');
    setAgenda(defaultAgenda);
    setVisibility('all');
  }
  if (staff) {
    const visibleEvents = events.filter(
      (event) => visibility === 'all' || (event.audience === 'all') === (visibility === 'public'),
    );
    const inspected = visibleEvents.find((event) => event.id === inspectedId) ?? visibleEvents[0];
    const openCount = visibleEvents.filter(openNow).length;
    const draftCount = visibleEvents.filter((event) => event.status === 'draft').length;
    const visibleCount = visibleEvents.length;
    const eventStatus = (event: Event) =>
      event.status === 'draft'
        ? 'Não publicado'
        : event.lifecycle === 'cancelled'
          ? 'Cancelado'
          : event.lifecycle === 'finished'
            ? 'Encerrado'
            : openNow(event)
              ? 'Inscrições abertas'
              : event.lifecycle === 'in_progress'
                ? 'Em andamento'
                : 'Agendado';
    const eventDate = (event: Event) => new Date(event.starts_at);
    const eventDay = (event: Event) =>
      eventDate(event).toLocaleDateString('pt-BR', { day: '2-digit', timeZone: 'America/Recife' });
    const eventMonth = (event: Event) =>
      eventDate(event)
        .toLocaleDateString('pt-BR', { month: 'short', timeZone: 'America/Recife' })
        .replace('.', '')
        .toUpperCase();
    const views = [
      { label: 'Todos', period: 'all', publication: 'all' },
      { label: 'Próximos', period: 'upcoming', publication: 'published' },
      { label: 'Não publicados', period: 'all', publication: 'unpublished' },
      { label: 'Encerrados', period: 'finished', publication: 'published' },
    ] as const;
    return (
      <section className="organizer-agenda" aria-label="Agenda de eventos">
        <header className="organizer-agenda-header">
          <div>
            <span className="agenda-eyebrow">Eventos · Agenda de eventos</span>
            <h1>Painel de eventos</h1>
          </div>
          <div className="organizer-agenda-tools">
            <label className="organizer-search">
              <Search size={19} aria-hidden="true" />
              <input
                type="search"
                aria-label="Buscar evento"
                placeholder="Buscar por título ou local..."
                maxLength={100}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <button className="primary organizer-create" onClick={newEvent}>
              <Plus size={19} aria-hidden="true" /> Criar evento
            </button>
          </div>
        </header>
        <ErrorNotice message={error} />
        <Success message={success} />
        <section className="agenda-overview" aria-label="Resumo dos eventos carregados">
          <div>
            <span>Eventos com inscrições abertas</span>
            <strong>{openCount}</strong>
            <small>Na lista carregada</small>
            <CalendarDays aria-hidden="true" />
          </div>
          <div>
            <span>Rascunhos não publicados</span>
            <strong>{draftCount}</strong>
            <small>Na lista carregada</small>
            <FilePenLine aria-hidden="true" />
          </div>
          <div>
            <span>Eventos exibidos</span>
            <strong>{visibleCount}</strong>
            <small>{next !== null ? 'Há mais eventos para carregar' : 'Resultado atual'}</small>
            <Users aria-hidden="true" />
          </div>
        </section>
        <div className="agenda-workspace">
          <section className="agenda-list-panel" aria-label="Lista estruturada de eventos">
            <div className="organizer-agenda-bar">
              <nav className="organizer-view-switch" aria-label="Situação dos eventos">
                {views.map((view) => (
                  <button
                    className="text-button"
                    key={view.label}
                    type="button"
                    aria-pressed={agenda.period === view.period && publication === view.publication}
                    onClick={() => {
                      setPublication(view.publication);
                      setAgenda({ ...agenda, period: view.period });
                    }}
                  >
                    {view.label}
                  </button>
                ))}
              </nav>
              <button
                className="agenda-visibility"
                type="button"
                onClick={() =>
                  setVisibility(
                    visibility === 'all' ? 'public' : visibility === 'public' ? 'private' : 'all',
                  )
                }
              >
                <SlidersHorizontal size={17} aria-hidden="true" /> Visibilidade:{' '}
                {visibility === 'all' ? 'Todas' : visibility === 'public' ? 'Público' : 'Privado'}
              </button>
              <details className="organizer-agenda-filters">
                <summary>
                  <SlidersHorizontal size={17} aria-hidden="true" /> Filtros
                </summary>
                <div
                  className="organizer-filter-fields"
                  role="group"
                  aria-label="Filtros da agenda"
                >
                  <AgendaFilters
                    includeFinished
                    value={agenda}
                    onChange={(filters) => {
                      setAgenda(filters);
                      if (filters.period !== agenda.period) {
                        setPublication(filters.period === 'all' ? 'all' : 'published');
                      }
                    }}
                  />
                  <button className="text-button" type="button" onClick={clearFilters}>
                    Limpar filtros
                  </button>
                </div>
              </details>
            </div>
            <div className="agenda-list" aria-busy={loading}>
              {visibleEvents.map((event) => (
                <article
                  className={
                    'event-card agenda-row' + (inspected?.id === event.id ? ' is-selected' : '')
                  }
                  key={event.id}
                >
                  <button
                    type="button"
                    className="agenda-row-select"
                    aria-label={'Selecionar ' + event.title}
                    aria-pressed={inspected?.id === event.id}
                    onClick={() => setInspectedId(event.id)}
                  >
                    <span className="agenda-date-tile">
                      <strong>{eventDay(event)}</strong>
                      <small>{eventMonth(event)}</small>
                    </span>
                    <span className="agenda-row-main">
                      <strong id={'agenda-event-' + event.id}>{event.title}</strong>
                      <span>
                        {eventDate(event).toLocaleTimeString('pt-BR', {
                          hour: '2-digit',
                          minute: '2-digit',
                          timeZone: 'America/Recife',
                        })}{' '}
                        · {event.location || 'Local ainda não informado'}
                      </span>
                      <small className="event-audience-label">
                        {event.event_format === 'online'
                          ? 'Online'
                          : event.event_format === 'hibrido'
                            ? 'Híbrido'
                            : 'Presencial'}{' '}
                        · {event.audience === 'all' ? 'Público' : 'Privado'}
                      </small>
                    </span>
                  </button>
                  <span className="agenda-row-status">
                    <span>{eventStatus(event)}</span>
                    {event.status !== 'draft' && event.capacity != null && (
                      <small>
                        {event.occupied ?? 0} / {event.capacity} vagas
                      </small>
                    )}
                  </span>
                  <button
                    type="button"
                    className="agenda-row-manage"
                    aria-label="Gerenciar evento"
                    aria-describedby={'agenda-event-' + event.id}
                    onClick={() => go(event.id + '/visao-geral')}
                  >
                    <ChevronRight size={21} aria-hidden="true" />
                  </button>
                </article>
              ))}
            </div>
            {loading && <p role="status">Carregando eventos…</p>}
            {!loading && !error && !visibleEvents.length && (
              <Empty>Nenhum evento encontrado com esses filtros no seu escopo.</Empty>
            )}
            {next !== null && (
              <button className="secondary more" disabled={loading} onClick={() => load(next)}>
                Carregar mais eventos
              </button>
            )}
          </section>
          {inspected && (
            <aside className="agenda-inspector" aria-label="Inspetor rápido do evento">
              <div className="agenda-inspector-cover">
                {inspected.cover_image ? (
                  <img src={inspected.cover_image} alt="" />
                ) : (
                  <CalendarDays size={48} aria-hidden="true" />
                )}
                <span>
                  {inspected.event_format === 'online'
                    ? 'Online'
                    : inspected.event_format === 'hibrido'
                      ? 'Híbrido'
                      : 'Presencial'}
                </span>
              </div>
              <div className="agenda-inspector-content">
                <span className="agenda-inspector-status">
                  {eventStatus(inspected)} · {inspected.audience === 'all' ? 'Público' : 'Privado'}
                </span>
                <h2>{inspected.title}</h2>
                <div className="agenda-inspector-facts">
                  <p>
                    <CalendarDays size={18} aria-hidden="true" />
                    {formatDate(inspected.starts_at)}
                  </p>
                  <p>
                    <MapPin size={18} aria-hidden="true" />
                    {inspected.location || 'Local ainda não informado'}
                  </p>
                  {inspected.capacity != null && (
                    <p>
                      <Users size={18} aria-hidden="true" />
                      {inspected.occupied ?? 0} de {inspected.capacity} vagas preenchidas
                    </p>
                  )}
                </div>
                <button
                  className="primary"
                  type="button"
                  onClick={() => go(inspected.id + '/visao-geral')}
                >
                  Gerenciar evento <ArrowRight size={18} aria-hidden="true" />
                </button>
                <div className="agenda-inspector-links">
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => go(inspected.id + '/pagina')}
                  >
                    <ExternalLink size={17} aria-hidden="true" /> Página do evento
                  </button>
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => go(inspected.id + '/inscricoes')}
                  >
                    <Users size={17} aria-hidden="true" /> Inscritos
                  </button>
                </div>
              </div>
            </aside>
          )}
        </div>
      </section>
    );
  }

  return (
    <>
      <div className="section-heading">
        <div>
          <h1>Eventos</h1>
        </div>
      </div>
      <ErrorNotice message={!selected ? error : ''} />
      <Success message={success} />
      <PageFilters>
        <label>
          Buscar evento
          <input
            type="search"
            maxLength={100}
            value={search}
            placeholder="Nome do evento"
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <AgendaFilters value={agenda} onChange={setAgenda} />
        <button className="text-button" onClick={clearFilters}>
          Limpar filtros
        </button>
      </PageFilters>
      <div className="event-grid">
        {events.map((e, index) => (
          <article className="event-card" key={e.id}>
            <div className={'event-cover cover-' + (index % 3)}>
              {e.cover_image ? (
                <img src={e.cover_image} alt="" loading="lazy" />
              ) : (
                <CalendarDays size={42} strokeWidth={1} aria-hidden="true" />
              )}
            </div>
            <div className="event-content">
              {e.status !== 'draft' && (
                <span
                  className={
                    'badge ' +
                    (openNow(e) && participantEventState(e) === 'Inscrições abertas'
                      ? 'green'
                      : 'gray')
                  }
                >
                  {ctx.role === 'manager' &&
                  e.organization_quota_enabled &&
                  openNow(e) &&
                  (ctx.sectorId
                    ? e.release_mode === 'sector' &&
                      e.quota_capacity != null &&
                      (e.quota_occupied ?? 0) >= e.quota_capacity
                    : e.release_mode === 'sector' && (e.direct_available ?? 0) === 0)
                    ? ctx.sectorId
                      ? 'Vagas do setor esgotadas'
                      : 'Saldo do NSI esgotado'
                    : participantEventState(e)}
                </span>
              )}
              <h2>{e.title}</h2>
              <p>{e.description}</p>
              <div className="event-details">
                <span>
                  <Clock size={15} />
                  {formatDate(e.starts_at)}
                  {!!e.additional_days?.length &&
                    ` · +${e.additional_days.length} ${e.additional_days.length === 1 ? 'dia' : 'dias'}`}
                </span>
                <span>
                  <MapPin size={15} />
                  {e.location}
                </span>
                {ctx.role === 'manager' &&
                  e.organization_quota_enabled &&
                  (!ctx.sectorId || e.release_mode === 'sector') &&
                  e.quota_capacity != null && (
                    <span>
                      <Users size={15} />
                      {ctx.sectorId ? 'Seu setor' : 'Seu órgão'}:{' '}
                      {Math.max(0, (e.quota_capacity || 0) - (e.quota_occupied || 0))} de{' '}
                      {e.quota_capacity || 0} vagas disponíveis
                    </span>
                  )}
                {ctx.role === 'manager' &&
                  !ctx.sectorId &&
                  e.organization_quota_enabled &&
                  e.release_mode === 'sector' && (
                    <span>
                      <Users size={15} />
                      Inscrição direta NSI: {e.direct_available ?? 0} vagas disponíveis
                    </span>
                  )}
              </div>
              {ctx.role === 'manager' &&
                e.organization_quota_enabled &&
                e.quota_capacity != null &&
                (!ctx.sectorId || e.release_mode === 'sector') && (
                  <progress
                    className="event-progress"
                    value={e.quota_occupied ?? 0}
                    max={Math.max(1, e.quota_capacity)}
                    aria-label={
                      ctx.sectorId ? 'Vagas ocupadas no seu setor' : 'Vagas ocupadas no seu órgão'
                    }
                  />
                )}
              <button className="secondary wide" onClick={() => open(e)}>
                Ver evento
                <ArrowRight size={15} />
              </button>
            </div>
          </article>
        ))}
      </div>
      {loading && <p role="status">Carregando eventos…</p>}
      {!loading && !error && !events.length && (
        <Empty>Nenhum evento encontrado com esses filtros no seu escopo.</Empty>
      )}
      {next !== null && (
        <button className="secondary more" disabled={loading} onClick={() => load(next)}>
          Carregar mais eventos
        </button>
      )}
      {participationDialogs()}
    </>
  );
  function participationDialogs() {
    return (
      <>
        {selected && (
          <Modal title={selected.title} onClose={() => setSelected(null)}>
            <p className="modal-description">{selected.description}</p>
            <div className="detail-box">
              <EventSchedule event={selected} />
              <span>{selected.location}</span>
              {selected.venue_address && <span>{selected.venue_address}</span>}
              {staff && (
                <span>
                  {selected.audience === 'all'
                    ? 'Público: usuários autenticados'
                    : 'Órgãos: ' + selected.audience_organizations?.join(', ')}
                </span>
              )}
              {staff && Boolean(selected.audience_sectors?.length) && (
                <span>Setores: {selected.audience_sectors!.join(', ')}</span>
              )}
              {staff && Boolean(selected.audience_job_titles?.length) && (
                <span>Cargos: {selected.audience_job_titles!.join(', ')}</span>
              )}
              {staff && selected.responsible_name !== undefined && (
                <span>Responsável GRGD: {selected.responsible_name}</span>
              )}
              <span>Inscrições até {formatDate(selected.registration_closes_at)}</span>
              {staff && (
                <span>
                  {selected.capacity == null
                    ? 'Inscrições sem limite global'
                    : `${Math.max(0, selected.capacity - (selected.occupied ?? 0))} vagas disponíveis no evento`}
                </span>
              )}
              {ctx.role === 'manager' &&
                selected.organization_quota_enabled &&
                (!ctx.sectorId || selected.release_mode === 'sector') &&
                selected.quota_capacity != null && (
                  <span>
                    {ctx.sectorId ? 'Seu setor' : 'Seu órgão'}:{' '}
                    {Math.max(0, (selected.quota_capacity || 0) - (selected.quota_occupied || 0))}{' '}
                    de {selected.quota_capacity || 0} vagas disponíveis.
                  </span>
                )}
            </div>
            {ctx.role === 'manager' && selected.organization_quota_enabled && (
              <SectorDistribution
                eventId={selected.id}
                ctx={ctx}
                onSaved={() => {
                  setSelected(null);
                  setSuccess(
                    'Liberação concluída. Agora os setores autorizados poderão ver o evento.',
                  );
                  void load();
                }}
              />
            )}
            {staff && Boolean(selected.eligible_profiles?.length) && (
              <p className="notice">
                Perfis elegíveis:{' '}
                {selected.eligible_profiles!.map((p) => profileLabels[p]).join(', ')}
              </p>
            )}
            <ErrorNotice message={error} />
            {(!selected.organization_quota_enabled ||
              (ctx.role === 'manager' && selected.release_mode != null)) && (
              <section className="personal-event-section">
                <h3>Minha participação</h3>
                {!personal ? (
                  <p role="status">Conferindo sua elegibilidade…</p>
                ) : personal.registration?.status === 'confirmed' ? (
                  <>
                    <p className="notice success">Sua inscrição está confirmada neste evento.</p>
                    {selected.status !== 'cancelled' && (
                      <RegistrationReceiptActions id={personal.registration.id} scope="mine" />
                    )}
                    {selected.rotating_attendance_enabled !== false && (
                      <AttendanceConfirmation registrationId={personal.registration.id} />
                    )}
                  </>
                ) : (
                  <>
                    {!personal.eligible && <p className="field-help">{personal.reason}</p>}
                    <button
                      className="primary"
                      disabled={
                        busy ||
                        !personal.eligible ||
                        !openNow(selected) ||
                        (selected.capacity != null &&
                          (selected.occupied ?? 0) >= selected.capacity) ||
                        selected.full === true
                      }
                      onClick={() => void registerSelf()}
                    >
                      Inscrever-me neste evento
                    </button>
                  </>
                )}
              </section>
            )}
            {selected.organization_quota_enabled && staff ? (
              <p className="notice">
                As vagas por órgão são destinadas à indicação de colaboradores pelos gestores de TIC
                ou de setor.
              </p>
            ) : (
              <h3>Inscrever colaborador</h3>
            )}
            {selected.organization_quota_enabled && staff ? null : openNow(selected) &&
              (selected.capacity == null || (selected.occupied ?? 0) < selected.capacity) &&
              (!selected.organization_quota_enabled ||
                (selected.release_mode != null &&
                  (ctx.sectorId
                    ? selected.release_mode === 'shared' ||
                      (selected.quota_capacity != null &&
                        (selected.quota_occupied ?? 0) < selected.quota_capacity)
                    : selected.release_mode === 'shared'
                      ? (selected.quota_occupied ?? 0) < (selected.quota_capacity ?? 0)
                      : (selected.direct_available ?? 0) > 0))) ? (
              <Form busy={busy} onSubmit={register} submitLabel="Confirmar inscrição">
                <label>
                  Buscar colaborador
                  <input
                    type="search"
                    value={participantSearch}
                    onChange={(e) => setParticipantSearch(e.target.value)}
                    placeholder="Digite parte do nome"
                  />
                </label>
                <label>
                  Colaborador
                  <select aria-label="Colaborador" name="participantId" required defaultValue="">
                    <option value="" disabled>
                      Selecione quem vai participar
                    </option>
                    {participants.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name} · {p.organization_name} · {p.sector_name}
                        {p.job_title ? ' · ' + p.job_title : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="field-help">
                  A inscrição será realizada por {ctx.name}. O colaborador deve pertencer ao público
                  do evento.
                </p>
                {participants.length >= 100 && (
                  <p className="field-help">
                    Há muitos colaboradores. Refine a busca pelo nome para encontrar a pessoa
                    desejada.
                  </p>
                )}
              </Form>
            ) : (
              <div className="notice">Este evento não está recebendo novas inscrições.</div>
            )}
          </Modal>
        )}
      </>
    );
  }
}
