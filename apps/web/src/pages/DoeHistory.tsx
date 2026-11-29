import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { Empty, ErrorNotice } from '../components/Interface';
import { usePagedSearch } from '../components/usePagedSearch';
import { PageFilters } from '../components/WorkspaceLayout';
import DoeMonitor from './DoeMonitor';
import DoeMonitorReviews from './DoeMonitorReviews';

export type PublicationFilter = { date: string; person?: string };
type Day = {
  date: string;
  extra: 'sim' | 'nao' | 'nao_verificada';
  people: string[];
  total: number | null;
  partial: boolean;
  interrupted: boolean;
  unlocated: boolean;
  awaiting: boolean;
};
type DayDetail = {
  documents: { source: string | null; status: string; partial: boolean }[];
  reviews: { total: number; pending: number };
};
const displayDate = (date: string) => date.split('-').reverse().join('/');
const extraLabel = { sim: 'Sim', nao: 'Não', nao_verificada: 'Não verificada' };
const documentStatus: Record<string, string> = {
  localizado: 'Localizada',
  andamento: 'Análise em andamento',
  interrompida: 'Análise interrompida',
  concluida: 'Análise concluída',
  nao_localizada: 'Não localizada pelo monitor',
  atencao: 'Sem resultado confirmado',
  recebida: 'Com alertas recebidos',
};

function DayResult({ day }: { day: Day }) {
  return (
    <>
      <strong>
        {day.total === 0
          ? '0 ocorrências'
          : day.total !== null
            ? day.total + (day.total === 1 ? ' ocorrência' : ' ocorrências')
            : day.partial
              ? 'Nenhum alerta recebido'
              : 'Sem total confirmado'}
      </strong>
      {day.total === 0 && <small>Nas edições analisadas</small>}
      {day.partial && <small>Análise parcial</small>}
      {day.interrupted && <small>Análise interrompida</small>}
      {day.unlocated && <small>Edição não localizada</small>}
      {day.awaiting && !day.partial && !day.interrupted && !day.unlocated && (
        <small>Resultado ainda não informado</small>
      )}
    </>
  );
}

function PublicationDay({
  day,
  onAlerts,
  onExecution,
}: {
  day: Day;
  onAlerts: (filter: PublicationFilter) => void;
  onExecution: () => void;
}) {
  const [detail, setDetail] = useState<DayDetail | null>(null);
  const [error, setError] = useState('');
  const [showReviews, setShowReviews] = useState(false);
  useEffect(() => {
    let active = true;
    api<DayDetail>(`/api/monitoramento-doe/dias/${day.date}`)
      .then((data) => {
        if (active) setDetail(data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [day.date]);
  return (
    <section className="doe-day-detail" aria-label={`Publicações de ${displayDate(day.date)}`}>
      <h3>Publicações de {displayDate(day.date)}</h3>
      <ErrorNotice message={error} />
      {!detail && !error && <p role="status">Carregando publicações…</p>}
      {detail && (
        <>
          {detail.documents.length ? (
            <ul className="doe-day-documents">
              {detail.documents.map((document, index) => (
                <li key={index}>
                  <strong>Publicação {index + 1}</strong>
                  <span>
                    Edição não identificada ·{' '}
                    {document.partial
                      ? 'Análise parcial'
                      : (documentStatus[document.status] ?? 'Sem resultado confirmado')}
                  </span>
                  {document.source && (
                    <a href={document.source} target="_blank" rel="noopener noreferrer">
                      Abrir PDF oficial
                    </a>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p>Nenhuma publicação identificada para este dia.</p>
          )}
          {day.people.length > 0 && (
            <div className="doe-day-people">
              <strong>Abrir alertas por pessoa</strong>
              <ul>
                {day.people.map((person) => (
                  <li key={person}>
                    <button
                      className="text-button"
                      onClick={() => onAlerts({ date: day.date, person })}
                    >
                      {person}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="form-actions">
            <button className="secondary" onClick={() => onAlerts({ date: day.date })}>
              Alertas do dia
            </button>
            {detail.reviews.total > 0 && (
              <button
                className="secondary"
                aria-expanded={showReviews}
                onClick={() => setShowReviews(!showReviews)}
              >
                {detail.reviews.pending === 0
                  ? 'Ver conferências'
                  : detail.reviews.pending === 1
                    ? '1 caso para conferência'
                    : `${detail.reviews.pending} casos para conferência`}
              </button>
            )}
            <button className="text-button" onClick={onExecution}>
              Detalhes da execução deste dia
            </button>
          </div>
          {showReviews && (
            <DoeMonitorReviews
              date={day.date}
              onComplete={() =>
                setDetail(
                  (current) =>
                    current && {
                      ...current,
                      reviews: {
                        ...current.reviews,
                        pending: Math.max(0, current.reviews.pending - 1),
                      },
                    },
                )
              }
            />
          )}
        </>
      )}
    </section>
  );
}

export default function DoeHistory({
  active,
  onAlerts,
  onDocument,
}: {
  active: boolean;
  onAlerts: (filter: PublicationFilter) => void;
  onDocument: (hash: string) => void;
}) {
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [period, setPeriod] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [expandedNames, setExpandedNames] = useState<string | null>(null);
  const [execution, setExecution] = useState<string | null>(null);
  const executionButton = useRef<HTMLButtonElement>(null);
  const history = usePagedSearch<Day>('/api/monitoramento-doe/dias?' + period);
  return (
    <section className="doe-history" aria-label="Histórico do DOE por publicação">
      {active && (
        <PageFilters>
          <form
            className="doe-history-period"
            onSubmit={(event) => {
              event.preventDefault();
              const first = start || end;
              const last = end || start;
              setSelected(null);
              setExpandedNames(null);
              setExecution(null);
              setPeriod(first ? new URLSearchParams({ de: first, ate: last }).toString() : '');
            }}
          >
            <label>
              Data da publicação, de
              <input
                type="date"
                value={start}
                max={end || undefined}
                onChange={(e) => setStart(e.target.value)}
              />
            </label>
            <label>
              Até (opcional)
              <input
                type="date"
                value={end}
                min={start || undefined}
                onChange={(e) => setEnd(e.target.value)}
              />
            </label>
            <button className="primary" type="submit">
              Consultar
            </button>
            <button
              className="text-button"
              type="button"
              onClick={() => {
                setStart('');
                setEnd('');
                setPeriod('');
                setSelected(null);
                setExpandedNames(null);
                setExecution(null);
              }}
            >
              Limpar período
            </button>
          </form>
        </PageFilters>
      )}
      <ErrorNotice message={history.error} />
      {history.items.length > 0 && (
        <div className="doe-history-table panel">
          <table aria-label="Publicações do DOE por dia">
            <thead>
              <tr>
                <th>Data</th>
                <th>Edição extra</th>
                <th>Ocorrências</th>
                <th>Pessoas</th>
              </tr>
            </thead>
            {history.items.map((day) => {
              const open = selected === day.date;
              const allNames = expandedNames === day.date;
              return (
                <tbody key={day.date}>
                  <tr>
                    <th scope="row">
                      <button
                        className="text-button"
                        aria-expanded={open}
                        onClick={() => setSelected(open ? null : day.date)}
                      >
                        {displayDate(day.date)}
                      </button>
                    </th>
                    <td
                      data-column="Edição extra"
                      title="O monitor ainda não informa se houve edição extra."
                    >
                      {extraLabel[day.extra]}
                    </td>
                    <td data-column="Ocorrências">
                      <DayResult day={day} />
                    </td>
                    <td data-column="Pessoas">
                      {day.people.slice(0, allNames ? undefined : 3).join(', ') || '—'}
                      {day.people.length > 3 && (
                        <button
                          className="text-button doe-history-names"
                          aria-label={`${allNames ? 'Recolher nomes' : 'Ver todos os nomes'} de ${displayDate(day.date)}`}
                          aria-expanded={allNames}
                          onClick={() => setExpandedNames(allNames ? null : day.date)}
                        >
                          {allNames ? 'Recolher' : 'Ver todos'}
                        </button>
                      )}
                    </td>
                  </tr>
                  {open && (
                    <tr className="doe-history-expanded">
                      <td colSpan={4}>
                        <PublicationDay
                          day={day}
                          onAlerts={onAlerts}
                          onExecution={() => {
                            setExecution(day.date);
                            executionButton.current?.focus();
                          }}
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              );
            })}
          </table>
        </div>
      )}
      {history.loading && <p role="status">Carregando histórico…</p>}
      {!history.loading && !history.error && !history.items.length && (
        <Empty>Nenhum resultado recebido. Selecione uma data para consultar o dia.</Empty>
      )}
      {history.nextOffset !== null && (
        <button className="secondary" disabled={history.loading} onClick={history.loadMore}>
          Carregar mais dias
        </button>
      )}
      <section className="doe-history-execution" aria-label="Detalhes técnicos">
        <button
          ref={executionButton}
          className="text-button"
          aria-expanded={execution !== null}
          onClick={() => setExecution(execution === null ? '' : null)}
        >
          Detalhes da execução
        </button>
        {active && execution !== null && (
          <DoeMonitor
            key={execution}
            publicationDate={execution || undefined}
            onAlerts={onDocument}
          />
        )}
      </section>
    </section>
  );
}
