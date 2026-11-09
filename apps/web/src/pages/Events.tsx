import PublicEventLink from '../components/PublicEventLink';
import AgendaFilters, { defaultAgenda, agendaQuery } from '../components/AgendaFilters';
import { PageFilters } from '../components/WorkspaceLayout';
import { useEffect, useState, useRef } from 'react';
import { CalendarDays, MapPin, Users, Plus, ArrowRight, Clock } from 'lucide-react';
import EventEditor from '../components/EventEditor';
import SectorDistribution from '../components/SectorDistribution';
import AttendanceManager from '../components/AttendanceManager';
import AttendanceConfirmation from '../components/AttendanceConfirmation';
import { participantEventState } from '../components/participant-event-state';
import { profileLabels } from '../components/AccessProfiles';
import { api, catalogItems } from '../api';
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
  type DraftSummary = { id: string; title: string; version: number; updated_at: string };
  const [events, setEvents] = useState<Event[]>([]),
    [drafts, setDrafts] = useState<DraftSummary[]>([]),
    [draftToDelete, setDraftToDelete] = useState<DraftSummary | null>(null),
    [publication, setPublication] = useState<'all' | 'published' | 'unpublished'>('all'),
    [loading, setLoading] = useState(false),
    [next, setNext] = useState<number | null>(null),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<Event | null>(null),
    [create, setCreate] = useState(false),
    [participants, setParticipants] = useState<Participant[]>([]),
    [personal, setPersonal] = useState<{
      eligible: boolean;
      reason: string;
      registration: { id: string; status: string } | null;
    } | null>(null);
  const [agenda, setAgenda] = useState(defaultAgenda);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const listRequest = useRef(0);
  const [participantSearch, setParticipantSearch] = useState('');
  const [editId, setEditId] = useState('');
  const [draftEditId, setDraftEditId] = useState('');
  const [attendanceId, setAttendanceId] = useState('');
  const requestKeys = useRef(new Map<string, string>());
  const staff = ctx.role !== 'manager';
  async function loadDrafts() {
    if (!staff) return;
    try {
      setDrafts(await catalogItems<DraftSummary>('/api/eventos/rascunhos'));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void loadDrafts();
  }, [staff]);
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
  async function deleteDraft() {
    if (!draftToDelete || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/eventos/rascunhos/' + draftToDelete.id + '/excluir', {
        expectedVersion: draftToDelete.version,
      });
      setDraftToDelete(null);
      setSuccess('Rascunho excluído.');
      await loadDrafts();
    } catch (e) {
      setError((e as Error).message);
      await loadDrafts();
    } finally {
      setBusy(false);
    }
  }
  async function open(event: Event) {
    setError('');
    setParticipants([]);
    setParticipantSearch('');
    requestKeys.current.clear();
    setSelected(event);
  }
  function newEvent() {
    setError('');
    setEditId('');
    setDraftEditId('');
    setCreate(true);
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
  const visibleDrafts =
    publication === 'published' || agenda.period !== 'all' || agenda.registration !== 'all'
      ? []
      : drafts.filter((draft) =>
          (draft.title || 'Evento sem título')
            .toLocaleLowerCase('pt-BR')
            .includes(query.toLocaleLowerCase('pt-BR')),
        );
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">ENCONTROS E CAPACITAÇÕES</span>
          <h1>Eventos</h1>
        </div>
        {staff && (
          <button className="primary" onClick={newEvent}>
            <Plus size={17} />
            Criar evento
          </button>
        )}
      </div>
      <ErrorNotice message={!(selected || create) ? error : ''} />
      <Success message={success} />
      {staff && visibleDrafts.length > 0 && (
        <section className="panel" aria-label="Rascunhos de eventos">
          <h2>Rascunhos de eventos</h2>
          <p className="field-help">Visíveis apenas para a equipe GRGD e administradores.</p>
          {visibleDrafts.map((draft) => (
            <div className="draft-row" key={draft.id}>
              <span>
                <span className="badge gray">Rascunho</span>{' '}
                <strong>{draft.title || 'Evento sem título'}</strong>
                <small> · Salvo em {formatDate(draft.updated_at)}</small>
              </span>
              <span className="draft-actions">
                <button
                  className="secondary"
                  onClick={() => {
                    setError('');
                    setEditId('');
                    setDraftEditId(draft.id);
                    setCreate(true);
                  }}
                >
                  Editar rascunho
                </button>
                <button
                  className="text-button"
                  onClick={() => {
                    setError('');
                    setDraftToDelete(draft);
                  }}
                >
                  Excluir rascunho
                </button>
              </span>
            </div>
          ))}
        </section>
      )}
      <PageFilters>
        {staff && (
          <label>
            Publicação
            <select
              aria-label="Filtrar publicação"
              value={publication}
              onChange={(e) => setPublication(e.target.value as typeof publication)}
            >
              <option value="all">Todos</option>
              <option value="published">Publicados</option>
              <option value="unpublished">Não publicados</option>
            </select>
          </label>
        )}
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
        <button
          className="text-button"
          onClick={() => {
            setSearch('');
            setPublication('all');
            setAgenda(defaultAgenda);
          }}
        >
          Limpar filtros
        </button>
      </PageFilters>
      <div className="event-grid">
        {events.map((e, index) => (
          <article className="event-card" key={e.id}>
            <div className={'event-cover cover-' + (index % 3)}>
              <CalendarDays size={64} strokeWidth={1} />
              <span className="event-date">
                {new Date(e.starts_at).toLocaleDateString('pt-BR', {
                  day: '2-digit',
                  month: 'short',
                  timeZone: 'America/Recife',
                })}
              </span>
            </div>
            <div className="event-content">
              {staff && (
                <span className={'badge ' + (e.status === 'draft' ? 'gray' : 'green')}>
                  {e.status === 'draft' ? 'Não publicado' : 'Publicado'}
                </span>
              )}
              <span className={'badge ' + (openNow(e) && participantEventState(e) === 'Inscrições abertas' ? 'green' : 'gray')}>
                {ctx.role === 'manager' && e.organization_quota_enabled && openNow(e) &&
                (ctx.sectorId
                  ? e.release_mode === 'sector' && e.quota_capacity != null &&
                    (e.quota_occupied ?? 0) >= e.quota_capacity
                  : e.release_mode === 'sector' && (e.direct_available ?? 0) === 0)
                  ? ctx.sectorId ? 'Vagas do setor esgotadas' : 'Saldo do NSI esgotado'
                  : participantEventState(e)}
              </span>
              {staff && (
                <small className="event-audience-label">
                  {e.audience === 'all' ? 'Evento público' : 'Evento restrito'}
                </small>
              )}
              {e.audience === 'all' && ['open', 'closed'].includes(e.status) && e.lifecycle !== 'finished' && <PublicEventLink id={e.id} />}
              {staff && e.status !== 'draft' && (
                <span className="badge gray">
                  {
                    (
                      {
                        scheduled: 'Agendado',
                        in_progress: 'Em andamento',
                        finished: 'Finalizado',
                        cancelled: 'Cancelado',
                      } as Record<string, string>
                    )[e.lifecycle ?? 'scheduled']
                  }
                </span>
              )}
              <h2>{e.title}</h2>
              <p>{e.description}</p>
              <div className="event-details">
                <span>
                  <Clock size={15} />
                  {formatDate(e.starts_at)}
                </span>
                <span>
                  <MapPin size={15} />
                  {e.location}
                </span>
                {staff && (
                  <span><Users size={15} />
                    {e.capacity == null ? 'Inscrições sem limite global'
                      : `${e.occupied ?? 0} de ${e.capacity} vagas ocupadas`}
                  </span>
                )}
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
              {staff && e.capacity != null && (
                <progress
                  className="event-progress"
                  value={e.occupied ?? 0}
                  max={e.capacity}
                  aria-label="Vagas ocupadas"
                />
              )}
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
              {staff && e.status !== 'draft' && (
                <a
                  className="secondary wide attendance-project-link"
                  href={'/?projetarPresenca=' + e.id}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Gerar código do evento
                </a>
              )}
              {staff && e.status !== 'draft' && (
                <button className="text-button event-edit" onClick={() => setAttendanceId(e.id)}>
                  Gerenciar presença
                </button>
              )}
              {staff && (
                <button
                  className="text-button event-edit"
                  onClick={() => {
                    setError('');
                    setEditId(e.id);
                    setCreate(true);
                  }}
                >
                  Editar evento
                </button>
              )}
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
      {selected && (
        <Modal title={selected.title} onClose={() => setSelected(null)}>
          <p className="modal-description">{selected.description}</p>
          <div className="detail-box">
            <span>{formatDate(selected.starts_at)} · Horário de Brasília</span>
            <span>{selected.location}</span>
            <span>
              Término: {selected.ends_at ? formatDate(selected.ends_at) : 'Não informado'}
            </span>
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
              <span>{selected.capacity == null ? 'Inscrições sem limite global'
                : `${Math.max(0, selected.capacity - (selected.occupied ?? 0))} vagas disponíveis no evento`}</span>
            )}
            {ctx.role === 'manager' && selected.organization_quota_enabled &&
              (!ctx.sectorId || selected.release_mode === 'sector') &&
              selected.quota_capacity != null && (
              <span>
                {ctx.sectorId ? 'Seu setor' : 'Seu órgão'}:{' '}
                {Math.max(0, (selected.quota_capacity || 0) - (selected.quota_occupied || 0))} de{' '}
                {selected.quota_capacity || 0} vagas disponíveis.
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
                  <AttendanceConfirmation registrationId={personal.registration.id} />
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
                      (selected.capacity != null && (selected.occupied ?? 0) >= selected.capacity) ||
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
              As vagas por órgão são destinadas à indicação de colaboradores pelos gestores de NSI
              ou de setor.
            </p>
          ) : (
            <h3>Inscrever colaborador</h3>
          )}
          {selected.organization_quota_enabled && staff ? null : openNow(selected) &&
            (selected.capacity == null || (selected.occupied ?? 0) < selected.capacity) &&
            (!selected.organization_quota_enabled ||
              (selected.release_mode != null && (ctx.sectorId
                ? selected.release_mode === 'shared' ||
                  (selected.quota_capacity != null && (selected.quota_occupied ?? 0) < selected.quota_capacity)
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
      {create && (
        <EventEditor
          id={editId || undefined}
          draftId={draftEditId || undefined}
          ctx={ctx}
          onClose={() => setCreate(false)}
          onSaved={(message) => {
            setCreate(false);
            setSuccess(message);
            void load();
            void loadDrafts();
          }}
        />
      )}
      {draftToDelete && (
        <Modal title="Excluir rascunho?" onClose={() => !busy && setDraftToDelete(null)}>
          <p>
            O rascunho {draftToDelete.title || 'sem título'} será removido. Esta ação não afeta
            eventos já publicados.
          </p>
          <ErrorNotice message={error} />
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => setDraftToDelete(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => void deleteDraft()}
            >
              Sim, excluir rascunho
            </button>
          </div>
        </Modal>
      )}
      {attendanceId && (
        <AttendanceManager eventId={attendanceId} onClose={() => setAttendanceId('')} />
      )}
    </>
  );
}
