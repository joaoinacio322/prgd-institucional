import { useEffect, useState } from 'react';
import { Plus, ShieldCheck, History } from 'lucide-react';
import { api, ApiError } from '../api';
import type { Audit, Grant, Page, Organization, Sector } from '../types';
import {
  Modal,
  Form,
  inputValue,
  ErrorNotice,
  Success,
  Empty,
  formatDate,
  roleLabel,
} from '../components/Interface';
const actions: Record<string, string> = {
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
export default function Governance({ kind }: { kind: 'vinculos' | 'auditoria' }) {
  const [rows, setRows] = useState<(Audit | Grant)[]>([]),
    [next, setNext] = useState<number | null>(null),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [modal, setModal] = useState(false),
    [revoke, setRevoke] = useState<Grant | null>(null),
    [busy, setBusy] = useState(false),
    [reauth, setReauth] = useState(false),
    [people, setPeople] = useState<{ id: string; full_name: string }[]>([]),
    [orgs, setOrgs] = useState<Organization[]>([]),
    [sectors, setSectors] = useState<Sector[]>([]),
    [org, setOrg] = useState(''),
    [role, setRole] = useState('manager');
  async function load(offset = 0) {
    try {
      const d = await api<Page<Audit | Grant>>('/api/' + kind + '?limit=50&offset=' + offset);
      setRows((old) => (offset ? [...old, ...d.items] : d.items));
      setNext(d.nextOffset);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, [kind]);
  function fail(e: unknown) {
    setError((e as Error).message);
    setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
  }
  async function open() {
    setError('');
    try {
      const [p, o, s] = await Promise.all([
        api<Page<{ id: string; full_name: string }>>('/api/pessoas-acesso?limit=100'),
        api<Page<Organization>>('/api/orgaos?limit=100'),
        api<Page<Sector>>('/api/setores?limit=100'),
      ]);
      setPeople(p.items);
      setOrgs(o.items);
      setSectors(s.items);
      setOrg(o.items[0]?.id || '');
      setModal(true);
    } catch (e) {
      fail(e);
    }
  }
  async function save(data: FormData) {
    setBusy(true);
    setError('');
    try {
      await api('/api/vinculos', {
        personId: inputValue(data, 'personId'),
        organizationId: org,
        sectorId: role === 'manager' ? inputValue(data, 'sectorId') || null : null,
        role,
        validUntil: inputValue(data, 'validUntil')
          ? new Date(inputValue(data, 'validUntil')).toISOString()
          : null,
      });
      setModal(false);
      setSuccess('Vínculo aprovado. A permissão já será conferida nas próximas operações.');
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  const notice = (
    <>
      <ErrorNotice message={error} />
      {reauth && (
        <a className="secondary" href="/auth/login?reauth=1">
          Confirmar identidade institucional
        </a>
      )}
    </>
  );
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">ADMINISTRAÇÃO DA PRGD</span>
          <h1>{kind === 'vinculos' ? 'Vínculos e permissões' : 'Histórico de ações'}</h1>
          <p>
            {kind === 'vinculos'
              ? 'A identidade permite entrar. O vínculo aprovado determina o órgão, o setor e as ações permitidas.'
              : 'Registros acrescentados pelo servidor, com autor, data e recurso afetado.'}
          </p>
        </div>
        {kind === 'vinculos' && (
          <button className="primary" onClick={open}>
            <Plus size={17} />
            Aprovar vínculo
          </button>
        )}
      </div>
      <Success message={success} />
      {!(modal || revoke) && notice}
      <div className="panel table-scroll">
        <table>
          <thead>
            <tr>
              {kind === 'vinculos' ? (
                <>
                  <th>Pessoa</th>
                  <th>Órgão e setor</th>
                  <th>Papel</th>
                  <th>Validade</th>
                  <th>Situação</th>
                  <th>Ação</th>
                </>
              ) : (
                <>
                  <th>Ação</th>
                  <th>Responsável</th>
                  <th>Data e hora</th>
                  <th>Recurso</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) =>
              kind === 'vinculos'
                ? (() => {
                    const r = row as Grant;
                    return (
                      <tr key={r.id}>
                        <td>{r.full_name}</td>
                        <td>
                          {r.organization_name}
                          <small>{r.sector_name || 'Escopo do órgão'}</small>
                        </td>
                        <td>{roleLabel[r.role]}</td>
                        <td>{r.valid_until ? formatDate(r.valid_until) : 'Sem data final'}</td>
                        <td>
                          <span className={'badge ' + (r.status === 'active' ? 'green' : 'gray')}>
                            {r.status === 'active'
                              ? 'Aprovado'
                              : r.status === 'revoked'
                                ? 'Revogado'
                                : 'Pendente'}
                          </span>
                        </td>
                        <td>
                          {r.status === 'active' && (
                            <button
                              className="text-button danger"
                              onClick={() => {
                                setError('');
                                setRevoke(r);
                              }}
                            >
                              Revogar
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })()
                : (() => {
                    const r = row as Audit;
                    return (
                      <tr key={r.id}>
                        <td>{actions[r.action] || r.action}</td>
                        <td>{r.actor_name || 'Operação técnica'}</td>
                        <td>{formatDate(r.created_at)}</td>
                        <td>
                          {r.resource_type}
                          <small className="identifier">{r.resource_id}</small>
                        </td>
                      </tr>
                    );
                  })(),
            )}
          </tbody>
        </table>
        {!rows.length && <Empty>Nenhum registro encontrado.</Empty>}
        {next !== null && (
          <button className="secondary more" onClick={() => load(next)}>
            Carregar mais
          </button>
        )}
      </div>
      {modal && (
        <Modal title="Aprovar vínculo" onClose={() => setModal(false)}>
          {notice}
          <Form busy={busy} onSubmit={save}>
            <label>
              Pessoa com identidade provisionada
              <select name="personId" required>
                <option value="">Selecione</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Papel
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="manager">Gestor do órgão</option>
                <option value="grgd">Equipe GRGD</option>
                <option value="admin">Administrador PRGD</option>
              </select>
            </label>
            <label>
              Órgão
              <select value={org} onChange={(e) => setOrg(e.target.value)} required>
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            {role === 'manager' && (
              <label>
                Limitar a um setor
                <select name="sectorId">
                  <option value="">Todos os setores do órgão</option>
                  {sectors
                    .filter((s) => s.organization_id === org)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label>
              Válido até
              <input name="validUntil" type="datetime-local" />
            </label>
            <p className="field-help">
              A aprovação deve seguir a delegação autorizada pela GRGD e pelo órgão. Não crie
              concessões sem essa validação.
            </p>
          </Form>
        </Modal>
      )}
      {revoke && (
        <Modal title="Revogar vínculo?" onClose={() => setRevoke(null)}>
          <p>
            {revoke.full_name} perderá este acesso a {revoke.organization_name}. Os registros
            anteriores serão preservados.
          </p>
          {notice}
          <div className="form-actions">
            <button
              className="primary red"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api('/api/vinculos/' + revoke.id + '/revogar', {});
                  setRevoke(null);
                  setSuccess('Vínculo revogado.');
                  await load();
                } catch (e) {
                  fail(e);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Confirmar revogação
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
