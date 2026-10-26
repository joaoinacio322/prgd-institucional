import { useEffect, useState } from 'react';
import { Download, ClipboardList } from 'lucide-react';
import { api, exportRegistrations, catalogItems } from '../api';
import type { Page, Event, Registration, Context } from '../types';
import AttendanceConfirmation from '../components/AttendanceConfirmation';
import AttendanceReport from './AttendanceReport';
import { Modal, ErrorNotice, Success, Empty, formatDate } from '../components/Interface';
export default function Registrations({ ctx }: { ctx: Context }) {
  const [tab, setTab] = useState<'registrations' | 'attendance'>('registrations');
  const [rows, setRows] = useState<Registration[]>([]),
    [events, setEvents] = useState<Event[]>([]),
    [eventId, setEventId] = useState(''),
    [status, setStatus] = useState(''),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [next, setNext] = useState<number | null>(null),
    [cancel, setCancel] = useState<Registration | null>(null),
    [busy, setBusy] = useState(false);
  async function load(offset = 0) {
    setError('');
    try {
      const q = new URLSearchParams({ limit: '50', offset: String(offset) });
      if (eventId) q.set('eventId', eventId);
      if (status) q.set('status', status);
      const d = await api<Page<Registration>>('/api/inscricoes?' + q);
      setRows((old) => (offset ? [...old, ...d.items] : d.items));
      setNext(d.nextOffset);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    catalogItems<Event>('/api/eventos')
      .then(setEvents)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    void load();
  }, [eventId, status]);
  async function confirm() {
    if (!cancel) return;
    setBusy(true);
    try {
      await api(`/api/inscricoes/${cancel.id}/cancelar`, {});
      setCancel(null);
      setSuccess('Inscrição cancelada. A vaga foi liberada e o histórico preservado.');
      await load();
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
          <span className="eyebrow">PARTICIPAÇÃO DOS ÓRGÃOS</span>
          <h1>Inscrições</h1>
          <p>Consulte participantes por evento e acompanhe as confirmações.</p>
        </div>
        {tab === 'registrations' && (
          <button
            className="secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await exportRegistrations({
                  ...(eventId ? { eventId } : {}),
                  ...(status ? { status } : {}),
                });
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
        )}
      </div>
      <div className="membership-actions" aria-label="Visões de inscrições">
        <button
          className={tab === 'registrations' ? 'primary' : 'secondary'}
          aria-pressed={tab === 'registrations'}
          onClick={() => setTab('registrations')}
        >
          Lista de inscrições
        </button>
        <button
          className={tab === 'attendance' ? 'primary' : 'secondary'}
          aria-pressed={tab === 'attendance'}
          onClick={() => setTab('attendance')}
        >
          Relatório de presença
        </button>
      </div>
      {tab === 'attendance' ? (
        <AttendanceReport />
      ) : (
        <>
          <Success message={success} />
          <ErrorNotice message={!cancel ? error : ''} />
          <div className="panel">
            <div className="toolbar">
              <select
                aria-label="Filtrar por evento"
                value={eventId}
                onChange={(e) => setEventId(e.target.value)}
              >
                <option value="">Todos os eventos</option>
                {events.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filtrar por situação"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">Todas as situações</option>
                <option value="confirmed">Confirmadas</option>
                <option value="cancelled">Canceladas</option>
              </select>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Participante</th>
                    <th>Evento</th>
                    <th>Órgão e setor</th>
                    <th>Inscrito por</th>
                    <th>Situação</th>
                    <th>Presença e ações</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.participant_name}</strong>
                        <small>{r.work_email}</small>
                      </td>
                      <td>{r.event_title}</td>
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
                        {r.status === 'confirmed' && r.person_id === ctx.personId ? (
                          <AttendanceConfirmation
                            registrationId={r.id}
                            onConfirmed={() => void load()}
                          />
                        ) : (
                          r.attended_at && <span className="badge green">Presente</span>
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
            {!rows.length && (
              <Empty>
                <ClipboardList size={28} />
                <p>Nenhuma inscrição encontrada.</p>
              </Empty>
            )}
            {next !== null && (
              <button className="secondary more" onClick={() => load(next)}>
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
      )}
    </>
  );
}
