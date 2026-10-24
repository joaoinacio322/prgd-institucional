import { useState } from 'react';
import { api, ApiError } from '../api';
import type {
  Organization,
  RegistrationRequest,
  RegistrationKind,
  RegistrationScope,
  Session,
} from '../types';
import {
  Form,
  ErrorNotice,
  Success,
  Modal,
  formatDate,
  inputValue,
  Empty,
} from '../components/Interface';
import SearchSelect from '../components/SearchSelect';
import Reauthentication from '../components/Reauthentication';
import { usePagedSearch } from '../components/usePagedSearch';
import { kindLabels, requestStatusLabels, scopeLabels } from './registration-labels';
type Candidate = {
  id: string;
  full_name: string;
  work_email: string;
  phone: string;
  registration_number: string;
};
type Approval = {
  kind: RegistrationKind;
  scope: RegistrationScope;
  validUntil: string | null;
  reason: string;
  participantMode: 'new' | 'existing';
  participantId?: string;
};
function Review({
  r,
  self,
  authMode,
  onClose,
  onComplete,
}: {
  r: RegistrationRequest;
  self: boolean;
  authMode: Session['authMode'];
  onClose: () => void;
  onComplete: () => void;
}) {
  const [action, setAction] = useState<'approve' | 'reject'>('approve'),
    [kind, setKind] = useState<RegistrationKind>(r.requested_kind);
  const [scope, setScope] = useState<RegistrationScope>(
    r.requested_kind === 'participant'
      ? 'participant'
      : r.requested_kind === 'grgd'
        ? 'global'
        : 'sector',
  );
  const [mode, setMode] = useState<'new' | 'existing'>('new'),
    [candidate, setCandidate] = useState<Candidate | null>(null);
  const [decision, setDecision] = useState<{
    action: 'approve' | 'reject';
    body: Approval | { reason: string };
  } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [reauth, setReauth] = useState(false);
  async function prepare(data: FormData) {
    setError('');
    if (action === 'reject') {
      setDecision({ action, body: { reason: inputValue(data, 'reason') } });
      return;
    }
    if (mode === 'existing' && !candidate) {
      setError('Selecione o colaborador antes de continuar.');
      return;
    }
    setDecision({
      action,
      body: {
        kind,
        scope,
        validUntil:
          kind === 'participant' ? null : new Date(inputValue(data, 'validUntil')).toISOString(),
        reason: inputValue(data, 'reason'),
        participantMode: mode,
        ...(mode === 'existing' ? { participantId: candidate!.id } : {}),
      },
    });
  }
  async function confirm() {
    if (!decision || busy) return;
    setBusy(true);
    setError('');
    try {
      await api(
        '/api/solicitacoes-cadastro/' +
          r.id +
          '/' +
          (decision.action === 'approve' ? 'aprovar' : 'rejeitar'),
        decision.body,
      );
      onComplete();
    } catch (e) {
      setError((e as Error).message);
      setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Revisar solicitação de cadastro" onClose={() => !busy && onClose()}>
      <dl className="permission-summary">
        <dt>Pessoa</dt>
        <dd>{r.full_name}</dd>
        <dt>E-mail confirmado pelo Google</dt>
        <dd>{r.google_email || 'Entrada por outro provedor'}</dd>
        <dt>E-mail profissional declarado</dt>
        <dd>{r.work_email}</dd>
        <dt>Telefone / matrícula</dt>
        <dd>
          {r.phone} · {r.registration_number || 'Matrícula não informada'}
        </dd>
        <dt>Órgão / setor informados</dt>
        <dd>
          {r.organization_name} · {r.sector_name}
        </dd>
        <dt>Solicitação</dt>
        <dd>{kindLabels[r.requested_kind]}</dd>
        <dt>Justificativa</dt>
        <dd>{r.justification}</dd>
        <dt>Situação</dt>
        <dd>{requestStatusLabels[r.status]}</dd>
        {r.reviewed_at && (
          <>
            <dt>Revisado por</dt>
            <dd>
              {r.reviewer_name} · {formatDate(r.reviewed_at)}
            </dd>
            <dt>Motivo</dt>
            <dd>{r.review_reason}</dd>
          </>
        )}
        {r.approved_kind && (
          <>
            <dt>Perfil e abrangência aprovados</dt>
            <dd>
              {kindLabels[r.approved_kind]} · {r.approved_scope && scopeLabels[r.approved_scope]}
            </dd>
            <dt>Validade concedida</dt>
            <dd>{r.valid_until ? formatDate(r.valid_until) : 'Sem vínculo de gestão'}</dd>
            <dt>E-mail do colaborador associado</dt>
            <dd>{r.participant_email}</dd>
          </>
        )}
      </dl>
      <ErrorNotice message={error} />
      <Reauthentication needed={reauth} authMode={authMode} />
      {r.status === 'pending' && self ? (
        <p className="notice">Outro administrador deve revisar sua solicitação.</p>
      ) : r.status === 'pending' ? (
        !decision ? (
          <Form busy={busy} onSubmit={prepare} submitLabel="Revisar decisão">
            <p className="notice">
              Confira a designação e o cadastro existente. Nome e e-mail informado não comprovam
              autorização institucional.
            </p>
            <p className="field-help">
              A decisão não revoga vínculos anteriores. A opção participante cadastra a pessoa sem
              conceder novos acessos de gestão.
            </p>
            <label>
              Decisão
              <select
                value={action}
                onChange={(e) => setAction(e.target.value as 'approve' | 'reject')}
              >
                <option value="approve">Aprovar cadastro</option>
                <option value="reject">Não aprovar / solicitar correção</option>
              </select>
            </label>
            {action === 'approve' && (
              <>
                <label>
                  Perfil aprovado
                  <select
                    value={kind}
                    onChange={(e) => {
                      const k = e.target.value as RegistrationKind;
                      setKind(k);
                      setScope(
                        k === 'participant' ? 'participant' : k === 'grgd' ? 'global' : 'sector',
                      );
                    }}
                  >
                    {Object.entries(kindLabels).map(([v, label]) => (
                      <option value={v} key={v}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {kind === 'manager' && (
                  <label>
                    Abrangência aprovada
                    <select
                      value={scope}
                      onChange={(e) => setScope(e.target.value as RegistrationScope)}
                    >
                      <option value="sector">Somente o setor informado</option>
                      <option value="organization">Todo o órgão informado</option>
                    </select>
                  </label>
                )}
                {kind === 'grgd' && (
                  <p className="notice">
                    Equipe GRGD poderá operar em todos os órgãos. Confirme a designação interna
                    antes de conceder.
                  </p>
                )}
                {kind !== 'participant' && (
                  <label>
                    Validade do acesso
                    <input name="validUntil" type="datetime-local" required />
                  </label>
                )}
                <label>
                  Cadastro do colaborador
                  <select
                    value={mode}
                    onChange={(e) => {
                      setMode(e.target.value as 'new' | 'existing');
                      setCandidate(null);
                    }}
                  >
                    <option value="new">Criar novo colaborador</option>
                    <option value="existing">Associar colaborador existente</option>
                  </select>
                </label>
                {mode === 'existing' ? (
                  <>
                    <SearchSelect<Candidate>
                      label="Colaborador existente"
                      endpoint={'/api/solicitacoes-cadastro/' + r.id + '/colaboradores'}
                      value={candidate}
                      onChange={setCandidate}
                      required
                      getLabel={(v) => v.full_name + ' · ' + v.work_email}
                    />
                    <p className="field-help">
                      Somente cadastros elegíveis do mesmo órgão e setor. A associação preserva o
                      e-mail, telefone, matrícula, identificador e inscrições do colaborador
                      existente.
                    </p>
                  </>
                ) : (
                  <p className="field-help">
                    Confira se a pessoa já está cadastrada antes de criar outro colaborador. Se
                    houver coincidência de pessoa ou e-mail no órgão, a criação será interrompida
                    para revisão.
                  </p>
                )}
              </>
            )}
            <label>
              Motivo da decisão
              <textarea name="reason" required minLength={3} maxLength={500} />
            </label>
          </Form>
        ) : (
          <section className="registration-panel">
            <h3>Confirme a decisão</h3>
            {decision.action === 'approve' ? (
              <>
                <p>
                  {kindLabels[(decision.body as Approval).kind]} ·{' '}
                  {scopeLabels[(decision.body as Approval).scope]}
                </p>
                <p>
                  {(decision.body as Approval).participantMode === 'existing'
                    ? 'Associar: ' + candidate?.full_name + ' · ' + candidate?.work_email
                    : 'Criar colaborador: ' + r.full_name + ' · ' + r.work_email}
                </p>
                <p>
                  {(decision.body as Approval).validUntil
                    ? 'Validade: ' + formatDate((decision.body as Approval).validUntil!)
                    : 'Cadastro de participante sem permissão de gestão.'}
                </p>
              </>
            ) : (
              <p>
                A solicitação não será aprovada. A pessoa poderá corrigir os dados em outro pedido.
              </p>
            )}
            <p>Motivo: {decision.body.reason}</p>
            <div className="membership-actions">
              <button className="secondary" disabled={busy} onClick={() => setDecision(null)}>
                Voltar e corrigir
              </button>
              <button className="primary" disabled={busy} onClick={confirm}>
                {decision.action === 'approve' ? 'Confirmar aprovação' : 'Confirmar não aprovação'}
              </button>
            </div>
          </section>
        )
      ) : null}
    </Modal>
  );
}
export default function RegistrationRequests({
  personId,
  authMode,
}: {
  personId: string;
  authMode: Session['authMode'];
}) {
  const [q, setQ] = useState(''),
    [status, setStatus] = useState('pending'),
    [org, setOrg] = useState<Organization | null>(null),
    [revision, setRevision] = useState(0);
  const [detail, setDetail] = useState<RegistrationRequest | null>(null),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [busy, setBusy] = useState(false);
  const query = new URLSearchParams({ q, status });
  if (org) query.set('organizationId', org.id);
  const result = usePagedSearch<RegistrationRequest>(
    '/api/solicitacoes-cadastro?' + query,
    revision,
  );
  async function open(id: string) {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      setDetail(await api<RegistrationRequest>('/api/solicitacoes-cadastro/' + id));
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
          <span className="eyebrow">PAINEL GERENCIAL</span>
          <h1>Solicitações de cadastro</h1>
          <p>
            Revise dados profissionais, associe colaboradores e decida a abrangência de cada acesso.
          </p>
        </div>
        <button
          className="secondary"
          disabled={result.loading}
          onClick={() => setRevision((v) => v + 1)}
        >
          Atualizar lista
        </button>
      </div>
      <ErrorNotice message={error || result.error} />
      <Success message={success} />
      <section className="panel membership-filters">
        <div className="form-grid">
          <label>
            Buscar nome, e-mail ou órgão
            <input type="search" maxLength={100} value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <label>
            Situação da solicitação
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="pending">Em análise</option>
              <option value="all">Todas</option>
              <option value="approved">Aprovadas</option>
              <option value="rejected">Não aprovadas</option>
              <option value="cancelled">Canceladas</option>
            </select>
          </label>
          <SearchSelect<Organization>
            label="Órgão da solicitação"
            endpoint="/api/orgaos"
            value={org}
            onChange={setOrg}
            getLabel={(v) => v.name}
          />
        </div>
      </section>
      <div className="panel table-scroll">
        <table>
          <thead>
            <tr>
              <th>Pessoa / e-mail profissional</th>
              <th>Órgão / setor</th>
              <th>Participação solicitada</th>
              <th>Situação</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {result.items.map((r) => (
              <tr key={r.id}>
                <td>
                  {r.full_name}
                  <small>{r.work_email}</small>
                </td>
                <td>
                  {r.organization_name}
                  <small>{r.sector_name}</small>
                </td>
                <td>{kindLabels[r.requested_kind]}</td>
                <td>
                  <span className={'badge ' + (r.status === 'approved' ? 'green' : 'gray')}>
                    {requestStatusLabels[r.status]}
                  </span>
                </td>
                <td>
                  <button className="text-button" disabled={busy} onClick={() => open(r.id)}>
                    {r.status === 'pending' ? 'Ver e revisar' : 'Detalhes'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {result.loading && (
          <p className="empty" role="status">
            Carregando solicitações…
          </p>
        )}
        {!result.loading && !result.items.length && (
          <Empty>Nenhuma solicitação para estes filtros.</Empty>
        )}
        {result.nextOffset !== null && (
          <button className="secondary more" disabled={result.loading} onClick={result.loadMore}>
            Carregar mais solicitações
          </button>
        )}
      </div>
      {detail && (
        <Review
          key={detail.id}
          r={detail}
          self={detail.person_id === personId}
          authMode={authMode}
          onClose={() => setDetail(null)}
          onComplete={() => {
            setDetail(null);
            setRevision((v) => v + 1);
            setSuccess(
              'Decisão registrada. A pessoa pode atualizar o acesso para consultar o resultado.',
            );
          }}
        />
      )}
    </>
  );
}
