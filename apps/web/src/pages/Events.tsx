import { useEffect, useState, useRef } from 'react';
import { CalendarDays, MapPin, Users, Plus, ArrowRight, Clock } from 'lucide-react';
import { api, catalogItems } from '../api';
import type { Context, Event, Participant, Organization, Sector, Page } from '../types';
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
    [next, setNext] = useState<number | null>(null),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<Event | null>(null),
    [create, setCreate] = useState(false),
    [participants, setParticipants] = useState<Participant[]>([]),
    [organizations, setOrganizations] = useState<Organization[]>([]),
    [responsibles, setResponsibles] = useState<{ id: string; full_name: string }[]>([]),
    [audience, setAudience] = useState('all');
  const [participantSearch, setParticipantSearch] = useState('');
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [orgIds, setOrgIds] = useState<string[]>([]);
  const [sectorIds, setSectorIds] = useState<string[]>([]);
  const [orgSearch, setOrgSearch] = useState('');
  const [jobs, setJobs] = useState('');
  const requestKeys = useRef(new Map<string, string>());
  const staff = ctx.role !== 'manager';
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
    try {
      const d = await api<Page<Event>>('/api/eventos?limit=50&offset=' + offset);
      setEvents((old) => (offset ? [...old, ...d.items] : d.items));
      setNext(d.nextOffset);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function open(event: Event) {
    setError('');
    setParticipants([]);
    setParticipantSearch('');
    requestKeys.current.clear();
    setSelected(event);
  }
  async function newEvent() {
    setError('');
    try {
      const [orgs, availableSectors] = await Promise.all([
        catalogItems<Organization>('/api/orgaos'),
        catalogItems<Sector>('/api/setores'),
      ]);
      setOrganizations(orgs);
      setSectors(availableSectors);
      setOrgIds([]);
      setSectorIds([]);
      setOrgSearch('');
      setJobs('');
      setResponsibles(
        (await api<{ items: { id: string; full_name: string }[] }>('/api/responsaveis')).items,
      );
      setAudience('all');
      setCreate(true);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function saveEvent(data: FormData) {
    setBusy(true);
    setError('');
    try {
      await api('/api/eventos', {
        title: inputValue(data, 'title'),
        description: inputValue(data, 'description'),
        startsAt: new Date(inputValue(data, 'startsAt')).toISOString(),
        registrationOpensAt: new Date(inputValue(data, 'opensAt')).toISOString(),
        registrationClosesAt: new Date(inputValue(data, 'closesAt')).toISOString(),
        location: inputValue(data, 'location'),
        capacity: Number(inputValue(data, 'capacity')),
        responsibleId: inputValue(data, 'responsibleId'),
        audience,
        organizationIds: audience === 'restricted' ? orgIds : [],
        sectorIds: audience === 'restricted' ? sectorIds : [],
        jobTitles:
          audience === 'restricted'
            ? jobs
                .split('\n')
                .map((j) => j.trim())
                .filter(Boolean)
            : [],
        status: 'open',
      });
      setCreate(false);
      setSuccess('Evento criado.');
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
      event.status === 'open' &&
      new Date(event.registration_opens_at).getTime() <= now &&
      new Date(event.registration_closes_at).getTime() > now
    );
  }
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">ENCONTROS E CAPACITAÇÕES</span>
          <h1>Eventos</h1>
          <p>Consulte os encontros elegíveis e organize a participação da sua equipe.</p>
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
              <span
                className={'badge ' + (openNow(e) && e.occupied < e.capacity ? 'green' : 'gray')}
              >
                {openNow(e)
                  ? e.occupied >= e.capacity
                    ? 'Vagas preenchidas'
                    : 'Inscrições abertas'
                  : 'Inscrições indisponíveis'}
              </span>
              <small className="event-audience-label">
                {e.audience === 'all' ? 'Evento público' : 'Evento restrito'}
              </small>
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
                <span>
                  <Users size={15} />
                  {e.occupied} de {e.capacity} vagas ocupadas
                </span>
              </div>
              <progress
                className="event-progress"
                value={e.occupied}
                max={e.capacity}
                aria-label="Vagas ocupadas"
              />
              <button className="secondary wide" onClick={() => open(e)}>
                Ver evento
                <ArrowRight size={15} />
              </button>
            </div>
          </article>
        ))}
      </div>
      {!events.length && <Empty>Nenhum evento disponível no seu escopo.</Empty>}
      {next !== null && (
        <button className="secondary more" onClick={() => load(next)}>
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
              {selected.audience === 'all'
                ? 'Público: usuários autenticados'
                : 'Órgãos: ' + selected.audience_organizations?.join(', ')}
            </span>
            {Boolean(selected.audience_sectors?.length) && (
              <span>Setores: {selected.audience_sectors!.join(', ')}</span>
            )}
            {Boolean(selected.audience_job_titles?.length) && (
              <span>Cargos: {selected.audience_job_titles!.join(', ')}</span>
            )}
            <span>Responsável GRGD: {selected.responsible_name}</span>
            <span>Inscrições até {formatDate(selected.registration_closes_at)}</span>
            <span>{Math.max(0, selected.capacity - selected.occupied)} vagas disponíveis</span>
          </div>
          <ErrorNotice message={error} />
          {openNow(selected) && selected.occupied < selected.capacity ? (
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
        <Modal title="Criar evento" onClose={() => setCreate(false)}>
          <ErrorNotice message={error} />
          <Form busy={busy} onSubmit={saveEvent} submitLabel="Criar evento">
            <label>
              Título
              <input name="title" minLength={5} maxLength={180} required />
            </label>
            <label>
              Descrição
              <textarea name="description" minLength={10} maxLength={3000} required />
            </label>
            <label>
              Início do evento
              <input type="datetime-local" name="startsAt" required />
            </label>
            <div className="two-columns">
              <label>
                Abertura das inscrições
                <input type="datetime-local" name="opensAt" required />
              </label>
              <label>
                Encerramento das inscrições
                <input type="datetime-local" name="closesAt" required />
              </label>
            </div>
            <p className="field-help">
              Os horários seguem o fuso do seu dispositivo e serão armazenados com referência de
              fuso.
            </p>
            <label>
              Local ou modalidade
              <input name="location" minLength={3} maxLength={200} required />
            </label>
            <div className="two-columns">
              <label>
                Capacidade
                <input
                  type="number"
                  name="capacity"
                  min={1}
                  max={10000}
                  required
                  defaultValue={20}
                />
              </label>
              <label>
                Responsável GRGD
                <select name="responsibleId" defaultValue={ctx.personId} required>
                  {responsibles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Público
              <select
                aria-label="Público"
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
              >
                <option value="all">Público — usuários autenticados</option>
                <option value="restricted">Restrito por órgão, setor ou cargo</option>
              </select>
            </label>
            {audience === 'restricted' && (
              <>
                <fieldset className="lookup-field">
                  <legend>Órgãos elegíveis</legend>
                  <input
                    type="search"
                    aria-label="Buscar órgãos do público"
                    placeholder="Buscar por sigla ou nome"
                    value={orgSearch}
                    onChange={(e) => setOrgSearch(e.target.value)}
                  />
                  <div className="audience-options">
                    {organizations
                      .filter((o) =>
                        (o.code + ' ' + o.name)
                          .toLocaleLowerCase()
                          .includes(orgSearch.toLocaleLowerCase()),
                      )
                      .map((o) => (
                        <label key={o.id}>
                          <input
                            type="checkbox"
                            checked={orgIds.includes(o.id)}
                            onChange={(e) => {
                              const updated = e.target.checked
                                ? [...orgIds, o.id]
                                : orgIds.filter((id) => id !== o.id);
                              setOrgIds(updated);
                              setSectorIds((old) =>
                                old.filter((id) =>
                                  sectors.some(
                                    (s) => s.id === id && updated.includes(s.organization_id),
                                  ),
                                ),
                              );
                            }}
                          />
                          <span>
                            <strong>{o.code}</strong> · {o.name}
                          </span>
                        </label>
                      ))}
                  </div>
                  <small>{orgIds.length} órgão(s) selecionado(s). Selecione ao menos um.</small>
                </fieldset>
                <fieldset className="lookup-field">
                  <legend>Setores elegíveis (opcional)</legend>
                  <p className="field-help">
                    Sem seleção, todos os setores dos órgãos escolhidos. Ao selecionar, somente os
                    setores marcados poderão participar.
                  </p>
                  <div className="audience-options">
                    {sectors
                      .filter((s) => orgIds.includes(s.organization_id))
                      .map((s) => (
                        <label key={s.id}>
                          <input
                            type="checkbox"
                            checked={sectorIds.includes(s.id)}
                            onChange={(e) =>
                              setSectorIds((old) =>
                                e.target.checked ? [...old, s.id] : old.filter((id) => id !== s.id),
                              )
                            }
                          />
                          <span>
                            {s.name} · {s.organization_name}
                          </span>
                        </label>
                      ))}
                    {!sectors.some((s) => orgIds.includes(s.organization_id)) && (
                      <p className="field-help">
                        Selecione os órgãos. Os setores precisam estar cadastrados.
                      </p>
                    )}
                  </div>
                </fieldset>
                <label>
                  Cargos elegíveis (opcional)
                  <textarea
                    aria-label="Cargos elegíveis (opcional)"
                    value={jobs}
                    onChange={(e) => setJobs(e.target.value)}
                    placeholder={'Um cargo por linha. Ex.: Analista de TIC'}
                    maxLength={6050}
                  />
                </label>
                <p className="field-help">
                  Os critérios se acumulam: órgão, setor selecionado e cargo informado. O cargo deve
                  corresponder ao cadastro do colaborador, sem diferenciar maiúsculas e minúsculas.
                  Em branco permite todos os cargos. A inscrição restrita é feita pela gestão para
                  colaboradores com órgão validado.
                </p>
              </>
            )}
          </Form>
        </Modal>
      )}
    </>
  );
}
