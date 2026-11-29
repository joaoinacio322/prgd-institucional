import { useState } from 'react';
import { api } from '../api';
import { ErrorNotice, Form, Success, formatDate, inputValue } from '../components/Interface';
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
    <section aria-label="Conferência manual">
      <h4>Conferência manual</h4>
      <ErrorNotice message={result.error || error} />
      <Success message={success} />
      {result.loading && !counts && <p role="status">Carregando casos de conferência…</p>}
      {counts && (
        <>
          <p>
            {counts.total} recebidos · {counts.total - counts.concluidas} pendentes ·{' '}
            {counts.concluidas} concluídos
          </p>
          {(reported ?? 0) > counts.total && (
            <p className="notice">
              O monitor informou {reported} revisões. Parte dos detalhes ainda não chegou ao PRGD.
            </p>
          )}
          {counts.total === 0 && <p>Nenhum caso detalhado recebido.</p>}
        </>
      )}
      {result.items.map(({ id, payload, conclusao }) => (
        <article className="panel" key={id}>
          <h5>{conclusao ? 'Conferência concluída' : 'Conferência pendente'}</h5>
          <p>
            <strong>Motivo da dúvida</strong> {payload.motivo}
          </p>
          {payload.segmentos.map((segment, index) => (
            <div key={index}>
              <a
                href={payload.documento.fonte + '#page=' + segment.pagina}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
              >
                Abrir PDF oficial na página {segment.pagina}
              </a>
              {segment.coluna && <span> · Coluna {segment.coluna}</span>}
              <blockquote style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {segment.trechoLiteral}
              </blockquote>
            </div>
          ))}
          {conclusao ? (
            <>
              <p>
                Registrada por {conclusao.autor} em {formatDate(conclusao.em)}.
              </p>
              {conclusao.observacao && <p>{conclusao.observacao}</p>}
            </>
          ) : selected === id ? (
            <Form
              busy={busy}
              onSubmit={(form) => complete(id, form)}
              submitLabel="Confirmar conclusão"
            >
              <label>
                Observação (opcional)
                <textarea name="observacao" maxLength={500} rows={2} />
              </label>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setSelected(null)}
              >
                Cancelar
              </button>
            </Form>
          ) : (
            <button className="secondary" disabled={busy} onClick={() => setSelected(id)}>
              Registrar conclusão
            </button>
          )}
        </article>
      ))}
      {result.nextOffset !== null && (
        <button className="secondary" onClick={result.loadMore} disabled={result.loading || busy}>
          Carregar mais casos
        </button>
      )}
    </section>
  );
}
