import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Audit, Page, Session } from '../types';
import { ErrorNotice, Empty, formatDate } from '../components/Interface';
import Memberships from './Memberships';
const actions: Record<string, string> = {
  'account.created': 'Conta de acesso cadastrada',
  'account.blocked': 'Conta de acesso bloqueada',
  'account.reactivated': 'Conta de acesso reativada',
  'organization.created': 'Órgão cadastrado',
  'sector.created': 'Setor cadastrado',
  'participant.created': 'Colaborador cadastrado',
  'event.created': 'Evento criado',
  'registration.confirmed': 'Inscrição confirmada',
  'registration.cancelled': 'Inscrição cancelada',
  'registrations.exported': 'Lista exportada',
  'membership.approved': 'Vínculo aprovado',
  'membership.revoked': 'Vínculo revogado',
  'bootstrap.admin': 'Administrador inicial provisionado',
};

export default function Governance({
  kind,
  personId,
  authMode,
}: {
  kind: 'vinculos' | 'auditoria';
  personId: string;
  authMode: Session['authMode'];
}) {
  return kind === 'vinculos' ? (
    <Memberships personId={personId} authMode={authMode} />
  ) : (
    <AuditHistory />
  );
}
function AuditHistory() {
  const [rows, setRows] = useState<Audit[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function load(offset = 0) {
    setBusy(true);
    setError('');
    try {
      const d = await api<Page<Audit>>('/api/auditoria?limit=50&offset=' + offset);
      setRows((old) => (offset ? [...old, ...d.items] : d.items));
      setNext(d.nextOffset);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">ADMINISTRAÇÃO DA PRGD</span>
          <h1>Histórico de ações</h1>
          <p>Registros acrescentados pelo servidor, com autor, data e recurso afetado.</p>
        </div>
      </div>
      <ErrorNotice message={error} />
      <div className="panel table-scroll">
        <table>
          <thead>
            <tr>
              <th>Ação</th>
              <th>Responsável</th>
              <th>Data e hora</th>
              <th>Recurso</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{actions[r.action] || r.action}</td>
                <td>{r.actor_name || 'Operação técnica'}</td>
                <td>{formatDate(r.created_at)}</td>
                <td>
                  {r.resource_type}
                  <small className="identifier">{r.resource_id}</small>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {busy && (
          <p className="empty" role="status">
            Carregando histórico…
          </p>
        )}
        {!busy && !rows.length && !error && <Empty>Nenhum registro encontrado.</Empty>}
        {next !== null && (
          <button className="secondary more" disabled={busy} onClick={() => load(next)}>
            Carregar mais
          </button>
        )}
      </div>
    </>
  );
}
