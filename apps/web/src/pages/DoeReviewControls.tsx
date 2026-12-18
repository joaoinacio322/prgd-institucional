import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { Empty, ErrorNotice, Success, formatDate } from '../components/Interface';
import V4Dialog from '../components/V4Dialog';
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
  doePageUrl,
  onRefresh,
  onToast,
}: {
  id: string;
  review: DoeReview;
  doePageUrl?: string;
  onRefresh: () => Promise<void>;
  onToast?: (message: string) => void;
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
      const msg = !review.read_at
        ? 'Ocorrência marcada como lida para você.'
        : 'Ocorrência marcada como não lida para você.';
      setSuccess(msg);
      onToast?.(msg);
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
      const currentAction = action;
      await api(`/api/alertas-doe/${id}/decisoes`, {
        acao: currentAction,
        versao: review.version,
        confirmar: confirmed,
        observacao: note,
      });
      setAction(null);
      await onRefresh();
      const msg =
        currentAction === 'validar'
          ? 'Ocorrência marcada como validada. Nenhum cadastro foi alterado.'
          : currentAction === 'descartar'
            ? 'Ocorrência marcada como descartada.'
            : 'Ocorrência reaberta para conferência.';
      setSuccess(msg);
      onToast?.(msg);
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
      {review.reviewed_at && (
        <div className="v4-doe-decision-item" style={{ marginBottom: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
            <strong>Última decisão · {doeStatusLabel[review.status]}</strong>
            <span style={{ color: 'var(--v4-on-surface-variant)' }}>
              {review.reviewer_name} · {formatDate(review.reviewed_at)}
            </span>
          </div>
          <span style={{ color: 'var(--v4-on-surface-variant)' }}>
            {review.observation || 'Sem observação registrada.'}
          </span>
        </div>
      )}

      {!action && <ErrorNotice message={error} />}
      <Success message={success} />

      <div className="v4-doe-reader-footer">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {doePageUrl ? (
            <a
              href={doePageUrl}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              className="v4-doe-footer-link"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                open_in_new
              </span>
              <span>Abrir página no DOE</span>
            </a>
          ) : (
            <p className="v4-doe-reader-note">
              A conferência humana registra a decisão sem alterar cadastros automaticamente.
            </p>
          )}
          <div>
            <button
              type="button"
              className="v4-doe-btn-outline"
              disabled={busy}
              onClick={() => void read()}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                {review.read_at ? 'mark_email_unread' : 'mark_email_read'}
              </span>
              <span>{review.read_at ? 'Marcar como não lido' : 'Marcar como lido'}</span>
            </button>
          </div>
        </div>

        <div className="v4-doe-action-group doe-actions">
          {review.status === 'pendente' ? (
            <>
              <button
                type="button"
                className="v4-doe-btn-outline"
                disabled={busy}
                onClick={() => open('descartar')}
              >
                Descartar
              </button>
              <button
                type="button"
                className="v4-doe-btn-primary"
                disabled={busy}
                onClick={() => open('validar')}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  check_circle
                </span>
                <span>Validar ocorrência</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              className="v4-doe-btn-outline"
              disabled={busy}
              onClick={() => open('reabrir')}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                restart_alt
              </span>
              <span>Reabrir ocorrência</span>
            </button>
          )}
        </div>
      </div>

      <details className="v4-doe-accordion" style={{ marginTop: '14px' }}>
        <summary>
          <span>Histórico das decisões ({history.items.length})</span>
          <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '18px' }}>
            expand_more
          </span>
        </summary>
        <div className="v4-doe-accordion-body">
          <ErrorNotice message={history.error} />
          {history.items.map((d) => (
            <article className="v4-doe-decision-item doe-decision" key={d.id}>
              <strong>
                {actionLabel[d.action]} · {doeStatusLabel[d.previous_status]} →{' '}
                {doeStatusLabel[d.new_status]}
              </strong>
              <span style={{ color: 'var(--v4-on-surface-variant)' }}>
                {d.author_name} · {formatDate(d.decided_at)} · decisão {d.version}
              </span>
              <span>{d.observation || 'Sem observação.'}</span>
            </article>
          ))}
          {history.loading && <p role="status">Carregando decisões…</p>}
          {!history.loading && !history.error && !history.items.length && (
            <Empty>Nenhuma decisão registrada.</Empty>
          )}
          {history.nextOffset !== null && (
            <button
              type="button"
              className="v4-doe-btn-outline"
              disabled={history.loading}
              onClick={history.loadMore}
            >
              Carregar mais decisões
            </button>
          )}
        </div>
      </details>

      {action && (
        <V4Dialog
          title={`${actionLabel[action]} ocorrência?`}
          icon={action === 'descartar' ? 'warning' : 'fact_check'}
          tone={action === 'descartar' ? 'danger' : 'default'}
          role="alertdialog"
          size="sm"
          busy={busy}
          dismissOnEscape
          onClose={() => {
            if (!busy) conflict ? void refresh() : setAction(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!conflict) void decide();
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            <p className="v4-dialog-note">
              {action === 'validar'
                ? 'Confirme que conferiu a publicação e a evidência. As pendências de extração continuarão visíveis.'
                : action === 'descartar'
                  ? 'O registro será preservado no histórico dos descartados.'
                  : 'A ocorrência voltará aos pendentes. Todas as decisões anteriores serão preservadas.'}
            </p>
            <div className="v4-form-field">
              <label htmlFor={`doe-note-${id}`}>
                {action === 'validar' ? 'Observação (opcional)' : 'Justificativa (obrigatória)'}
              </label>
              <textarea
                id={`doe-note-${id}`}
                className="v4-field-input"
                rows={3}
                value={note}
                maxLength={2000}
                required={action !== 'validar'}
                disabled={busy || conflict}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <label className="v4-st-checkbox-row">
              <input
                type="checkbox"
                checked={confirmed}
                required
                disabled={busy || conflict}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              <span>Confirmo esta decisão sobre a ocorrência.</span>
            </label>
            <ErrorNotice message={error} />
            <div className="v4-dialog-actions">
              <button
                type="button"
                className="v4-doe-btn-outline"
                disabled={busy}
                onClick={() => (conflict ? void refresh() : setAction(null))}
              >
                {conflict ? 'Voltar à ocorrência' : 'Cancelar'}
              </button>
              {!conflict && (
                <button
                  type="submit"
                  className={action === 'descartar' ? 'v4-btn-danger-solid' : 'v4-doe-btn-primary'}
                  disabled={busy || !confirmed || (action !== 'validar' && !note.trim())}
                >
                  {busy
                    ? 'Registrando…'
                    : `Confirmar ${action === 'validar' ? 'validação' : action === 'descartar' ? 'descarte' : 'reabertura'}`}
                </button>
              )}
            </div>
          </form>
        </V4Dialog>
      )}
    </section>
  );
}
