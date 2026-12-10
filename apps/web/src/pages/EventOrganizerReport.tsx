import { useEffect, useState } from 'react';
import { api, printAttendance } from '../api';
import { Empty, ErrorNotice } from '../components/Interface';

type Report = {
  event: { id: string; title: string };
  totals: { registered: number; present: number; absent: number | null; cancelled: number };
  organizations: {
    id: string;
    name: string;
    registered: number;
    present: number;
    absent: number | null;
    cancelled: number;
  }[];
};

export default function EventOrganizerReport({ eventId }: { eventId: string }) {
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [printError, setPrintError] = useState('');
  useEffect(() => {
    let active = true;
    setError('');
    api<Report>('/api/eventos/' + eventId + '/relatorios')
      .then((data) => {
        if (active) setReport(data);
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [eventId, revision]);

  function downloadCsv() {
    if (!report) return;
    const quote = (value: string | number | null) => {
      const content = String(value ?? 'Pendente');
      const safe = /^[=+@\-\t\r\n]/.test(content) ? "'" + content : content;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    const lines = [
      ['Órgão', 'Inscritos', 'Presentes', 'Ausentes', 'Cancelados'],
      ...report.organizations.map((row) => [
        row.name,
        row.registered,
        row.present,
        row.absent,
        row.cancelled,
      ]),
    ].map((row) => row.map(quote).join(';'));
    const url = URL.createObjectURL(
      new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'prgd-relatorio-evento-' + eventId + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="event-organizer-overview" aria-label="Relatórios do evento">
      <div className="section-heading">
        <h2>Relatórios</h2>
        <div>
          <button
            className="secondary"
            type="button"
            onClick={() => setRevision((value) => value + 1)}
          >
            Atualizar
          </button>{' '}
          <button className="secondary" type="button" disabled={!report} onClick={downloadCsv}>
            Exportar CSV
          </button>{' '}
          <button
            className="secondary"
            type="button"
            disabled={!report}
            onClick={() => {
              setPrintError('');
              void printAttendance({ eventId }).catch((cause: Error) =>
                setPrintError(cause.message),
              );
            }}
          >
            Imprimir / PDF detalhado
          </button>
        </div>
      </div>
      <ErrorNotice message={error} />
      <ErrorNotice message={printError} />
      {!report && !error && <p role="status">Carregando relatório…</p>}
      {report && (
        <>
          <p className="field-help">
            Ausentes aparecem após o encerramento do evento. Cancelamentos ficam separados das
            inscrições confirmadas.
          </p>
          <div className="organizer-stat-grid">
            <article>
              <strong>{report.totals.registered}</strong>
              <span>Inscritos</span>
            </article>
            <article>
              <strong>{report.totals.present}</strong>
              <span>Presentes</span>
            </article>
            <article>
              <strong>{report.totals.absent ?? '—'}</strong>
              <span>Ausentes</span>
            </article>
            <article>
              <strong>{report.totals.cancelled}</strong>
              <span>Cancelados</span>
            </article>
          </div>
          {report.organizations.length === 0 ? (
            <Empty>Nenhuma inscrição neste evento.</Empty>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Órgão</th>
                    <th>Inscritos</th>
                    <th>Presentes</th>
                    <th>Ausentes</th>
                    <th>Cancelados</th>
                  </tr>
                </thead>
                <tbody>
                  {report.organizations.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{row.name}</th>
                      <td>{row.registered}</td>
                      <td>{row.present}</td>
                      <td>{row.absent ?? '—'}</td>
                      <td>{row.cancelled}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
