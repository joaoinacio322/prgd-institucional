import { PageFilters } from '../components/WorkspaceLayout';
import { useState } from 'react';
import { api, ApiError } from '../api';
import type { Context, Organization, Sector, Session } from '../types';
import {
  Form,
  ProtectedModal,
  ErrorNotice,
  Success,
  formatDate,
  inputValue,
  Empty,
} from '../components/Interface';
import SearchSelect from '../components/SearchSelect';
import Reauthentication from '../components/Reauthentication';
import { usePagedSearch } from '../components/usePagedSearch';
type Person = { id: string; full_name: string; google_email?: string | null };
type Manager = {
  designation: string | null;
  id: string;
  full_name: string;
  organization_name: string;
  sector_name: string | null;
  status: string;
  valid_until: string | null;
  approver_name: string;
};
export default function NsiManagers({
  authMode,
  role,
  onManage,
}: {
  authMode: Session['authMode'];
  role: Context['role'];
  onManage: () => void;
}) {
  const [q, setQ] = useState(''),
    [revision, setRevision] = useState(0),
    [open, setOpen] = useState(false),
    [person, setPerson] = useState<Person | null>(null),
    [org, setOrg] = useState<Organization | null>(null),
    [sector, setSector] = useState<Sector | null>(null),
    [scope, setScope] = useState('organization'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [reauth, setReauth] = useState(false);
  const [review, setReview] = useState<{
    personId: string;
    organizationId: string;
    sectorId: string | null;
    validUntil: string;
    designation: string;
    reason: string;
  } | null>(null);
  const result = usePagedSearch<Manager>('/api/gestores-nsi?q=' + encodeURIComponent(q), revision);
  async function prepare(data: FormData) {
    if (!person || !org || (scope === 'sector' && !sector)) return;
    setReview({
      personId: person.id,
      organizationId: org.id,
      sectorId: scope === 'sector' ? sector!.id : null,
      validUntil: new Date(inputValue(data, 'validUntil')).toISOString(),
      designation: inputValue(data, 'designation'),
      reason: inputValue(data, 'reason'),
    });
  }
  async function confirm() {
    if (!review || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/gestores-nsi', review);
      setOpen(false);
      setReview(null);
      setRevision((v) => v + 1);
      setSuccess(
        'Acesso de gestor de NSI concedido. A pessoa entra pelo mesmo login e utiliza o órgão autorizado.',
      );
    } catch (e) {
      setError((e as Error).message);
      setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">PAINEL GERENCIAL</span>
          <h1>Gestores de NSI</h1>
          <p>Consulte titulares e substitutos. As trocas de perfil ficam em Contas de acesso.</p>
        </div>
        {role === 'admin' ? (
          <button
            className="primary"
            onClick={() => {
              setOpen(true);
              setReview(null);
              setPerson(null);
              setOrg(null);
              setSector(null);
              setScope('organization');
              setError('');
              setReauth(false);
            }}
          >
            Conceder acesso de NSI
          </button>
        ) : (
          <button className="primary" onClick={onManage}>
            Solicitar alteração de perfil
          </button>
        )}
      </div>
      <Success message={success} />
      <ErrorNotice message={open ? '' : error || result.error} />
      <PageFilters>
        <section className="panel registration-panel">
          <label>
            Buscar gestor ou órgão
            <input type="search" maxLength={100} value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </section>
      </PageFilters>
      <div className="panel table-scroll">
        <table>
          <thead>
            <tr>
              <th>Pessoa</th>
              <th>Abrangência</th>
              <th>Indicação</th>
              <th>Situação registrada</th>
              <th>Validade</th>
              <th>Aprovador</th>
            </tr>
          </thead>
          <tbody>
            {result.items.map((m) => (
              <tr key={m.id}>
                <td>{m.full_name}</td>
                <td>
                  {m.organization_name}
                  <small>{m.sector_name || 'Todo o órgão'}</small>
                </td>
                <td>
                  {m.designation === 'substituto'
                    ? 'Substituto'
                    : m.designation === 'titular'
                      ? 'Titular'
                      : 'Não informada'}
                </td>
                <td>
                  {m.status === 'revoked'
                    ? 'Revogado'
                    : m.valid_until && new Date(m.valid_until) <= new Date()
                      ? 'Vencido'
                      : m.status === 'active'
                        ? 'Aprovado'
                        : 'Pendente'}
                </td>
                <td>{m.valid_until ? formatDate(m.valid_until) : 'Sem vencimento'}</td>
                <td>{m.approver_name}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!result.loading && !result.items.length && <Empty>Nenhum gestor para esta busca.</Empty>}
        {result.nextOffset !== null && (
          <button className="secondary more" onClick={result.loadMore} disabled={result.loading}>
            Carregar mais gestores
          </button>
        )}
      </div>
      {open && (
        <ProtectedModal
          title="Conceder acesso de gestor de NSI"
          busy={busy}
          onClose={() => setOpen(false)}
        >
          <ErrorNotice message={error} />
          <Reauthentication authMode={authMode} needed={reauth} />
          {!review ? (
            <Form busy={busy} onSubmit={prepare} submitLabel="Revisar concessão">
              <SearchSelect<Person>
                label="Pessoa indicada"
                endpoint="/api/gestores-nsi/pessoas"
                value={person}
                onChange={setPerson}
                getLabel={(p) => p.full_name + (p.google_email ? ' · ' + p.google_email : '')}
                required
              />
              <SearchSelect<Organization>
                label="Órgão autorizado"
                endpoint="/api/orgaos"
                value={org}
                onChange={(v) => {
                  setOrg(v);
                  setSector(null);
                }}
                getLabel={(o) => o.name}
                required
              />
              <label>
                Abrangência
                <select value={scope} onChange={(e) => setScope(e.target.value)}>
                  <option value="organization">Todo o órgão</option>
                  <option value="sector">Somente um setor</option>
                </select>
              </label>
              {scope === 'sector' && org && (
                <SearchSelect<Sector>
                  key={org.id}
                  label="Setor autorizado"
                  endpoint={'/api/setores?organizationId=' + org.id}
                  value={sector}
                  onChange={setSector}
                  getLabel={(s) => s.name}
                  required
                />
              )}
              <label>
                Indicação
                <select name="designation">
                  <option value="titular">Titular</option>
                  <option value="substituto">Substituto</option>
                </select>
              </label>
              <label>
                Validade do acesso
                <input name="validUntil" type="datetime-local" required />
              </label>
              <label>
                Motivo e referência da indicação
                <textarea name="reason" required minLength={3} maxLength={300} />
              </label>
            </Form>
          ) : (
            <>
              <dl className="permission-summary">
                <dt>Pessoa</dt>
                <dd>{person?.full_name}</dd>
                <dt>Órgão e abrangência</dt>
                <dd>
                  {org?.name} · {review.sectorId ? sector?.name : 'Todo o órgão'}
                </dd>
                <dt>Indicação</dt>
                <dd>{review.designation}</dd>
                <dt>Validade</dt>
                <dd>{formatDate(review.validUntil)}</dd>
                <dt>Motivo</dt>
                <dd>{review.reason}</dd>
              </dl>
              <p className="notice">
                Concede somente gestão no órgão ou setor informado. Não concede administração ou
                perfil de equipe GRGD.
              </p>
              <button className="primary" disabled={busy} onClick={confirm}>
                Confirmar concessão de NSI
              </button>
            </>
          )}
        </ProtectedModal>
      )}
    </>
  );
}
