import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { ErrorNotice, roleLabel } from '../components/Interface';
import ManagerEventCards from '../components/ManagerEventCards';
import type { Context } from '../types';

type ActiveEventItem = {
  id: string;
  title: string;
  starts_at: string;
  location: string;
  status: string;
  capacity: number | null;
  occupied: number;
  percent: number | null;
};

type DoeAlertItem = {
  id: string;
  person_name: string;
  act_type: string;
  organization_name: string | null;
  published_at: string | null;
  unread: boolean;
};

type AuditItem = {
  id: string;
  action: string;
  resource_type: string;
  created_at: string;
  actor_name: string | null;
};

type OverviewData = {
  kpis: {
    events: number;
    participants: number;
    registrations: number;
    doeAlerts: number | null;
  };
  activeEvents: ActiveEventItem[];
  recentDoeAlerts: DoeAlertItem[];
  recentAudit: AuditItem[];
};

type SearchData = {
  events: { id: string; title: string; starts_at: string; location: string; status: string }[];
  organizations: { id: string; code: string; name: string }[];
  participants: { id: string; full_name: string; work_email: string; organization_name: string }[];
  doeAlerts: {
    id: string;
    person_name: string;
    act_type: string;
    organization_name: string | null;
    published_at: string | null;
  }[];
};

const auditLabels: Record<string, string> = {
  'event.created': 'Novo evento criado',
  'event.updated': 'Configuração do evento atualizada',
  'event.published': 'Evento publicado',
  'event.cancelled': 'Evento cancelado',
  'event.ended': 'Evento encerrado',
  'event.showcase_updated': 'Página pública do evento atualizada',
  'event.program_updated': 'Programação do evento atualizada',
  'registration.created': 'Nova inscrição registrada',
  'registration.cancelled': 'Inscrição cancelada',
  'account.invited': 'Convite de conta enviado',
  'account.invitation_activated': 'Primeiro acesso concluído',
  'account.password_reset_requested': 'Redefinição de senha solicitada',
  'account.password_reset_completed': 'Senha redefinida',
  'account.ldap_registered': 'Conta LDAP vinculada',
  'doe.occurrence_received': 'Ocorrência DOE recebida',
  'venue.created': 'Novo local cadastrado',
  'organization.created': 'Órgão cadastrado',
};

function formatEventDate(iso: string) {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatShortDayMonth(dateStr: string | null) {
  if (!dateStr) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (match) return `${match[3]}/${match[2]}`;
  return dateStr;
}

function formatTime(iso: string) {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '—';
  }
}

export default function Overview({
  ctx,
  navigate,
}: {
  ctx: Context;
  navigate: (view: string, eventHash?: string) => void;
}) {
  const staff = ctx.role === 'admin' || ctx.role === 'grgd';
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState('');
  const [flowStep, setFlowStep] = useState<1 | 2 | 3>(1);

  // Busca global
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchData | null>(null);
  const [searching, setSearching] = useState(false);
  const searchWrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    api<OverviewData>('/api/visao-geral')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((e) => {
        if (active) setError((e as Error).message);
      });
    return () => {
      active = false;
    };
  }, [ctx.membershipId]);

  useEffect(() => {
    const clean = query.trim();
    if (clean.length < 2) {
      setSearchResults(null);
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      api<SearchData>(`/api/busca?q=${encodeURIComponent(clean)}`)
        .then((res) => {
          if (active) setSearchResults(res);
        })
        .catch(() => {
          if (active) setSearchResults(null);
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    if (!searchResults) return;
    function close(e: MouseEvent | KeyboardEvent) {
      if (e instanceof KeyboardEvent) {
        if (e.key === 'Escape') setSearchResults(null);
      } else if (!searchWrap.current?.contains(e.target as Node)) {
        setSearchResults(null);
      }
    }
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', close);
    };
  }, [searchResults]);

  const flowSteps = {
    1: {
      title: staff ? 'Organize os colaboradores e órgãos' : 'Organize os colaboradores do órgão',
      desc: staff
        ? 'Cadastre setores, pontos focais e valide vínculos institucionais antes da abertura das inscrições.'
        : 'Mantenha atualizados os colaboradores e setores do seu órgão para agilizar inscrições.',
      action: () => navigate(staff ? 'stakeholders' : 'colaboradores'),
    },
    2: {
      title: staff ? 'Configure o evento e a identidade visual' : 'Escolha um evento na agenda',
      desc: staff
        ? 'Defina programação multi-dias, local, identidade visual da página pública e canais de contato.'
        : 'Confira o público-alvo, período de inscrições e vagas disponíveis para o seu órgão.',
      action: () => navigate('eventos'),
    },
    3: {
      title: 'Acompanhe presença e exporte relatórios',
      desc: 'Monitore check-ins em tempo real por órgão e exporte listas oficiais em CSV ou PDF.',
      action: () => navigate('relatorios'),
    },
  }[flowStep];

  const hasSearchHits =
    searchResults &&
    (searchResults.events.length > 0 ||
      searchResults.organizations.length > 0 ||
      searchResults.participants.length > 0 ||
      searchResults.doeAlerts.length > 0);

  return (
    <div className="v4-overview">
      {/* Clean Editorial Header */}
      <section className="v4-editorial-header">
        <div className="v4-editorial-left">
          <div className="v4-editorial-badges">
            <span className="v4-org-pill">{ctx.organizationName} · Painel principal</span>
            <span className="v4-role-label">{roleLabel[ctx.role]}</span>
          </div>
          <h1 className="v4-editorial-title">Central de Relacionamento Digital</h1>
          <p className="v4-editorial-subtitle">
            {staff
              ? 'Gerencie eventos estaduais, acompanhe publicações do Diário Oficial e coordene os pontos focais de TIC.'
              : 'Acompanhe eventos estaduais, gerencie colaboradores do seu órgão e realize inscrições.'}
          </p>
        </div>

        <div className="v4-editorial-actions">
          <button type="button" className="v4-btn-secondary" onClick={() => navigate('eventos')}>
            <span className="material-symbols-outlined" aria-hidden="true">
              calendar_month
            </span>
            <span>Agenda de eventos</span>
          </button>
          {staff && (
            <button
              type="button"
              className="v4-btn-primary"
              onClick={() => navigate('eventos', 'criar')}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                add
              </span>
              <span>Criar evento</span>
            </button>
          )}
        </div>
      </section>

      <ErrorNotice message={error} />

      {/* Search + Quick KPI Strip */}
      <section className="v4-command-bar" aria-label="Busca rápida e indicadores">
        <div className="v4-search-box" ref={searchWrap}>
          <span className="material-symbols-outlined v4-search-icon" aria-hidden="true">
            search
          </span>
          <input
            type="search"
            className="v4-search-input"
            aria-label="Buscar evento, órgão, participante ou alerta DOE"
            placeholder={
              staff
                ? 'Buscar evento, órgão, participante ou alerta DOE...'
                : 'Buscar evento, órgão ou colaborador...'
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query.trim().length >= 2 && (searching || searchResults) && (
            <div className="v4-search-results" role="region" aria-label="Resultados da busca">
              {searching ? (
                <div className="v4-empty-box">Buscando…</div>
              ) : !hasSearchHits ? (
                <div className="v4-empty-box">Nenhum resultado encontrado para "{query.trim()}".</div>
              ) : (
                <>
                  {searchResults!.events.length > 0 && (
                    <div>
                      <div className="v4-search-group-title">Eventos</div>
                      {searchResults!.events.map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          className="v4-search-item"
                          onClick={() => {
                            setSearchResults(null);
                            navigate('eventos', staff ? `${ev.id}/visao-geral` : undefined);
                          }}
                        >
                          <span>
                            <strong>{ev.title}</strong>
                            <small>{formatEventDate(ev.starts_at)} · {ev.location}</small>
                          </span>
                          <span className="material-symbols-outlined" aria-hidden="true">
                            arrow_forward
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults!.organizations.length > 0 && (
                    <div>
                      <div className="v4-search-group-title">Órgãos</div>
                      {searchResults!.organizations.map((org) => (
                        <button
                          key={org.id}
                          type="button"
                          className="v4-search-item"
                          onClick={() => {
                            setSearchResults(null);
                            navigate('orgaos');
                          }}
                        >
                          <span>
                            <strong>{org.name}</strong>
                            <small>{org.code}</small>
                          </span>
                          <span className="material-symbols-outlined" aria-hidden="true">
                            arrow_forward
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults!.participants.length > 0 && (
                    <div>
                      <div className="v4-search-group-title">Pessoas</div>
                      {searchResults!.participants.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="v4-search-item"
                          onClick={() => {
                            setSearchResults(null);
                            navigate(staff ? 'stakeholders' : 'colaboradores');
                          }}
                        >
                          <span>
                            <strong>{p.full_name}</strong>
                            <small>{p.organization_name} · {p.work_email}</small>
                          </span>
                          <span className="material-symbols-outlined" aria-hidden="true">
                            arrow_forward
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults!.doeAlerts.length > 0 && (
                    <div>
                      <div className="v4-search-group-title">Alertas DOE</div>
                      {searchResults!.doeAlerts.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className="v4-search-item"
                          onClick={() => {
                            setSearchResults(null);
                            navigate('alertas-doe');
                          }}
                        >
                          <span>
                            <strong>{d.person_name}</strong>
                            <small>
                              {d.act_type}
                              {d.organization_name ? ` · ${d.organization_name}` : ''}
                            </small>
                          </span>
                          <span className="v4-feed-date">{formatShortDayMonth(d.published_at)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        <div className="v4-kpi-strip">
          <button type="button" className="v4-kpi-pill" onClick={() => navigate('eventos')}>
            <span className="v4-kpi-value">{data?.kpis.events ?? '—'}</span>
            <span className="v4-kpi-label">Eventos</span>
          </button>
          <button
            type="button"
            className="v4-kpi-pill"
            onClick={() => navigate(staff ? 'stakeholders' : 'colaboradores')}
          >
            <span className="v4-kpi-value">{data?.kpis.participants ?? '—'}</span>
            <span className="v4-kpi-label">Equipe</span>
          </button>
          {staff ? (
            <button type="button" className="v4-kpi-pill" onClick={() => navigate('alertas-doe')}>
              <span className="v4-kpi-value">{data?.kpis.doeAlerts ?? '—'}</span>
              <span className="v4-kpi-label">Alertas DOE</span>
            </button>
          ) : (
            <button type="button" className="v4-kpi-pill" onClick={() => navigate('inscricoes')}>
              <span className="v4-kpi-value">{data?.kpis.registrations ?? '—'}</span>
              <span className="v4-kpi-label">Inscrições</span>
            </button>
          )}
        </div>
      </section>

      {ctx.role === 'manager' && (
        <ManagerEventCards ctx={ctx} onOpenEvents={() => navigate('eventos')} />
      )}

      {/* Two-Column 8+4 Workspace */}
      <section className="v4-bento-grid">
        {/* Left (8 cols): Active Events & Operational Guide */}
        <div className="v4-bento-col">
          <article className="v4-card">
            <div className="v4-card-head">
              <div className="v4-card-title-group">
                <span className="v4-accent-bar" aria-hidden="true" />
                <div>
                  <h2>Radar de eventos ativos</h2>
                  <p>Acompanhe a ocupação de vagas e acesse o gerenciamento rápido.</p>
                </div>
              </div>
              <button type="button" className="v4-text-link" onClick={() => navigate('eventos')}>
                Abrir agenda →
              </button>
            </div>

            {!data ? (
              <div className="v4-empty-box">Carregando eventos…</div>
            ) : data.activeEvents.length === 0 ? (
              <div className="v4-empty-box">
                Nenhum evento ativo encontrado no momento.
              </div>
            ) : (
              <div className="v4-event-list">
                {data.activeEvents.map((ev) => (
                  <div key={ev.id} className="v4-event-row">
                    <div className="v4-event-top">
                      <div className="v4-event-info">
                        <span className="v4-event-name">{ev.title}</span>
                        <span className="v4-event-meta">
                          {formatEventDate(ev.starts_at)} · {ev.location}
                        </span>
                      </div>
                      <div className="v4-event-actions">
                        {staff ? (
                          <>
                            <button
                              type="button"
                              className="v4-btn-sm-primary"
                              onClick={() => navigate('eventos', `${ev.id}/visao-geral`)}
                            >
                              Gerenciar
                            </button>
                            <button
                              type="button"
                              className="v4-btn-sm-outline"
                              onClick={() => navigate('eventos', `${ev.id}/inscricoes`)}
                            >
                              Inscritos
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="v4-btn-sm-outline"
                            onClick={() => navigate('eventos')}
                          >
                            Abrir na agenda
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="v4-progress-row">
                      <div className="v4-progress-track">
                        <div
                          className="v4-progress-fill"
                          style={{ width: `${ev.percent ?? (ev.occupied > 0 ? 100 : 0)}%` }}
                        />
                      </div>
                      <span className="v4-mono-meta">
                        {ev.capacity != null
                          ? `${ev.occupied} / ${ev.capacity} vagas (${ev.percent ?? 0}%)`
                          : `${ev.occupied} inscritos`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </article>

          {/* Interactive 3-Mode Operational Guide */}
          <article className="v4-card">
            <div className="v4-card-head">
              <div className="v4-card-title-group">
                <div className="v4-route-icon" aria-hidden="true">
                  <span className="material-symbols-outlined">route</span>
                </div>
                <div>
                  <h2>Fluxo rápido de operação</h2>
                  <p>Etapas recomendadas para publicar e acompanhar um evento.</p>
                </div>
              </div>
              <div className="v4-flow-tabs" role="tablist" aria-label="Etapas do fluxo rápido">
                {([1, 2, 3] as const).map((step) => (
                  <button
                    key={step}
                    type="button"
                    role="tab"
                    aria-selected={flowStep === step}
                    className={`v4-flow-tab${flowStep === step ? ' active' : ''}`}
                    onClick={() => setFlowStep(step)}
                  >
                    {step === 1 ? '1. Rede' : step === 2 ? '2. Evento' : '3. Presença'}
                  </button>
                ))}
              </div>
            </div>
            <div className="v4-flow-preview">
              <div className="v4-event-info">
                <span className="v4-event-name">{flowSteps.title}</span>
                <span className="v4-event-meta">{flowSteps.desc}</span>
              </div>
              <button type="button" className="v4-btn-tonal" onClick={flowSteps.action}>
                Acessar
              </button>
            </div>
          </article>
        </div>

        {/* Right (4 cols): Sticky Feed & Recent Audit */}
        <aside className="v4-bento-col v4-bento-aside">
          {staff ? (
            <article className="v4-card">
              <div className="v4-card-head">
                <div className="v4-card-title-group">
                  <span className="v4-accent-bar" aria-hidden="true" />
                  <h2>Alertas DOE recentes</h2>
                </div>
                <span className="v4-count-pill">{data?.kpis.doeAlerts ?? 0} novos</span>
              </div>

              {!data ? (
                <div className="v4-empty-box">Carregando ocorrências…</div>
              ) : data.recentDoeAlerts.length === 0 ? (
                <div className="v4-empty-box">Nenhuma ocorrência DOE recebida até o momento.</div>
              ) : (
                <div className="v4-feed-list">
                  {data.recentDoeAlerts.map((alert) => (
                    <button
                      key={alert.id}
                      type="button"
                      className="v4-feed-item"
                      onClick={() => navigate('alertas-doe')}
                    >
                      <div className="v4-event-info">
                        <span className="v4-event-name">{alert.person_name}</span>
                        <span className="v4-event-meta">
                          {alert.act_type}
                          {alert.organization_name ? ` · ${alert.organization_name}` : ''}
                        </span>
                      </div>
                      <span className="v4-feed-date">
                        {formatShortDayMonth(alert.published_at)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                className="v4-btn-tonal v4-btn-tonal-full"
                onClick={() => navigate('alertas-doe')}
              >
                Triar todas as ocorrências DOE
              </button>
            </article>
          ) : (
            <article className="v4-card">
              <div className="v4-card-head">
                <div className="v4-card-title-group">
                  <span className="v4-accent-bar" aria-hidden="true" />
                  <h2>Seu espaço institucional</h2>
                </div>
              </div>
              <p className="v4-event-meta">
                Você atua como <strong>{roleLabel[ctx.role]}</strong> em{' '}
                <strong>{ctx.organizationName}</strong>. O servidor valida seu escopo em cada
                operação.
              </p>
              <button
                type="button"
                className="v4-btn-tonal v4-btn-tonal-full"
                onClick={() => navigate('inscricoes')}
              >
                Ver inscrições do órgão
              </button>
            </article>
          )}

          {ctx.role === 'admin' && (
            <article className="v4-card">
              <div className="v4-card-head">
                <div className="v4-card-title-group">
                  <span className="v4-accent-bar" aria-hidden="true" />
                  <h2>Últimas ações</h2>
                </div>
                <button
                  type="button"
                  className="v4-text-link"
                  onClick={() => navigate('auditoria')}
                >
                  Auditoria →
                </button>
              </div>
              {!data ? (
                <div className="v4-empty-box">Carregando ações…</div>
              ) : data.recentAudit.length === 0 ? (
                <div className="v4-empty-box">Nenhuma ação recente registrada.</div>
              ) : (
                <div>
                  {data.recentAudit.map((item) => (
                    <div key={item.id} className="v4-audit-row">
                      <span>{auditLabels[item.action] ?? item.action}</span>
                      <span className="v4-mono-meta">{formatTime(item.created_at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </article>
          )}
        </aside>
      </section>
    </div>
  );
}
