import { PageFilters } from '../components/WorkspaceLayout';
import { useState } from 'react';
import { Plus, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../api';
import type { Grant, EffectiveStatus, Organization, Sector, Membership, Session } from '../types';
import {
  Modal,
  ProtectedModal,
  Form,
  inputValue,
  ErrorNotice,
  Success,
  Empty,
  formatDate,
  roleLabel,
} from '../components/Interface';
import MembershipRenewal from './MembershipRenewal';
import SearchSelect from '../components/SearchSelect';
import { usePagedSearch } from '../components/usePagedSearch';

const statusLabel: Record<EffectiveStatus, string> = {
  account_blocked: 'Conta bloqueada',
  active: 'Ativo',
  pending: 'Pendente',
  scheduled: 'Ainda não iniciou',
  expired: 'Expirado',
  revoked: 'Revogado',
  person_inactive: 'Pessoa inativa',
  identity_inactive: 'Identidade inativa',
  organization_inactive: 'Órgão inativo',
  sector_inactive: 'Setor inativo',
};
type Person = { id: string; full_name: string; google_email?: string | null };
type Role = Membership['role'];
type Draft = {
  person: Person;
  organization: Organization;
  sector: Sector | null;
  role: Role;
  validUntil: string | null;
};
const personLabel = (p: Person) => p.full_name + (p.google_email ? ' · ' + p.google_email : '');
const organizationLabel = (o: Organization) => `${o.code} · ${o.name}`;
const sectorLabel = (s: Sector) => s.name;
function scope(role: Role, organization: string, sector?: string | null) {
  return role === 'manager'
    ? `${organization} · ${sector || 'Todos os setores do órgão'}`
    : 'Todos os órgãos';
}
function GrantDetails({ grant }: { grant: Grant }) {
  return (
    <dl className="permission-summary">
      <dt>Pessoa</dt>
      <dd>{grant.full_name}</dd>
      <dt>Perfil</dt>
      <dd>
        {grant.role === 'manager' && grant.sector_id ? 'Gestor do setor' : roleLabel[grant.role]}
      </dd>
      <dt>Abrangência</dt>
      <dd>{scope(grant.role, grant.organization_name, grant.sector_name)}</dd>
      {grant.role !== 'manager' && (
        <>
          <dt>Órgão de referência</dt>
          <dd>{grant.organization_name} (não limita o acesso global)</dd>
        </>
      )}
      <dt>Situação do vínculo</dt>
      <dd>{statusLabel[grant.effective_status]}</dd>
      <dt>Cadastro da pessoa</dt>
      <dd>{grant.person_active ? 'Ativo' : 'Inativo'}</dd>
      <dt>Identidade de login</dt>
      <dd>{grant.identity_active ? 'Há identidade ativa' : 'Sem identidade ativa'}</dd>
      <dt>Início da validade</dt>
      <dd>{formatDate(grant.valid_from)}</dd>
      <dt>Fim da validade</dt>
      <dd>{grant.valid_until ? formatDate(grant.valid_until) : 'Sem vencimento'}</dd>
      <dt>Aprovado por</dt>
      <dd>{grant.approver_name || 'Ainda não aprovado'}</dd>
      <dt>Registrado em</dt>
      <dd>{formatDate(grant.created_at)}</dd>
    </dl>
  );
}

export default function Memberships({
  personId,
  authMode,
}: {
  personId: string;
  authMode: Session['authMode'];
}) {
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [filterOrg, setFilterOrg] = useState<Organization | null>(null);
  const [filterSector, setFilterSector] = useState<Sector | null>(null);
  const [revision, setRevision] = useState(0);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const [reauth, setReauth] = useState(false);
  const [modal, setModal] = useState(false);
  const [detail, setDetail] = useState<Grant | null>(null);
  const [renew, setRenew] = useState<Grant | null>(null);
  const [revoke, setRevoke] = useState<Grant | null>(null);
  const [person, setPerson] = useState<Person | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [sector, setSector] = useState<Sector | null>(null);
  const [role, setRole] = useState<Role>('manager');
  const [validUntil, setValidUntil] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const query = new URLSearchParams({ q });
  if (roleFilter) query.set('role', roleFilter);
  if (statusFilter) query.set('effectiveStatus', statusFilter);
  if (filterOrg) query.set('organizationId', filterOrg.id);
  if (filterSector) query.set('sectorId', filterSector.id);
  const result = usePagedSearch<Grant>('/api/vinculos?' + query.toString(), revision);
  function clearNotice() {
    setError('');
    setSuccess('');
    setReauth(false);
  }
  function fail(e: unknown) {
    setError((e as Error).message);
    setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
  }
  function open() {
    clearNotice();
    setPerson(null);
    setOrganization(null);
    setSector(null);
    setRole('manager');
    setValidUntil('');
    setDraft(null);
    setModal(true);
  }
  async function review(data: FormData) {
    if (!person || !organization) return;
    setError('');
    setDraft({
      person,
      organization,
      sector: role === 'manager' ? sector : null,
      role,
      validUntil:
        role !== 'admin' && inputValue(data, 'validUntil')
          ? new Date(inputValue(data, 'validUntil')).toISOString()
          : null,
    });
  }
  async function approve() {
    if (!draft || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/vinculos', {
        personId: draft.person.id,
        organizationId: draft.organization.id,
        sectorId: draft.sector?.id ?? null,
        role: draft.role,
        validUntil: draft.validUntil,
      });
      setModal(false);
      setDraft(null);
      setReauth(false);
      setRevision((r) => r + 1);
      setSuccess('Vínculo aprovado. As próximas operações já considerarão essa permissão.');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  async function confirmRevocation() {
    if (!revoke || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/vinculos/' + revoke.id + '/revogar', {});
      setRevoke(null);
      setReauth(false);
      setRevision((r) => r + 1);
      setSuccess('Vínculo revogado. O histórico e os demais vínculos da pessoa foram preservados.');
    } catch (e) {
      fail(e);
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
            No teste local, feche esta janela, use Sair e entre novamente com a conta de
            administrador. Depois repita a operação.
          </p>
        ) : (
          <a className="secondary" href="/auth/login?reauth=1">
            Confirmar novamente minha identidade
          </a>
        ))}
    </>
  );
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">ADMINISTRAÇÃO DA PRGD</span>
          <h1>Vínculos e permissões</h1>
          <p>Confira quem pode acessar, qual é a abrangência e até quando a permissão vale.</p>
        </div>
        <button className="primary" onClick={open}>
          <Plus size={17} />
          Aprovar vínculo
        </button>
      </div>
      <div className="notice">
        <ShieldCheck size={18} />
        <span>
          Uma conta permite entrar. O vínculo aprovado libera as ações. Administrador PRGD e Equipe
          GRGD têm abrangência global.
        </span>
      </div>
      <Success message={success} />
      {!(modal || revoke) && notice}
      <PageFilters>
        <section className="panel membership-filters" aria-label="Filtros dos vínculos">
          <div className="membership-filter-row">
            <label>
              Buscar pessoa, órgão ou setor
              <input
                type="search"
                maxLength={100}
                placeholder="Digite parte do nome"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
            <label>
              Perfil
              <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
                <option value="">Todos os perfis</option>
                <option value="admin">Administrador PRGD</option>
                <option value="grgd">Equipe GRGD</option>
                <option value="manager">Gestor de órgão ou setor</option>
              </select>
            </label>
            <label>
              Situação do vínculo
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">Todas as situações</option>
                {Object.entries(statusLabel).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <details>
            <summary>Filtrar por órgão e setor{filterOrg ? ` · ${filterOrg.code}` : ''}</summary>
            <p className="field-help">
              Para perfis globais, o filtro considera o órgão de referência do vínculo.
            </p>
            <div className="two-columns">
              <SearchSelect
                label="Órgão"
                endpoint="/api/orgaos"
                value={filterOrg}
                getLabel={organizationLabel}
                emptyLabel="Todos os órgãos"
                onChange={(o) => {
                  setFilterOrg(o);
                  setFilterSector(null);
                }}
              />
              {filterOrg && (
                <SearchSelect
                  key={filterOrg.id}
                  label="Setor"
                  endpoint={'/api/setores?organizationId=' + filterOrg.id}
                  value={filterSector}
                  getLabel={sectorLabel}
                  emptyLabel="Todos os setores"
                  onChange={setFilterSector}
                />
              )}
            </div>
          </details>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setQ('');
              setRoleFilter('');
              setStatusFilter('');
              setFilterOrg(null);
              setFilterSector(null);
            }}
          >
            Limpar filtros
          </button>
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
              <th>Perfil e abrangência</th>
              <th>Validade</th>
              <th>Situação efetiva</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {result.items.map((r) => (
              <tr key={r.id}>
                <td>
                  {r.full_name}
                  {r.person_id === personId && <small>Sua conta</small>}
                </td>
                <td>
                  {r.role === 'manager' && r.sector_id ? 'Gestor do setor' : roleLabel[r.role]}
                  <small>{scope(r.role, r.organization_name, r.sector_name)}</small>
                  {r.role !== 'manager' && <small>Referência: {r.organization_name}</small>}
                </td>
                <td>{r.valid_until ? formatDate(r.valid_until) : 'Sem vencimento'}</td>
                <td>
                  <span className={'badge ' + (r.effective_status === 'active' ? 'green' : 'gray')}>
                    {statusLabel[r.effective_status]}
                  </span>
                </td>
                <td>
                  <div className="membership-actions">
                    <button className="text-button" onClick={() => setDetail(r)}>
                      Detalhes
                    </button>
                    {r.status === 'active' &&
                      ['active', 'expired'].includes(r.effective_status) &&
                      r.role !== 'admin' &&
                      r.valid_until &&
                      new Date(r.valid_from) <= new Date() &&
                      r.person_id !== personId && (
                        <button
                          className="text-button"
                          onClick={() => {
                            clearNotice();
                            setRenew(r);
                          }}
                        >
                          Renovar
                        </button>
                      )}
                    {r.status !== 'revoked' && r.person_id !== personId && (
                      <button
                        className="text-button danger"
                        onClick={() => {
                          clearNotice();
                          setRevoke(r);
                        }}
                      >
                        Revogar
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {result.loading && (
          <p className="empty" role="status">
            Carregando vínculos…
          </p>
        )}
        {!result.loading && !result.error && !result.items.length && (
          <Empty>Nenhum vínculo encontrado para estes filtros.</Empty>
        )}
        {result.nextOffset !== null && (
          <button className="secondary more" disabled={result.loading} onClick={result.loadMore}>
            Carregar mais vínculos
          </button>
        )}
      </div>
      {renew && (
        <MembershipRenewal
          grant={renew}
          authMode={authMode}
          onClose={() => setRenew(null)}
          onRenewed={() => {
            setRenew(null);
            setRevision((r) => r + 1);
            setSuccess(
              'Vínculo renovado. O anterior permanece encerrado no histórico; a pessoa deve selecionar o novo vínculo.',
            );
          }}
        />
      )}
      {detail && (
        <Modal title="Detalhes do vínculo" onClose={() => setDetail(null)}>
          <GrantDetails grant={detail} />
          <p className="field-help">
            A situação considera a validade e os cadastros da pessoa, identidade, órgão e setor. O
            servidor confere a autorização em cada operação.
          </p>
        </Modal>
      )}
      {modal && (
        <ProtectedModal
          title={draft ? 'Confirmar concessão de acesso' : 'Aprovar vínculo'}
          busy={busy}
          onClose={() => setModal(false)}
        >
          {notice}
          {draft ? (
            <>
              <dl className="permission-summary">
                <dt>Pessoa</dt>
                <dd>{draft.person.full_name}</dd>
                <dt>Perfil</dt>
                <dd>
                  {draft.role === 'manager' && draft.sector
                    ? 'Gestor do setor'
                    : roleLabel[draft.role]}
                </dd>
                <dt>Abrangência</dt>
                <dd>{scope(draft.role, draft.organization.name, draft.sector?.name)}</dd>
                {draft.role !== 'manager' && (
                  <>
                    <dt>Órgão de referência</dt>
                    <dd>{draft.organization.name} (não limita o acesso global)</dd>
                  </>
                )}
                <dt>Validade</dt>
                <dd>{draft.validUntil ? formatDate(draft.validUntil) : 'Sem vencimento'}</dd>
              </dl>
              <p className="field-help">
                Confirme que a designação foi validada pela GRGD e, para gestores, pela autoridade
                do órgão. A aprovação ficará registrada com a sua identidade.
              </p>
              <div className="form-actions">
                <button className="secondary" disabled={busy} onClick={() => setDraft(null)}>
                  Voltar e ajustar
                </button>
                <button className="primary" disabled={busy} onClick={approve}>
                  {busy ? 'Aprovando…' : 'Confirmar aprovação'}
                </button>
              </div>
            </>
          ) : (
            <Form busy={busy} onSubmit={review} submitLabel="Revisar permissão">
              <SearchSelect
                label="Pessoa com identidade de login"
                endpoint="/api/pessoas-acesso?excludeSelf=true"
                value={person}
                getLabel={personLabel}
                onChange={setPerson}
                required
              />
              <label>
                Perfil
                <select
                  value={role}
                  onChange={(e) => {
                    setRole(e.target.value as Role);
                    setSector(null);
                  }}
                >
                  <option value="manager">Gestor do órgão ou setor</option>
                  <option value="grgd">Equipe GRGD</option>
                  <option value="admin">Administrador PRGD</option>
                </select>
              </label>
              {role !== 'manager' && (
                <p className="field-help">
                  Este perfil pode atuar em todos os órgãos. O órgão abaixo é apenas uma referência
                  administrativa.
                </p>
              )}
              <SearchSelect
                label={role === 'manager' ? 'Órgão autorizado' : 'Órgão de referência'}
                endpoint="/api/orgaos"
                value={organization}
                getLabel={organizationLabel}
                onChange={(o) => {
                  setOrganization(o);
                  setSector(null);
                }}
                required
              />
              {role === 'manager' && organization && (
                <SearchSelect
                  key={organization.id}
                  label="Limitar a um setor"
                  endpoint={'/api/setores?organizationId=' + organization.id}
                  value={sector}
                  getLabel={sectorLabel}
                  emptyLabel="Todos os setores do órgão"
                  onChange={setSector}
                />
              )}
              {role !== 'admin' ? (
                <label>
                  Válido até (opcional)
                  <input
                    name="validUntil"
                    type="datetime-local"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                  />
                  <small className="field-help">Deixe vazio para um vínculo sem vencimento.</small>
                </label>
              ) : (
                <p className="field-help">
                  No piloto, o administrador terá vínculo sem vencimento. Outro administrador deverá
                  revisar suas permissões.
                </p>
              )}
              <p className="field-help">
                Você não pode aprovar um vínculo para a própria conta. Colaboradores participantes
                são cadastrados em Colaboradores e não recebem login automaticamente.
              </p>
            </Form>
          )}
        </ProtectedModal>
      )}
      {revoke && (
        <Modal
          title="Revogar este vínculo"
          onClose={() => {
            if (!busy) setRevoke(null);
          }}
        >
          <GrantDetails grant={revoke} />
          <p>
            As novas operações que dependem deste vínculo serão bloqueadas. Outros vínculos e o
            histórico da pessoa serão preservados.
          </p>
          {notice}
          <div className="form-actions">
            <button className="secondary" disabled={busy} onClick={() => setRevoke(null)}>
              Cancelar
            </button>
            <button className="primary red" disabled={busy} onClick={confirmRevocation}>
              {busy ? 'Revogando…' : 'Confirmar revogação'}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
