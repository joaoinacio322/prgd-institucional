import { useEffect, useMemo, useRef, useState } from 'react';
import { api, downloadFile } from '../api';
import CustomExportModal, { type CustomExportSelection } from '../components/CustomExportModal';
import PaginationBar, { usePagination } from '../components/PaginationBar';
import { ErrorNotice } from '../components/Interface';
import { formatPhone } from '../components/LocalizedInputs';
import './participants-profiles-v4.css';

type ParticipantSummaryItem = {
  personId: string;
  fullName: string;
  email: string;
  phone: string;
  jobTitle: string;
  organizationId: string | null;
  organizationCode: string;
  organizationName: string;
  sectorName: string;
  confirmed: boolean;
  authMode: 'LDAP' | 'Conta Padrão' | 'Institucional' | 'Cadastro local';
  ldapUid: string | null;
  registrationsCount: number;
  attendancesCount: number;
  eventIds: string[];
};

type ParticipantsProfilesResponse = {
  totals: {
    totalMapped: number;
    ldapAuthenticated: number;
    ldapConfirmedRate: number;
    recurrentParticipants: number;
    organizationsRepresented: number;
  };
  latestPublicEvent: { id: string; title: string } | null;
  filters: {
    organizations: Array<{ id: string; code: string; name: string }>;
    events: Array<{ id: string; title: string }>;
  };
  totalFiltered: number;
  participants: ParticipantSummaryItem[];
};

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 1 || w.length === 1);
  if (parts.length === 0) return 'PR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function fmtPct(v: number) {
  return `${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

export default function ParticipantsProfilesV4({
  onNavigate,
  onSelectPerson,
}: {
  onNavigate: (view: string, eventHash?: string) => void;
  onSelectPerson: (personId: string) => void;
}) {
  const [data, setData] = useState<ParticipantsProfilesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [orgFilter, setOrgFilter] = useState('');
  const [eventFilter, setEventFilter] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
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
    api<ParticipantsProfilesResponse>('/api/participantes-perfis')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError((err as Error).message || 'Não foi possível carregar os participantes.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    async function handleExportParticipants(selection: CustomExportSelection) {
    setExportBusy(true);
    setError('');
    try {
      await downloadFile(
        '/api/participantes-perfis/exportar',
        {
          columns: selection.columns,
          scopeFilter: selection.filterValue,
          q: search.trim() || undefined,
          organizationId: orgFilter || undefined,
          eventId: eventFilter || undefined,
          sortBy: selection.sortBy,
          groupByOrganization: selection.groupByOrganization,
          format: selection.format,
        },
        `participantes-prgd.${selection.format}`,
      );
      setExportOpen(false);
      showToast(`Base de participantes exportada em ${selection.format.toUpperCase()}.`);
    } catch (err) {
      setError((err as Error).message || 'Não foi possível exportar a base de participantes.');
    } finally {
      setExportBusy(false);
    }
  }

  return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    const qDigits = search.replace(/\D/g, '');
    return data.participants.filter((p) => {
      if (orgFilter && p.organizationId !== orgFilter) return false;
      if (eventFilter && !p.eventIds.includes(eventFilter)) return false;
      if (q) {
        const hay = [
          p.fullName,
          p.email,
          p.phone,
          formatPhone(p.phone),
          p.organizationCode,
          p.organizationName,
          p.jobTitle,
          p.sectorName,
          p.ldapUid ?? '',
        ]
          .join(' ')
          .toLowerCase();
        const phoneDigits = p.phone.replace(/\D/g, '');
        const matchText = hay.includes(q);
        const matchDigits = qDigits.length >= 3 && phoneDigits.includes(qDigits);
        if (!matchText && !matchDigits) return false;
      }
      return true;
    });
  }, [data, search, orgFilter, eventFilter]);

  const partPag = usePagination(filtered, [search, orgFilter, eventFilter], 10);
  const totals = data?.totals;

  function handleOpenPublicLdapFlow() {
    if (data?.latestPublicEvent) {
      window.location.href = `/eventos/${data.latestPublicEvent.id}/inscricao`;
    } else {
      showToast('Nenhum evento público aberto no momento.');
      onNavigate('eventos');
    }
  }

  async function handleExportParticipants(selection: CustomExportSelection) {
    setExportBusy(true);
    setError('');
    try {
      await downloadFile(
        '/api/participantes-perfis/exportar',
        {
          columns: selection.columns,
          scopeFilter: selection.filterValue,
          q: search.trim() || undefined,
          organizationId: orgFilter || undefined,
          eventId: eventFilter || undefined,
          sortBy: selection.sortBy,
          groupByOrganization: selection.groupByOrganization,
          format: selection.format,
        },
        `participantes-prgd.${selection.format}`,
      );
      setExportOpen(false);
      showToast(`Base de participantes exportada em ${selection.format.toUpperCase()}.`);
    } catch (err) {
      setError((err as Error).message || 'Não foi possível exportar a base de participantes.');
    } finally {
      setExportBusy(false);
    }
  }

  return (
    <div className="v4-pp-page">
      {/* Contextual Back to Relatórios */}
      <div className="v4-pp-backbar">
        <a
          href="#relatorios"
          className="v4-pp-backlink"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('relatorios');
          }}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar para Eventos · Relatórios</span>
        </a>
      </div>

      {/* Page Header */}
      <section className="v4-pp-header">
        <div className="v4-pp-header-copy">
          <div className="v4-pp-eyebrow-row">
            <span className="v4-pp-eyebrow-pill">Eventos · Relatórios</span>
            <span className="v4-pp-eyebrow-meta">Autenticação LDAP · Histórico de eventos</span>
          </div>
          <h1 className="v4-pp-title">Participantes e Perfis</h1>
          <p className="v4-pp-sub">
            Busca rápida de servidores e participantes autenticados via LDAP com nome, telefone,
            e-mail, órgão, cargo e histórico completo de eventos.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
          <button
            type="button"
            className="v4-pp-btn-outline"
            onClick={() => setExportOpen(true)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              download
            </span>
            <span>Exportar lista</span>
          </button>

          <button
            type="button"
            className="v4-pp-btn-outline"
            onClick={handleOpenPublicLdapFlow}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              verified_user
            </span>
            <span>Ver fluxo público LDAP</span>
          </button>
        </div>
      </section>

      <ErrorNotice message={error} />

      {/* KPI Summary Strip */}
      {totals && (
        <section className="v4-pp-kpi-grid" aria-label="Indicadores de participantes">
          <div className="v4-pp-kpi">
            <span className="v4-pp-kpi-label">Perfis mapeados</span>
            <span className="v4-pp-kpi-val">
              {totals.totalMapped.toLocaleString('pt-BR')}
            </span>
            <span className="v4-pp-kpi-meta">Dados armazenados no PRGD</span>
          </div>

          <div className="v4-pp-kpi">
            <span className="v4-pp-kpi-label">Autenticados via LDAP</span>
            <span className="v4-pp-kpi-val is-primary">
              {totals.ldapAuthenticated.toLocaleString('pt-BR')}
            </span>
            <span className="v4-pp-kpi-meta is-primary">
              {fmtPct(totals.ldapConfirmedRate)} com perfil confirmado
            </span>
          </div>

          <div className="v4-pp-kpi">
            <span className="v4-pp-kpi-label">Participantes recorrentes</span>
            <span className="v4-pp-kpi-val">
              {totals.recurrentParticipants.toLocaleString('pt-BR')}
            </span>
            <span className="v4-pp-kpi-meta">2 ou mais eventos no histórico</span>
          </div>

          <div className="v4-pp-kpi is-highlight">
            <span className="v4-pp-kpi-label">Órgãos representados</span>
            <span className="v4-pp-kpi-val">
              {totals.organizationsRepresented.toLocaleString('pt-BR')}
            </span>
            <span className="v4-pp-kpi-meta">Secretarias e autarquias</span>
          </div>
        </section>
      )}

      {/* Fast Search & Filter Toolbar */}
      <section className="v4-pp-toolbar" aria-label="Filtros de busca">
        <div className="v4-pp-toolbar-grid">
          <div className="v4-pp-field v4-pp-col-6">
            <label htmlFor="pp-search-input">Busca rápida</label>
            <div className="v4-pp-search-wrap">
              <span className="material-symbols-outlined" aria-hidden="true">
                search
              </span>
              <input
                id="pp-search-input"
                type="search"
                className="v4-pp-search-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome, e-mail, telefone, órgão ou cargo..."
              />
            </div>
          </div>

          <div className="v4-pp-field v4-pp-col-3">
            <label htmlFor="pp-filter-org">Órgão / Secretaria</label>
            <div className="v4-pp-select-wrap">
              <select
                id="pp-filter-org"
                className="v4-pp-select"
                value={orgFilter}
                onChange={(e) => setOrgFilter(e.target.value)}
              >
                <option value="">Todos os órgãos</option>
                {(data?.filters.organizations ?? []).map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.code ? `${org.code} — ${org.name}` : org.name}
                  </option>
                ))}
              </select>
              <span className="material-symbols-outlined" aria-hidden="true">
                expand_more
              </span>
            </div>
          </div>

          <div className="v4-pp-field v4-pp-col-3">
            <label htmlFor="pp-filter-event">Evento</label>
            <div className="v4-pp-select-wrap">
              <select
                id="pp-filter-event"
                className="v4-pp-select"
                value={eventFilter}
                onChange={(e) => setEventFilter(e.target.value)}
              >
                <option value="">Todos os eventos</option>
                {(data?.filters.events ?? []).map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title}
                  </option>
                ))}
              </select>
              <span className="material-symbols-outlined" aria-hidden="true">
                expand_more
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Participants Card Grid (Alphabetical Order) */}
      <section className="v4-pp-list-section" aria-label="Perfis cadastrados">
        <div className="v4-pp-list-head">
          <div className="v4-pp-list-head-left">
            <h2>Perfis cadastrados</h2>
            <span className="v4-pp-alpha-pill">Ordem alfabética (A–Z)</span>
          </div>
          <span className="v4-pp-results-count">
            {loading && !data
              ? 'Carregando perfis…'
              : `Exibindo ${filtered.length.toLocaleString('pt-BR')} de ${(totals?.totalMapped ?? 0).toLocaleString('pt-BR')} participantes`}
          </span>
        </div>

        {loading && !data ? (
          <div className="v4-pp-empty" role="status">
            Carregando participantes cadastrados no PRGD…
          </div>
        ) : filtered.length === 0 ? (
          <div className="v4-pp-empty">
            Nenhum participante encontrado para os filtros informados.
          </div>
        ) : (
          <div className="v4-pp-grid">
            {partPag.pageItems.map((p) => {
              const formattedPhone = p.phone ? formatPhone(p.phone) : '';
              const orgBadge = p.organizationCode || p.organizationName || 'PRGD';
              async function handleExportParticipants(selection: CustomExportSelection) {
    setExportBusy(true);
    setError('');
    try {
      await downloadFile(
        '/api/participantes-perfis/exportar',
        {
          columns: selection.columns,
          scopeFilter: selection.filterValue,
          q: search.trim() || undefined,
          organizationId: orgFilter || undefined,
          eventId: eventFilter || undefined,
          sortBy: selection.sortBy,
          groupByOrganization: selection.groupByOrganization,
          format: selection.format,
        },
        `participantes-prgd.${selection.format}`,
      );
      setExportOpen(false);
      showToast(`Base de participantes exportada em ${selection.format.toUpperCase()}.`);
    } catch (err) {
      setError((err as Error).message || 'Não foi possível exportar a base de participantes.');
    } finally {
      setExportBusy(false);
    }
  }

  return (
                <article key={p.personId} className="v4-pp-card">
                  <div className="v4-pp-card-body">
                    <div className="v4-pp-card-top">
                      <div className="v4-pp-card-id">
                        <span
                          className={
                            'v4-pp-avatar' + (p.authMode === 'LDAP' ? ' is-primary' : '')
                          }
                          aria-hidden="true"
                        >
                          {getInitials(p.fullName)}
                        </span>
                        <h3 className="v4-pp-card-name">{p.fullName}</h3>
                      </div>
                      <span className="v4-pp-org-pill" title={p.organizationName || orgBadge}>
                        {orgBadge}
                      </span>
                    </div>

                    <div className="v4-pp-card-meta">
                      <div className="v4-pp-meta-line">
                        <span className="material-symbols-outlined" aria-hidden="true">
                          mail
                        </span>
                        <span
                          className={p.email ? 'v4-pp-meta-email' : 'v4-pp-meta-muted'}
                          title={p.email || 'E-mail não informado'}
                        >
                          {p.email || 'E-mail não informado'}
                        </span>
                      </div>

                      <div className="v4-pp-meta-line">
                        <span className="material-symbols-outlined" aria-hidden="true">
                          call
                        </span>
                        <span className={formattedPhone ? 'v4-pp-meta-phone' : 'v4-pp-meta-muted'}>
                          {formattedPhone || 'Telefone não informado'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="v4-pp-card-foot">
                    <a
                      href={`#participantes/${p.personId}`}
                      className="v4-pp-card-btn"
                      onClick={(e) => {
                        e.preventDefault();
                        onSelectPerson(p.personId);
                      }}
                    >
                      <span>Ver perfil</span>
                      <span className="material-symbols-outlined" aria-hidden="true">
                        arrow_forward
                      </span>
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        <PaginationBar
          id="participants-pagination"
          variant="card"
          page={partPag.page}
          total={partPag.total}
          onPageChange={partPag.setPage}
          emptyText="Nenhum participante encontrado"
        />
      </section>

      {exportOpen && (
        <CustomExportModal
          title="Exportar base de participantes"
          subtitle="Configure colunas, escopo, ordenação e formato da exportação."
          columns={[
            { key: 'name', label: 'Nome' },
            { key: 'organization', label: 'Órgão' },
            { key: 'job_title', label: 'Cargo / Função' },
            { key: 'email', label: 'E-mail' },
            { key: 'phone', label: 'Telefone' },
            { key: 'account_type', label: 'Tipo de conta (LDAP/Padrão)' },
            { key: 'events_count', label: 'Eventos participados' },
          ]}
          filterLabel="Filtro de escopo"
          filterOptions={[
            { value: 'all', label: 'Todos os participantes' },
            { value: 'current', label: 'Apenas os filtros atuais da tela' },
            { value: 'ldap', label: 'Apenas contas LDAP/SOGo' },
            { value: 'padrao', label: 'Apenas cadastro padrão' },
          ]}
          sortOptions={[
            { value: 'name', label: 'Ordem alfabética (A–Z)' },
            { value: 'organization', label: 'Por órgão (A–Z)' },
            { value: 'events_count', label: 'Mais eventos participados' },
          ]}
          busy={exportBusy}
          onClose={() => setExportOpen(false)}
          onConfirm={handleExportParticipants}
        />
      )}

      {toast && (
        <div className="v4-pp-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
