import AccountInvitation from '../components/AccountInvitation';
import PermissionChangeModal from '../components/PermissionChangeModal';
import { useState } from 'react';
import { ArrowLeft, UserRound, UserRoundPlus } from 'lucide-react';
import { api, ApiError } from '../api';
import { Empty, ErrorNotice, Form, Modal, Success } from '../components/Interface';
import Reauthentication from '../components/Reauthentication';
import StakeholderLookup from '../components/StakeholderLookup';
import { usePagedSearch } from '../components/usePagedSearch';
import OrganizationsSubNav from '../components/OrganizationsSubNav';
import PaginationBar, { usePagination } from '../components/PaginationBar';
import type { Context, Organization, Session } from '../types';

type Stakeholder = {
  id: string;
  person_id: string;
  full_name: string;
  organization_name: string;
  tic_manager: boolean;
  login_status: 'blocked' | 'institutional' | 'other' | 'unlinked';
};
type Person = {
  id: string;
  full_name: string;
  organization_names: string | null;
  login_email: string | null;
};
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
  onNavigate,
  passwordLogin,
}: {
  ctx: Context;
  authMode: Session['authMode'];
  onPeople: () => void;
  onNavigate?: (view: string) => void;
  passwordLogin?: boolean;
}) {
  const [invite, setInvite] = useState<Stakeholder | null>(null);
  const [profilePerson, setProfilePerson] = useState<string | null>(null);
  function complete(message: string) {
    setInvite(null);
    setProfilePerson(null);
    setRevision((v) => v + 1);
    setSuccess(message);
  }
  const [q, setQ] = useState('');
  const [revision, setRevision] = useState(0);
  const [mode, setMode] = useState<'choose' | 'existing' | 'new' | null>(null);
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
    100,
  );
  const shPag = usePagination(result.items, [q, revision], 10);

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
      setMode(null);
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
  const grant = action?.kind === 'gestao';
  return (
    <section className="v4-org-hub" aria-label="Stakeholders">
      <OrganizationsSubNav
        active="stakeholders"
        role={ctx.role}
        onNavigate={onNavigate}
        subtitle="Lista de pessoas para acompanhamento no Diário Oficial e concessão de Gestor de TIC."
        action={
          <>
            <button type="button" className="v4-btn-secondary" onClick={onPeople}>
              <span className="material-symbols-outlined" aria-hidden="true">
                groups
              </span>
              <span>Pessoas cadastradas para eventos</span>
            </button>
            <button
              type="button"
              className="v4-btn-primary"
              onClick={() => {
                clearNotice();
                setOrganization(null);
                setPerson(null);
                setMode('choose');
              }}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                add
              </span>
              <span>Cadastrar stakeholder</span>
            </button>
          </>
        }
        toolbarRight={
          <div className="v4-agenda-search">
            <span className="material-symbols-outlined v4-search-icon" aria-hidden="true">
              search
            </span>
            <input
              type="search"
              className="v4-search-input"
              aria-label="Buscar stakeholder"
              maxLength={100}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Nome ou órgão"
            />
          </div>
        }
      />
      <ErrorNotice message={result.error || (!action && !mode ? error : '')} />
      <Success message={success} />
      <div className="v4-table-card table-scroll" aria-busy={result.loading}>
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
              {shPag.pageItems.map((item) => (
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
                      {passwordLogin && item.login_status === 'unlinked' && (
                        <button
                          className="text-button"
                          onClick={() => {
                            clearNotice();
                            setInvite(item);
                          }}
                        >
                          Convidar para o PRGD
                        </button>
                      )}
                      {item.person_id !== ctx.personId &&
                        ['institutional', 'other'].includes(item.login_status) && (
                          <button
                            className="text-button"
                            onClick={() => {
                              clearNotice();
                              setProfilePerson(item.person_id);
                            }}
                          >
                            {ctx.role === 'admin'
                              ? 'Alterar perfil de acesso'
                              : 'Solicitar alteração de perfil'}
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
      <PaginationBar
        id="stakeholders-pagination"
        variant="card"
        page={shPag.page}
        total={shPag.total}
        onPageChange={shPag.setPage}
        emptyText="Nenhum stakeholder encontrado"
        hasMore={result.nextOffset !== null}
        loadingMore={result.loading}
        onLoadMore={result.loadMore}
      />
      {invite && (
        <AccountInvitation
          authMode={authMode}
          stakeholder={{ id: invite.id, name: invite.full_name }}
          onClose={() => setInvite(null)}
          onSaved={() => complete('Convite enviado por e-mail.')}
        />
      )}
      {profilePerson && (
        <PermissionChangeModal
          ctx={ctx}
          personId={profilePerson}
          onClose={() => setProfilePerson(null)}
          onSaved={complete}
        />
      )}
      {mode && (
        <Modal title="Cadastrar stakeholder" dismissOnEscape onClose={() => !busy && setMode(null)}>
          {mode === 'choose' ? (
            <div className="stakeholder-choice">
              <h3>A pessoa já está cadastrada no PRGD?</h3>
              <button type="button" className="secondary" onClick={() => setMode('existing')}>
                <UserRound size={20} aria-hidden="true" /> Pessoa existente
              </button>
              <button type="button" className="secondary" onClick={() => setMode('new')}>
                <UserRoundPlus size={20} aria-hidden="true" /> Nova pessoa
              </button>
            </div>
          ) : (
            <div className="stakeholder-form">
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => {
                  clearNotice();
                  setPerson(null);
                  setOrganization(null);
                  setMode('choose');
                }}
              >
                <ArrowLeft size={16} aria-hidden="true" /> Voltar à escolha
              </button>
              <h3>{mode === 'existing' ? 'Vincular pessoa existente' : 'Cadastrar nova pessoa'}</h3>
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
                {mode === 'existing' ? (
                  <StakeholderLookup
                    label="Pessoa"
                    searchLabel="Buscar pessoa por nome ou e-mail"
                    placeholder="Digite o nome ou e-mail"
                    endpoint="/api/stakeholders/pessoas"
                    value={person}
                    onChange={setPerson}
                    describe={(p) => [
                      p.full_name,
                      [p.login_email, p.organization_names].filter(Boolean).join(' · '),
                    ]}
                    autoFocus
                    disabled={busy}
                  />
                ) : (
                  <label>
                    Nome completo
                    <input
                      name="name"
                      placeholder="Digite o nome completo"
                      autoComplete="off"
                      autoFocus
                      required
                      minLength={3}
                      maxLength={150}
                      disabled={busy}
                    />
                  </label>
                )}
                <StakeholderLookup
                  label="Órgão"
                  searchLabel="Buscar órgão"
                  placeholder="Digite o nome ou a sigla do órgão"
                  endpoint="/api/orgaos"
                  value={organization}
                  onChange={setOrganization}
                  describe={(o) => [o.name, o.code]}
                  disabled={busy}
                />
              </Form>
            </div>
          )}
        </Modal>
      )}
      {action && (
        <Modal
          title={grant ? 'Conceder Gestor de TIC' : 'Vincular LDAP'}
          dismissOnEscape
          role={grant ? 'alertdialog' : undefined}
          onClose={() => !busy && setAction(null)}
        >
          <p>
            <strong>{action.item.full_name}</strong> · {action.item.organization_name}
          </p>
          <ErrorNotice message={error} />
          {!grant && <Reauthentication authMode={authMode} needed={reauth} />}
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
    </section>
  );
}
