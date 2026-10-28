export type AttendanceCounts = {
  registered: number;
  present: number;
  absent: number;
  pending: number;
  cancelled: number;
};
export type AttendanceGroup = AttendanceCounts & { id: string; label: string };
export type AttendanceChartsData = {
  events: AttendanceGroup[];
  organizations: AttendanceGroup[];
  sectors: AttendanceGroup[];
};
const series = [
  ['registered', 'Inscritos', 'var(--chart-registered)'],
  ['present', 'Presentes', 'var(--chart-present)'],
  ['absent', 'Não presentes', 'var(--chart-absent)'],
  ['pending', 'Aguardando confirmação', 'var(--chart-pending)'],
] as const;
function Bars({ groups, title }: { groups: AttendanceGroup[]; title: string }) {
  const max = Math.max(1, ...groups.map((g) => g.registered));
  return (
    <section className="attendance-chart panel" aria-label={title}>
      <h3>{title}</h3>
      {!groups.length && <p>Nenhuma inscrição encontrada com estes filtros.</p>}
      <div className="attendance-chart-scroll" tabIndex={groups.length > 3 ? 0 : undefined}>
        {groups.map((g) => (
          <div className="attendance-chart-group" key={g.id}>
            <h4>{g.label}</h4>
            <div
              role="img"
              aria-label={`${g.label}: ${g.registered} inscritos, ${g.present} presentes, ${g.absent} não presentes, ${g.pending} aguardando confirmação`}
            >
              {series.map(([key, label, color]) => (
                <div className="attendance-chart-row" key={key} aria-hidden="true">
                  <span>{label}</span>
                  <svg viewBox="0 0 100 20" preserveAspectRatio="none">
                    <rect width={(g[key] / max) * 100} height="20" rx="1" fill={color} />
                  </svg>
                  <strong>{g[key]}</strong>
                </div>
              ))}
            </div>
            <small>
              {g.cancelled} inscrições canceladas ·{' '}
              {g.registered
                ? ((g.present / g.registered) * 100).toLocaleString('pt-BR', {
                    maximumFractionDigits: 1,
                  })
                : 0}
              % de participação
            </small>
          </div>
        ))}
      </div>
    </section>
  );
}
export default function AttendanceCharts({
  totals,
  charts,
  eventTitle,
}: {
  totals: AttendanceCounts;
  charts: AttendanceChartsData;
  eventTitle?: string;
}) {
  return (
    <section className="attendance-analytics" aria-label="Gráficos de participação">
      <h2>Indicadores de participação</h2>
      <p>
        Os gráficos seguem todos os filtros do relatório e incluem todas as páginas. Inscritos são
        inscrições confirmadas; canceladas ficam separadas. Antes do encerramento, quem ainda não
        confirmou aparece como aguardando confirmação.
      </p>
      <div className="attendance-chart-grid">
        <Bars
          title="Resumo de participação"
          groups={[
            { id: 'total', label: eventTitle ?? 'Todos os eventos selecionados', ...totals },
          ]}
        />
        <Bars
          title={eventTitle ? 'Participação por órgão' : 'Participação por evento'}
          groups={eventTitle ? charts.organizations : charts.events}
        />
        {eventTitle && <Bars title="Participação por setor" groups={charts.sectors} />}
      </div>
    </section>
  );
}
