import CustomExportModal, { type CustomExportSelection } from '../components/CustomExportModal';
import { useMemo, useRef, useState } from 'react';
import { api, downloadFile } from '../api';
import { Empty, ErrorNotice, Success } from '../components/Interface';
import { formatPhone } from '../components/LocalizedInputs';
import StakeholderCreateV4 from '../components/StakeholderCreateV4';
import { usePagedSearch } from '../components/usePagedSearch';
import OrganizationsSubNav from '../components/OrganizationsSubNav';
import PaginationBar, { usePagination } from '../components/PaginationBar';
import type { Context, Session } from '../types';

type Stakeholder = {
  id: string;
  person_id: string;
  full_name: string;
  organization_name: string;
  organization_code?: string;
  sector_code?: string | null;
  sector_name?: string | null;
  role_level?: string | null;
  job_title?: string | null;
  email?: string | null;
  phone?: string | null;
  doe_monitored?: boolean;
  doe_mentions_count?: number;
  doe_last_mention?: string | null;
  tic_manager: boolean;
  login_status: 'blocked' | 'institutional' | 'other' | 'unlinked';
};

const loginLabels: Record<Stakeholder['login_status'], string> = {
  blocked: 'Bloqueado',
  institutional: 'Login ativo',
  other: 'Login ativo',
  unlinked: 'Sem login',
};

const ST_EXPORT_COLUMNS = [
  { key: 'name', label: 'Nome' },
  { key: 'organization', label: 'Órgão' },
  { key: 'sector', label: 'Setor' },
  { key: 'job_title', label: 'Cargo / Função' },
  { key: 'email', label: 'E-mail' },
  { key: 'phone', label: 'Telefone' },
  { key: 'doe_monitored', label: 'Monitoramento DOE' },
  { key: 'login_status', label: 'Acesso PRGD' },
];

function fmtMentionDate(iso: string | null | undefined) {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

export default function Stakeholders({
  ctx,
  onNavigate,
}: {
  ctx: Context;
  authMode?: Session['authMode'];
  onPeople?: () => void;
  onNavigate?: (view: string) => void;
  passwordLogin?: boolean;
}) {
  const [q, setQ] = useState('');
  const [doeFilter, setDoeFilter] = useState<'all' | 'monitored' | 'inactive'>('all');
  const [revision, setRevision] = useState(0);
  const [selectedId, setSelectedId] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [toggleBusy, setToggleBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3200);
  }

  function openCreatePage() {
    clearNotice();
    setCreating(true);
  }

  const result = usePagedSearch<Stakeholder>(
    '/api/stakeholders?q=' + encodeURIComponent(q),
    revision,
    100,
  );

  const counts = useMemo(() => {
    const all = result.items.length;
    const monitored = result.items.filter((s) => s.doe_monitored !== false).length;
    return { all, monitored, inactive: all - monitored };
  }, [result.items]);

  const filteredItems = useMemo(() => {
    if (doeFilter === 'monitored') return result.items.filter((s) => s.doe_monitored !== false);
    if (doeFilter === 'inactive') return result.items.filter((s) => s.doe_monitored === false);
    return result.items;
  }, [result.items, doeFilter]);

  const shPag = usePagination(filteredItems, [q, doeFilter, revision], 10);

  const inspected = useMemo(
    () =>
      filteredItems.find((s) => s.id === selectedId) ??
      shPag.pageItems[0] ??
      filteredItems[0] ??
      null,
    [filteredItems, shPag.pageItems, selectedId],
  );

  function clearNotice() {
    setError('');
    setSuccess('');
  }

  async function toggleDoeMonitoring(item: Stakeholder) {
    if (toggleBusy) return;
    const nextValue = item.doe_monitored === false;
    setToggleBusy(true);
    setError('');
    try {
      await api(`/api/stakeholders/${item.id}/monitoramento-doe`, { doeMonitored: nextValue }, 'PATCH');
      setSelectedId(item.id);
      setRevision((n) => n + 1);
      showToast(
        nextValue
          ? `Monitoramento DOE ativado para ${item.full_name}`
          : `Monitoramento DOE pausado para ${item.full_name}`,
      );
    } catch (e) {
      setError((e as Error).message || 'Não foi possível atualizar o monitoramento DOE.');
    } finally {
      setToggleBusy(false);
    }
  }

  async function handleExport(sel: CustomExportSelection) {
    setExportBusy(true);
    setError('');
    try {
      await downloadFile(
        '/api/exportacoes/stakeholders',
        {
          columns: sel.columns,
          scopeFilter: sel.filterValue,
          q: q.trim() || undefined,
          doeFilter,
          sortBy: sel.sortBy,
          groupByOrganization: sel.groupByOrganization,
          format: sel.format,
        },
        `stakeholders-prgd.${sel.format}`,
      );
      setExportOpen(false);
      showToast(`Exportação de stakeholders (${sel.format.toUpperCase()}) concluída.`);
    } catch (e) {
      setError((e as Error).message || 'Não foi possível exportar a lista de stakeholders.');
    } finally {
      setExportBusy(false);
    }
  }

  if (creating) {
    return (
      <StakeholderCreateV4
        ctx={ctx}
        onCancel={() => setCreating(false)}
        onSaved={(msg, newId) => {
          setCreating(false);
          setRevision((n) => n + 1);
          if (newId) setSelectedId(newId);
          showToast(msg);
        }}
      />
    );
  }

  return (
    <section className="v4-org-hub" aria-label="Stakeholders">
      <OrganizationsSubNav
        active="stakeholders"
        role={ctx.role}
        onNavigate={onNavigate}
        action={
          <>
            <button
              type="button"
              className="v4-btn-secondary"
              onClick={() => setExportOpen(true)}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                download
              </span>
              <span>Exportar stakeholders</span>
            </button>
            <button
              type="button"
              className="v4-btn-primary"
              onClick={openCreatePage}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                add
              </span>
              <span>Cadastrar stakeholder</span>
            </button>
          </>
        }
        toolbarRight={
          <div className="v4-agenda-search">
            <span className="material-symbols-outlined v4-search-icon" aria-hidden="true">
              search
            </span>
            <input
              type="search"
              className="v4-search-input"
              aria-label="Buscar cadastro"
              maxLength={100}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar cadastro..."
            />
          </div>
        }
      />

      <ErrorNotice message={result.error || error} />
      <Success message={success} />

      <div className="v4-bento-grid" aria-busy={result.loading}>
        {/* Left (8 cols): DOE Filter Banner + Stakeholders Cards + Pagination */}
        <div className="v4-org-list-col">
          <div className="v4-st-doe-bar">
            <div className="v4-st-doe-pills" role="group" aria-label="Filtro de monitoramento DOE">
              <button
                type="button"
                className={'v4-st-doe-pill' + (doeFilter === 'all' ? ' is-active' : '')}
                onClick={() => setDoeFilter('all')}
              >
                Todos ({counts.all})
              </button>
              <button
                type="button"
                className={'v4-st-doe-pill' + (doeFilter === 'monitored' ? ' is-active' : '')}
                onClick={() => setDoeFilter('monitored')}
              >
                Monitorados no DOE ({counts.monitored})
              </button>
              <button
                type="button"
                className={'v4-st-doe-pill' + (doeFilter === 'inactive' ? ' is-active' : '')}
                onClick={() => setDoeFilter('inactive')}
              >
                Sem monitoramento ({counts.inactive})
              </button>
            </div>
            {onNavigate && (
              <button
                type="button"
                className="v4-sector-manage-link"
                onClick={() => onNavigate('alertas-doe')}
              >
                Ver alertas DOE →
              </button>
            )}
          </div>

          {!filteredItems.length && !result.error ? (
            <div className="v4-empty-card">
              <span className="material-symbols-outlined" aria-hidden="true">
                groups
              </span>
              <h2 className="v4-agenda-row-title">
                {result.loading ? 'Buscando stakeholders…' : 'Nenhum stakeholder encontrado'}
              </h2>
              <p className="v4-event-meta">
                Ajuste a busca ou cadastre um novo stakeholder vinculado a um órgão.
              </p>
            </div>
          ) : (
            <div className="v4-org-list">
              {shPag.pageItems.map((item) => {
                const selectedRow = inspected?.id === item.id;
                const monitored = item.doe_monitored !== false;
                const orgSigla = item.organization_code || item.organization_name;
                const badgeSigla = item.sector_code ? `${orgSigla} · ${item.sector_code}` : orgSigla;
                const mentions = Number(item.doe_mentions_count ?? 0);
                const cargoParts = [
                  item.role_level || '',
                  item.job_title || (item.tic_manager ? 'Gestor de TIC' : ''),
                ].filter((v, idx, arr) => v && arr.indexOf(v) === idx);
                const cargo = cargoParts.length ? cargoParts.join(' · ') : 'Stakeholder';
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={'v4-org-card v4-st-card' + (selectedRow ? ' is-selected' : '')}
                    aria-pressed={selectedRow}
                    onClick={() => setSelectedId(item.id)}
                  >
                    <div className="v4-st-card-left">
                      <div className="v4-org-card-title-row">
                        <span className="v4-org-card-title">{item.full_name}</span>
                        <span className="v4-st-org-pill">{badgeSigla}</span>
                      </div>
                      <span className="v4-event-meta">
                        {cargo} ·{' '}
                        {monitored
                          ? `${mentions} ${mentions === 1 ? 'menção DOE' : 'menções DOE'}`
                          : 'Fora do monitoramento DOE'}
                      </span>
                    </div>
                    <div className="v4-st-card-badges">
                      <span
                        className={
                          'v4-st-status-pill ' + (monitored ? 'is-monitored' : 'is-inactive')
                        }
                      >
                        {monitored ? 'Monitorado no DOE' : 'Sem monitoramento'}
                      </span>
                      <span
                        className={
                          'v4-st-login-pill ' +
                          (item.login_status === 'institutional' || item.login_status === 'other'
                            ? 'is-active'
                            : 'is-unlinked')
                        }
                      >
                        {loginLabels[item.login_status]}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <PaginationBar
            id="stakeholders-pagination"
            variant="card"
            page={shPag.page}
            total={shPag.total}
            onPageChange={shPag.setPage}
            emptyText="Nenhum stakeholder encontrado"
            hasMore={result.nextOffset !== null}
            loadingMore={result.loading}
            onLoadMore={result.loadMore}
          />
        </div>

        {/* Right (4 cols): Sticky Stakeholder Inspector */}
        {inspected ? (
          <aside className="v4-inspector" aria-label="Ficha do stakeholder">
            <div className="v4-inspector-head">
              <div className="v4-inspector-head-title">
                <span className="material-symbols-outlined" aria-hidden="true">
                  person_search
                </span>
                <span>Ficha do stakeholder</span>
              </div>
              <span className="v4-inspector-status is-mono">
                {inspected.organization_code || 'ORG'}
              </span>
            </div>

            <div className="v4-inspector-body">
              <div className="v4-st-ins-head">
                <div>
                  <h2 className="v4-inspector-title">{inspected.full_name}</h2>
                  <span className="v4-event-meta">
                    {([
                      inspected.role_level || '',
                      inspected.job_title || (inspected.tic_manager ? 'Gestor de TIC' : 'Stakeholder'),
                    ]
                      .filter((v, idx, arr) => v && arr.indexOf(v) === idx)
                      .join(' · ')) +
                      (inspected.sector_code ? ` · ${inspected.sector_code}` : '')}
                  </span>
                </div>
                <span
                  className={
                    'v4-st-status-pill ' +
                    (inspected.doe_monitored !== false ? 'is-monitored' : 'is-inactive')
                  }
                >
                  {inspected.doe_monitored !== false ? 'Monitorado no DOE' : 'Sem monitoramento'}
                </span>
              </div>

              <div className="v4-ficha-kv">
                <div className="v4-ficha-kv-row">
                  <span className="v4-ficha-kv-label">Órgão</span>
                  <span className="v4-ficha-kv-value">
                    {inspected.organization_code || inspected.organization_name}
                  </span>
                </div>
                <div className="v4-ficha-kv-row">
                  <span className="v4-ficha-kv-label">Setor</span>
                  <span className="v4-ficha-kv-value is-mono">
                    {inspected.sector_code || 'Não informado'}
                  </span>
                </div>
                {(inspected.role_level || inspected.job_title) && (
                  <div className="v4-ficha-kv-row">
                    <span className="v4-ficha-kv-label">Nível / Cargo</span>
                    <span className="v4-ficha-kv-value">
                      {[inspected.role_level || '', inspected.job_title || '']
                        .filter((v, idx, arr) => v && arr.indexOf(v) === idx)
                        .join(' · ')}
                    </span>
                  </div>
                )}
                <div className="v4-ficha-kv-row">
                  <span className="v4-ficha-kv-label">E-mail</span>
                  <span className="v4-ficha-kv-value" style={{ color: 'var(--v4-primary)' }}>
                    {inspected.email || 'Não informado'}
                  </span>
                </div>
                <div className="v4-ficha-kv-row">
                  <span className="v4-ficha-kv-label">Telefone</span>
                  <span className="v4-ficha-kv-value is-mono">
                    {inspected.phone ? formatPhone(inspected.phone) : 'Não informado'}
                  </span>
                </div>
                <div className="v4-ficha-kv-row">
                  <span className="v4-ficha-kv-label">Acesso PRGD</span>
                  <span className="v4-ficha-kv-value">
                    {loginLabels[inspected.login_status]}
                  </span>
                </div>
              </div>

              <div className="v4-st-doe-box">
                <div className="v4-st-doe-box-head">
                  <span className="v4-st-doe-box-title">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      notifications_active
                    </span>
                    <span>Monitoramento DOE-PE</span>
                  </span>
                  <span className="v4-mono-meta">
                    {inspected.doe_monitored !== false
                      ? `${Number(inspected.doe_mentions_count ?? 0)} ${
                          Number(inspected.doe_mentions_count ?? 0) === 1 ? 'menção' : 'menções'
                        }`
                      : 'Inativo'}
                  </span>
                </div>
                <p className="v4-event-meta" style={{ margin: 0 }}>
                  {inspected.doe_monitored !== false
                    ? 'Nome e vínculo monitorados automaticamente nas edições diárias do Diário Oficial.'
                    : 'Este stakeholder não está incluído na rotina automática de leitura do DOE-PE.'}
                </p>
                <span className="v4-st-doe-last">
                  {inspected.doe_monitored !== false
                    ? inspected.doe_last_mention
                      ? `Última menção: ${fmtMentionDate(inspected.doe_last_mention)}`
                      : 'Sem menções registradas no DOE até o momento.'
                    : 'Ative o monitoramento para acompanhar publicações.'}
                </span>
              </div>

              <div className="v4-st-inspector-actions">
                <button
                  type="button"
                  className="v4-btn-primary"
                  style={{ width: '100%', justifyContent: 'center' }}
                  disabled={toggleBusy}
                  onClick={() => void toggleDoeMonitoring(inspected)}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    sync_alt
                  </span>
                  <span>
                    {inspected.doe_monitored !== false
                      ? 'Pausar monitoramento DOE'
                      : 'Ativar monitoramento DOE'}
                  </span>
                </button>
                {onNavigate && (
                  <button
                    type="button"
                    className="v4-btn-secondary"
                    style={{
                      width: '100%',
                      justifyContent: 'center',
                      color: 'var(--v4-primary)',
                    }}
                    onClick={() => onNavigate('alertas-doe')}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      open_in_new
                    </span>
                    <span>Ver publicações no Monitoramento DOE</span>
                  </button>
                )}
              </div>

              {/* Direct V4 Access Navigation for this Stakeholder */}
              {onNavigate && (
                <div className="v4-st-access-links">
                  <button
                    type="button"
                    className="v4-text-link"
                    onClick={() =>
                      onNavigate(inspected.login_status === 'unlinked' ? 'acessos-nova' : 'contas')
                    }
                  >
                    <span
                      className="material-symbols-outlined"
                      style={{ fontSize: '16px', verticalAlign: 'text-bottom' }}
                      aria-hidden="true"
                    >
                      manage_accounts
                    </span>{' '}
                    <span>Gerenciar acesso no PRGD</span>
                  </button>
                </div>
              )}
            </div>
          </aside>
        ) : (
          <aside className="v4-inspector" aria-label="Ficha do stakeholder">
            <div className="v4-inspector-head">
              <div className="v4-inspector-head-title">
                <span className="material-symbols-outlined" aria-hidden="true">
                  person_search
                </span>
                <span>Ficha do stakeholder</span>
              </div>
            </div>
            <div className="v4-inspector-body">
              <Empty>Selecione um stakeholder na lista para inspecionar os dados e o monitoramento DOE.</Empty>
            </div>
          </aside>
        )}
      </div>

      {exportOpen && (
        <CustomExportModal
          title="Exportar lista de stakeholders"
          subtitle="Exportação personalizada"
          columns={ST_EXPORT_COLUMNS}
          filterLabel="Quem exportar"
          filterOptions={[
            { value: 'all', label: 'Todos os stakeholders' },
            { value: 'current', label: 'Apenas filtros atuais' },
            { value: 'doe_active', label: 'Apenas monitorados no DOE' },
            { value: 'doe_inactive', label: 'Apenas sem monitoramento' },
          ]}
          defaultFilter="all"
          sortOptions={[
            { value: 'name', label: 'Ordem alfabética (A–Z)' },
            { value: 'organization', label: 'Por órgão (A–Z)' },
            { value: 'doe_desc', label: 'Mais menções no DOE' },
          ]}
          defaultSort="name"
          busy={exportBusy}
          onClose={() => !exportBusy && setExportOpen(false)}
          onConfirm={handleExport}
        />
      )}

      {toast && (
        <div className="v4-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </section>
  );
}
