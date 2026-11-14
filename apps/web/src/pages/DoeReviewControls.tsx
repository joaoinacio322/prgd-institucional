import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { Empty, ErrorNotice, Modal, Success, formatDate } from '../components/Interface';
import { usePagedSearch } from '../components/usePagedSearch';

export type DoeReview = {
  status: 'pendente' | 'validado' | 'descartado';
  version: number;
  read_at: string | null;
  reviewer_id: string | null;
  reviewer_name: string | null;
  reviewed_at: string | null;
  observation: string | null;
};
export const doeStatusLabel = {
  pendente: 'Pendente',
  validado: 'Validado',
  descartado: 'Descartado',
};
type Decision = {
  id: string;
  version: number;
  action: 'validar' | 'descartar' | 'reabrir';
  previous_status: keyof typeof doeStatusLabel;
  new_status: keyof typeof doeStatusLabel;
  author_name: string;
  decided_at: string;
  observation: string | null;
};
const actionLabel = { validar: 'Validar', descartar: 'Descartar', reabrir: 'Reabrir' };
export default function DoeReviewControls({
  id,
  review,
  onRefresh,
}: {
  id: string;
  review: DoeReview;
  onRefresh: () => Promise<void>;
}) {
  const [action, setAction] = useState<Decision['action'] | null>(null),
    [note, setNote] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [conflict, setConflict] = useState(false);
  const region = useRef<HTMLElement>(null),
    previousVersion = useRef(review.version);
  useEffect(() => {
    if (previousVersion.current === review.version) return;
    previousVersion.current = review.version;
    const frame = requestAnimationFrame(() =>
      region.current?.querySelector<HTMLButtonElement>('.doe-actions button')?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [review.version]);
  const history = usePagedSearch<Decision>(`/api/alertas-doe/${id}/decisoes`, review.version);
  async function refresh() {
    setBusy(true);
    setError('');
    try {
      await onRefresh();
      setAction(null);
      setConflict(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function read() {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await api(`/api/alertas-doe/${id}/leitura`, { lido: !review.read_at });
      await onRefresh();
      setSuccess('Leitura atualizada somente para você.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function decide() {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await api(`/api/alertas-doe/${id}/decisoes`, {
        acao: action,
        versao: review.version,
        confirmar: confirmed,
        observacao: note,
      });
      setAction(null);
      await onRefresh();
      setSuccess('Decisão registrada. Nenhum cadastro foi alterado.');
    } catch (e) {
      setError((e as Error).message);
      setConflict(e instanceof ApiError && e.status === 409);
    } finally {
      setBusy(false);
    }
  }
  function open(next: Decision['action']) {
    setNote('');
    setConfirmed(false);
    setError('');
    setSuccess('');
    setConflict(false);
    setAction(next);
  }
  return (
    <section ref={region} className="doe-conference" aria-label="Conferência da ocorrência">
      <h3>Conferência humana</h3>
      <p>
        <strong>Situação: {doeStatusLabel[review.status]}</strong> ·{' '}
        {review.read_at ? 'Lido por você' : 'Não lido por você'}
      </p>
      {review.reviewed_at && (
        <dl>
          <dt>Última decisão</dt>
          <dd>
            {review.reviewer_name} · {formatDate(review.reviewed_at)}
          </dd>
          <dt>Observação ou justificativa</dt>
          <dd>{review.observation || 'Sem observação.'}</dd>
        </dl>
      )}
      <p>
        Ler não valida. Validar registra a conferência humana da ocorrência e não aplica o ato em
        cadastros, cargos ou permissões.
      </p>
      {!action && <ErrorNotice message={error} />}
      <Success message={success} />
      <div className="doe-actions">
        <button className="secondary" disabled={busy} onClick={() => void read()}>
          {review.read_at ? 'Marcar como não lido' : 'Marcar como lido'}
        </button>
        {review.status === 'pendente' ? (
          <>
            <button className="primary" disabled={busy} onClick={() => open('validar')}>
              Validar ocorrência
            </button>
            <button className="secondary" disabled={busy} onClick={() => open('descartar')}>
              Descartar ocorrência
            </button>
          </>
        ) : (
          <button className="secondary" disabled={busy} onClick={() => open('reabrir')}>
            Reabrir ocorrência
          </button>
        )}
        <button className="text-button" disabled={busy} onClick={() => void refresh()}>
          Atualizar ocorrência
        </button>
      </div>
      <h3>Histórico das decisões</h3>
      <ErrorNotice message={history.error} />
      {history.items.map((d) => (
        <article className="doe-decision" key={d.id}>
          <p>
            <strong>{actionLabel[d.action]}</strong> · {doeStatusLabel[d.previous_status]} →{' '}
            {doeStatusLabel[d.new_status]}
          </p>
          <p>
            {d.author_name} · {formatDate(d.decided_at)} · decisão {d.version}
          </p>
          <p>{d.observation || 'Sem observação.'}</p>
        </article>
      ))}
      {history.loading && <p role="status">Carregando decisões…</p>}
      {!history.loading && !history.error && !history.items.length && (
        <Empty>Nenhuma decisão registrada.</Empty>
      )}
      {history.nextOffset !== null && (
        <button className="secondary" disabled={history.loading} onClick={history.loadMore}>
          Carregar mais decisões
        </button>
      )}
      {action && (
        <Modal
          title={`${actionLabel[action]} ocorrência?`}
          role="alertdialog"
          confirmOnDirty={false}
          onClose={() => {
            if (!busy) setAction(null);
          }}
          dismissOnEscape
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void decide();
            }}
          >
            <p>
              {action === 'validar'
                ? 'Confirme que conferiu a publicação e a evidência. As pendências de extração continuarão visíveis.'
                : action === 'descartar'
                  ? 'O registro será preservado no histórico dos descartados.'
                  : 'A ocorrência voltará aos pendentes. Todas as decisões anteriores serão preservadas.'}
            </p>
            <label>
              {action === 'validar' ? 'Observação (opcional)' : 'Justificativa (obrigatória)'}
              <textarea
                value={note}
                maxLength={2000}
                required={action !== 'validar'}
                disabled={busy || conflict}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <label className="doe-confirm">
              <input
                type="checkbox"
                checked={confirmed}
                required
                disabled={busy || conflict}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              Confirmo esta decisão sobre a ocorrência.
            </label>
            <ErrorNotice message={error} />
            <div className="form-actions">
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setAction(null)}
              >
                Cancelar
              </button>
              {conflict ? (
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() => void refresh()}
                >
                  Atualizar detalhe
                </button>
              ) : (
                <button
                  className="primary"
                  disabled={busy || !confirmed || (action !== 'validar' && !note.trim())}
                >
                  {busy
                    ? 'Registrando…'
                    : `Confirmar ${action === 'validar' ? 'validação' : action === 'descartar' ? 'descarte' : 'reabertura'}`}
                </button>
              )}
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
