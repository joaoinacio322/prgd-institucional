import { useState } from 'react';
import { api } from '../api';
import { ErrorNotice, Success, formatDate, inputValue } from '../components/Interface';
import { usePagedSearch } from '../components/usePagedSearch';

type Review = {
  id: string;
  payload: {
    documento: { fonte: string };
    motivo: string;
    segmentos: { pagina: number; coluna?: number; trechoLiteral: string }[];
  };
  conclusao: { autor: string; em: string; observacao: string } | null;
};

export default function DoeMonitorReviews({
  runId,
  hash,
  reported,
  date,
  onComplete,
}: (
  | { runId: string; hash: string; reported: number | null; date?: never }
  | { date: string; runId?: never; hash?: never; reported?: never }
) & { onComplete?: () => void }) {
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const result = usePagedSearch<Review, { total: number; concluidas: number }>(
    date
      ? `/api/monitoramento-doe/dias/${date}/revisoes`
      : `/api/monitoramento-doe/execucoes/${runId}/publicacoes/${hash}/revisoes`,
    revision,
  );
  const counts = result.meta;

  async function complete(id: string, form: FormData) {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await api(`/api/monitoramento-doe/revisoes/${id}/concluir`, {
        observacao: inputValue(form, 'observacao'),
      });
      setSelected(null);
      setRevision((value) => value + 1);
      setSuccess('Conferência registrada.');
      onComplete?.();
    } catch (e) {
      setError((e as Error).message);
      setRevision((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label="Conferência manual"
      style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
    >
      <h4 style={{ margin: 0, fontSize: '15px' }}>Conferência manual</h4>
      <ErrorNotice message={result.error || error} />
      <Success message={success} />
      {result.loading && !counts && <p role="status">Carregando casos de conferência…</p>}
      {counts && (
        <>
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--v4-on-surface-variant)' }}>
            {counts.total} recebidos · {counts.total - counts.concluidas} pendentes ·{' '}
            {counts.concluidas} concluídos
          </p>
          {(reported ?? 0) > counts.total && (
            <p className="notice">
              O monitor informou {reported} revisões. Parte dos detalhes ainda não chegou ao PRGD.
            </p>
          )}
          {counts.total === 0 && <p style={{ margin: 0 }}>Nenhum caso detalhado recebido.</p>}
        </>
      )}
      {result.items.map(({ id, payload, conclusao }) => (
        <article className="v4-doe-monitor-card" key={id}>
          <h5 style={{ margin: 0, fontSize: '14px' }}>
            {conclusao ? 'Conferência concluída' : 'Conferência pendente'}
          </h5>
          <p style={{ margin: 0, fontSize: '13.5px' }}>
            <strong>Motivo da dúvida:</strong> {payload.motivo}
          </p>
          {payload.segmentos.map((segment, index) => (
            <div key={index} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <a
                  className="v4-doe-source-link"
                  href={payload.documento.fonte + '#page=' + segment.pagina}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    picture_as_pdf
                  </span>
                  <span>Abrir PDF oficial na página {segment.pagina}</span>
                </a>
                {segment.coluna && (
                  <span style={{ fontSize: '12.5px', color: 'var(--v4-on-surface-variant)' }}>
                    Coluna {segment.coluna}
                  </span>
                )}
              </div>
              <blockquote className="v4-doe-excerpt">{segment.trechoLiteral}</blockquote>
            </div>
          ))}
          {conclusao ? (
            <div className="v4-doe-decision-item">
              <strong>
                Registrada por {conclusao.autor} em {formatDate(conclusao.em)}.
              </strong>
              {conclusao.observacao && <span>{conclusao.observacao}</span>}
            </div>
          ) : selected === id ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void complete(id, new FormData(e.currentTarget));
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
            >
              <label className="v4-form-field">
                Observação (opcional)
                <textarea
                  className="v4-field-input"
                  name="observacao"
                  maxLength={500}
                  rows={2}
                  disabled={busy}
                />
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="v4-doe-btn-outline"
                  disabled={busy}
                  onClick={() => setSelected(null)}
                >
                  Cancelar
                </button>
                <button type="submit" className="v4-doe-btn-primary" disabled={busy}>
                  {busy ? 'Salvando…' : 'Confirmar conclusão'}
                </button>
              </div>
            </form>
          ) : (
            <div>
              <button
                type="button"
                className="v4-doe-btn-outline"
                disabled={busy}
                onClick={() => setSelected(id)}
              >
                Registrar conclusão
              </button>
            </div>
          )}
        </article>
      ))}
      {result.nextOffset !== null && (
        <button
          type="button"
          className="v4-doe-btn-outline"
          style={{ width: 'fit-content' }}
          onClick={result.loadMore}
          disabled={result.loading || busy}
        >
          Carregar mais casos
        </button>
      )}
    </section>
  );
}
