import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { ErrorNotice } from '../components/Interface';
import { usePagedSearch } from '../components/usePagedSearch';
import PaginationBar, { usePagination } from '../components/PaginationBar';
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
      <strong>
        {day.total === 0
          ? '0 ocorrências'
          : day.total !== null
            ? day.total + (day.total === 1 ? ' ocorrência' : ' ocorrências')
            : day.partial
              ? 'Nenhum alerta recebido'
              : 'Sem total confirmado'}
      </strong>
      {day.total === 0 && (
        <small style={{ color: 'var(--v4-on-surface-variant)' }}>Nas edições analisadas</small>
      )}
      {day.partial && (
        <small style={{ color: 'var(--v4-on-surface-variant)' }}>Análise parcial</small>
      )}
      {day.interrupted && (
        <small style={{ color: 'var(--v4-on-surface-variant)' }}>Análise interrompida</small>
      )}
      {day.unlocated && (
        <small style={{ color: 'var(--v4-on-surface-variant)' }}>Edição não localizada</small>
      )}
      {day.awaiting && !day.partial && !day.interrupted && !day.unlocated && (
        <small style={{ color: 'var(--v4-on-surface-variant)' }}>
          Resultado ainda não informado
        </small>
      )}
    </div>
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
    <section
      className="v4-doe-day-panel doe-day-detail"
      aria-label={`Publicações de ${displayDate(day.date)}`}
    >
      <h3 style={{ margin: 0, fontSize: '15px' }}>Publicações de {displayDate(day.date)}</h3>
      <ErrorNotice message={error} />
      {!detail && !error && <p role="status">Carregando publicações…</p>}
      {detail && (
        <>
          {detail.documents.length ? (
            <ul className="v4-doe-day-docs doe-day-documents">
              {detail.documents.map((document, index) => (
                <li key={index}>
                  <strong>Publicação {index + 1}</strong>
                  <span style={{ color: 'var(--v4-on-surface-variant)' }}>
                    Edição não identificada ·{' '}
                    {document.partial
                      ? 'Análise parcial'
                      : (documentStatus[document.status] ?? 'Sem resultado confirmado')}
                  </span>
                  {document.source && (
                    <a
                      className="v4-doe-source-link"
                      style={{ width: 'fit-content' }}
                      href={document.source}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        picture_as_pdf
                      </span>
                      <span>Abrir PDF oficial</span>
                    </a>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p style={{ margin: 0, color: 'var(--v4-on-surface-variant)' }}>
              Nenhuma publicação identificada para este dia.
            </p>
          )}

          {day.people.length > 0 && (
            <div className="doe-day-people">
              <strong style={{ fontSize: '13px' }}>Abrir alertas por pessoa</strong>
              <ul className="v4-doe-people-pills">
                {day.people.map((person) => (
                  <li key={person}>
                    <button
                      type="button"
                      className="v4-doe-person-pill"
                      onClick={() => onAlerts({ date: day.date, person })}
                    >
                      {person}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button
              type="button"
              className="v4-doe-btn-primary"
              onClick={() => onAlerts({ date: day.date })}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                notifications_active
              </span>
              <span>Alertas do dia</span>
            </button>

            {detail.reviews.total > 0 && (
              <button
                type="button"
                className="v4-doe-btn-outline"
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

            <button type="button" className="v4-doe-btn-outline" onClick={onExecution}>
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
  const history = usePagedSearch<Day>('/api/monitoramento-doe/dias?' + period, 0, 100);
  const daysPag = usePagination(history.items, [period], 10);

  return (
    <section
      className="doe-history"
      aria-label="Histórico do DOE por publicação"
      style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
    >
      <div className="v4-doe-control-card">
        <form
          className="v4-doe-period-form doe-history-period"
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
          <div className="v4-doe-filter-field" style={{ minWidth: '185px' }}>
            <label htmlFor="doe-hist-start">Data da publicação, de</label>
            <input
              id="doe-hist-start"
              className="v4-doe-date"
              type="date"
              value={start}
              max={end || undefined}
              onChange={(e) => setStart(e.target.value)}
            />
          </div>

          <div className="v4-doe-filter-field" style={{ minWidth: '185px' }}>
            <label htmlFor="doe-hist-end">Até (opcional)</label>
            <input
              id="doe-hist-end"
              className="v4-doe-date"
              type="date"
              value={end}
              min={start || undefined}
              onChange={(e) => setEnd(e.target.value)}
            />
          </div>

          <button className="v4-doe-btn-primary" type="submit" style={{ height: '38px' }}>
            <span className="material-symbols-outlined" aria-hidden="true">
              search
            </span>
            <span>Consultar</span>
          </button>

          <button
            className="v4-doe-btn-outline"
            type="button"
            style={{ height: '38px' }}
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
      </div>

      <ErrorNotice message={history.error} />

      {history.items.length > 0 && (
        <div className="v4-table-card doe-history-table">
          <div className="v4-doe-table-scroll">
            <table aria-label="Publicações do DOE por dia">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Edição extra</th>
                  <th>Ocorrências</th>
                  <th>Pessoas</th>
                </tr>
              </thead>
              {daysPag.pageItems.map((day) => {
                const open = selected === day.date;
                const allNames = expandedNames === day.date;
                return (
                  <tbody key={day.date}>
                    <tr>
                      <th scope="row" style={{ padding: '14px 16px', textAlign: 'left' }}>
                        <button
                          type="button"
                          className="v4-doe-btn-outline"
                          aria-expanded={open}
                          onClick={() => setSelected(open ? null : day.date)}
                          style={{ padding: '5px 10px', fontFamily: 'var(--v4-font-mono)' }}
                        >
                          <span>{displayDate(day.date)}</span>
                          <span className="material-symbols-outlined" aria-hidden="true">
                            {open ? 'expand_less' : 'expand_more'}
                          </span>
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
                            type="button"
                            className="text-button doe-history-names"
                            style={{ marginLeft: '8px' }}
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
                        <td colSpan={4} style={{ padding: 0 }}>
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
        </div>
      )}

      {history.loading && <p role="status">Carregando histórico…</p>}

      {!history.loading && !history.error && !history.items.length && (
        <div className="v4-empty-card">
          <span className="material-symbols-outlined" aria-hidden="true">
            calendar_today
          </span>
          <p style={{ margin: 0 }}>
            Nenhum resultado recebido. Selecione uma data para consultar o dia.
          </p>
        </div>
      )}

      <PaginationBar
        variant="card"
        page={daysPag.page}
        total={daysPag.total}
        onPageChange={daysPag.setPage}
        emptyText="Nenhum dia registrado"
        hasMore={history.nextOffset !== null}
        loadingMore={history.loading}
        onLoadMore={history.loadMore}
      />

      <section
        className="doe-history-execution"
        aria-label="Detalhes técnicos"
        style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
      >
        <div>
          <button
            ref={executionButton}
            type="button"
            className="v4-doe-btn-outline"
            aria-expanded={execution !== null}
            onClick={() => setExecution(execution === null ? '' : null)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              terminal
            </span>
            <span>Detalhes da execução</span>
          </button>
        </div>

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
