import { useEffect, useMemo, useRef, useState } from 'react';
import { api, downloadFile, setCsrf } from '../api';
import atiLogo from '../assets/ati-logo.png';
import type { Session } from '../types';
import type { FullEventReportData } from './EventOrganizerReport';
import './reports-v4.css';

const FORMAT_LABELS: Record<string, string> = {
  presencial: 'Presencial',
  hibrido: 'Híbrido',
  online: 'Online',
};

const dateBrFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const timeBrFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  hour: '2-digit',
  minute: '2-digit',
});

function fmtPct(v: number) {
  return `${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

export default function EventReportPdfPreview({ eventId }: { eventId: string }) {
  const options = useMemo(() => {
    const p = new URLSearchParams(window.location.search);
    const flag = (k: string, def: boolean) => (p.has(k) ? p.get(k) !== '0' : def);
    return {
      includeHeader: flag('header', true),
      includeKpis: flag('kpis', true),
      includeOrgCoverage: flag('coverage', true),
      includeOrgRanking: flag('ranking', true),
      includeOrgTable: flag('table', true),
      includeNominalList: flag('nominal', false),
      includeFooter: flag('footer', true),
    };
  }, []);

  const [report, setReport] = useState<FullEventReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3200);
  }

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const sess = await api<Session>('/api/session');
        if (!active) return;
        setCsrf(sess.csrfToken);
        if (!sess.authenticated) {
          setError('Faça login no PRGD para visualizar e baixar o PDF institucional deste evento.');
          return;
        }
        const data = await api<FullEventReportData>(`/api/eventos/${eventId}/relatorio-completo`);
        if (active) setReport(data);
      } catch (err) {
        if (active) setError((err as Error).message || 'Não foi possível carregar o documento PDF.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [eventId]);

  async function handleDownloadPdf() {
    if (!report || downloading) return;
    setDownloading(true);
    setDownloadError('');
    try {
      await downloadFile(
        `/api/eventos/${eventId}/relatorio-pdf`,
        options,
        `prgd-relatorio-${report.emissionCode.toLowerCase()}.pdf`,
      );
      showToast('PDF institucional gerado e baixado!');
    } catch (err) {
      setDownloadError((err as Error).message || 'Não foi possível gerar o PDF.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="v4-pdf-root">
      {/* Preview Top Toolbar */}
      <header className="v4-pdf-toolbar">
        <div className="v4-pdf-toolbar-inner">
          <div className="v4-pdf-toolbar-left">
            <a href={`/#eventos/${eventId}/relatorios`} className="v4-pdf-back">
              <span className="material-symbols-outlined" aria-hidden="true">
                arrow_back
              </span>
              <span>Voltar ao relatório</span>
            </a>
            <span className="v4-pdf-sep" aria-hidden="true" />
            <span className="v4-pdf-badge">Modelo de PDF institucional · A4</span>
          </div>

          <button
            type="button"
            className="v4-pdf-dl-btn"
            disabled={!report || downloading}
            onClick={() => void handleDownloadPdf()}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              download
            </span>
            <span>{downloading ? 'Gerando PDF…' : 'Baixar PDF'}</span>
          </button>
        </div>
      </header>

      {/* A4 Institutional Document Sheet */}
      <main className="v4-pdf-stage">
        {downloadError && (
          <div className="v4-pdf-error-banner" role="alert">
            <span>{downloadError}</span>
            <button type="button" onClick={() => setDownloadError('')} aria-label="Fechar aviso">
              ×
            </button>
          </div>
        )}
        {loading ? (
          <div className="v4-pdf-sheet" style={{ padding: '40px', textAlign: 'center' }} role="status">
            Preparando visualização do relatório institucional…
          </div>
        ) : error || !report ? (
          <div className="v4-pdf-sheet" style={{ padding: '32px', textAlign: 'center', gap: '12px', alignItems: 'center' }}>
            <strong style={{ fontSize: '18px', color: '#071A3F' }}>
              {error || 'Relatório indisponível.'}
            </strong>
            <a href="/" className="v4-rep-btn-primary">
              Ir para o PRGD
            </a>
          </div>
        ) : (
          <article className="v4-pdf-sheet" aria-label="Documento PDF institucional exportado">
            {/* Institutional PDF Header with Organizer Logo */}
            {options.includeHeader && (
              <div className="v4-pdf-doc-head">
                <div className="v4-pdf-doc-org">
                  <div className="v4-pdf-doc-logo">
                    <img
                      src={report.event.organizerLogo || atiLogo}
                      alt={`Logo ${report.event.organizerName}`}
                    />
                  </div>
                  <div className="v4-pdf-doc-org-copy">
                    <span className="v4-pdf-doc-gov">Governo do Estado de Pernambuco</span>
                    <span className="v4-pdf-doc-org-name">{report.event.organizerName}</span>
                    <span className="v4-pdf-doc-org-sub">
                      Organizador do evento · Gerência de Relacionamento do Governo Digital
                    </span>
                  </div>
                </div>

                <div className="v4-pdf-doc-meta">
                  <span className="v4-pdf-doc-type">RELATÓRIO OFICIAL DE EVENTO</span>
                  <span className="v4-pdf-doc-code">{report.emissionCode}</span>
                  <span className="v4-pdf-doc-date">
                    Emitido em {dateBrFmt.format(new Date(report.emittedAt))}
                  </span>
                </div>
              </div>
            )}

            {/* Document Body */}
            <div className="v4-pdf-doc-body">
              {/* Event Metadata Block */}
              {options.includeHeader && (
                <div className="v4-pdf-event-box">
                  <h1>{report.event.title}</h1>
                  <div className="v4-pdf-event-meta">
                    <span>
                      <strong>Data:</strong> {dateBrFmt.format(new Date(report.event.startsAt))} ·{' '}
                      {timeBrFmt.format(new Date(report.event.startsAt))} às{' '}
                      {timeBrFmt.format(new Date(report.event.endsAt))}
                    </span>
                    <span>
                      <strong>Local:</strong> {report.event.location}
                    </span>
                    <span>
                      <strong>Formato:</strong>{' '}
                      {FORMAT_LABELS[report.event.eventFormat] ?? 'Presencial'} (
                      {report.event.capacity} vagas)
                    </span>
                  </div>
                </div>
              )}

              {/* KPI Summary Row */}
              {(options.includeKpis || options.includeOrgCoverage) && (
                <div className="v4-pdf-kpi-row">
                  {options.includeKpis && (
                    <>
                      <div className="v4-pdf-kpi-box">
                        <span>Inscritos</span>
                        <strong>{report.totals.registered}</strong>
                      </div>
                      <div className="v4-pdf-kpi-box">
                        <span>Presentes</span>
                        <strong className="is-primary">
                          {report.totals.present} ({fmtPct(report.totals.attendanceRate)})
                        </strong>
                      </div>
                      <div className="v4-pdf-kpi-box">
                        <span>Não presentes</span>
                        <strong className="is-tertiary">
                          {report.totals.notPresent} (
                          {fmtPct(
                            report.totals.registered > 0
                              ? Math.max(
                                  0,
                                  Math.round((100 - report.totals.attendanceRate) * 10) / 10,
                                )
                              : 0,
                          )}
                          )
                        </strong>
                      </div>
                      <div className="v4-pdf-kpi-box">
                        <span>Inscritos no dia</span>
                        <strong>{report.totals.sameDay}</strong>
                      </div>
                    </>
                  )}
                  {options.includeOrgCoverage && (
                    <div className="v4-pdf-kpi-box is-highlight">
                      <span>Órgãos presentes</span>
                      <strong className="is-primary">
                        {report.totals.organizationsPresent} / {report.totals.organizationsRegistered}
                      </strong>
                    </div>
                  )}
                </div>
              )}

              {/* Ranking / Detailed Table by Agency */}
              {(options.includeOrgRanking || options.includeOrgTable) && (
                <div className="v4-pdf-section">
                  <h2>Ranking de órgãos participantes</h2>
                  {report.organizations.length === 0 ? (
                    <p style={{ margin: 0, fontSize: '13px', color: '#434655' }}>
                      Nenhuma inscrição registrada neste evento.
                    </p>
                  ) : (
                    <div className="v4-pdf-table-scroll">
                      <table className="v4-pdf-table">
                        <thead>
                          <tr>
                            <th>Pos.</th>
                            <th>Órgão</th>
                            <th>Inscritos</th>
                            <th>Presentes</th>
                            <th>Ausentes</th>
                            <th>No dia</th>
                            <th>Presença</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(options.includeOrgTable
                            ? report.organizations
                            : report.organizations.slice(0, 6)
                          ).map((org, idx) => (
                            <tr key={org.id}>
                              <td style={{ fontFamily: 'var(--v4-font-mono)' }}>{idx + 1}º</td>
                              <td style={{ fontWeight: 600 }}>
                                {org.code ? `${org.code} — ${org.name}` : org.name}
                              </td>
                              <td style={{ fontVariantNumeric: 'tabular-nums' }}>{org.registered}</td>
                              <td style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                                {org.present}
                              </td>
                              <td style={{ fontVariantNumeric: 'tabular-nums' }}>{org.notPresent}</td>
                              <td style={{ fontVariantNumeric: 'tabular-nums' }}>{org.sameDay}</td>
                              <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                                {fmtPct(org.attendanceRate)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Optional Nominal List of Present Participants */}
              {options.includeNominalList && (
                <div className="v4-pdf-section">
                  <h2>Lista nominal de participantes presentes ({report.presentParticipants.length})</h2>
                  {report.presentParticipants.length === 0 ? (
                    <p style={{ margin: 0, fontSize: '13px', color: '#434655' }}>
                      Nenhuma presença confirmada registrada até o momento.
                    </p>
                  ) : (
                    <div className="v4-pdf-table-scroll">
                      <table className="v4-pdf-table">
                        <thead>
                          <tr>
                            <th>Participante</th>
                            <th>Órgão</th>
                            <th>Setor</th>
                            <th>Cargo</th>
                            <th>Check-in</th>
                          </tr>
                        </thead>
                        <tbody>
                          {report.presentParticipants.map((p) => (
                            <tr key={p.registrationId}>
                              <td style={{ fontWeight: 600 }}>{p.fullName}</td>
                              <td style={{ fontFamily: 'var(--v4-font-mono)' }}>
                                {p.organizationCode || p.organizationName}
                              </td>
                              <td>{p.sectorName}</td>
                              <td>{p.jobTitle || 'Não informado'}</td>
                              <td style={{ fontFamily: 'var(--v4-font-mono)' }}>
                                {dateBrFmt.format(new Date(p.attendedAt))}{' '}
                                {timeBrFmt.format(new Date(p.attendedAt))}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Signature Block */}
              <div className="v4-pdf-sign">
                <div className="v4-pdf-sign-info">
                  <span>
                    Comprovantes liberados:{' '}
                    <strong>{report.totals.present}</strong> ({fmtPct(report.totals.attendanceRate)}{' '}
                    dos inscritos)
                  </span>
                  <span>Documento gerado eletronicamente pela Plataforma PRGD.</span>
                </div>
                <div className="v4-pdf-sign-line">Coordenação de Eventos · GRGD</div>
              </div>
            </div>

            {/* Institutional PDF Footer with Small ATI Logo */}
            {options.includeFooter && (
              <footer className="v4-pdf-doc-foot">
                <span>
                  PRGD · Plataforma de Relacionamento do Governo Digital · Página 1 de 1
                </span>
                <div className="v4-pdf-foot-ati">
                  <img src={atiLogo} alt="Logo ATI Pernambuco" />
                  <span>ATI/PE</span>
                </div>
              </footer>
            )}
          </article>
        )}
      </main>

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
