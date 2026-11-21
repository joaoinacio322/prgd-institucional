import { useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { api, ApiError, downloadFile } from '../api';
import { Empty, ErrorNotice, Form, Modal, Success } from '../components/Interface';
import Reauthentication from '../components/Reauthentication';
import SearchSelect from '../components/SearchSelect';
import { usePagedSearch } from '../components/usePagedSearch';
import { PageFilters } from '../components/WorkspaceLayout';
import type { Context, Organization, Session } from '../types';

type Stakeholder = {
  id: string;
  full_name: string;
  organization_name: string;
  tic_manager: boolean;
  login_status: 'blocked' | 'institutional' | 'other' | 'unlinked';
};
type Person = { id: string; full_name: string; organization_names: string | null };
const loginLabels: Record<Stakeholder['login_status'], string> = {
  blocked: 'Bloqueado',
  institutional: 'LDAP vinculado',
  other: 'Outro login ativo',
  unlinked: 'Sem login',
};

export default function Stakeholders({
  ctx,
  authMode,
  onPeople,
}: {
  ctx: Context;
  authMode: Session['authMode'];
  onPeople: () => void;
}) {
  const [q, setQ] = useState('');
  const [revision, setRevision] = useState(0);
  const [create, setCreate] = useState(false);
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [person, setPerson] = useState<Person | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [action, setAction] = useState<{ item: Stakeholder; kind: 'gestao' | 'identidade' } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [reauth, setReauth] = useState(false);
  const result = usePagedSearch<Stakeholder>(
    '/api/stakeholders?q=' + encodeURIComponent(q),
    revision,
  );

  function clearNotice() {
    setError('');
    setSuccess('');
    setReauth(false);
  }
  async function save(path: string, body: unknown, message: string) {
    clearNotice();
    setBusy(true);
    try {
      await api(path, body);
      setCreate(false);
      setAction(null);
      setRevision((n) => n + 1);
      setSuccess(message);
    } catch (e) {
      setError((e as Error).message);
      setReauth(e instanceof ApiError && e.status === 428);
    } finally {
      setBusy(false);
    }
  }
  async function exportNames() {
    clearNotice();
    setBusy(true);
    try {
      await downloadFile('/api/stakeholders/exportar-doe', {}, 'prgd-stakeholders-doe.json');
      setSuccess('Lista baixada. Atualize o campo pessoas na configuração do monitor.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const grant = action?.kind === 'gestao';
  return (
    <>
      <div className="section-heading">
        <div>
          <h1>Stakeholders</h1>
          <p>Lista de pessoas para acompanhamento no Diário Oficial.</p>
        </div>
        <div className="stakeholder-toolbar">
          <button className="secondary" disabled={busy} onClick={() => void exportNames()}>
            <Download size={16} aria-hidden="true" /> Exportar nomes para o DOE
          </button>
          <button
            className="primary"
            onClick={() => {
              clearNotice();
              setOrganization(null);
              setMode('existing');
              setPerson(null);
              setCreate(true);
            }}
          >
            <Plus size={17} aria-hidden="true" /> Cadastrar stakeholder
          </button>
        </div>
      </div>
      <PageFilters>
        <section className="panel">
          <label>
            Buscar stakeholder
            <input
              type="search"
              maxLength={100}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Nome ou órgão"
            />
          </label>
          <button className="text-button" onClick={onPeople}>
            Pessoas cadastradas para eventos
          </button>
        </section>
      </PageFilters>
      <ErrorNotice message={result.error || (!action && !create ? error : '')} />
      <Success message={success} />
      <div className="panel table-scroll" aria-busy={result.loading}>
        {!!result.items.length && (
          <table className="stakeholder-table" role="table" aria-label="Stakeholders">
            <thead>
              <tr>
                <th scope="col">Nome</th>
                <th scope="col">Órgão</th>
                <th scope="col">Perfil</th>
                <th scope="col">Login</th>
                <th scope="col">Ações</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {result.items.map((item) => (
                <tr key={item.id} role="row">
                  <td role="cell" className="stakeholder-name">
                    {item.full_name}
                  </td>
                  <td role="cell" className="stakeholder-organization">
                    {item.organization_name}
                  </td>
                  <td role="cell">
                    {item.tic_manager ? 'Gestor de TIC' : 'Sem gestão neste órgão'}
                  </td>
                  <td role="cell">
                    <span
                      className={
                        'badge ' + (item.login_status === 'institutional' ? 'green' : 'gray')
                      }
                    >
                      {loginLabels[item.login_status]}
                    </span>
                  </td>
                  <td role="cell" className="stakeholder-row-actions">
                    <div className="actions">
                      {!item.tic_manager && item.login_status !== 'blocked' && (
                        <button
                          className="text-button"
                          onClick={() => {
                            clearNotice();
                            setAction({ item, kind: 'gestao' });
                          }}
                        >
                          Conceder Gestor de TIC
                        </button>
                      )}
                      {ctx.role === 'admin' &&
                        authMode === 'oidc' &&
                        ['unlinked', 'other'].includes(item.login_status) && (
                          <button
                            className="text-button"
                            onClick={() => {
                              clearNotice();
                              setAction({ item, kind: 'identidade' });
                            }}
                          >
                            Vincular LDAP
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!result.items.length && !result.error && (
          <Empty>
            {result.loading ? 'Buscando stakeholders…' : 'Nenhum stakeholder encontrado.'}
          </Empty>
        )}
      </div>
      {result.nextOffset !== null && (
        <button className="secondary" disabled={result.loading} onClick={result.loadMore}>
          Carregar mais
        </button>
      )}
      {create && (
        <Modal
          title="Cadastrar stakeholder"
          dismissOnEscape
          onClose={() => !busy && setCreate(false)}
        >
          <ErrorNotice message={error} />
          <Reauthentication authMode={authMode} needed={reauth} />
          <Form
            busy={busy}
            disabled={!organization || (mode === 'existing' && !person)}
            submitLabel="Cadastrar"
            onSubmit={async (data) => {
              if (!organization || (mode === 'existing' && !person)) return;
              await save(
                '/api/stakeholders',
                {
                  organizationId: organization.id,
                  ...(mode === 'existing'
                    ? { personMode: 'existing', personId: person!.id }
                    : { personMode: 'new', name: String(data.get('name')) }),
                },
                'Stakeholder cadastrado.',
              );
            }}
          >
            <label>
              Cadastro da pessoa
              <select
                aria-label="Cadastro da pessoa"
                value={mode}
                onChange={(e) => setMode(e.target.value as typeof mode)}
              >
                <option value="existing">Usar cadastro existente</option>
                <option value="new">Cadastrar pessoa nova</option>
              </select>
            </label>
            {mode === 'existing' ? (
              <SearchSelect
                label="Pessoa cadastrada"
                endpoint="/api/stakeholders/pessoas"
                required
                value={person}
                onChange={setPerson}
                getLabel={(p) =>
                  [p.full_name, p.organization_names, p.id.slice(-8)].filter(Boolean).join(' · ')
                }
              />
            ) : (
              <label>
                Nome completo
                <input name="name" autoComplete="off" required minLength={3} maxLength={150} />
              </label>
            )}
            <SearchSelect
              label="Órgão"
              endpoint="/api/orgaos"
              required
              value={organization}
              onChange={setOrganization}
              getLabel={(o) => o.code + ' · ' + o.name}
            />
          </Form>
        </Modal>
      )}
      {action && (
        <Modal
          title={grant ? 'Conceder Gestor de TIC' : 'Vincular LDAP'}
          dismissOnEscape
          onClose={() => !busy && setAction(null)}
        >
          <p>
            <strong>{action.item.full_name}</strong> · {action.item.organization_name}
          </p>
          <ErrorNotice message={error} />
          <Reauthentication authMode={authMode} needed={reauth} />
          <Form
            busy={busy}
            submitLabel={grant ? 'Confirmar concessão' : 'Vincular login'}
            onSubmit={(data) =>
              save(
                '/api/stakeholders/' + action.item.id + '/' + action.kind,
                grant ? {} : { subject: String(data.get('subject')).trim() },
                grant ? 'Gestor de TIC autorizado para o órgão.' : 'Login institucional vinculado.',
              )
            }
          >
            {grant ? (
              <p>
                Permite gerenciar inscrições dos colaboradores deste órgão. O acesso depende de um
                login ativo.
              </p>
            ) : (
              <label>
                Identificador estável no provedor institucional
                <input name="subject" required maxLength={255} autoComplete="off" />
                <small className="field-help">
                  Confirme o identificador com a administração do diretório institucional.
                </small>
              </label>
            )}
          </Form>
        </Modal>
      )}
    </>
  );
}
