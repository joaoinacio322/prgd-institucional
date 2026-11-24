import Memberships from './Memberships';
import AccountInvitation from '../components/AccountInvitation';
import MonitorStakeholder from '../components/MonitorStakeholder';
import { PageFilters } from '../components/WorkspaceLayout';
import { useState } from 'react';
import { Plus, Users, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../api';
import type { AccessAccount, AccountDetails, Context, Session } from '../types';
import {
  Modal,
  Form,
  ErrorNotice,
  Success,
  Empty,
  formatDate,
  inputValue,
} from '../components/Interface';
import { usePagedSearch } from '../components/usePagedSearch';
import Sessions from './Sessions';
import AccountCreate from './AccountCreate';
import AccessReviews from './AccessReviews';
import PermissionChangeModal from '../components/PermissionChangeModal';
import { AccessBadges, activeProfileLabels } from '../components/AccessProfiles';

function canAccess(account: AccessAccount) {
  return (
    account.status === 'active' &&
    account.person_active &&
    account.identity_active &&
    account.valid_memberships > 0
  );
}
function canLogin(account: AccessAccount) {
  return account.status === 'active' && account.person_active && account.identity_active;
}
function Summary({ account }: { account: AccessAccount }) {
  return (
    <dl className="permission-summary">
      <dt>Pessoa</dt>
      <dd>{account.full_name}</dd>
      <dt>Situação da conta</dt>
      <dd>{account.status === 'active' ? 'Liberada' : 'Bloqueada no PRGD'}</dd>
      <dt>Acesso aos dados</dt>
      <dd>
        {canAccess(account)
          ? 'Há vínculo válido para operar no escopo aprovado'
          : canLogin(account)
            ? 'Área de eventos públicos, sem funções de gestão'
            : 'Conta sem acesso neste momento'}
      </dd>
      <dt>Vínculos válidos</dt>
      <dd>{account.valid_memberships}</dd>
      <dt>Sessões registradas não expiradas</dt>
      <dd>{account.active_sessions}</dd>
      <dt>Cadastro da pessoa</dt>
      <dd>{account.person_active ? 'Ativo' : 'Inativo'}</dd>
      <dt>Identidade</dt>
      <dd>{account.identity_active ? 'Há identidade ativa' : 'Sem identidade ativa'}</dd>
      <dt>Última alteração da conta</dt>
      <dd>
        {formatDate(account.status_changed_at)} ·{' '}
        {account.changed_by_name || 'Provisionamento inicial'}
      </dd>
      {account.change_reason && (
        <>
          <dt>Motivo registrado</dt>
          <dd>{account.change_reason}</dd>
        </>
      )}
    </dl>
  );
}
export default function Accounts({
  ctx,
  personId,
  authMode,
  passwordLogin,
}: {
  ctx: Context;
  personId: string;
  authMode: Session['authMode'];
  passwordLogin?: boolean;
}) {
  const [invite, setInvite] = useState<true | { id: string; email: string } | null>(null);
  const [monitor, setMonitor] = useState<{ id: string; name: string } | null>(null);
  function complete(message: string) {
    setInvite(null);
    setMonitor(null);
    setSuccess(message);
    setRevision((v) => v + 1);
  }
  const [loginMethod, setLoginMethod] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [revision, setRevision] = useState(0);
  const [create, setCreate] = useState(false);
  const [sessionsAccount, setSessionsAccount] = useState<AccessAccount | null>(null);
  const [detail, setDetail] = useState<AccountDetails | null>(null);
  const [action, setAction] = useState<{
    account: AccessAccount;
    operation: 'bloquear' | 'reativar';
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [reauth, setReauth] = useState(false);
  const [tab, setTab] = useState('accounts');
  const [accessProfile, setAccessProfile] = useState('');
  const [permissionPerson, setPermissionPerson] = useState('');
  const query = new URLSearchParams({ q });
  if (loginMethod) query.set('loginMethod', loginMethod);
  if (status) query.set('status', status);
  if (accessProfile) query.set('accessProfile', accessProfile);
  const result = usePagedSearch<AccessAccount>('/api/contas?' + query.toString(), revision);
  function clearNotice() {
    setError('');
    setSuccess('');
    setReauth(false);
  }
  async function showDetails(account: AccessAccount) {
    clearNotice();
    setBusy(true);
    try {
      setDetail(await api<AccountDetails>('/api/contas/' + account.person_id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function unifyAccounts(data: FormData) {
    const pair = detail?.consolidation;
    if (!pair?.keepId || busy) return;
    setBusy(true);
    clearNotice();
    try {
      await api('/api/contas/' + pair.sourceId + '/unificar', {
        targetId: pair.targetId,
        keepId: pair.keepId,
        reason: inputValue(data, 'reason'),
        confirmed: data.has('confirmed'),
      });
      setDetail(null);
      setSuccess('Contas unificadas. As duas formas de entrada estão na conta preservada.');
      setRevision((r) => r + 1);
    } catch (e) {
      setError((e as Error).message);
      setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
    } finally {
      setBusy(false);
    }
  }
  async function changeStatus(data: FormData) {
    if (!action || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/contas/' + action.account.person_id + '/' + action.operation, {
        reason: inputValue(data, 'reason'),
      });
      setSuccess(
        action.operation === 'bloquear'
          ? 'Conta bloqueada. As sessões foram encerradas; colaboradores, inscrições e vínculos foram preservados.'
          : 'Conta reativada. A pessoa precisa entrar novamente; permissões revogadas ou vencidas continuam sem efeito.',
      );
      setAction(null);
      setReauth(false);
      setRevision((r) => r + 1);
    } catch (e) {
      setError((e as Error).message);
      setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
    } finally {
      setBusy(false);
    }
  }
  const notice = (
    <>
      <ErrorNotice message={error} />
      {reauth &&
        (authMode === 'development' ? (
          <p className="field-help">
            Feche esta janela, saia e entre novamente como administrador. Depois repita a operação.
          </p>
        ) : (
          <a className="secondary" href="/auth/login?reauth=1">
            Confirmar novamente minha identidade
          </a>
        ))}
    </>
  );
  const tabs = (
    <div className="access-tabs" role="tablist" aria-label="Gestão das contas">
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'accounts'}
        onClick={() => {
          setTab('accounts');
          setRevision((v) => v + 1);
        }}
      >
        Contas
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'reviews'}
        onClick={() => setTab('reviews')}
      >
        Revisões de acesso
      </button>
      {ctx.role === 'admin' && (
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'history'}
          onClick={() => setTab('history')}
        >
          Histórico de vínculos
        </button>
      )}
    </div>
  );
  if (tab !== 'accounts')
    return (
      <>
        <div className="section-heading">
          <h1>Contas de acesso</h1>
        </div>
        {tabs}
        {tab === 'history' && ctx.role === 'admin' ? (
          <Memberships personId={personId} authMode={authMode} />
        ) : (
          <AccessReviews ctx={ctx} authMode={authMode} />
        )}
      </>
    );
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">ADMINISTRAÇÃO DA PRGD</span>
          <h1>Contas de acesso</h1>
        </div>
        <div className="form-actions">
          <button
            className="primary"
            disabled={!passwordLogin}
            aria-describedby={passwordLogin ? undefined : 'invite-not-ready'}
            onClick={() => {
              clearNotice();
              setInvite(true);
            }}
          >
            <Plus size={17} aria-hidden="true" /> Criar usuário padrão
          </button>
          {ctx.role === 'admin' && authMode !== 'google' && (
            <button
              className="primary"
              onClick={() => {
                clearNotice();
                setCreate(true);
              }}
            >
              <Plus size={17} aria-hidden="true" />{' '}
              {passwordLogin
                ? authMode === 'oidc'
                  ? 'Vincular conta LDAP'
                  : 'Nova conta de teste'
                : 'Nova conta'}
            </button>
          )}
        </div>
      </div>
      {!passwordLogin && (
        <p className="field-help" id="invite-not-ready">
          A criação de contas PRGD será liberada após configurar o envio de convites.
        </p>
      )}
      {tabs}
      <div className="notice">
        <ShieldCheck size={18} />
        <span>
          Uma conta liberada acessa eventos públicos. Somente vínculos aprovados liberam funções
          internas ou gestão de órgãos. Bloquear a conta preserva o histórico e encerra suas
          sessões.
        </span>
      </div>
      <Success message={success} />
      {authMode === 'google' && (
        <p className="notice">
          As contas são cadastradas no primeiro acesso com Google e já acessam eventos públicos.
          Conceda vínculos apenas para funções internas ou gestão de órgãos.
        </p>
      )}
      {!action && notice}
      <PageFilters>
        <section className="panel membership-filters" aria-label="Filtros das contas">
          <div className="membership-filter-row">
            <label>
              Buscar conta por nome ou e-mail
              <input
                type="search"
                maxLength={100}
                value={q}
                placeholder="Digite parte do nome ou e-mail"
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
            <label>
              Situação da conta
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Todas as contas</option>
                <option value="active">Sem bloqueio no PRGD</option>
                <option value="blocked">Bloqueadas no PRGD</option>
              </select>
            </label>
            <label>
              Tipo de login
              <select
                aria-label="Tipo de login"
                value={loginMethod}
                onChange={(e) => setLoginMethod(e.target.value)}
              >
                <option value="">Todos</option>
                <option value="institutional">
                  Institucional{authMode === 'google' ? ' (Google na homologação)' : ''}
                </option>
                <option value="password">Conta PRGD</option>
              </select>
            </label>
            <label>
              Tipo de acesso
              <select
                aria-label="Tipo de acesso"
                value={accessProfile}
                onChange={(e) => setAccessProfile(e.target.value)}
              >
                <option value="">Todos os perfis válidos</option>
                {Object.entries(activeProfileLabels).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="membership-actions">
            <button
              className="text-button"
              onClick={() => {
                setQ('');
                setStatus('');
                setLoginMethod('');
                setAccessProfile('');
              }}
            >
              Limpar filtros
            </button>
          </div>
        </section>
      </PageFilters>
      <ErrorNotice message={result.error} />
      {result.error && (
        <button className="secondary" onClick={() => setRevision((r) => r + 1)}>
          Tentar carregar novamente
        </button>
      )}
      <div className="panel table-scroll" aria-busy={result.loading}>
        <table>
          <thead>
            <tr>
              <th>Pessoa</th>
              <th>Conta</th>
              <th>Acesso aos dados</th>
              <th>Vínculos válidos</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {result.items.map((account) => (
              <tr key={account.person_id}>
                <td>
                  {account.full_name}
                  {account.login_methods?.includes('institutional') && (
                    <small>Institucional · LDAP</small>
                  )}
                  {account.password_email && <small>Conta PRGD · {account.password_email}</small>}
                  {account.login_methods?.includes('google') && (
                    <small>
                      Institucional (homologação) · Google
                      {account.google_email && ' · ' + account.google_email}
                    </small>
                  )}
                  {account.invitation_pending && <small>Aguardando primeiro acesso</small>}
                  {account.person_id === personId && (
                    <small>Sua conta · revisão por outro administrador</small>
                  )}
                </td>
                <td>
                  <span className={'badge ' + (account.status === 'active' ? 'green' : 'gray')}>
                    {account.status === 'active'
                      ? account.invitation_pending
                        ? 'Convite pendente'
                        : 'Liberada'
                      : 'Bloqueada'}
                  </span>
                  {!account.person_active && <small>Cadastro da pessoa inativo</small>}
                  {!account.identity_active && <small>Identidade inativa</small>}
                </td>
                <td>
                  <AccessBadges status={account.access_status} profiles={account.access_profiles} />
                  <small>
                    {canAccess(account)
                      ? 'Conforme vínculos aprovados'
                      : account.status === 'blocked'
                        ? 'Suspenso pelo bloqueio'
                        : canLogin(account)
                          ? 'Área de eventos públicos'
                          : 'Cadastro ou identidade inativo'}
                  </small>
                </td>
                <td>{account.valid_memberships}</td>
                <td>
                  <div className="membership-actions">
                    <button
                      className="text-button"
                      onClick={() => {
                        clearNotice();
                        setMonitor({ id: account.person_id, name: account.full_name });
                      }}
                    >
                      Monitorar como stakeholder
                    </button>
                    {passwordLogin &&
                      account.invitation_pending &&
                      account.password_email &&
                      account.status === 'active' && (
                        <button
                          className="text-button"
                          onClick={() => {
                            clearNotice();
                            setInvite({ id: account.person_id, email: account.password_email! });
                          }}
                        >
                          Reenviar convite
                        </button>
                      )}
                    {account.person_id !== personId && (
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() => setPermissionPerson(account.person_id)}
                      >
                        {ctx.role === 'admin' ? 'Alterar perfil' : 'Solicitar alteração de perfil'}
                      </button>
                    )}
                    <button
                      className="text-button"
                      disabled={busy}
                      onClick={() => showDetails(account)}
                    >
                      Detalhes
                    </button>
                    {ctx.role === 'admin' && (
                      <>
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => setSessionsAccount(account)}
                        >
                          Sessões
                        </button>
                        {account.person_id !== personId && (
                          <button
                            className={
                              'text-button ' + (account.status === 'active' ? 'danger' : '')
                            }
                            disabled={busy}
                            onClick={() => {
                              clearNotice();
                              setAction({
                                account,
                                operation: account.status === 'active' ? 'bloquear' : 'reativar',
                              });
                            }}
                          >
                            {account.status === 'active' ? 'Bloquear' : 'Reativar'}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {result.loading && (
          <p className="empty" role="status">
            Carregando contas…
          </p>
        )}
        {!result.loading && !result.error && !result.items.length && (
          <Empty>
            <Users size={22} />
            Nenhuma conta encontrada para estes filtros.
          </Empty>
        )}
        {result.nextOffset !== null && (
          <button className="secondary more" disabled={result.loading} onClick={result.loadMore}>
            Carregar mais contas
          </button>
        )}
      </div>
      {invite && (
        <AccountInvitation
          authMode={authMode}
          resend={invite === true ? undefined : invite}
          onClose={() => setInvite(null)}
          onSaved={() => complete('Convite enviado por e-mail.')}
        />
      )}
      {monitor && (
        <MonitorStakeholder
          authMode={authMode}
          person={monitor}
          onClose={() => setMonitor(null)}
          onSaved={() => complete('Pessoa incluída em Stakeholders.')}
        />
      )}
      {permissionPerson && (
        <PermissionChangeModal
          personId={permissionPerson}
          ctx={ctx}
          authMode={authMode}
          onClose={() => setPermissionPerson('')}
          onSaved={(s) => {
            setPermissionPerson('');
            setSuccess(s);
            setRevision((v) => v + 1);
          }}
        />
      )}
      {create && (
        <AccountCreate
          authMode={authMode}
          onClose={() => setCreate(false)}
          onCreated={() => {
            setCreate(false);
            setRevision((r) => r + 1);
            setSuccess(
              'Conta cadastrada com acesso aos eventos públicos. Funções internas ou gestão dependem de vínculo aprovado.',
            );
          }}
        />
      )}
      {sessionsAccount && (
        <Modal
          title="Sessões da conta"
          onClose={() => {
            setSessionsAccount(null);
            setRevision((v) => v + 1);
          }}
        >
          <Sessions
            authMode={authMode}
            account={{
              id: sessionsAccount.person_id,
              name: sessionsAccount.full_name,
              self: sessionsAccount.person_id === personId,
            }}
          />
        </Modal>
      )}
      {detail && (
        <Modal title="Detalhes da conta de acesso" onClose={() => !busy && setDetail(null)}>
          {notice}
          <Summary account={detail} />
          <h3>Formas de acesso</h3>
          <dl className="permission-summary">
            {detail.login_methods?.includes('google') && (
              <>
                <dt>Institucional · Google em homologação</dt>
                <dd>{detail.google_email || 'Identidade ativa'}</dd>
              </>
            )}
            {detail.login_methods?.includes('institutional') && (
              <>
                <dt>Institucional · LDAP</dt>
                <dd>{detail.institutional_email || 'Identidade ativa'}</dd>
              </>
            )}
            {detail.login_methods?.includes('password') && (
              <>
                <dt>Padrão · E-mail e senha</dt>
                <dd>
                  {detail.password_email}
                  {detail.invitation_pending && ' · Aguardando primeiro acesso'}
                </dd>
              </>
            )}
            {detail.login_methods?.includes('development') && (
              <>
                <dt>Login de desenvolvimento</dt>
                <dd>Identidade ativa</dd>
              </>
            )}
            {!detail.login_methods?.length && <dd>Sem forma de acesso ativa.</dd>}
            {detail.google_last_login_at && (
              <>
                <dt>Última entrada com Google</dt>
                <dd>{formatDate(detail.google_last_login_at)}</dd>
              </>
            )}
          </dl>
          {detail.duplicate_login_email && (
            <p className="notice">
              Este e-mail aparece em duas contas. A GRGD precisa conferir vínculos e histórico antes
              de regularizar os cadastros.
            </p>
          )}
          {detail.consolidation && (
            <details className="account-technical">
              <summary>Unificar contas com o mesmo e-mail</summary>
              <p>
                <strong>{detail.consolidation.email}</strong>
              </p>
              <dl className="permission-summary">
                <dt>{detail.consolidation.sourceName} · e-mail e senha</dt>
                <dd>{detail.consolidation.sourceData.join(', ') || 'Sem dados adicionais'}</dd>
                <dt>{detail.consolidation.targetName} · login institucional</dt>
                <dd>{detail.consolidation.targetData.join(', ') || 'Sem dados adicionais'}</dd>
              </dl>
              {detail.consolidation.blocked && (
                <p className="notice">{detail.consolidation.blocked}</p>
              )}
              {detail.consolidation.keepId && (
                <>
                  <p className="field-help">
                    As duas formas de entrada ficarão no cadastro{' '}
                    {detail.consolidation.keepId === detail.consolidation.sourceId
                      ? 'por senha'
                      : 'institucional'}
                    . Confirme com a pessoa que os dois acessos são dela. As sessões serão
                    encerradas.
                  </p>
                  <Form busy={busy} onSubmit={unifyAccounts} submitLabel="Confirmar unificação">
                    <label>
                      <input type="checkbox" name="confirmed" required /> Confirmei que as contas
                      são da mesma pessoa
                    </label>
                    <label>
                      Motivo da unificação
                      <textarea name="reason" required minLength={5} maxLength={300} rows={2} />
                    </label>
                  </Form>
                </>
              )}
            </details>
          )}
          {detail.identities && (
            <details className="account-technical">
              <summary>Identificação técnica do login</summary>
              <p className="field-help">
                Esta identificação permite conferir a associação com o serviço de identidade. Não é
                senha nem código do Authenticator.
              </p>
              {detail.identities.map((identity) => (
                <dl className="permission-summary" key={identity.id}>
                  <dt>Serviço de identidade</dt>
                  <dd>{identity.issuer}</dd>
                  <dt>Identificador estável</dt>
                  <dd>{identity.subject}</dd>
                  <dt>Identidade</dt>
                  <dd>{identity.active ? 'Ativa' : 'Inativa'}</dd>
                </dl>
              ))}
            </details>
          )}
        </Modal>
      )}
      {action && (
        <Modal
          title={
            action.operation === 'bloquear' ? 'Bloquear conta no PRGD' : 'Reativar conta no PRGD'
          }
          onClose={() => {
            if (!busy) setAction(null);
          }}
        >
          <Summary account={action.account} />
          {notice}
          <p className="field-help">
            {action.operation === 'bloquear'
              ? 'A pessoa não poderá entrar ou executar novas operações no PRGD. O cadastro do colaborador, inscrições e vínculos serão preservados. A conta no provedor não será alterada.'
              : 'Será necessário entrar novamente. A reativação não recupera sessões antigas nem permissões revogadas ou vencidas.'}
          </p>
          <Form
            busy={busy}
            onSubmit={changeStatus}
            submitLabel={
              action.operation === 'bloquear' ? 'Confirmar bloqueio' : 'Confirmar reativação'
            }
          >
            <label>
              Motivo da alteração
              <textarea
                name="reason"
                required
                minLength={3}
                maxLength={300}
                rows={3}
                placeholder="Registre o motivo, sem senhas ou códigos de acesso"
              />
            </label>
          </Form>
        </Modal>
      )}
    </>
  );
}
