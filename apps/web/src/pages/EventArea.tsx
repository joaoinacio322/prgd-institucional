import { useRef, useState } from 'react';
import { CalendarDays, ArrowRight } from 'lucide-react';
import { api, ApiError } from '../api';
import type { Session, Event } from '../types';
import { ErrorNotice, Success, Empty, Modal, formatDate, roleLabel } from '../components/Interface';
import { usePagedSearch } from '../components/usePagedSearch';
import AttendanceConfirmation from '../components/AttendanceConfirmation';
type MyRegistration = {
  attended_at: string | null;
  attendance_closed: boolean;
  id: string;
  event_id: string;
  event_title: string;
  starts_at: string;
  location: string;
  organization_name: string;
  sector_name: string;
  status: 'confirmed' | 'cancelled';
};
export default function EventArea({
  session,
  onProfile,
  onSessions,
  onChoose,
  onRefresh,
  onLogout,
}: {
  session: Session;
  onProfile: () => void;
  onSessions: () => void;
  onChoose: (id: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onLogout: () => Promise<void>;
}) {
  const [tab, setTab] = useState<'events' | 'mine'>('events'),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState<Event | null>(null),
    [cancel, setCancel] = useState<MyRegistration | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [profileNeeded, setProfileNeeded] = useState(false);
  const events = usePagedSearch<Event>('/api/area-eventos', revision),
    mine = usePagedSearch<MyRegistration>('/api/minhas-inscricoes', revision);
  const keys = useRef(new Map<string, string>());
  function canRegister(e: Event) {
    const now = Date.now();
    return (
      e.status === 'open' &&
      new Date(e.registration_opens_at).getTime() <= now &&
      new Date(e.registration_closes_at).getTime() > now &&
      new Date(e.starts_at).getTime() > now &&
      e.occupied < e.capacity
    );
  }
  async function register() {
    if (!selected || busy) return;
    setBusy(true);
    setError('');
    setProfileNeeded(false);
    try {
      if (!keys.current.has(selected.id)) keys.current.set(selected.id, crypto.randomUUID());
      await api('/api/area-eventos/' + selected.id + '/inscricao', {
        requestKey: keys.current.get(selected.id),
      });
      keys.current.delete(selected.id);
      setSelected(null);
      setSuccess('Sua inscrição foi confirmada. Consulte Minhas inscrições.');
      setRevision((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
      setProfileNeeded(e instanceof ApiError && e.code === 'PROFILE_REQUIRED');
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
      setSuccess('Inscrição cancelada. A vaga foi liberada.');
      setRevision((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="onboarding-page">
      <div className="section-heading">
        <div>
          <span className="eyebrow">ÁREA DE EVENTOS</span>
          <h1>{tab === 'events' ? 'Eventos públicos' : 'Minhas inscrições'}</h1>
          <p>
            Olá, {session.person?.name}. Consulte eventos públicos e acompanhe sua participação.
          </p>
        </div>
      </div>
      <div className="membership-actions">
        <button className="secondary" onClick={() => setTab('events')}>
          Eventos públicos
        </button>
        <button className="secondary" onClick={() => setTab('mine')}>
          Minhas inscrições
        </button>
        <button className="secondary" onClick={onProfile}>
          Meu cadastro
        </button>
        <button className="secondary" onClick={onSessions}>
          Minhas sessões
        </button>
        <button className="secondary" onClick={onRefresh}>
          Atualizar acesso
        </button>
        <button className="secondary" onClick={onLogout}>
          Sair
        </button>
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
      <ErrorNotice message={selected || cancel ? '' : error || events.error || mine.error} />
      <Success message={success} />
      {tab === 'events' ? (
        <>
          <div className="event-grid">
            {events.items.map((e) => (
              <article className="event-card" key={e.id}>
                <div className="event-cover cover-0">
                  <CalendarDays size={56} />
                </div>
                <div className="event-content">
                  <span className={'badge ' + (canRegister(e) ? 'green' : 'gray')}>
                    {canRegister(e) ? 'Inscrições abertas' : 'Inscrições indisponíveis'}
                  </span>
                  <h2>{e.title}</h2>
                  <p>{e.description}</p>
                  <div className="event-details">
                    <span>{formatDate(e.starts_at)}</span>
                    <span>{e.location}</span>
                    <span>
                      {e.occupied} de {e.capacity} vagas ocupadas
                    </span>
                  </div>
                  <button
                    className="secondary wide"
                    onClick={() => {
                      setError('');
                      setProfileNeeded(false);
                      setSelected(e);
                    }}
                  >
                    Ver evento <ArrowRight size={17} />
                  </button>
                </div>
              </article>
            ))}
          </div>
          {events.loading && <p role="status">Carregando eventos públicos…</p>}
          {!events.loading && !events.error && !events.items.length && (
            <Empty>Nenhum evento público disponível.</Empty>
          )}
          {events.nextOffset !== null && (
            <button className="secondary more" disabled={events.loading} onClick={events.loadMore}>
              Carregar mais eventos
            </button>
          )}
        </>
      ) : (
        <section className="panel registration-panel">
          {mine.loading && <p role="status">Carregando suas inscrições…</p>}
          {!mine.loading && !mine.items.length && (
            <Empty>Você ainda não possui inscrições em eventos públicos.</Empty>
          )}
          {mine.items.map((r) => (
            <article className="request-card" key={r.id}>
              <h2>{r.event_title}</h2>
              <p>
                {formatDate(r.starts_at)} · {r.location}
              </p>
              <p>
                {r.organization_name} · {r.sector_name}
              </p>
              <p>{r.status === 'confirmed' ? 'Inscrição confirmada' : 'Inscrição cancelada'}</p>
              {r.status === 'confirmed' && (
                <AttendanceConfirmation
                  registrationId={r.id}
                  onConfirmed={() => setRevision((v) => v + 1)}
                />
              )}
              {r.status === 'confirmed' && !r.attended_at && !r.attendance_closed && (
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
            </article>
          ))}
          {mine.nextOffset !== null && (
            <button className="secondary more" disabled={mine.loading} onClick={mine.loadMore}>
              Carregar mais inscrições
            </button>
          )}
        </section>
      )}
      {selected && (
        <Modal title={selected.title} onClose={() => !busy && setSelected(null)}>
          <p className="modal-description">{selected.description}</p>
          <div className="detail-box">
            <span>
              {formatDate(selected.starts_at)} · {selected.location}
            </span>
            <span>Inscrições até {formatDate(selected.registration_closes_at)}</span>
          </div>
          <ErrorNotice message={error} />
          {profileNeeded && (
            <button className="secondary" onClick={onProfile}>
              Completar meu cadastro
            </button>
          )}
          {canRegister(selected) ? (
            <>
              <p className="field-help">Esta inscrição será feita somente para você.</p>
              <div className="form-actions">
                <button className="primary" disabled={busy} onClick={register}>
                  Confirmar minha inscrição
                </button>
              </div>
            </>
          ) : (
            <p className="notice">Este evento não está recebendo inscrições.</p>
          )}
        </Modal>
      )}
      {cancel && (
        <Modal title="Cancelar minha inscrição" onClose={() => !busy && setCancel(null)}>
          <p>Confirma o cancelamento da sua inscrição em {cancel.event_title}?</p>
          <ErrorNotice message={error} />
          <div className="form-actions">
            <button className="primary red" disabled={busy} onClick={cancelMine}>
              Confirmar cancelamento
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
