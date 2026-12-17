import { useEffect, useMemo, useRef, useState } from 'react';
import { api, exportAttendance } from '../api';
import { ErrorNotice } from '../components/Interface';
import PaginationBar, { usePagination } from '../components/PaginationBar';
import './reports-v4.css';

type DashboardEventRow = {
  id: string;
  title: string;
  eventFormat: string;
  startsAt: string;
  location: string;
  capacity: number;
  status: string;
  registered: number;
  present: number;
  notPresent: number;
  sameDay: number;
  cancelled: number;
  attendanceRate: number;
};

type ReportsDashboardResponse = {
  period: string;
  availableYears: number[];
  totals: {
    eventsCount: number;
    registered: number;
    present: number;
    notPresent: number;
    sameDay: number;
    advance: number;
    attendanceRate: number;
    absenceRate: number;
    sameDayRate: number;
  };
  events: DashboardEventRow[];
};

const FORMAT_LABELS: Record<string, string> = {
  presencial: 'Presencial',
  hibrido: 'Híbrido',
  online: 'Online',
};

function fmtPct(v: number) {
  return `${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

function shortLabel(text: string, max = 16) {
  const clean = text.trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

function niceAxisMax(maxVal: number): number {
  if (maxVal <= 4) return 4;
  const step = Math.ceil(maxVal / 4);
  const mag = Math.pow(10, Math.floor(Math.log10(step)));
  const niceStep = Math.ceil(step / mag) * mag;
  return niceStep * 4;
}

export default function AttendanceReport({
  onNavigate,
}: {
  onNavigate?: (view: string, eventHash?: string) => void;
}) {
  const [period, setPeriod] = useState('all');
  const [data, setData] = useState<ReportsDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3200);
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api<ReportsDashboardResponse>(`/api/relatorios/painel?period=${encodeURIComponent(period)}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError((err as Error).message || 'Não foi possível carregar os relatórios.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
  return () => {
      active = false;
    };
  }, [period]);

  async function handleExportCsv() {
    if (exporting) return;
    setExporting(true);
    setError('');
    try {
      await exportAttendance({});
      showToast('Relatório consolidado exportado em CSV!');
    } catch (err) {
      setError((err as Error).message || 'Não foi possível exportar o CSV.');
    } finally {
      setExporting(false);
    }
  }

  const chartEvents = useMemo(() => {
    if (!data) return [];
    const withRegs = data.events.filter((e) => e.registered > 0);
  return (withRegs.length > 0 ? withRegs : data.events).slice(0, 4);
  }, [data]);

  const yMax = useMemo(() => {
    const m = Math.max(
      0,
      ...chartEvents.map((e) => Math.max(e.registered, e.present, e.notPresent, e.sameDay)),
    );
    return niceAxisMax(m);
  }, [chartEvents]);

  const totals = data?.totals;
  const donutCirc = 2 * Math.PI * 56; // 351.86
  const presentArc = totals && totals.registered > 0 ? (totals.present / totals.registered) * donutCirc : 0;
  const absentArc = totals && totals.registered > 0 ? (totals.notPresent / totals.registered) * donutCirc : 0;
  const advancePct =
    totals && totals.registered > 0 ? Math.round((totals.advance * 1000) / totals.registered) / 10 : 0;
  const sameDayPct = totals && totals.registered > 0 ? Math.max(0, Math.round((100 - advancePct) * 10) / 10) : 0;

  const repEvents = data?.events ?? [];
  const repPag = usePagination(repEvents, [period], 10);

  return (
    <div className="v4-rep-page">
      {/* Editorial Header */}
      <section className="v4-rep-header">
        <div className="v4-rep-header-copy">
          <span className="v4-rep-eyebrow">Eventos · Relatórios</span>
          <h1 className="v4-rep-title">Relatórios de eventos e presença</h1>
          <p className="v4-rep-sub">
            Consolidado de adesão, comparecimento e participação por órgão estadual.
          </p>
        </div>

        <div className="v4-rep-actions">
          <div className="v4-rep-select-wrap">
            <select
              aria-label="Período"
              className="v4-rep-select"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
            >
              <option value="all">Todos os períodos</option>
              {(data?.availableYears ?? []).map((yr) => (
                <option key={yr} value={String(yr)}>
                  Ano de {yr}
                </option>
              ))}
              <option value="90d">Últimos 90 dias</option>
            </select>
            <span className="material-symbols-outlined" aria-hidden="true">
              expand_more
            </span>
          </div>

          <a
            href="#participantes"
            className="v4-rep-btn-tonal"
            onClick={(e) => {
              if (!onNavigate) return;
              e.preventDefault();
              onNavigate('participantes');
            }}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              groups
            </span>
            <span>Participantes e Perfis</span>
          </a>

          <button
            type="button"
            className="v4-rep-btn-primary"
            disabled={exporting || loading}
            onClick={() => void handleExportCsv()}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              download
            </span>
            <span>{exporting ? 'Exportando…' : 'Exportar relatório'}</span>
          </button>
        </div>
      </section>

      <ErrorNotice message={error} />

      {loading && !data ? (
        <div className="v4-rep-card" role="status">
          <p className="v4-rep-sub">Carregando indicadores de eventos e presença…</p>
        </div>
      ) : (
        totals && (
          <>
            {/* KPI Strip (4 Metrics) */}
            <section className="v4-rep-kpi-grid" aria-label="Indicadores consolidados">
              <div className="v4-rep-kpi">
                <span className="v4-rep-kpi-label">Total de inscritos</span>
                <span className="v4-rep-kpi-val">{totals.registered}</span>
                <span className="v4-rep-kpi-meta">
                  Em {totals.eventsCount}{' '}
                  {totals.eventsCount === 1 ? 'evento publicado' : 'eventos publicados'}
                </span>
              </div>

              <div className="v4-rep-kpi">
                <span className="v4-rep-kpi-label">Presentes</span>
                <span className="v4-rep-kpi-val is-primary">{totals.present}</span>
                <span className="v4-rep-kpi-meta is-primary">
                  {fmtPct(totals.attendanceRate)} de comparecimento
                </span>
              </div>

              <div className="v4-rep-kpi">
                <span className="v4-rep-kpi-label">Não presentes</span>
                <span className="v4-rep-kpi-val is-tertiary">{totals.notPresent}</span>
                <span className="v4-rep-kpi-meta">{fmtPct(totals.absenceRate)} de ausência</span>
              </div>

              <div className="v4-rep-kpi is-highlight">
                <span className="v4-rep-kpi-label">Inscritos no dia do evento</span>
                <span className="v4-rep-kpi-val">{totals.sameDay}</span>
                <span className="v4-rep-kpi-meta">
                  {fmtPct(totals.sameDayRate)} · credenciamento local
                </span>
              </div>
            </section>

            {/* Charts Section (7 + 5 cols) */}
            <section className="v4-rep-charts-row">
              {/* Left (7 cols): Grouped Vertical Bar Chart by Event */}
              <div className="v4-rep-card">
                <div className="v4-rep-card-head">
                  <div>
                    <h2>Inscritos, presença e credenciamento no dia</h2>
                    <p>Comparativo quantitativo entre os últimos eventos realizados.</p>
                  </div>
                </div>

                <div className="v4-rep-legend">
                  <span className="v4-rep-legend-item">
                    <span className="v4-rep-swatch" style={{ backgroundColor: 'var(--v4-rep-series-navy)' }} />
                    <span>Inscritos</span>
                  </span>
                  <span className="v4-rep-legend-item">
                    <span className="v4-rep-swatch" style={{ backgroundColor: 'var(--v4-rep-series-teal)' }} />
                    <span>Presentes</span>
                  </span>
                  <span className="v4-rep-legend-item">
                    <span className="v4-rep-swatch" style={{ backgroundColor: 'var(--v4-rep-series-rust)' }} />
                    <span>Não presentes</span>
                  </span>
                  <span className="v4-rep-legend-item">
                    <span className="v4-rep-swatch" style={{ backgroundColor: 'var(--v4-rep-series-slate)' }} />
                    <span>Inscritos no dia</span>
                  </span>
                </div>

                {chartEvents.length === 0 ? (
                  <div className="v4-rep-empty-chart">
                    Nenhum evento publicado com inscrições neste período.
                  </div>
                ) : (
                  <div className="v4-rep-svg-wrap">
                    <svg
                      viewBox="0 0 620 250"
                      role="img"
                      aria-label="Gráfico de barras com inscritos, presentes, não presentes e inscritos no dia por evento"
                    >
                      {[0, 1, 2, 3, 4].map((tick) => {
                        const y = 200 - tick * 45;
                        const labelVal = Math.round((yMax * tick) / 4);
  return (
                          <g key={tick}>
                            <line
                              x1="44"
                              y1={y}
                              x2="604"
                              y2={y}
                              className={tick === 0 ? 'v4-rep-svg-base' : 'v4-rep-svg-grid'}
                              strokeWidth={tick === 0 ? 1.2 : 1}
                              strokeDasharray={tick === 0 ? undefined : '3 3'}
                            />
                            <text x="36" y={y + 4} textAnchor="end" className="v4-rep-svg-axis">
                              {labelVal}
                            </text>
                          </g>
                        );
                      })}

                      {chartEvents.map((ev, idx) => {
                        const slotWidth = 560 / chartEvents.length;
                        const center = 44 + slotWidth * idx + slotWidth / 2;
                        const barW = 20;
                        const gap = 4;
                        const groupW = barW * 4 + gap * 3;
                        const startX = center - groupW / 2;
                        const bars = [
                          { val: ev.registered, color: 'var(--v4-rep-series-navy)' },
                          { val: ev.present, color: 'var(--v4-rep-series-teal)' },
                          { val: ev.notPresent, color: 'var(--v4-rep-series-rust)' },
                          { val: ev.sameDay, color: 'var(--v4-rep-series-slate)' },
                        ];
  return (
                          <g key={ev.id}>
                            {bars.map((b, bi) => {
                              const h = yMax > 0 ? Math.max(b.val > 0 ? 4 : 0, (b.val / yMax) * 180) : 0;
                              const x = startX + bi * (barW + gap);
                              const y = 200 - h;
  return (
                                <g key={bi}>
                                  <rect x={x} y={y} width={barW} height={h} rx="3" fill={b.color} />
                                  <text
                                    x={x + barW / 2}
                                    y={Math.max(12, y - 5)}
                                    textAnchor="middle"
                                    className="v4-rep-svg-val"
                                  >
                                    {b.val}
                                  </text>
                                </g>
                              );
                            })}
                            <text x={center} y="224" textAnchor="middle" className="v4-rep-svg-cat">
                              {shortLabel(ev.title, 18)}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                )}
              </div>

              {/* Right (5 cols): Donut Chart + Stacked Bar */}
              <div className="v4-rep-card">
                <div className="v4-rep-card-head">
                  <div>
                    <h2>Proporção de presença</h2>
                    <p>Distribuição consolidada entre presentes, ausentes e inscrições no dia.</p>
                  </div>
                </div>

                <div className="v4-rep-donut-body">
                  <svg
                    width="156"
                    height="156"
                    viewBox="0 0 156 156"
                    className="v4-rep-donut-svg"
                    role="img"
                    aria-label={`Gráfico de rosca: ${fmtPct(totals.attendanceRate)} presentes e ${fmtPct(totals.absenceRate)} não presentes`}
                  >
                    <circle
                      cx="78"
                      cy="78"
                      r="56"
                      fill="none"
                      stroke="var(--v4-surface-container)"
                      strokeWidth="20"
                    />
                    {presentArc > 0 && (
                      <circle
                        cx="78"
                        cy="78"
                        r="56"
                        fill="none"
                        stroke="var(--v4-rep-series-teal)"
                        strokeWidth="20"
                        strokeDasharray={`${presentArc.toFixed(2)} ${donutCirc.toFixed(2)}`}
                        strokeDashoffset="0"
                        transform="rotate(-90 78 78)"
                      />
                    )}
                    {absentArc > 0 && (
                      <circle
                        cx="78"
                        cy="78"
                        r="56"
                        fill="none"
                        stroke="var(--v4-rep-series-rust)"
                        strokeWidth="20"
                        strokeDasharray={`${absentArc.toFixed(2)} ${donutCirc.toFixed(2)}`}
                        strokeDashoffset={`-${presentArc.toFixed(2)}`}
                        transform="rotate(-90 78 78)"
                      />
                    )}
                    <text x="78" y="74" textAnchor="middle" className="v4-rep-donut-main">
                      {fmtPct(totals.attendanceRate)}
                    </text>
                    <text x="78" y="94" textAnchor="middle" className="v4-rep-donut-sub">
                      Presentes
                    </text>
                  </svg>

                  <div className="v4-rep-stat-list">
                    <div className="v4-rep-stat-row">
                      <span className="v4-rep-stat-label">
                        <span
                          className="v4-rep-swatch is-dot"
                          style={{ backgroundColor: 'var(--v4-rep-series-teal)' }}
                        />
                        <span>Presentes</span>
                      </span>
                      <span className="v4-rep-stat-num">
                        {totals.present} ({fmtPct(totals.attendanceRate)})
                      </span>
                    </div>

                    <div className="v4-rep-stat-row">
                      <span className="v4-rep-stat-label">
                        <span
                          className="v4-rep-swatch is-dot"
                          style={{ backgroundColor: 'var(--v4-rep-series-rust)' }}
                        />
                        <span>Não presentes</span>
                      </span>
                      <span className="v4-rep-stat-num">
                        {totals.notPresent} ({fmtPct(totals.absenceRate)})
                      </span>
                    </div>

                    <div className="v4-rep-stat-row is-tonal">
                      <span className="v4-rep-stat-label">
                        <span
                          className="v4-rep-swatch is-dot"
                          style={{ backgroundColor: 'var(--v4-rep-series-slate)' }}
                        />
                        <span>Inscritos no dia</span>
                      </span>
                      <span className="v4-rep-stat-num">
                        {totals.sameDay} ({fmtPct(totals.sameDayRate)})
                      </span>
                    </div>
                  </div>
                </div>

                {/* Horizontal Stacked Bar: Origem da Inscrição */}
                <div className="v4-rep-stacked-wrap">
                  <div className="v4-rep-stacked-labels">
                    <span>
                      Antecipados ({totals.advance} · {fmtPct(advancePct)})
                    </span>
                    <span>
                      No dia do evento ({totals.sameDay} · {fmtPct(sameDayPct)})
                    </span>
                  </div>
                  <div className="v4-rep-stacked-bar">
                    <div
                      style={{
                        width: `${advancePct}%`,
                        backgroundColor: 'var(--v4-rep-series-navy)',
                        height: '100%',
                      }}
                    />
                    <div
                      style={{
                        width: `${sameDayPct}%`,
                        backgroundColor: 'var(--v4-rep-series-teal)',
                        height: '100%',
                      }}
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Desempenho por Evento Table */}
            <section className="v4-rep-card is-table" aria-label="Desempenho por evento">
              <div className="v4-rep-table-head">
                <h2>Desempenho por evento</h2>
                <span className="v4-rep-table-meta">
                  {data.events.length} {data.events.length === 1 ? 'evento' : 'eventos'} no período
                </span>
              </div>

              {data.events.length === 0 ? (
                <div style={{ padding: '24px' }}>
                  <div className="v4-rep-empty-chart">
                    Nenhum evento encontrado para o período selecionado.
                  </div>
                </div>
              ) : (
                <div className="v4-rep-table-scroll">
                  <table className="v4-rep-table">
                    <thead>
                      <tr>
                        <th>Evento</th>
                        <th>Formato</th>
                        <th>Inscritos</th>
                        <th>Presentes</th>
                        <th>Não presentes</th>
                        <th>Inscritos no dia</th>
                        <th>Taxa de presença</th>
                        <th className="is-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {repPag.pageItems.map((ev) => (
                        <tr key={ev.id}>
                          <td style={{ fontWeight: 600 }}>{ev.title}</td>
                          <td>{FORMAT_LABELS[ev.eventFormat] ?? 'Presencial'}</td>
                          <td className="is-num">{ev.registered}</td>
                          <td className="is-num is-primary">{ev.present}</td>
                          <td className="is-num is-tertiary">{ev.notPresent}</td>
                          <td className="is-num">{ev.sameDay}</td>
                          <td className="is-num is-primary">{fmtPct(ev.attendanceRate)}</td>
                          <td className="is-right">
                            <a
                              href={`#eventos/${ev.id}/relatorios`}
                              className="v4-rep-row-btn"
                              onClick={(e) => {
                                if (!onNavigate) return;
                                e.preventDefault();
                                onNavigate('eventos', `${ev.id}/relatorios`);
                              }}
                            >
                              Ver relatório completo
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <PaginationBar
                id="rel-pagination"
                variant="footer"
                page={repPag.page}
                total={repPag.total}
                onPageChange={repPag.setPage}
                emptyText="Nenhum evento no período"
              />
            </section>
          </>
        )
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
