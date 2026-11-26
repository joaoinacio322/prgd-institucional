import { PageFilters } from '../components/WorkspaceLayout';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { AccessReview, Context, ProfileProposal, ProfileState, Session } from '../types';
import { Empty, ErrorNotice, formatDate, Modal, Success } from '../components/Interface';
import { CurrentPermissions, profileLabels, ProposalSummary } from '../components/AccessProfiles';
import AccessProfileEditor from '../components/AccessProfileEditor';
import ProfileConfirmation from '../components/ProfileConfirmation';
import Reauthentication from '../components/Reauthentication';
import { usePagedSearch } from '../components/usePagedSearch';
const statuses: Record<string, string> = {
  pending: 'Pendente',
  approved: 'Aprovada',
  rejected: 'Reprovada',
  cancelled: 'Cancelada',
};
type Detail = { request: AccessReview; current: ProfileState; stale: boolean; self: boolean };
function ReviewModal({
  id,
  ctx,
  authMode,
  onClose,
  onSaved,
}: {
  id: string;
  ctx: Context;
  authMode: Session['authMode'];
  onClose: () => void;
  onSaved: (s: string) => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null),
    [proposal, setProposal] = useState<ProfileProposal | null>(null),
    [editing, setEditing] = useState(false),
    [why, setWhy] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [reauth, setReauth] = useState(false),
    [confirmApproval, setConfirmApproval] = useState(false);
  useEffect(() => {
    let active = true;
    setError('');
    setDetail(null);
    setEditing(false);
    api<Detail>('/api/revisoes-acesso/' + id)
      .then((d) => {
        if (active) {
          setDetail(d);
          setProposal(d.request.proposed_data);
        }
      })
      .catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [id]);
  async function decide(decision: 'approve' | 'reject' | 'cancel') {
    if (!detail || !proposal || busy) return;
    if (decision !== 'cancel' && why.trim().length < 3) {
      setError('Informe o motivo da decisão com pelo menos 3 caracteres.');
      return;
    }
    setConfirmApproval(false);
    setBusy(true);
    setError('');
    try {
      await api(
        '/api/revisoes-acesso/' + id + (decision === 'cancel' ? '/cancelar' : '/decisao'),
        decision === 'cancel'
          ? {}
          : {
              decision,
              reason: why.trim(),
              ...(decision === 'approve' ? { proposal } : {}),
            },
      );
      onSaved(
        decision === 'approve'
          ? editing
            ? 'Solicitação aprovada com ajustes. O perfil foi atualizado.'
            : 'Solicitação aprovada. O perfil foi atualizado.'
          : decision === 'reject'
            ? 'Solicitação reprovada. As permissões foram preservadas.'
            : 'Solicitação cancelada. As permissões foram preservadas.',
      );
    } catch (e) {
      setError((e as Error).message);
      setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
    } finally {
      setBusy(false);
    }
  }
  const r = detail?.request;
  return (
    <Modal title="Revisar alteração de acesso" onClose={() => !busy && onClose()}>
      <ErrorNotice message={error} />
      <Reauthentication authMode={authMode} needed={reauth} />
      {detail && r && proposal ? (
        <>
          <h3>{r.full_name}</h3>
          <p className="field-help">
            {statuses[r.status]} · Enviada por {r.requester_name} em {formatDate(r.created_at)}
          </p>
          <div className="detail-box">
            <strong>Justificativa</strong>
            <p>{r.reason}</p>
          </div>
          <div className="access-comparison">
            <section>
              <h4>Antes do envio</h4>
              <CurrentPermissions state={r.before_data} at={r.created_at} />
            </section>
            <section>
              <h4>Perfil solicitado</h4>
              <ProposalSummary
                proposal={r.proposed_data}
                organizationName={r.proposal_organization_name || undefined}
                sectorName={r.proposal_sector_name || undefined}
              />
            </section>
          </div>
          {r.status === 'pending' && detail.stale && (
            <>
              <p className="notice">
                As permissões, a conta ou a abrangência mudaram desde o envio. A aprovação está
                impedida. Reprove a proposta e solicite um novo envio.
              </p>
              <h4>Permissões atuais</h4>
              <CurrentPermissions state={detail.current} />
            </>
          )}
          {r.status === 'pending' && ctx.role === 'admin' ? (
            <>
              {detail.self && (
                <p className="notice">
                  Outro administrador deve aprovar mudanças no seu próprio perfil.
                </p>
              )}
              <p className="field-help">
                A aprovação encerra os vínculos de gestão anteriores e aplica o perfil conferido
                abaixo. O login e o histórico serão preservados.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const decision = (
                    (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
                  )?.value;
                  if (decision === 'approve') {
                    setReauth(false);
                    setConfirmApproval(true);
                  }
                  else if (decision === 'reject') void decide(decision);
                }}
              >
                <button
                  type="button"
                  className="secondary"
                  disabled={busy || detail.stale || detail.self}
                  onClick={() => {
                    setEditing((v) => !v);
                    setProposal(r.proposed_data);
                  }}
                >
                  {editing ? 'Descartar ajustes' : 'Ajustar proposta'}
                </button>
                {editing && (
                  <AccessProfileEditor
                    value={proposal}
                    onChange={setProposal}
                    label="Perfil aprovado"
                  />
                )}
                <label>
                  Motivo da decisão
                  <textarea
                    value={why}
                    onChange={(e) => setWhy(e.target.value)}
                    required
                    minLength={3}
                    maxLength={300}
                    rows={3}
                  />
                </label>
                <div className="form-actions">
                  <button
                    className="secondary danger"
                    name="decision"
                    value="reject"
                    formNoValidate
                    disabled={busy}
                  >
                    Reprovar alteração
                  </button>
                  <button
                    className="primary"
                    name="decision"
                    value="approve"
                    disabled={busy || detail.stale || detail.self}
                  >
                    {busy ? 'Salvando…' : editing ? 'Aprovar com ajustes' : 'Aprovar alteração'}
                  </button>
                </div>
              </form>
              {confirmApproval && (
                <ProfileConfirmation
                  title="Confirmar aprovação do perfil?"
                  name={r.full_name}
                  profile={proposal.profile}
                  onClose={() => setConfirmApproval(false)}
                  onConfirm={() => void decide('approve')}
                />
              )}
            </>
          ) : r.status === 'pending' ? (
            <>
              <p className="notice">Aguardando decisão do administrador PRGD.</p>
              <button
                className="secondary danger"
                disabled={busy}
                onClick={() => void decide('cancel')}
              >
                Cancelar solicitação
              </button>
            </>
          ) : (
            <>
              {r.applied_data && (
                <>
                  <h4>Perfil aplicado pelo administrador</h4>
                  <ProposalSummary
                    proposal={r.applied_data}
                    organizationName={r.applied_organization_name || undefined}
                    sectorName={r.applied_sector_name || undefined}
                  />
                </>
              )}
              <div className="detail-box">
                <strong>
                  {statuses[r.status]} por {r.reviewer_name} · {formatDate(r.reviewed_at || '')}
                </strong>
                <p>{r.review_reason}</p>
              </div>
            </>
          )}
        </>
      ) : (
        !error && <p role="status">Carregando revisão…</p>
      )}
    </Modal>
  );
}
export default function AccessReviews({
  ctx,
  authMode,
}: {
  ctx: Context;
  authMode: Session['authMode'];
}) {
  const [q, setQ] = useState(''),
    [status, setStatus] = useState('pending'),
    [revision, setRevision] = useState(0),
    [open, setOpen] = useState(''),
    [success, setSuccess] = useState('');
  const result = usePagedSearch<AccessReview>(
    '/api/revisoes-acesso?' + new URLSearchParams({ q, status }).toString(),
    revision,
  );
  return (
    <>
      <p>
        {ctx.role === 'admin'
          ? 'Confira as solicitações da GRGD. Você pode aprovar, ajustar o perfil antes da aprovação ou reprovar.'
          : 'Acompanhe suas solicitações. Nenhuma permissão muda antes da decisão do administrador PRGD.'}
      </p>
      <Success message={success} />
      <ErrorNotice message={result.error} />
      <PageFilters>
        <section className="panel membership-filters" aria-label="Filtros das revisões de acesso">
          <div className="membership-filter-row">
            <label>
              Buscar pessoa ou solicitante
              <input
                type="search"
                value={q}
                maxLength={100}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
            <label>
              Situação da revisão
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                {Object.entries(statuses).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
                <option value="all">Todas</option>
              </select>
            </label>
          </div>
        </section>
      </PageFilters>
      <div className="panel table-scroll" aria-busy={result.loading}>
        <table>
          <thead>
            <tr>
              <th>Pessoa</th>
              <th>Perfil solicitado</th>
              <th>Solicitante</th>
              <th>Situação</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {result.items.map((r) => (
              <tr key={r.id}>
                <td>
                  {r.full_name}
                  <small>{formatDate(r.created_at)}</small>
                </td>
                <td>{profileLabels[r.proposed_data.profile]}</td>
                <td>{r.requester_name}</td>
                <td>
                  <span className={'badge ' + (r.status === 'approved' ? 'green' : 'gray')}>
                    {statuses[r.status]}
                  </span>
                </td>
                <td>
                  <button className="text-button" onClick={() => setOpen(r.id)}>
                    Ver alteração de acesso
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {result.loading && (
          <p className="empty" role="status">
            Carregando revisões…
          </p>
        )}
        {!result.loading && !result.error && !result.items.length && (
          <Empty>Nenhuma revisão de acesso para estes filtros.</Empty>
        )}
        {result.nextOffset !== null && (
          <button className="secondary more" disabled={result.loading} onClick={result.loadMore}>
            Carregar mais revisões
          </button>
        )}
      </div>
      {open && (
        <ReviewModal
          id={open}
          ctx={ctx}
          authMode={authMode}
          onClose={() => setOpen('')}
          onSaved={(s) => {
            setOpen('');
            setSuccess(s);
            setRevision((v) => v + 1);
          }}
        />
      )}
    </>
  );
}
