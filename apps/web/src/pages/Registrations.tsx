import { PageFilters } from '../components/WorkspaceLayout';
import { useEffect, useState, type ReactNode } from 'react';
import { Download, ClipboardList, UserPlus } from 'lucide-react';
import { api, exportRegistrations, catalogItems } from '../api';
import type { Event, Registration, Context, Organization } from '../types';
import AttendanceConfirmation from '../components/AttendanceConfirmation';
import { Modal, ErrorNotice, Success, Empty, formatDate } from '../components/Interface';
import SearchSelect from '../components/SearchSelect';
import { usePagedSearch } from '../components/usePagedSearch';
import RegistrationReceiptActions from '../components/RegistrationReceiptActions';
function RegistrationFilters({ inline, children }: { inline: boolean; children: ReactNode }) {
  return inline ? children : <PageFilters>{children}</PageFilters>;
}

export default function Registrations({
  ctx,
  fixedEvent,
  onAddParticipant,
  onChanged,
}: {
  ctx: Context;
  fixedEvent?: Event;
  onAddParticipant?: () => void;
  onChanged?: () => void;
}) {
  const [events, setEvents] = useState<Event[]>([]),
    [selectedEventId, setEventId] = useState(''),
    [query, setQuery] = useState(''),
    [organization, setOrganization] = useState<Organization | null>(null),
    [status, setStatus] = useState(''),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [revision, setRevision] = useState(0),
    [cancel, setCancel] = useState<Registration | null>(null),
    [busy, setBusy] = useState(false);
  const fixedEventId = fixedEvent?.id;
  const eventId = fixedEventId ?? selectedEventId;
  const filters = {
    ...(eventId ? { eventId } : {}),
    ...(status ? { status } : {}),
    ...(organization ? { organizationId: organization.id } : {}),
    ...(query.trim() ? { q: query.trim() } : {}),
  };
  const registrations = usePagedSearch<Registration, { receiptEmailEnabled: boolean }>(
    '/api/inscricoes?' + new URLSearchParams(filters),
    revision,
  );
  const waitingForEmail =
    registrations.meta?.receiptEmailEnabled &&
    registrations.items.some(
      (item) => item.receipt_email_status === 'pending' || item.receipt_email_status === 'sending',
    );
  useEffect(() => {
    if (!waitingForEmail) return;
    const timer = window.setTimeout(() => setRevision((value) => value + 1), 15000);
    return () => window.clearTimeout(timer);
  }, [waitingForEmail, revision]);
  const selectedEvent = fixedEvent ?? events.find((event) => event.id === eventId);
  const scopedQuota = ctx.role === 'manager';
  const occupied = scopedQuota ? selectedEvent?.quota_occupied : selectedEvent?.occupied;
  const capacity = scopedQuota ? selectedEvent?.quota_capacity : selectedEvent?.capacity;
  function refresh() {
    setRevision((value) => value + 1);
    onChanged?.();
    if (!fixedEventId)
      void catalogItems<Event>('/api/eventos')
        .then(setEvents)
        .catch((cause: Error) => setError(cause.message));
  }
  useEffect(() => {
    if (fixedEventId) return;
    catalogItems<Event>('/api/eventos')
      .then(setEvents)
      .catch((e) => setError(e.message));
  }, [fixedEventId]);
  async function confirm() {
    if (!cancel) return;
    setBusy(true);
    try {
      await api(`/api/inscricoes/${cancel.id}/cancelar`, {});
      setCancel(null);
      setSuccess('Inscrição cancelada. A vaga foi liberada e o histórico preservado.');
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="section-heading">
        <div>
          {fixedEventId ? (
            <h2>Inscrições</h2>
          ) : (
            <>
              <span className="eyebrow">PARTICIPAÇÃO DOS ÓRGÃOS</span>
              <h1>Inscrições</h1>
            </>
          )}
        </div>
        <div className="registration-list-actions">
          {onAddParticipant && (
            <button className="primary" type="button" onClick={onAddParticipant}>
              <UserPlus size={16} aria-hidden="true" /> Inscrever colaborador
            </button>
          )}
          <button
            className="secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await exportRegistrations(filters);
                setSuccess('Lista exportada. A ação foi registrada no histórico.');
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Download size={16} />
            Exportar CSV
          </button>
        </div>
      </div>
      {selectedEvent && occupied != null && (
        <div className="event-organizer-metrics" aria-label="Totais de inscrições">
          <div className="event-organizer-metric">
            <strong>{occupied}</strong>
            <span>
              {scopedQuota ? 'Inscrições confirmadas no órgão' : 'Inscrições confirmadas'}
            </span>
          </div>
          <div className="event-organizer-metric">
            <strong>{capacity == null ? '—' : Math.max(0, capacity - occupied)}</strong>
            <span>
              {capacity == null
                ? scopedQuota
                  ? 'Sem cota definida'
                  : 'Sem limite de vagas'
                : 'Vagas disponíveis'}
            </span>
          </div>
        </div>
      )}
      {!!fixedEvent?.organization_quotas?.length && (
        <details className="showcase-identity registration-quotas">
          <summary>Vagas por órgão</summary>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Órgão</th>
                  <th>Cota</th>
                  <th>Confirmadas</th>
                  <th>Disponíveis</th>
                </tr>
              </thead>
              <tbody>
                {fixedEvent.organization_quotas.map((quota) => (
                  <tr key={quota.organizationId}>
                    <td>{quota.organizationName}</td>
                    <td>{quota.capacity}</td>
                    <td>{quota.occupied}</td>
                    <td>{Math.max(0, quota.capacity - quota.occupied)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <>
        <Success message={success} />
        <ErrorNotice message={!cancel ? error : ''} />
        <ErrorNotice message={registrations.error} />
        <div className="panel">
          <RegistrationFilters inline={Boolean(fixedEventId)}>
            <div className="toolbar">
              {!fixedEventId && (
                <label>
                  Evento
                  <select
                    aria-label="Filtrar por evento"
                    value={eventId}
                    onChange={(e) => {
                      setEventId(e.target.value);
                      setOrganization(null);
                    }}
                  >
                    <option value="">Todos os eventos</option>
                    {events.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Buscar inscrição
                <input
                  type="search"
                  placeholder="Nome ou e-mail"
                  value={query}
                  maxLength={100}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              {ctx.role !== 'manager' && (
                <SearchSelect<Organization>
                  label="Órgão"
                  endpoint={'/api/inscricoes/orgaos' + (eventId ? '?eventId=' + eventId : '')}
                  value={organization}
                  onChange={setOrganization}
                  getLabel={(value) => value.code + ' · ' + value.name}
                />
              )}
              <label>
                Situação
                <select
                  aria-label="Filtrar por situação"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="">Todas as situações</option>
                  <option value="confirmed">Confirmadas</option>
                  <option value="cancelled">Canceladas</option>
                </select>
              </label>
            </div>
          </RegistrationFilters>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Participante</th>
                  {!fixedEventId && <th>Evento</th>}
                  <th>Órgão e setor</th>
                  <th>Inscrito por</th>
                  <th>Situação</th>
                  <th>Presença e ações</th>
                </tr>
              </thead>
              <tbody>
                {registrations.items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.participant_name}</strong>
                      <small>{r.work_email}</small>
                    </td>
                    {!fixedEventId && <td>{r.event_title}</td>}
                    <td>
                      {r.organization_name}
                      <small>{r.sector_name}</small>
                    </td>
                    <td>
                      {r.operator_name}
                      <small>{formatDate(r.created_at)}</small>
                    </td>
                    <td>
                      <span className={'badge ' + (r.status === 'confirmed' ? 'green' : 'gray')}>
                        {r.status === 'confirmed' ? 'Confirmada' : 'Cancelada'}
                      </span>
                    </td>
                    <td>
                      {r.status === 'confirmed' && r.person_id === ctx.personId && r.rotating_attendance_enabled !== false ? (
                        <AttendanceConfirmation registrationId={r.id} onConfirmed={refresh} />
                      ) : (
                        r.attended_at && <span className="badge green">Presente</span>
                      )}
                      {r.status === 'confirmed' &&
                        r.event_status !== 'cancelled' &&
                        registrations.meta?.receiptEmailEnabled && (
                          <RegistrationReceiptActions
                            id={r.id}
                            scope="management"
                            status={r.receipt_email_status}
                            emailEnabled
                            onQueued={() => setRevision((value) => value + 1)}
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
                          Cancelar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {registrations.loading && <p role="status">Carregando inscrições…</p>}
          {!registrations.loading && !registrations.error && !registrations.items.length && (
            <Empty>
              <ClipboardList size={28} />
              <p>Nenhuma inscrição encontrada.</p>
            </Empty>
          )}
          {registrations.nextOffset !== null && (
            <button
              className="secondary more"
              disabled={registrations.loading}
              onClick={registrations.loadMore}
            >
              Carregar mais
            </button>
          )}
        </div>
        {cancel && (
          <Modal title="Cancelar inscrição?" onClose={() => setCancel(null)}>
            <p>
              {cancel.participant_name} está inscrito em {cancel.event_title}.
            </p>
            <p className="modal-description">
              O cancelamento libera a vaga e preserva o registro da participação e do responsável
              pela ação.
            </p>
            <ErrorNotice message={error} />
            <div className="form-actions">
              <button className="secondary" disabled={busy} onClick={() => setCancel(null)}>
                Manter inscrição
              </button>
              <button className="primary red" disabled={busy} onClick={confirm}>
                {busy ? 'Cancelando…' : 'Confirmar cancelamento'}
              </button>
            </div>
          </Modal>
        )}
      </>
    </>
  );
}
