import '../components/custom-export-modal.css';

export type RegistrationsPdfPreviewData = {
  event: {
    id: string;
    title: string;
    startsAt: string;
    location: string;
  };
  filters: {
    attendanceFilter: 'all' | 'present' | 'absent';
    attendanceLabel: string;
    sortBy: string;
    sortLabel: string;
    groupByOrganization: boolean;
  };
  summary: {
    total: number;
    filteredCount: number;
    present: number;
    absent: number;
    attendanceRate: number;
  };
  columns: Array<{ key: string; label: string }>;
  groups: Array<{
    organizationCode: string;
    organizationName: string;
    rows: Array<Record<string, string>>;
  }>;
};

export default function EventRegistrationsPdfPreview({
  preview,
  downloading = false,
  onBack,
  onDownloadPdf,
}: {
  preview: RegistrationsPdfPreviewData;
  downloading?: boolean;
  onBack: () => void;
  onDownloadPdf: () => void | Promise<void>;
}) {
  const dateText = new Date(preview.event.startsAt).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="v4-pdf-page">
      <div className="v4-pdf-topbar">
        <button type="button" className="v4-pv-btn-outline" onClick={onBack}>
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar aos inscritos</span>
        </button>

        <button
          type="button"
          className="v4-pv-btn-primary"
          disabled={downloading}
          onClick={() => void onDownloadPdf()}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            picture_as_pdf
          </span>
          <span>{downloading ? 'Gerando PDF…' : 'Baixar PDF'}</span>
        </button>
      </div>

      <article className="v4-pdf-sheet" aria-label="Prévia do PDF institucional da lista de inscritos">
        <header className="v4-pdf-banner">
          <div>
            <span className="v4-pdf-banner-eyebrow">
              Governo de Pernambuco · ATI/PE · Gerência de Relacionamento do Governo Digital
            </span>
            <h1>{preview.event.title}</h1>
          </div>
          <span style={{ fontSize: '13px', opacity: 0.9 }}>
            {dateText} · {preview.event.location}
          </span>
        </header>

        <div className="v4-pdf-body">
          <div className="v4-pdf-meta-strip">
            <div className="v4-pdf-chips">
              <span className="v4-pdf-chip">{preview.filters.attendanceLabel}</span>
              <span className="v4-pdf-chip">{preview.filters.sortLabel}</span>
              <span className="v4-pdf-chip">
                {preview.filters.groupByOrganization ? 'Agrupado por órgão' : 'Lista única'}
              </span>
            </div>

            <div className="v4-pdf-kpis">
              <span>
                Exibindo <strong>{preview.summary.filteredCount}</strong> de{' '}
                <strong>{preview.summary.total}</strong>
              </span>
              <span>
                Presentes: <strong>{preview.summary.present}</strong> ({preview.summary.attendanceRate}
                %)
              </span>
              <span>
                Não presentes: <strong>{preview.summary.absent}</strong>
              </span>
            </div>
          </div>

          {preview.groups.length === 0 ? (
            <p style={{ color: '#5b6982', fontSize: '13.5px' }}>
              Nenhum inscrito encontrado para os filtros selecionados.
            </p>
          ) : (
            preview.groups.map((g) => (
              <section key={g.organizationCode + g.organizationName} className="v4-pdf-group">
                {preview.filters.groupByOrganization && (
                  <h2>
                    {g.organizationCode} — {g.organizationName} ({g.rows.length}{' '}
                    {g.rows.length === 1 ? 'inscrito' : 'inscritos'})
                  </h2>
                )}
                <div className="v4-pdf-table-wrap">
                  <table className="v4-pdf-table">
                    <thead>
                      <tr>
                        {preview.columns.map((col) => (
                          <th key={col.key}>{col.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {g.rows.map((row, idx) => (
                        <tr key={idx}>
                          {preview.columns.map((col) => (
                            <td key={col.key}>{row[col.key] || '—'}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))
          )}
        </div>
      </article>
    </div>
  );
}
