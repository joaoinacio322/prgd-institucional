import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Context } from '../types';
import { usePagedSearch } from '../components/usePagedSearch';
import { ErrorNotice, Success, formatDate } from '../components/Interface';
import OrganizationsSubNav from '../components/OrganizationsSubNav';
import PaginationBar, { usePagination } from '../components/PaginationBar';
import V4Dialog from '../components/V4Dialog';
import { fieldLabels, sectorTypes } from '../components/InstitutionFields';
function CatalogImpact({ impact }: { impact: Record<string, number> | null }) {
  return impact ? (
    <div className="v4-ficha-section">
      <span className="v4-ficha-section-label">Vínculos afetados</span>
      <div className="v4-chip-list">
        <span className="v4-pill-tonal">{impact.sectors} setor(es) ativo(s)</span>
        <span className="v4-pill-tonal">{impact.memberships} vínculo(s) de gestão no prazo</span>
        <span className="v4-pill-tonal">{impact.participants} colaborador(es) ativo(s)</span>
        <span className="v4-pill-tonal">{impact.registrations} inscrição(ões) no histórico</span>
      </div>
    </div>
  ) : null;
}
type Change = {
  id: string;
  resource_type: 'organization' | 'sector';
  resource_id: string;
  operation: 'edit' | 'delete';
  before_data: Record<string, unknown>;
  proposed_data: Record<string, unknown>;
  status: string;
  reason: string;
  requested_by: string;
  requester_name: string;
  organization_name: string;
  created_at: string;
  reviewer_name: string | null;
  review_reason: string | null;
  reviewed_at: string | null;
  stale: boolean;
};
type Detail = {
  request: Change;
  current: Record<string, unknown> | null;
  impact: Record<string, number> | null;
  stale: boolean;
  blocked: boolean;
};
const statusLabels: Record<string, string> = {
  pending: 'Pendente',
  approved: 'Aprovada',
  rejected: 'Reprovada',
  cancelled: 'Cancelada',
};
function valueText(key: string, value: unknown) {
  return value == null || value === ''
    ? 'Não informado'
    : key === 'type'
      ? sectorTypes[String(value)] || String(value)
      : String(value);
}
export default function CatalogRevisions({
  ctx,
  onNavigate,
}: {
  ctx: Context;
  onNavigate?: (view: string) => void;
}) {
  const [status, setStatus] = useState('pending'),
    [q, setQ] = useState(''),
    [success, setSuccess] = useState(''),
    [selected, setSelected] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const listing = usePagedSearch<Change>(
    '/api/revisoes-cadastrais?' +
      new URLSearchParams({ status, q, refresh: String(refresh) }).toString(),
    0,
    100,
  );
  const revPag = usePagination(listing.items, [status, q, refresh], 10);
  return (
    <section className="v4-org-hub" aria-label="Revisões cadastrais">
      <OrganizationsSubNav
        active="revisoes"
        role={ctx.role}
        onNavigate={onNavigate}
        toolbarRight={
          <>
            <select
              className="v4-select-inline"
              aria-label="Situação das revisões"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              {Object.entries(statusLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
              <option value="all">Todas</option>
            </select>
            <div className="v4-agenda-search">
              <span className="material-symbols-outlined v4-search-icon" aria-hidden="true">
                search
              </span>
              <input
                type="search"
                className="v4-search-input"
                aria-label="Buscar cadastro"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar cadastro..."
              />
            </div>
          </>
        }
      />
      <Success message={success} />
      <ErrorNotice message={listing.error} />
      {!listing.items.length && !listing.loading ? (
        <div className="v4-empty-card v4-empty-card-centered">
          <span className="material-symbols-outlined" aria-hidden="true">
            fact_check
          </span>
          <h2 className="v4-agenda-row-title">
            {status === 'pending' ? 'Nenhuma revisão pendente' : 'Nenhuma revisão encontrada'}
          </h2>
          <p className="v4-event-meta">
            Todos os cadastros de órgãos e setores estão atualizados.
          </p>
        </div>
      ) : (
        <>
          <div className="v4-table-card table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Cadastro</th>
                  <th>Operação</th>
                  <th>Solicitante</th>
                  <th>Situação</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {revPag.pageItems.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{String(r.before_data.name)}</strong>
                    <small>
                      {r.resource_type === 'organization' ? 'Órgão' : 'Setor'} ·{' '}
                      {r.organization_name}
                    </small>
                  </td>
                  <td>{r.operation === 'edit' ? 'Edição' : 'Exclusão'}</td>
                  <td>
                    {r.requester_name}
                    <small>{formatDate(r.created_at)}</small>
                  </td>
                  <td>
                    <span className={'badge ' + (r.status === 'approved' ? 'green' : 'gray')}>
                      {statusLabels[r.status]}
                    </span>
                    {r.status === 'pending' && r.stale && (
                      <small>Cadastro alterado após o envio</small>
                    )}
                  </td>
                  <td>
                    <button className="text-button" onClick={() => setSelected(r.id)}>
                      Ver revisão
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {listing.loading && <p className="empty">Carregando revisões…</p>}
        </div>
        <PaginationBar
          id="revisoes-pagination"
          variant="card"
          page={revPag.page}
          total={revPag.total}
          onPageChange={revPag.setPage}
          hasMore={listing.nextOffset !== null}
          loadingMore={listing.loading}
          onLoadMore={listing.loadMore}
        />
      </>
      )}
      {selected && (
        <RevisionModal
          key={selected}
          id={selected}
          ctx={ctx}
          onClose={() => setSelected(null)}
          onDone={(message) => {
            setSelected(null);
            setSuccess(message);
            setRefresh((old) => old + 1);
          }}
        />
      )}
    </section>
  );
}
function RevisionModal({
  id,
  ctx,
  onClose,
  onDone,
}: {
  id: string;
  ctx: Context;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [reason, setReason] = useState('');
  useEffect(() => {
    let active = true;
    api<Detail>('/api/revisoes-cadastrais/' + id)
      .then((d) => active && setDetail(d))
      .catch((e) => active && setError((e as Error).message));
    return () => {
      active = false;
    };
  }, [id]);
  async function decide(decision: string) {
    setBusy(true);
    setError('');
    try {
      await api('/api/revisoes-cadastrais/' + id + '/decisao', { decision, reason });
      onDone(
        decision === 'approve'
          ? detail?.request.operation === 'delete'
            ? 'Solicitação aprovada. Cadastro excluído dos ativos.'
            : 'Solicitação aprovada. Cadastro atualizado.'
          : 'Solicitação reprovada. O cadastro foi preservado.',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const r = detail?.request;
  return (
    <V4Dialog
      title="Revisar cadastro"
      icon="fact_check"
      size="lg"
      busy={busy}
      onClose={() => !busy && onClose()}
    >
      <ErrorNotice message={error} />
      {!r ? (
        <p className="v4-dialog-note">Carregando revisão…</p>
      ) : (
        <>
          <div>
            <h3 className="v4-profile-card-title">{String(r.before_data.name)}</h3>
            <p className="v4-dialog-note" style={{ marginTop: '4px' }}>
              {r.operation === 'edit' ? 'Edição' : 'Exclusão'} solicitada por {r.requester_name} em{' '}
              {formatDate(r.created_at)}.
            </p>
          </div>
          <div className="v4-dialog-kv-box">
            <strong>Justificativa</strong>
            <span>{r.reason}</span>
          </div>
          {r.operation === 'edit' ? (
            <div className="v4-dialog-table">
              <table>
                <thead>
                  <tr>
                    <th>Campo</th>
                    <th>Antes do envio</th>
                    {detail!.stale && r.status === 'pending' && <th>Cadastro atual</th>}
                    <th>Proposta</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.keys(r.proposed_data).map((key) => (
                    <tr
                      key={key}
                      className={r.before_data[key] !== r.proposed_data[key] ? 'changed-field' : ''}
                    >
                      <th>{fieldLabels[key] || key}</th>
                      <td>{valueText(key, r.before_data[key])}</td>
                      {detail!.stale && r.status === 'pending' && (
                        <td>{valueText(key, detail!.current?.[key])}</td>
                      )}
                      <td>{valueText(key, r.proposed_data[key])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <>
              <p className="v4-dialog-note">
                A aprovação retirará o cadastro dos ativos. Inscrições e auditoria serão
                preservadas.
              </p>
              <CatalogImpact impact={detail!.impact} />
            </>
          )}
          {r.status !== 'pending' ? (
            <div className="v4-info-banner">
              <span className="material-symbols-outlined" aria-hidden="true">
                info
              </span>
              <span>
                {statusLabels[r.status]} por {r.reviewer_name}. {r.review_reason}
              </span>
            </div>
          ) : ctx.role === 'admin' ? (
            <>
              {detail!.stale && (
                <div className="v4-dialog-alert-danger">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    warning
                  </span>
                  <span>
                    O cadastro mudou ou ficou inativo após o envio. Reprove esta solicitação e
                    solicite uma nova proposta.
                  </span>
                </div>
              )}
              {detail!.blocked && (
                <div className="v4-info-banner">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    block
                  </span>
                  <span>
                    O órgão do vínculo administrativo em uso não pode ser excluído. Reatribua o
                    acesso antes de aprovar a exclusão.
                  </span>
                </div>
              )}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const button = (e.nativeEvent as SubmitEvent)
                    .submitter as HTMLButtonElement | null;
                  await decide(button?.value === 'approve' ? 'approve' : 'reject');
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
              >
                <div className="v4-form-field">
                  <label htmlFor="v4-rev-decision-reason">Motivo da decisão</label>
                  <textarea
                    id="v4-rev-decision-reason"
                    className="v4-field-input"
                    rows={2}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    required
                    minLength={3}
                    maxLength={300}
                    disabled={busy}
                  />
                </div>
                <div className="v4-dialog-actions">
                  <button
                    className="v4-btn-danger-outline"
                    type="submit"
                    name="decision"
                    value="reject"
                    disabled={busy}
                  >
                    Reprovar solicitação
                  </button>
                  <button
                    className="v4-btn-primary"
                    type="submit"
                    name="decision"
                    value="approve"
                    disabled={busy || detail!.stale || detail!.blocked}
                  >
                    Aprovar solicitação
                  </button>
                </div>
              </form>
            </>
          ) : (
            <>
              <div className="v4-info-banner">
                <span className="material-symbols-outlined" aria-hidden="true">
                  hourglass_top
                </span>
                <span>Aguardando decisão do administrador PRGD.</span>
              </div>
              <div className="v4-dialog-actions">
                <button
                  type="button"
                  className="v4-btn-danger-outline"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await api('/api/revisoes-cadastrais/' + id + '/cancelar', {});
                      onDone('Solicitação cancelada. O cadastro foi preservado.');
                    } catch (e) {
                      setError((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Cancelar solicitação
                </button>
              </div>
            </>
          )}
        </>
      )}
    </V4Dialog>
  );
}
