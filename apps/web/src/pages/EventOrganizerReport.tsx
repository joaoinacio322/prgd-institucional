import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import atiLogo from '../assets/ati-logo.png';
import { ErrorNotice } from '../components/Interface';
import './reports-v4.css';

export type FullEventReportData = {
  emissionCode: string;
  emittedAt: string;
  event: {
    id: string;
    title: string;
    description: string;
    location: string;
    venueAddress: string | null;
    capacity: number;
    status: string;
    audience: string;
    eventFormat: string;
    organizerName: string;
    organizerLogo: string | null;
    days: Array<{ startsAt: string; endsAt: string }>;
    startsAt: string;
    endsAt: string;
  };
  totals: {
    registered: number;
    present: number;
    notPresent: number;
    cancelled: number;
    sameDay: number;
    sameDayPresent: number;
    organizationsRegistered: number;
    organizationsPresent: number;
    attendanceRate: number;
    occupancyRate: number;
    orgCoverageRate: number;
  };
  organizations: Array<{
    id: string;
    name: string;
    code: string;
    registered: number;
    present: number;
    notPresent: number;
    sameDay: number;
    cancelled: number;
    attendanceRate: number;
  }>;
  checkinSlots: Array<{
    key: string;
    label: string;
    sortKey: number;
    prior: number;
    sameDay: number;
  }>;
  peakSlot: string | null;
  profileBasis: 'present' | 'registered';
  jobProfiles: Array<{
    label: string;
    count: number;
    percentage: number;
  }>;
  presentParticipants: Array<{
    registrationId: string;
    fullName: string;
    workEmail: string;
    organizationCode: string;
    organizationName: string;
    sectorName: string;
    jobTitle: string;
    attendedAt: string;
  }>;
};

const FORMAT_LABELS: Record<string, string> = {
  presencial: 'Presencial',
  hibrido: 'Híbrido',
  online: 'Online',
};

const shortDateFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

function fmtPct(v: number) {
  return `${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

function niceAxisMax(maxVal: number, ticks = 5): number {
  if (maxVal <= ticks) return ticks;
  const step = Math.ceil(maxVal / ticks);
  const mag = Math.pow(10, Math.floor(Math.log10(step)));
  const niceStep = Math.ceil(step / mag) * mag;
  return niceStep * ticks;
}

function shortLabel(text: string, max = 14) {
  const clean = text.trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

const PROFILE_COLORS = [
  'var(--v4-rep-series-navy)',
  'var(--v4-rep-series-teal)',
  '#6366F1',
  '#14B8A6',
];

export default function EventOrganizerReport({ eventId }: { eventId: string }) {
  const [report, setReport] = useState<FullEventReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Export PDF Customization Modal state (7 Stitch checkboxes)
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [includeHeader, setIncludeHeader] = useState(true);
  const [includeKpis, setIncludeKpis] = useState(true);
  const [includeOrgCoverage, setIncludeOrgCoverage] = useState(true);
  const [includeOrgRanking, setIncludeOrgRanking] = useState(true);
  const [includeOrgTable, setIncludeOrgTable] = useState(true);
  const [includeNominalList, setIncludeNominalList] = useState(false);
  const [includeFooter, setIncludeFooter] = useState(true);

  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);
  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3000);
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api<FullEventReportData>(`/api/eventos/${eventId}/relatorio-completo`)
      .then((data) => {
        if (active) setReport(data);
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message || 'Não foi possível carregar o relatório do evento.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [eventId]);

  const pdfPreviewUrl = useMemo(() => {
    const params = new URLSearchParams({
      header: includeHeader ? '1' : '0',
      kpis: includeKpis ? '1' : '0',
      coverage: includeOrgCoverage ? '1' : '0',
      ranking: includeOrgRanking ? '1' : '0',
      table: includeOrgTable ? '1' : '0',
      nominal: includeNominalList ? '1' : '0',
      footer: includeFooter ? '1' : '0',
    });
    return `/relatorios/eventos/${eventId}/pdf?${params.toString()}`;
  }, [
    eventId,
    includeFooter,
    includeHeader,
    includeKpis,
    includeNominalList,
    includeOrgCoverage,
    includeOrgRanking,
    includeOrgTable,
  ]);

  function handleConfirmPdf(e: FormEvent) {
    e.preventDefault();
    setPdfModalOpen(false);
    showToast('Abrindo modelo de PDF institucional…');
    window.location.assign(pdfPreviewUrl);
  }

  const topOrgs = useMemo(() => (report ? report.organizations.slice(0, 6) : []), [report]);
  const orgYMax = useMemo(() => {
    const m = Math.max(0, ...topOrgs.map((o) => Math.max(o.registered, o.present, o.notPresent)));
    return niceAxisMax(m, 5);
  }, [topOrgs]);

  const slotData = useMemo(() => (report ? report.checkinSlots.slice(0, 5) : []), [report]);
  const slotYMax = useMemo(() => {
    const m = Math.max(0, ...slotData.map((s) => Math.max(s.prior, s.sameDay)));
    return niceAxisMax(m, 4);
  }, [slotData]);

  const profileYMax = useMemo(() => {
    const m = Math.max(0, ...(report?.jobProfiles ?? []).map((j) => j.count));
    return niceAxisMax(m, 4);
  }, [report]);

  if (loading && !report) {
    return (
      <div className="v4-rep-page">
        <div className="v4-rep-card" role="status">
          <p className="v4-rep-sub">Carregando relatório completo do evento…</p>
        </div>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="v4-rep-page">
        <a href="#relatorios" className="v4-rep-backlink">
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar para Relatórios</span>
        </a>
        <ErrorNotice message={error || 'Evento não encontrado.'} />
      </div>
    );
  }

  const { event, totals } = report;
  const absenceRate = totals.registered > 0 ? Math.max(0, Math.round((100 - totals.attendanceRate) * 10) / 10) : 0;
  const sameDayRate = totals.registered > 0 ? Math.round((totals.sameDay * 1000) / totals.registered) / 10 : 0;
  const orgsWithoutPresence = Math.max(0, totals.organizationsRegistered - totals.organizationsPresent);
  const orgAbsentRate =
    totals.organizationsRegistered > 0
      ? Math.max(0, Math.round((100 - totals.orgCoverageRate) * 10) / 10)
      : 0;
  const covCirc = 2 * Math.PI * 52; // 326.73
  const covArc =
    totals.organizationsRegistered > 0
      ? (totals.organizationsPresent / totals.organizationsRegistered) * covCirc
      : 0;
  const formattedDate = shortDateFmt.format(new Date(event.startsAt));

  return (
    <div className="v4-rep-page">
      {/* Contextual Back & Export Bar */}
      <div className="v4-rep-backbar">
        <a href="#relatorios" className="v4-rep-backlink">
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar para Relatórios</span>
        </a>

        <div className="v4-rep-actions">
          <a href="#participantes" className="v4-rep-btn-tonal">
            <span className="material-symbols-outlined" aria-hidden="true">
              groups
            </span>
            <span>Participantes e Perfis</span>
          </a>

          <a href={`/relatorios/eventos/${eventId}/pdf`} className="v4-rep-btn-outline">
            <span className="material-symbols-outlined" aria-hidden="true">
              visibility
            </span>
            <span>Visualizar modelo PDF</span>
          </a>

          <button
            type="button"
            className="v4-rep-btn-primary"
            onClick={() => setPdfModalOpen(true)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              picture_as_pdf
            </span>
            <span>Exportar PDF</span>
          </button>
        </div>
      </div>

      <ErrorNotice message={error} />

      {/* Event Institutional Header */}
      <section className="v4-rep-banner" aria-label="Cabeçalho institucional do evento">
        <div className="v4-rep-banner-left">
          <div className="v4-rep-banner-logo">
            <img
              src={event.organizerLogo || atiLogo}
              alt={`Organizador ${event.organizerName}`}
            />
          </div>
          <div className="v4-rep-banner-copy">
            <div className="v4-rep-banner-pills">
              <span className="v4-rep-banner-pill">Relatório completo do evento</span>
              <span className="v4-rep-banner-pill is-ghost">
                {FORMAT_LABELS[event.eventFormat] ?? 'Presencial'}
              </span>
            </div>
            <h1>{event.title}</h1>
            <p>
              Organizador: {event.organizerName} · {formattedDate} · {event.location}
            </p>
          </div>
        </div>

        <div className="v4-rep-banner-right">
          <span>Vagas ofertadas</span>
          <strong>
            {event.capacity} vagas · {fmtPct(totals.occupancyRate)} ocupação
          </strong>
        </div>
      </section>

      {/* 5-Metric KPI Strip */}
      <section className="v4-rep-kpi-grid is-5" aria-label="Indicadores do evento">
        <div className="v4-rep-kpi">
          <span className="v4-rep-kpi-label">Inscritos</span>
          <span className="v4-rep-kpi-val">{totals.registered}</span>
          <span className="v4-rep-kpi-meta">{fmtPct(totals.occupancyRate)} da capacidade</span>
        </div>

        <div className="v4-rep-kpi">
          <span className="v4-rep-kpi-label">Presentes</span>
          <span className="v4-rep-kpi-val is-primary">{totals.present}</span>
          <span className="v4-rep-kpi-meta is-primary">{fmtPct(totals.attendanceRate)} de presença</span>
        </div>

        <div className="v4-rep-kpi">
          <span className="v4-rep-kpi-label">Não presentes</span>
          <span className="v4-rep-kpi-val is-tertiary">{totals.notPresent}</span>
          <span className="v4-rep-kpi-meta">{fmtPct(absenceRate)} de ausência</span>
        </div>

        <div className="v4-rep-kpi">
          <span className="v4-rep-kpi-label">Inscritos no dia</span>
          <span className="v4-rep-kpi-val">{totals.sameDay}</span>
          <span className="v4-rep-kpi-meta">{fmtPct(sameDayRate)} credenciamento local</span>
        </div>

        <div className="v4-rep-kpi is-highlight">
          <span className="v4-rep-kpi-label">Órgãos participantes</span>
          <span className="v4-rep-kpi-val">
            {totals.organizationsPresent} / {totals.organizationsRegistered}
          </span>
          <span className="v4-rep-kpi-meta">{fmtPct(totals.orgCoverageRate)} dos órgãos inscritos</span>
        </div>
      </section>

      {/* Row 1 Charts: Ranking de Órgãos + Cobertura de Órgãos (7 + 5) */}
      <section className="v4-rep-charts-row">
        {/* Left (7 cols): Ranking de Órgãos */}
        <div className="v4-rep-card">
          <div className="v4-rep-card-head">
            <div>
              <h2>Ranking de órgãos com maior participação</h2>
              <p>Comparativo vertical de inscritos, presentes e ausentes por órgão.</p>
            </div>
            <span className="v4-rep-pill">
              {topOrgs.length > 0 ? `Top ${topOrgs.length} órgãos` : 'Sem órgãos'}
            </span>
          </div>

          <div className="v4-rep-legend">
            <span className="v4-rep-legend-item">
              <span className="v4-rep-swatch" style={{ backgroundColor: '#155EEF' }} />
              <span>Inscritos</span>
            </span>
            <span className="v4-rep-legend-item">
              <span className="v4-rep-swatch" style={{ backgroundColor: '#16A34A' }} />
              <span>Presentes</span>
            </span>
            <span className="v4-rep-legend-item">
              <span className="v4-rep-swatch" style={{ backgroundColor: '#DC2626' }} />
              <span>Ausentes</span>
            </span>
          </div>

          {topOrgs.length === 0 ? (
            <div className="v4-rep-empty-chart">
              Nenhuma inscrição confirmada registrada neste evento ainda.
            </div>
          ) : (
            <div className="v4-rep-svg-wrap">
              <svg
                viewBox="0 0 640 240"
                role="img"
                aria-label="Gráfico de barras verticais do ranking de órgãos: azul inscritos, verde presentes, vermelho ausentes"
              >
                {[0, 1, 2, 3, 4, 5].map((tick) => {
                  const y = 200 - tick * 35;
                  const val = Math.round((orgYMax * tick) / 5);
                  return (
                    <g key={tick}>
                      <line
                        x1="38"
                        y1={y}
                        x2="626"
                        y2={y}
                        className={tick === 0 ? 'v4-rep-svg-base' : 'v4-rep-svg-grid'}
                        strokeWidth={tick === 0 ? 1.2 : 1}
                        strokeDasharray={tick === 0 ? undefined : '3 3'}
                      />
                      <text x="30" y={y + 4} textAnchor="end" className="v4-rep-svg-axis">
                        {val}
                      </text>
                    </g>
                  );
                })}

                {topOrgs.map((org, idx) => {
                  const slotW = 588 / topOrgs.length;
                  const center = 38 + slotW * idx + slotW / 2;
                  const barW = 18;
                  const gap = 3;
                  const groupW = barW * 3 + gap * 2;
                  const startX = center - groupW / 2;
                  const series = [
                    { val: org.registered, color: '#155EEF' },
                    { val: org.present, color: '#16A34A' },
                    { val: org.notPresent, color: '#DC2626' },
                  ];
                  return (
                    <g key={org.id}>
                      {series.map((s, si) => {
                        const h = orgYMax > 0 ? Math.max(s.val > 0 ? 4 : 0, (s.val / orgYMax) * 175) : 0;
                        const x = startX + si * (barW + gap);
                        const y = 200 - h;
                        return (
                          <g key={si}>
                            <rect x={x} y={y} width={barW} height={h} rx="3" fill={s.color} />
                            <text
                              x={x + barW / 2}
                              y={Math.max(12, y - 5)}
                              textAnchor="middle"
                              className="v4-rep-svg-val"
                            >
                              {s.val}
                            </text>
                          </g>
                        );
                      })}
                      <text x={center} y="222" textAnchor="middle" className="v4-rep-svg-cat">
                        {idx + 1}º {shortLabel(org.code || org.name, 9)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {/* Right (5 cols): Cobertura de Órgãos Estaduais */}
        <div className="v4-rep-card">
          <div className="v4-rep-card-head">
            <div>
              <h2>Cobertura de órgãos estaduais</h2>
              <p>Relação entre órgãos com inscritos e órgãos com presença confirmada.</p>
            </div>
          </div>

          <div className="v4-rep-legend">
            <span className="v4-rep-legend-item">
              <span className="v4-rep-swatch" style={{ backgroundColor: '#0891B2' }} />
              <span>Órgãos presentes ({fmtPct(totals.orgCoverageRate)})</span>
            </span>
            <span className="v4-rep-legend-item">
              <span className="v4-rep-swatch" style={{ backgroundColor: '#D97706' }} />
              <span>Sem comparecimento ({fmtPct(orgAbsentRate)})</span>
            </span>
          </div>

          <div className="v4-rep-donut-body">
            <svg
              width="144"
              height="144"
              viewBox="0 0 144 144"
              className="v4-rep-donut-svg"
              role="img"
              aria-label={`${fmtPct(totals.orgCoverageRate)} dos órgãos inscritos estiveram presentes`}
            >
              <circle
                cx="72"
                cy="72"
                r="52"
                fill="none"
                stroke={totals.organizationsRegistered > 0 ? '#D97706' : 'var(--v4-surface-container)'}
                strokeWidth="18"
              />
              {covArc > 0 && (
                <circle
                  cx="72"
                  cy="72"
                  r="52"
                  fill="none"
                  stroke="#0891B2"
                  strokeWidth="18"
                  strokeDasharray={`${covArc.toFixed(2)} ${covCirc.toFixed(2)}`}
                  transform="rotate(-90 72 72)"
                />
              )}
              <text x="72" y="69" textAnchor="middle" className="v4-rep-donut-main">
                {fmtPct(totals.orgCoverageRate)}
              </text>
              <text x="72" y="87" textAnchor="middle" className="v4-rep-donut-sub">
                {totals.organizationsPresent} de {totals.organizationsRegistered}
              </text>
            </svg>

            <div className="v4-rep-stat-list">
              <div className="v4-rep-stat-row">
                <span className="v4-rep-stat-label">
                  <span className="v4-rep-swatch is-dot" style={{ backgroundColor: '#0891B2' }} />
                  <span>Órgãos presentes</span>
                </span>
                <span className="v4-rep-stat-num">{totals.organizationsPresent}</span>
              </div>

              <div className="v4-rep-stat-row">
                <span className="v4-rep-stat-label">
                  <span className="v4-rep-swatch is-dot" style={{ backgroundColor: '#D97706' }} />
                  <span>Sem comparecimento</span>
                </span>
                <span className="v4-rep-stat-num is-tertiary">{orgsWithoutPresence}</span>
              </div>

              <div className="v4-rep-stat-row is-tonal">
                <span className="v4-rep-stat-label">Certificados liberados</span>
                <span className="v4-rep-stat-num">{totals.present}</span>
              </div>
            </div>
          </div>

          <div className="v4-rep-footer-strip">
            <span>Inscritos no dia do evento</span>
            <strong>
              {totals.sameDay} {totals.sameDay === 1 ? 'participante' : 'participantes'} (
              {totals.sameDay > 0
                ? `${fmtPct(Math.round((totals.sameDayPresent * 1000) / totals.sameDay) / 10)} presentes`
                : '0 presentes'}
              )
            </strong>
          </div>
        </div>
      </section>

      {/* Row 2 Charts: Fluxo de Credenciamento + Perfil dos Participantes (6 + 6) */}
      <section className="v4-rep-charts-row is-equal">
        {/* Left (6 cols): Fluxo de Credenciamento por Horário */}
        <div className="v4-rep-card">
          <div className="v4-rep-card-head">
            <div>
              <h2>Fluxo de credenciamento por horário</h2>
              <p>Distribuição de chegadas entre inscrição prévia e no dia.</p>
            </div>
            <span className="v4-rep-pill">
              {report.peakSlot ? `Pico: ${report.peakSlot}` : 'Aguardando check-in'}
            </span>
          </div>

          <div className="v4-rep-legend">
            <span className="v4-rep-legend-item">
              <span className="v4-rep-swatch" style={{ backgroundColor: 'var(--v4-rep-series-slate)' }} />
              <span>Inscrição prévia ({Math.max(0, totals.present - totals.sameDayPresent)})</span>
            </span>
            <span className="v4-rep-legend-item">
              <span className="v4-rep-swatch" style={{ backgroundColor: 'var(--v4-rep-series-teal)' }} />
              <span>Inscritos no dia ({totals.sameDayPresent})</span>
            </span>
          </div>

          {slotData.length === 0 ? (
            <div className="v4-rep-empty-chart">
              Os horários de chegada aparecerão automaticamente conforme os check-ins forem
              confirmados.
            </div>
          ) : (
            <div className="v4-rep-svg-wrap">
              <svg
                viewBox="0 0 520 210"
                role="img"
                aria-label="Gráfico de barras verticais do fluxo de credenciamento por horário"
              >
                {[0, 1, 2, 3, 4].map((tick) => {
                  const y = 166 - tick * 36;
                  const val = Math.round((slotYMax * tick) / 4);
                  return (
                    <g key={tick}>
                      <line
                        x1="36"
                        y1={y}
                        x2="506"
                        y2={y}
                        className={tick === 0 ? 'v4-rep-svg-base' : 'v4-rep-svg-grid'}
                        strokeWidth={tick === 0 ? 1.2 : 1}
                        strokeDasharray={tick === 0 ? undefined : '3 3'}
                      />
                      <text x="28" y={y + 4} textAnchor="end" className="v4-rep-svg-axis">
                        {val}
                      </text>
                    </g>
                  );
                })}

                {slotData.map((slot, idx) => {
                  const slotW = 470 / slotData.length;
                  const center = 36 + slotW * idx + slotW / 2;
                  const barW = 22;
                  const hPrior = slotYMax > 0 ? Math.max(slot.prior > 0 ? 4 : 0, (slot.prior / slotYMax) * 144) : 0;
                  const hDay = slotYMax > 0 ? Math.max(slot.sameDay > 0 ? 4 : 0, (slot.sameDay / slotYMax) * 144) : 0;
                  return (
                    <g key={slot.key}>
                      <rect
                        x={center - barW - 2}
                        y={166 - hPrior}
                        width={barW}
                        height={hPrior}
                        rx="3"
                        fill="var(--v4-rep-series-slate)"
                      />
                      <text
                        x={center - barW / 2 - 2}
                        y={Math.max(12, 166 - hPrior - 5)}
                        textAnchor="middle"
                        className="v4-rep-svg-val"
                      >
                        {slot.prior}
                      </text>
                      <rect
                        x={center + 2}
                        y={166 - hDay}
                        width={barW}
                        height={hDay}
                        rx="3"
                        fill="var(--v4-rep-series-teal)"
                      />
                      <text
                        x={center + barW / 2 + 2}
                        y={Math.max(12, 166 - hDay - 5)}
                        textAnchor="middle"
                        className="v4-rep-svg-val"
                      >
                        {slot.sameDay}
                      </text>
                      <text x={center} y="188" textAnchor="middle" className="v4-rep-svg-cat">
                        {slot.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {/* Right (6 cols): Perfil dos Participantes */}
        <div className="v4-rep-card">
          <div className="v4-rep-card-head">
            <div>
              <h2>
                {report.profileBasis === 'present'
                  ? 'Perfil dos participantes presentes'
                  : 'Perfil dos participantes inscritos'}
              </h2>
              <p>
                Distribuição por cargo/função entre os{' '}
                {report.profileBasis === 'present' ? `${totals.present} presentes` : `${totals.registered} inscritos`}.
              </p>
            </div>
            <span className="v4-rep-pill is-mono">Presença: {fmtPct(totals.attendanceRate)}</span>
          </div>

          {report.jobProfiles.length === 0 ? (
            <div className="v4-rep-empty-chart">
              Nenhum perfil de participante registrado neste evento ainda.
            </div>
          ) : (
            <div className="v4-rep-svg-wrap">
              <svg
                viewBox="0 0 520 210"
                role="img"
                aria-label="Gráfico de barras verticais do perfil dos participantes"
              >
                {[0, 1, 2, 3, 4].map((tick) => {
                  const y = 166 - tick * 36;
                  const val = Math.round((profileYMax * tick) / 4);
                  return (
                    <g key={tick}>
                      <line
                        x1="36"
                        y1={y}
                        x2="506"
                        y2={y}
                        className={tick === 0 ? 'v4-rep-svg-base' : 'v4-rep-svg-grid'}
                        strokeWidth={tick === 0 ? 1.2 : 1}
                        strokeDasharray={tick === 0 ? undefined : '3 3'}
                      />
                      <text x="28" y={y + 4} textAnchor="end" className="v4-rep-svg-axis">
                        {val}
                      </text>
                    </g>
                  );
                })}

                {report.jobProfiles.map((prof, idx) => {
                  const slotW = 470 / report.jobProfiles.length;
                  const center = 36 + slotW * idx + slotW / 2;
                  const barW = 44;
                  const h = profileYMax > 0 ? Math.max(prof.count > 0 ? 6 : 0, (prof.count / profileYMax) * 144) : 0;
                  return (
                    <g key={prof.label}>
                      <rect
                        x={center - barW / 2}
                        y={166 - h}
                        width={barW}
                        height={h}
                        rx="4"
                        fill={PROFILE_COLORS[idx % PROFILE_COLORS.length]}
                      />
                      <text
                        x={center}
                        y={Math.max(12, 166 - h - 6)}
                        textAnchor="middle"
                        className="v4-rep-svg-val"
                      >
                        {prof.count} ({Math.round(prof.percentage)}%)
                      </text>
                      <text x={center} y="188" textAnchor="middle" className="v4-rep-svg-cat">
                        {shortLabel(prof.label, 15)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}

          <div className="v4-rep-footer-strip">
            <span>Comprovantes de participação liberados</span>
            <strong className="is-primary">
              {totals.present} de {totals.registered} inscritos ({fmtPct(totals.attendanceRate)})
            </strong>
          </div>
        </div>
      </section>

      {/* Detailed Table by Agency */}
      <section className="v4-rep-card is-table" aria-label="Detalhamento por órgão">
        <div className="v4-rep-table-head">
          <h2>Detalhamento por órgão</h2>
          <span className="v4-rep-table-meta">
            {report.organizations.length}{' '}
            {report.organizations.length === 1 ? 'órgão no total' : 'órgãos no total'}
          </span>
        </div>

        {report.organizations.length === 0 ? (
          <div style={{ padding: '24px' }}>
            <div className="v4-rep-empty-chart">Nenhuma inscrição registrada neste evento.</div>
          </div>
        ) : (
          <div className="v4-rep-table-scroll">
            <table className="v4-rep-table">
              <thead>
                <tr>
                  <th>Órgão</th>
                  <th>Sigla</th>
                  <th>Inscritos</th>
                  <th>Presentes</th>
                  <th>Não presentes</th>
                  <th>Inscritos no dia</th>
                  <th>Taxa</th>
                </tr>
              </thead>
              <tbody>
                {report.organizations.map((org) => (
                  <tr key={org.id}>
                    <td style={{ fontWeight: 600 }}>{org.name}</td>
                    <td className="is-mono">{org.code || '—'}</td>
                    <td className="is-num">{org.registered}</td>
                    <td className="is-num is-primary">{org.present}</td>
                    <td className="is-num is-tertiary">{org.notPresent}</td>
                    <td className="is-num">{org.sameDay}</td>
                    <td className="is-num is-primary">{fmtPct(org.attendanceRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Export PDF Customization Modal */}
      {pdfModalOpen && (
        <div
          className="v4-rep-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pdf-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPdfModalOpen(false);
          }}
        >
          <div className="v4-rep-modal">
            <div className="v4-rep-modal-head">
              <div className="v4-rep-modal-head-title">
                <span className="material-symbols-outlined" aria-hidden="true">
                  picture_as_pdf
                </span>
                <h2 id="pdf-modal-title">Exportar PDF institucional</h2>
              </div>
              <button
                type="button"
                className="v4-rep-modal-close"
                aria-label="Fechar"
                onClick={() => setPdfModalOpen(false)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <form onSubmit={handleConfirmPdf} className="v4-rep-modal-body">
              <p className="v4-rep-modal-desc">
                Selecione as seções que deseja incluir no documento PDF institucional:
              </p>

              <div className="v4-rep-check-list">
                <label className="v4-rep-check-item">
                  <input
                    type="checkbox"
                    checked={includeHeader}
                    onChange={(e) => setIncludeHeader(e.target.checked)}
                  />
                  <span>Cabeçalho com logo do organizador e resumo do evento</span>
                </label>

                <label className="v4-rep-check-item">
                  <input
                    type="checkbox"
                    checked={includeKpis}
                    onChange={(e) => setIncludeKpis(e.target.checked)}
                  />
                  <span>Indicadores gerais (inscritos, presentes, ausentes e no dia)</span>
                </label>

                <label className="v4-rep-check-item">
                  <input
                    type="checkbox"
                    checked={includeOrgCoverage}
                    onChange={(e) => setIncludeOrgCoverage(e.target.checked)}
                  />
                  <span>Quantidade de órgãos inscritos e presentes</span>
                </label>

                <label className="v4-rep-check-item">
                  <input
                    type="checkbox"
                    checked={includeOrgRanking}
                    onChange={(e) => setIncludeOrgRanking(e.target.checked)}
                  />
                  <span>Ranking de órgãos com maior participação</span>
                </label>

                <label className="v4-rep-check-item">
                  <input
                    type="checkbox"
                    checked={includeOrgTable}
                    onChange={(e) => setIncludeOrgTable(e.target.checked)}
                  />
                  <span>Tabela detalhada por órgão</span>
                </label>

                <label className="v4-rep-check-item">
                  <input
                    type="checkbox"
                    checked={includeNominalList}
                    onChange={(e) => setIncludeNominalList(e.target.checked)}
                  />
                  <span>Lista nominal de participantes presentes</span>
                </label>

                <label className="v4-rep-check-item">
                  <input
                    type="checkbox"
                    checked={includeFooter}
                    onChange={(e) => setIncludeFooter(e.target.checked)}
                  />
                  <span>Rodapé institucional com logo da ATI</span>
                </label>
              </div>

              <div className="v4-rep-modal-foot">
                <button
                  type="button"
                  className="v4-rep-btn-outline"
                  onClick={() => setPdfModalOpen(false)}
                >
                  Cancelar
                </button>
                <button type="submit" className="v4-rep-btn-primary">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    description
                  </span>
                  <span>Gerar PDF institucional</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toast && (
        <div className="v4-rep-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
