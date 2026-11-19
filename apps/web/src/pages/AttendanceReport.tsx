import { PageFilters } from '../components/WorkspaceLayout';
import { useEffect, useRef, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import AttendanceCharts, { type AttendanceChartsData } from '../components/AttendanceCharts';
import { api, catalogItems, exportAttendance, printAttendance, downloadFile } from '../api';
import type { Page, Organization, Sector } from '../types';
import { ErrorNotice, Success, Empty, formatDate } from '../components/Interface';
type Row = {
  id: string;
  participant_name: string;
  event_title: string;
  organization_name: string;
  sector_name: string;
  work_email: string;
  job_title: string;
  attendance_status: string;
  confirmed_at: string | null;
  consolidated: boolean;
};
type Live = {
  event: { title: string; lifecycle: string };
  registered: number;
  present: number;
  percentage: number;
  presence: string;
};
type Result = Page<Row> & {
  charts: AttendanceChartsData;
  totals: {
    total: number;
    registered: number;
    present: number;
    absent: number;
    pending: number;
    cancelled: number;
  };
};
export const attendanceLabels: Record<string, string> = {
  present: 'Presente',
  absent: 'Ausente',
  pending: 'Aguardando confirmação',
  cancelled: 'Inscrição cancelada',
};
export default function AttendanceReport() {
  const [events, setEvents] = useState<{ id: string; title: string }[]>([]),
    [organizations, setOrganizations] = useState<Organization[]>([]),
    [sectors, setSectors] = useState<Sector[]>([]),
    [event, setEvent] = useState(''),
    [org, setOrg] = useState(''),
    [sector, setSector] = useState(''),
    [attendance, setAttendance] = useState(''),
    [search, setSearch] = useState(''),
    [q, setQ] = useState(''),
    [revision, setRevision] = useState(0),
    [result, setResult] = useState<Result | null>(null),
    [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [live, setLive] = useState<Live | null>(null);
  useEffect(() => {
    let active = true;
    setLive(null);
    async function refresh() {
      if (!event) return;
      try {
        const r = await api<Live>('/api/presencas/acompanhamento?eventId=' + event);
        if (active) setLive(r);
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [event]);
  const request = useRef(0);
  const filters: Record<string, string> = {
    ...(event ? { eventId: event } : {}),
    ...(org ? { organizationId: org } : {}),
    ...(sector ? { sectorId: sector } : {}),
    ...(attendance ? { attendance } : {}),
    ...(q ? { q } : {}),
  };
  const query = new URLSearchParams(filters).toString();
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    let active = true;
    Promise.all([
      catalogItems<{ id: string; title: string }>('/api/presencas/eventos'),
      api<{ organizations: Organization[]; sectors: Sector[] }>('/api/presencas/filtros'),
    ])
      .then(([e, f]) => {
        if (active) {
          setEvents(e);
          setOrganizations(f.organizations);
          setSectors(f.sectors);
        }
      })
      .catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const token = ++request.current;
    setLoading(true);
    setError('');
    setResult(null);
    api<Result>('/api/presencas/relatorio?' + query + '&limit=50')
      .then((r) => {
        if (request.current === token) setResult(r);
      })
      .catch((e) => {
        if (request.current === token) setError(e.message);
      })
      .finally(() => {
        if (request.current === token) setLoading(false);
      });
    return () => {
      request.current++;
    };
  }, [query, revision]);
  async function more() {
    if (loading || result?.nextOffset == null) return;
    const token = ++request.current;
    setLoading(true);
    try {
      const r = await api<Result>(
        '/api/presencas/relatorio?' + query + '&limit=50&offset=' + result.nextOffset,
      );
      if (request.current === token)
        setResult((old) => ({ ...r, items: [...(old?.items ?? []), ...r.items] }));
    } catch (e) {
      if (request.current === token) setError((e as Error).message);
    } finally {
      if (request.current === token) setLoading(false);
    }
  }
  return (
    <section aria-label="Relatório de presença">
      <div className="section-heading">
        <div>
          <span className="eyebrow">EVENTOS</span>
          <h1>Relatórios</h1>
          <h2>Relatório de presença</h2>
        </div>
        <button
          className="secondary"
          disabled={busy || loading}
          onClick={async () => {
            setBusy(true);
            setError('');
            setSuccess('');
            try {
              await exportAttendance(filters);
              setSuccess('Relatório de presença exportado com os filtros selecionados.');
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Download size={16} />
          Exportar presenças CSV
        </button>
      </div>
      <div className="membership-actions">
        <button
          className="secondary"
          disabled={busy || loading}
          onClick={async () => {
            setBusy(true);
            setError('');
            setSuccess('');
            try {
              await downloadFile('/api/presencas/pdf', filters, 'prgd-participacao.pdf');
              setSuccess('PDF institucional exportado.');
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Download size={16} />
          Exportar PDF
        </button>

        <button
          className="secondary"
          disabled={busy || loading}
          onClick={async () => {
            setBusy(true);
            try {
              await printAttendance(filters);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Printer size={16} />
          Imprimir no navegador
        </button>
        <small>
          Use Exportar PDF para gerar o documento institucional com os filtros selecionados.
        </small>
      </div>
      {live && (
        <section className="panel registration-panel" aria-label="Acompanhamento ao vivo">
          <h2>{live.event.title}</h2>
          <p>
            Evento:{' '}
            {
              (
                {
                  scheduled: 'Agendado',
                  in_progress: 'Em andamento',
                  finished: 'Finalizado',
                  draft: 'Não publicado',
                  cancelled: 'Cancelado',
                } as Record<string, string>
              )[live.event.lifecycle]
            }{' '}
            · Presença:{' '}
            {
              (
                {
                  waiting: 'Agendada',
                  available: 'Liberada',
                  closed: 'Encerrada',
                  unconfigured: 'Não configurada',
                } as Record<string, string>
              )[live.presence]
            }
          </p>
          <p>
            {live.registered} inscritos · {live.present} presentes · {live.percentage}% de
            participação
          </p>
          <progress aria-label="Percentual de participação" max={100} value={live.percentage} />
          <small>
            Atualização automática a cada 10 segundos. Totais do evento no seu escopo de acesso.
          </small>
        </section>
      )}
      <ErrorNotice message={error} />
      <Success message={success} />
      <div className="panel">
        <PageFilters>
          <div className="attendance-filters">
            <label>
              Evento
              <select
                aria-label="Evento do relatório"
                value={event}
                onChange={(e) => setEvent(e.target.value)}
              >
                <option value="">Todos os eventos</option>
                {events.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Órgão
              <select
                aria-label="Órgão do relatório"
                value={org}
                onChange={(e) => {
                  setOrg(e.target.value);
                  setSector('');
                }}
              >
                <option value="">Todos os órgãos do meu acesso</option>
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Setor
              <select
                aria-label="Setor do relatório"
                value={sector}
                onChange={(e) => setSector(e.target.value)}
              >
                <option value="">Todos os setores do meu acesso</option>
                {sectors
                  .filter((s) => !org || s.organization_id === org)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {!org
                        ? ' · ' + organizations.find((o) => o.id === s.organization_id)?.name
                        : ''}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Presença
              <select
                aria-label="Situação de presença"
                value={attendance}
                onChange={(e) => setAttendance(e.target.value)}
              >
                <option value="">Todas as situações</option>
                {Object.entries(attendanceLabels).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Buscar participante ou cargo
              <input
                aria-label="Buscar no relatório"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nome, e-mail ou cargo"
              />
            </label>
            <button
              className="secondary"
              disabled={loading}
              onClick={() => setRevision((v) => v + 1)}
            >
              Atualizar relatório
            </button>
          </div>
        </PageFilters>
        {result && (
          <div className="attendance-totals" aria-label="Totais do relatório">
            <span>
              Inscrições confirmadas<strong>{result.totals.registered}</strong>
            </span>
            <span>
              Presentes<strong>{result.totals.present}</strong>
            </span>
            <span>
              Ausentes<strong>{result.totals.absent}</strong>
            </span>
            <span>
              Aguardando confirmação<strong>{result.totals.pending}</strong>
            </span>
            <span>
              Canceladas<strong>{result.totals.cancelled}</strong>
            </span>
          </div>
        )}
        {result && (
          <AttendanceCharts
            totals={result.totals}
            charts={result.charts}
            eventTitle={events.find((e) => e.id === event)?.title}
          />
        )}
        {loading && <p role="status">Carregando relatório…</p>}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Participante</th>
                <th>Evento</th>
                <th>Órgão e setor</th>
                <th>Presença</th>
                <th>Confirmada em</th>
                <th>Relatório</th>
              </tr>
            </thead>
            <tbody>
              {result?.items.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.participant_name}</strong>
                    <small>{r.work_email}</small>
                    <small>{r.job_title}</small>
                  </td>
                  <td>{r.event_title}</td>
                  <td>
                    {r.organization_name}
                    <small>{r.sector_name}</small>
                  </td>
                  <td>
                    <span
                      className={'badge ' + (r.attendance_status === 'present' ? 'green' : 'gray')}
                    >
                      {attendanceLabels[r.attendance_status]}
                    </span>
                  </td>
                  <td>{r.confirmed_at ? formatDate(r.confirmed_at) : '—'}</td>
                  <td>{r.consolidated ? 'Consolidado' : 'Parcial'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!loading && result && !result.items.length && (
          <Empty>Nenhuma inscrição encontrada com estes filtros.</Empty>
        )}
        {result?.nextOffset != null && (
          <button className="secondary more" disabled={loading} onClick={() => void more()}>
            Carregar mais presenças
          </button>
        )}
      </div>
    </section>
  );
}
