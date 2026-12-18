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
} from 'lucide-react';
import './event-organizer.css';
import EventOrganizer, { eventOrganizerRoute } from './EventOrganizer';
import EventCreateV4 from '../components/EventCreateV4';
import EventSchedule from '../components/EventSchedule';
import SectorDistribution from '../components/SectorDistribution';
import AttendanceConfirmation from '../components/AttendanceConfirmation';
import RegistrationReceiptActions from '../components/RegistrationReceiptActions';
import { participantEventState } from '../components/participant-event-state';
import { profileLabels } from '../components/AccessProfiles';
import { api } from '../api';
import PaginationBar, { usePagination } from '../components/PaginationBar';
import V4Dialog from '../components/V4Dialog';
import type { Context, Event, Participant, Page } from '../types';
import {
  inputValue,
  ErrorNotice,
  Success,
  Empty,
  formatDate,
} from '../components/Interface';
export default function Events({
  ctx,
  onNavigate,
}: {
  ctx: Context;
  onNavigate?: (view: string) => void;
}) {
  const staff = ['admin', 'grgd'].includes(ctx.role);
  const [events, setEvents] = useState<Event[]>([]),
    [publication, setPublication] = useState<'all' | 'published' | 'unpublished'>(() =>
      staff ? 'published' : 'all',
    ),
    [loading, setLoading] = useState(false),
    [next, setNext] = useState<number | null>(null),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<Event | null>(null),
    [inspectedId, setInspectedId] = useState<string>(''),
    [inspectedShowcase, setInspectedShowcase] = useState<{
      slug: string | null;
      published: boolean;
    } | null>(null),
    [toast, setToast] = useState(''),
    [route, setRoute] = useState(eventOrganizerRoute),
    [participants, setParticipants] = useState<Participant[]>([]),
    [personal, setPersonal] = useState<{
      eligible: boolean;
      reason: string;
      registration: { id: string; status: string } | null;
    } | null>(null);
  const [agenda, setAgenda] = useState(() =>
    staff ? { ...defaultAgenda, period: 'upcoming' } : defaultAgenda,
  );
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const listRequest = useRef(0);
  const [participantSearch, setParticipantSearch] = useState('');
  const [registrationsRevision, refreshRegistrations] = useState(0);
  const requestKeys = useRef(new Map<string, string>());
  function go(target = '') {
    const url = location.pathname + location.search + (target ? '#eventos/' + target : '');
    if (url !== location.pathname + location.search + location.hash)
      history.pushState(null, '', url);
    setRoute(eventOrganizerRoute());
    window.scrollTo(0, 0);
  }
  const toastTimer = useRef<number | undefined>(undefined);
  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3000);
  }
  const inspectedEvent =
    events.find((e) => e.id === inspectedId) ?? events[0] ?? null;
  useEffect(() => {
    if (!staff || !inspectedEvent || route) {
      setInspectedShowcase(null);
      return;
    }
    let active = true;
    api<{ slug?: string | null; published?: boolean }>(
      `/api/eventos/${inspectedEvent.id}/divulgacao`,
    )
      .then((res) => {
        if (!active) return;
        setInspectedShowcase({
          slug: res.slug ?? null,
          published: Boolean(res.slug && res.published),
        });
      })
      .catch(() => {
        if (active) setInspectedShowcase(null);
      });
    return () => {
      active = false;
    };
  }, [staff, inspectedEvent?.id, inspectedEvent?.status, route]);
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
        '/api/eventos/' +
          selected.id +
          '/participantes-elegiveis?limit=100&q=' +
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
        '/api/eventos?limit=100&offset=' +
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
  const evPag = usePagination(events, [query, publication, agenda], 10);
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
    return <EventCreateV4 ctx={ctx} onClose={() => go()} onSaved={afterSave} />;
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
  }
  if (staff) {
    const views = [
      { label: 'Próximos', period: 'upcoming', publication: 'published' },
      { label: 'Concluídos', period: 'finished', publication: 'published' },
      { label: 'Rascunhos', period: 'all', publication: 'unpublished' },
      { label: 'Todos', period: 'all', publication: 'all' },
    ] as const;

    const isCapacityFull = (ev: Event) =>
      ev.capacity != null && Number(ev.capacity) > 0 && Number(ev.occupied ?? 0) >= Number(ev.capacity);

    const statusKind = (ev: Event): 'open' | 'closed' | 'muted' => {
      if (ev.status === 'draft' || ev.lifecycle === 'cancelled' || ev.lifecycle === 'finished') {
        return 'muted';
      }
      if (ev.lifecycle === 'in_progress') return 'open';
      if (openNow(ev) && !isCapacityFull(ev)) return 'open';
      return 'closed';
    };

    const statusLabel = (ev: Event) =>
      ev.status === 'draft'
        ? 'Rascunho'
        : ev.lifecycle === 'cancelled'
          ? 'Cancelado'
          : ev.lifecycle === 'finished'
            ? 'Concluído'
            : ev.lifecycle === 'in_progress'
              ? 'Em andamento'
              : openNow(ev) && !isCapacityFull(ev)
                ? 'Inscrições abertas'
                : 'Inscrições encerradas';

    const dayAndMonth = (iso: string) => {
      const d = new Date(iso);
      const day = String(d.getDate()).padStart(2, '0');
      const month = new Intl.DateTimeFormat('pt-BR', { month: 'short' })
        .format(d)
        .replace('.', '')
        .toUpperCase();
      return { day, month };
    };

    const startTime = (iso: string) => {
      const d = new Date(iso);
      return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(d);
    };

    const isUpcomingTab = agenda.period === 'upcoming' && publication === 'published';

    const publicUrl =
      inspectedShowcase?.published && inspectedShowcase.slug
        ? `${location.origin}/eventos/${inspectedShowcase.slug}`
        : null;

    async function copyPublicLink() {
      if (!publicUrl) return;
      try {
        await navigator.clipboard.writeText(publicUrl);
        showToast('Link público copiado');
      } catch {
        showToast('Não foi possível copiar automaticamente');
      }
    }

    return (
      <section className="v4-agenda" aria-label="Agenda de eventos">
        {/* Clean Editorial Header */}
        <header className="v4-editorial-header">
          <div className="v4-editorial-left">
            <div className="v4-editorial-badges">
              <span className="v4-org-pill">Eventos · Agenda</span>
              <span className="v4-role-label">
                {isUpcomingTab
                  ? `${events.length} ${events.length === 1 ? 'próximo evento' : 'próximos eventos'}`
                  : `${events.length} ${events.length === 1 ? 'evento encontrado' : 'eventos encontrados'}`}
              </span>
            </div>
            <h1 className="v4-editorial-title">Agenda de eventos</h1>
            <p className="v4-editorial-subtitle">
              Acompanhe os próximos eventos, status de inscrição e acesse rapidamente o
              gerenciamento.
            </p>
          </div>
          <div className="v4-editorial-actions">
            {onNavigate && (
              <button
                type="button"
                className="v4-btn-secondary"
                onClick={() => onNavigate('locais')}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  apartment
                </span>
                <span>Locais</span>
              </button>
            )}
            <button type="button" className="v4-btn-primary" onClick={newEvent}>
              <span className="material-symbols-outlined" aria-hidden="true">
                add
              </span>
              <span>Criar evento</span>
            </button>
          </div>
        </header>

        <ErrorNotice message={error} />
        <Success message={success} />

        {/* Inline Filter & Search Bar */}
        <div className="v4-agenda-toolbar">
          <nav className="v4-agenda-tabs" aria-label="Situação dos eventos">
            {views.map((view) => (
              <button
                className="v4-agenda-tab"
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

          <div className="v4-agenda-toolbar-right">
            <div className="v4-agenda-search">
              <span className="material-symbols-outlined v4-search-icon" aria-hidden="true">
                search
              </span>
              <input
                type="search"
                className="v4-search-input"
                aria-label="Buscar evento"
                placeholder="Filtrar eventos..."
                maxLength={100}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Two-Column 8+4 Master-Detail Grid */}
        <div className="v4-bento-grid" aria-busy={loading}>
          {/* Left (8 cols): Lean Event Rows */}
          <div className="v4-agenda-list">
            {evPag.pageItems.map((event) => {
              const { day, month } = dayAndMonth(event.starts_at);
              const kind = statusKind(event);
              const isFinishedOrCancelled =
                event.lifecycle === 'finished' || event.lifecycle === 'cancelled';
              const dateBoxClass =
                kind === 'open'
                  ? 'v4-date-box'
                  : isFinishedOrCancelled
                    ? 'v4-date-box is-muted'
                    : 'v4-date-box is-soft';
              const pillClass =
                kind === 'open'
                  ? 'v4-status-pill'
                  : kind === 'closed'
                    ? 'v4-status-pill is-closed'
                    : 'v4-status-pill is-muted';
              const selectedRow = inspectedEvent?.id === event.id;
              const occupied = Number(event.occupied ?? 0);
              const capacity = event.capacity == null ? null : Number(event.capacity);
              return (
                <button
                  key={event.id}
                  type="button"
                  className={'v4-agenda-row' + (selectedRow ? ' is-selected' : '')}
                  aria-pressed={selectedRow}
                  onClick={() => setInspectedId(event.id)}
                >
                  <div className="v4-agenda-row-main">
                    <div className={dateBoxClass}>
                      <span className="v4-date-day">{day}</span>
                      <span className="v4-date-month">{month}</span>
                    </div>
                    <div className="v4-event-info">
                      <div className="v4-agenda-badges">
                        <span className={pillClass}>{statusLabel(event)}</span>
                      </div>
                      <h2 id={'agenda-event-' + event.id} className="v4-agenda-row-title">
                        {event.title}
                      </h2>
                      <span className="v4-event-meta">
                        {event.location || 'Local ainda não informado'} · {startTime(event.starts_at)}
                      </span>
                    </div>
                  </div>
                  <div className="v4-agenda-row-right">
                    <span
                      className={
                        'v4-mono-meta' +
                        (kind === 'open'
                          ? ' is-primary'
                          : kind === 'muted'
                            ? ' is-muted'
                            : '')
                      }
                    >
                      {capacity != null ? `${occupied} / ${capacity}` : `${occupied}`}
                    </span>
                    <span className="v4-agenda-vagas-label">
                      {capacity != null ? 'vagas' : 'inscritos'}
                    </span>
                  </div>
                </button>
              );
            })}

            {loading && <p role="status">Carregando eventos…</p>}
            {!loading && !error && !events.length && (
              <Empty>Nenhum evento encontrado com esses filtros no seu escopo.</Empty>
            )}
            <PaginationBar
              id="events-pagination"
              variant="card"
              page={evPag.page}
              total={evPag.total}
              onPageChange={evPag.setPage}
              hasMore={next !== null}
              loadingMore={loading}
              onLoadMore={() => next !== null && void load(next)}
            />
          </div>

          {/* Right (4 cols): Sticky Event Inspector */}
          {inspectedEvent && (
            <aside className="v4-inspector" aria-label="Resumo do evento">
              <div className="v4-inspector-head">
                <div className="v4-inspector-head-title">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    event_note
                  </span>
                  <span>Resumo do evento</span>
                </div>
                <span className="v4-inspector-status">{statusLabel(inspectedEvent)}</span>
              </div>

              <div className="v4-inspector-body">
                <h2 className="v4-inspector-title">{inspectedEvent.title}</h2>

                <div className="v4-inspector-meta">
                  <span className="v4-inspector-meta-row">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      schedule
                    </span>
                    <span>{formatDate(inspectedEvent.starts_at)}</span>
                  </span>
                  <span className="v4-inspector-meta-row">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      location_on
                    </span>
                    <span>{inspectedEvent.location || 'Local ainda não informado'}</span>
                  </span>
                  <span className="v4-inspector-meta-row">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      groups
                    </span>
                    <span>
                      {inspectedEvent.capacity != null
                        ? `${inspectedEvent.occupied ?? 0} de ${inspectedEvent.capacity} vagas preenchidas`
                        : `${inspectedEvent.occupied ?? 0} inscrições confirmadas`}
                    </span>
                  </span>
                </div>

                {publicUrl ? (
                  <div className="v4-inspector-link-box">
                    <span className="v4-inspector-url" title={publicUrl}>
                      {publicUrl.replace(/^https?:\/\//, '')}
                    </span>
                    <button type="button" className="v4-copy-btn" onClick={copyPublicLink}>
                      Copiar
                    </button>
                  </div>
                ) : (
                  <div className="v4-inspector-link-box">
                    <span className="v4-event-meta">Página pública ainda não publicada</span>
                  </div>
                )}

                <div className="v4-inspector-actions">
                  <button
                    type="button"
                    className="v4-btn-primary"
                    style={{ justifyContent: 'center' }}
                    aria-label="Gerenciar evento"
                    aria-describedby={'agenda-event-' + inspectedEvent.id}
                    onClick={() => go(inspectedEvent.id + '/visao-geral')}
                  >
                    Gerenciar
                  </button>
                  <button
                    type="button"
                    className="v4-btn-secondary"
                    style={{ justifyContent: 'center' }}
                    onClick={() => go(inspectedEvent.id + '/inscricoes')}
                  >
                    Inscritos
                  </button>
                  {publicUrl ? (
                    <a
                      href={publicUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="v4-btn-tonal v4-col-span-2"
                    >
                      Abrir página pública →
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="v4-btn-tonal v4-col-span-2"
                      onClick={() => go(inspectedEvent.id + '/pagina')}
                    >
                      Configurar página pública →
                    </button>
                  )}
                </div>
              </div>
            </aside>
          )}
        </div>

        {toast && (
          <div className="v4-toast" role="status" aria-live="polite">
            <span className="material-symbols-outlined" aria-hidden="true">
              check_circle
            </span>
            <span>{toast}</span>
          </div>
        )}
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
        {evPag.pageItems.map((e, index) => (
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
      <PaginationBar
        id="events-pagination"
        variant="card"
        page={evPag.page}
        total={evPag.total}
        onPageChange={evPag.setPage}
        hasMore={next !== null}
        loadingMore={loading}
        onLoadMore={() => next !== null && void load(next)}
      />
      {participationDialogs()}
    </>
  );
  function participationDialogs() {
    return (
      <>
        {selected && (
          <V4Dialog
            title={selected.title}
            icon="event"
            size="md"
            busy={busy}
            onClose={() => setSelected(null)}
          >
            {selected.description && <p className="v4-dialog-note">{selected.description}</p>}
            <div className="v4-dialog-kv-box">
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
              <div className="v4-info-banner">
                <span className="material-symbols-outlined" aria-hidden="true">
                  badge
                </span>
                <span>
                  Perfis elegíveis:{' '}
                  {selected.eligible_profiles!.map((p) => profileLabels[p]).join(', ')}
                </span>
              </div>
            )}
            <ErrorNotice message={error} />
            {(!selected.organization_quota_enabled ||
              (ctx.role === 'manager' && selected.release_mode != null)) && (
              <section className="v4-dialog-kv-box">
                <strong style={{ fontSize: '14px' }}>Minha participação</strong>
                {!personal ? (
                  <span role="status" className="v4-dialog-note">
                    Conferindo sua elegibilidade…
                  </span>
                ) : personal.registration?.status === 'confirmed' ? (
                  <>
                    <div className="v4-info-banner">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        check_circle
                      </span>
                      <span>Sua inscrição está confirmada neste evento.</span>
                    </div>
                    {selected.status !== 'cancelled' && (
                      <RegistrationReceiptActions id={personal.registration.id} scope="mine" />
                    )}
                    {selected.rotating_attendance_enabled !== false && (
                      <AttendanceConfirmation registrationId={personal.registration.id} />
                    )}
                  </>
                ) : (
                  <>
                    {!personal.eligible && <span className="v4-dialog-note">{personal.reason}</span>}
                    <div>
                      <button
                        type="button"
                        className="v4-btn-primary"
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
                    </div>
                  </>
                )}
              </section>
            )}
            {selected.organization_quota_enabled && staff ? (
              <div className="v4-info-banner">
                <span className="material-symbols-outlined" aria-hidden="true">
                  info
                </span>
                <span>
                  As vagas por órgão são destinadas à indicação de colaboradores pelos gestores de
                  TIC ou de setor.
                </span>
              </div>
            ) : (
              <strong style={{ fontSize: '15px', color: 'var(--v4-on-surface)' }}>
                Inscrever colaborador
              </strong>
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
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void register(new FormData(e.currentTarget));
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
              >
                <div className="v4-form-field">
                  <label htmlFor="v4-ev-part-search">Buscar colaborador</label>
                  <input
                    id="v4-ev-part-search"
                    type="search"
                    className="v4-field-input"
                    value={participantSearch}
                    onChange={(e) => setParticipantSearch(e.target.value)}
                    placeholder="Digite parte do nome"
                  />
                </div>
                <div className="v4-form-field">
                  <label htmlFor="v4-ev-part-select">Colaborador</label>
                  <select
                    id="v4-ev-part-select"
                    className="v4-field-input"
                    aria-label="Colaborador"
                    name="participantId"
                    required
                    defaultValue=""
                  >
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
                </div>
                <p className="v4-dialog-note">
                  A inscrição será realizada por {ctx.name}. O colaborador deve pertencer ao público
                  do evento.
                </p>
                {participants.length >= 100 && (
                  <p className="v4-dialog-note">
                    Há muitos colaboradores. Refine a busca pelo nome para encontrar a pessoa
                    desejada.
                  </p>
                )}
                <div className="v4-dialog-actions">
                  <button type="submit" className="v4-btn-primary" disabled={busy}>
                    {busy ? 'Salvando…' : 'Confirmar inscrição'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="v4-info-banner">
                <span className="material-symbols-outlined" aria-hidden="true">
                  event_busy
                </span>
                <span>Este evento não está recebendo novas inscrições.</span>
              </div>
            )}
          </V4Dialog>
        )}

      </>
    );
  }
}
