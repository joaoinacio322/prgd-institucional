import { useEffect, useState, useRef } from 'react';
import { CalendarDays, MapPin, Users, Plus, ArrowRight, Clock } from 'lucide-react';
import { api } from '../api';
import type { Context, Event, Participant, Organization, Page } from '../types';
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
  const requestKeys = useRef(new Map<string, string>());
  const staff = ctx.role !== 'manager';
  useEffect(() => {
    if (!selected) return;
    let active = true;
    const timer = setTimeout(() => {
      api<Page<Participant>>(
        '/api/colaboradores?limit=100&q=' + encodeURIComponent(participantSearch),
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
      setOrganizations((await api<Page<Organization>>('/api/orgaos?limit=100')).items);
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
        organizationIds:
          audience === 'restricted' ? data.getAll('organizationIds').map(String) : [],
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
                <select name="participantId" required defaultValue="">
                  <option value="" disabled>
                    Selecione quem vai participar
                  </option>
                  {participants.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name} · {p.organization_name}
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
              <select value={audience} onChange={(e) => setAudience(e.target.value)}>
                <option value="all">Público — usuários autenticados</option>
                <option value="restricted">Restrito a órgãos selecionados</option>
              </select>
            </label>
            {audience === 'restricted' && (
              <label>
                Órgãos elegíveis
                <select multiple name="organizationIds" required size={4}>
                  {organizations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
                <small>Use Ctrl ou Command para selecionar mais de um.</small>
              </label>
            )}
          </Form>
        </Modal>
      )}
    </>
  );
}
