import { PageFilters } from '../components/WorkspaceLayout';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Context } from '../types';
import { usePagedSearch } from '../components/usePagedSearch';
import { Empty, ErrorNotice, Modal, Success, formatDate } from '../components/Interface';
import { CatalogImpact } from '../components/InstitutionRecordModal';
import { fieldLabels, sectorTypes } from '../components/InstitutionFields';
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
export default function CatalogRevisions({ ctx }: { ctx: Context }) {
  const [status, setStatus] = useState('pending'),
    [q, setQ] = useState(''),
    [success, setSuccess] = useState(''),
    [selected, setSelected] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const listing = usePagedSearch<Change>(
    '/api/revisoes-cadastrais?' +
      new URLSearchParams({ status, q, refresh: String(refresh) }).toString(),
  );
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">GOVERNANÇA DOS CADASTROS</span>
          <h1>Revisões cadastrais</h1>
          <p>
            {ctx.role === 'admin'
              ? 'Compare as propostas da equipe GRGD e registre sua decisão antes de alterar os cadastros.'
              : 'Acompanhe suas propostas de edição e exclusão. O cadastro só muda após aprovação do administrador PRGD.'}
          </p>
        </div>
        <button className="secondary" onClick={() => setRefresh((old) => old + 1)}>
          Atualizar revisões
        </button>
      </div>
      <Success message={success} />
      <ErrorNotice message={listing.error} />
      <div className="panel">
        <PageFilters>
          <div className="toolbar">
            <label>
              Buscar revisão
              <input
                type="search"
                aria-label="Buscar revisões cadastrais"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Nome do cadastro ou órgão"
              />
            </label>
            <label>
              Situação
              <select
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
            </label>
          </div>
        </PageFilters>
        <div className="table-scroll">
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
              {listing.items.map((r) => (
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
        </div>
        {!listing.items.length && !listing.loading && <Empty>Nenhuma revisão encontrada.</Empty>}
        {listing.loading && <p className="empty">Carregando revisões…</p>}
        {listing.nextOffset !== null && (
          <button className="secondary more" disabled={listing.loading} onClick={listing.loadMore}>
            Carregar mais revisões
          </button>
        )}
      </div>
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
    </>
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
    <Modal title="Revisar cadastro" onClose={() => !busy && onClose()}>
      <ErrorNotice message={error} />
      {!r ? (
        <p className="modal-description">Carregando revisão…</p>
      ) : (
        <>
          <h3>{String(r.before_data.name)}</h3>
          <p className="modal-description">
            {r.operation === 'edit' ? 'Edição' : 'Exclusão'} solicitada por {r.requester_name} em{' '}
            {formatDate(r.created_at)}.
          </p>
          <div className="detail-box">
            <strong>Justificativa</strong>
            <span>{r.reason}</span>
          </div>
          {r.operation === 'edit' ? (
            <div className="table-scroll catalog-comparison">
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
              <p className="modal-description">
                A aprovação retirará o cadastro dos ativos. Inscrições e auditoria serão
                preservadas.
              </p>
              <CatalogImpact impact={detail!.impact} />
            </>
          )}
          {r.status !== 'pending' ? (
            <div className="notice">
              {statusLabels[r.status]} por {r.reviewer_name}. {r.review_reason}
            </div>
          ) : ctx.role === 'admin' ? (
            <>
              {detail!.stale && (
                <p className="notice error">
                  O cadastro mudou ou ficou inativo após o envio. Reprove esta solicitação e
                  solicite uma nova proposta.
                </p>
              )}
              {detail!.blocked && (
                <p className="notice">
                  O órgão do vínculo administrativo em uso não pode ser excluído. Reatribua o acesso
                  antes de aprovar a exclusão.
                </p>
              )}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const button = (e.nativeEvent as SubmitEvent)
                    .submitter as HTMLButtonElement | null;
                  await decide(button?.value === 'approve' ? 'approve' : 'reject');
                }}
              >
                <label>
                  Motivo da decisão
                  <textarea
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    required
                    minLength={3}
                    maxLength={300}
                    disabled={busy}
                  />
                </label>
                <div className="form-actions">
                  <button
                    className="secondary danger"
                    type="submit"
                    name="decision"
                    value="reject"
                    disabled={busy}
                  >
                    Reprovar solicitação
                  </button>
                  <button
                    className="primary"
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
              <p className="notice">Aguardando decisão do administrador PRGD.</p>
              <button
                className="secondary danger"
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
            </>
          )}
        </>
      )}
    </Modal>
  );
}
