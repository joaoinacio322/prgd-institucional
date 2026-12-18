import { useEffect, useRef, useState } from 'react';
import { api, catalogItems, downloadFile, exportRegistrations } from '../api';
import type { Event, Registration, Context } from '../types';
import AttendanceConfirmation from '../components/AttendanceConfirmation';
import CustomExportModal, { type CustomExportSelection } from '../components/CustomExportModal';
import { ErrorNotice, Success } from '../components/Interface';
import { usePagedSearch } from '../components/usePagedSearch';
import PaginationBar, { usePagination } from '../components/PaginationBar';
import RegistrationReceiptActions from '../components/RegistrationReceiptActions';
import V4Dialog from '../components/V4Dialog';
import EventRegistrationsPdfPreview, {
  type RegistrationsPdfPreviewData,
} from './EventRegistrationsPdfPreview';

type TabFilter = 'all' | 'confirmed' | 'checkin' | 'cancelled';

type RegistrationSummary = {
  confirmed: number;
  cancelled: number;
  checkedIn: number;
  organizations: number;
};

type RegistrationMeta = {
  receiptEmailEnabled: boolean;
  summary?: RegistrationSummary;
};

const shortEventDateFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

function formatEventDateShort(value?: string | null) {
  if (!value) return 'Data a definir';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Data a definir';
  return shortEventDateFormatter.format(date);
}

function formatRegistrationDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export default function Registrations({
  ctx,
  fixedEvent,
  initialMessage,
  onBack,
  onManage,
  onNavigate,
  onAddParticipant,
  canAddParticipant,
  onChanged,
}: {
  ctx: Context;
  fixedEvent?: Event;
  initialMessage?: string;
  onBack?: () => void;
  onManage?: () => void;
  onNavigate?: (view: string, eventHash?: string) => void;
  onAddParticipant?: () => void;
  canAddParticipant?: boolean;
  onChanged?: () => void;
}) {
  const [events, setEvents] = useState<Event[]>([]);
  const [selectedEventId, setEventId] = useState('');
  const [tab, setTab] = useState<TabFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(initialMessage ?? '');
  const [toast, setToast] = useState('');
  const [revision, setRevision] = useState(0);
  const [cancel, setCancel] = useState<Registration | null>(null);
  const [busy, setBusy] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [standalonePublicSlug, setStandalonePublicSlug] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [pdfPreview, setPdfPreview] = useState<RegistrationsPdfPreviewData | null>(null);
  const [lastExportPayload, setLastExportPayload] = useState<Record<string, unknown> | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const isStaff = ['admin', 'grgd'].includes(ctx.role);
  const fixedEventId = fixedEvent?.id;
  const eventId = fixedEventId ?? selectedEventId;

  useEffect(() => {
    if (initialMessage) setSuccess(initialMessage);
  }, [initialMessage]);

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(searchInput.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3200);
  }

  const filters: Record<string, string> = {
    ...(eventId ? { eventId } : {}),
    ...(tab === 'confirmed' ? { status: 'confirmed', checkin: 'no' } : {}),
    ...(tab === 'checkin' ? { status: 'confirmed', checkin: 'yes' } : {}),
    ...(tab === 'cancelled' ? { status: 'cancelled' } : {}),
    ...(query ? { q: query } : {}),
  };

  const registrations = usePagedSearch<Registration, RegistrationMeta>(
    '/api/inscricoes?' + new URLSearchParams(filters),
    revision,
    100,
  );
  const regPag = usePagination(registrations.items, [eventId, tab, query, revision], 10);

  const waitingForEmail =
    registrations.meta?.receiptEmailEnabled &&
    registrations.items.some(
      (item) => item.receipt_email_status === 'pending' || item.receipt_email_status === 'sending',
    );

  useEffect(() => {
    if (!waitingForEmail) return;
    const timer = window.setTimeout(() => setRevision((value) => value + 1), 15000);
    return () => window.clearTimeout(timer);
  }, [waitingForEmail, revision]);

  useEffect(() => {
    if (fixedEventId) return;
    catalogItems<Event>('/api/eventos')
      .then(setEvents)
      .catch((cause: Error) => setError(cause.message));
  }, [fixedEventId]);

  const selectedEvent = fixedEvent ?? events.find((event) => event.id === eventId);

  useEffect(() => {
    if (fixedEventId || !selectedEvent || !isStaff || selectedEvent.status === 'draft') {
      setStandalonePublicSlug(null);
      return;
    }
    let active = true;
    api<{ slug?: string | null; published?: unknown }>(
      `/api/eventos/${selectedEvent.id}/divulgacao`,
    )
      .then((res) => {
        if (!active) return;
        setStandalonePublicSlug(res.slug && res.published ? res.slug : null);
      })
      .catch(() => {
        if (active) setStandalonePublicSlug(null);
      });
    return () => {
      active = false;
    };
  }, [fixedEventId, selectedEvent?.id, selectedEvent?.status, isStaff]);

  const summary: RegistrationSummary = registrations.meta?.summary ?? {
    confirmed: selectedEvent?.occupied ?? 0,
    cancelled: 0,
    checkedIn: 0,
    organizations: 0,
  };

  const scopedQuota = ctx.role === 'manager';
  const totalEnrolled =
    scopedQuota && selectedEvent?.quota_occupied != null
      ? selectedEvent.quota_occupied
      : summary.confirmed;
  const capacity = scopedQuota ? selectedEvent?.quota_capacity : selectedEvent?.capacity;
  const availableSlots = !selectedEvent
    ? '—'
    : capacity == null
      ? 'Sem limite'
      : String(Math.max(0, capacity - totalEnrolled));

  const publicSlug = fixedEvent ? (fixedEvent.public_slug ?? null) : standalonePublicSlug;
  const publicUrl = publicSlug ? `/eventos/${publicSlug}` : null;

  function refresh() {
    setRevision((value) => value + 1);
    onChanged?.();
    if (!fixedEventId) {
      void catalogItems<Event>('/api/eventos')
        .then(setEvents)
        .catch((cause: Error) => setError(cause.message));
    }
  }

  function handleExportClick() {
    if (eventId) {
      setExportModalOpen(true);
      return;
    }
    void (async () => {
      setBusy(true);
      setError('');
      try {
        await exportRegistrations(filters);
        showToast('Lista exportada em CSV');
      } catch (cause) {
        setError((cause as Error).message);
      } finally {
        setBusy(false);
      }
    })();
  }

  async function handleCustomExport(selection: CustomExportSelection) {
    if (!eventId) return;
    setBusy(true);
    setError('');
    const basePayload = {
      columns: selection.columns,
      attendanceFilter: selection.filterValue as 'all' | 'present' | 'absent',
      sortBy: selection.sortBy as 'name' | 'registered_at' | 'organization',
      groupByOrganization: selection.groupByOrganization,
    };
    try {
      if (selection.format === 'pdf') {
        const preview = await api<RegistrationsPdfPreviewData>(
          `/api/eventos/${eventId}/inscritos/exportar`,
          { ...basePayload, format: 'preview' },
        );
        setLastExportPayload(basePayload);
        setExportModalOpen(false);
        setPdfPreview(preview);
      } else {
        await downloadFile(
          `/api/eventos/${eventId}/inscritos/exportar`,
          { ...basePayload, format: selection.format },
          `inscritos-evento.${selection.format}`,
        );
        setExportModalOpen(false);
        showToast(`Lista exportada em ${selection.format.toUpperCase()}`);
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadPdfFromPreview() {
    if (!eventId || !lastExportPayload) return;
    setBusy(true);
    setError('');
    try {
      await downloadFile(
        `/api/eventos/${eventId}/inscritos/exportar`,
        { ...lastExportPayload, format: 'pdf' },
        'inscritos-evento.pdf',
      );
      showToast('PDF baixado com sucesso');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckin(item: Registration) {
    setRowBusyId(item.id);
    setError('');
    try {
      await api(`/api/inscricoes/${item.id}/checkin`, {});
      showToast('Check-in confirmado!');
      refresh();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setRowBusyId(null);
    }
  }

  async function handleUndoCheckin(item: Registration) {
    setRowBusyId(item.id);
    setError('');
    try {
      await api(`/api/inscricoes/${item.id}/desfazer-checkin`, {});
      showToast('Check-in desfeito');
      refresh();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setRowBusyId(null);
    }
  }

  async function confirmCancel() {
    if (!cancel) return;
    setBusy(true);
    setError('');
    try {
      await api(`/api/inscricoes/${cancel.id}/cancelar`, {});
      setCancel(null);
      showToast('Inscrição cancelada e vaga liberada');
      refresh();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const addDisabledReason = fixedEvent
    ? fixedEvent.organization_quota_enabled
      ? 'Eventos com cota por órgão recebem inscrições via gestores de TIC.'
      : 'As inscrições deste evento não estão abertas no momento.'
    : undefined;

  if (pdfPreview) {
    return (
      <EventRegistrationsPdfPreview
        preview={pdfPreview}
        downloading={busy}
        onBack={() => setPdfPreview(null)}
        onDownloadPdf={handleDownloadPdfFromPreview}
      />
    );
  }

  return (
    <div className="v4-evatt-page">
      <section className="v4-evatt-head">
        <nav className="v4-evatt-breadcrumb" aria-label="Navegação contextual">
          {fixedEvent ? (
            <>
              <button
                type="button"
                className="v4-evatt-crumb-primary"
                onClick={onBack}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  arrow_back
                </span>
                <span>Agenda de eventos</span>
              </button>
              <span className="v4-evatt-crumb-sep" aria-hidden="true">
                /
              </span>
              <button
                type="button"
                className="v4-evatt-crumb-muted"
                onClick={onManage}
              >
                Gerenciar evento
              </button>
            </>
          ) : (
            <>
              {onNavigate && (
                <button
                  type="button"
                  className="v4-evatt-crumb-primary"
                  onClick={() => onNavigate('eventos')}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    arrow_back
                  </span>
                  <span>Agenda de eventos</span>
                </button>
              )}
              {selectedEvent && isStaff && onNavigate && (
                <>
                  <span className="v4-evatt-crumb-sep" aria-hidden="true">
                    /
                  </span>
                  <button
                    type="button"
                    className="v4-evatt-crumb-muted"
                    onClick={() => onNavigate('eventos', `${selectedEvent.id}/visao-geral`)}
                  >
                    Gerenciar evento
                  </button>
                </>
              )}
            </>
          )}
        </nav>

        <div className="v4-evatt-header-row">
          <div className="v4-evatt-title-group">
            <h1 className="v4-evatt-title">
              {selectedEvent ? `Inscritos · ${selectedEvent.title}` : 'Inscrições'}
            </h1>
            <p className="v4-evatt-subtitle">
              {selectedEvent
                ? `${formatEventDateShort(selectedEvent.starts_at)} · ${selectedEvent.location || 'Local a definir'}`
                : 'Acompanhamento consolidado de inscritos e credenciamento por evento'}
            </p>
          </div>

          <div className="v4-evatt-actions">
            {publicUrl ? (
              <a
                href={publicUrl}
                target="_blank"
                rel="noreferrer"
                className="v4-evatt-btn-outline"
              >
                <span className="material-symbols-outlined v4-evatt-icon-primary" aria-hidden="true">
                  open_in_new
                </span>
                <span>Página pública</span>
              </a>
            ) : fixedEvent && onManage ? (
              <button
                type="button"
                className="v4-evatt-btn-outline"
                onClick={onManage}
                title="Página pública ainda não publicada — abrir Gerenciar evento"
              >
                <span className="material-symbols-outlined v4-evatt-icon-primary" aria-hidden="true">
                  open_in_new
                </span>
                <span>Página pública</span>
              </button>
            ) : null}

            <button
              type="button"
              className="v4-evatt-btn-outline"
              disabled={busy}
              onClick={handleExportClick}
            >
              <span className="material-symbols-outlined v4-evatt-icon-primary" aria-hidden="true">
                download
              </span>
              <span>{busy ? 'Exportando…' : 'Exportar lista'}</span>
            </button>

            {fixedEvent && onAddParticipant ? (
              <button
                type="button"
                className="v4-evatt-btn-primary"
                disabled={canAddParticipant === false}
                title={canAddParticipant === false ? addDisabledReason : undefined}
                onClick={onAddParticipant}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  person_add
                </span>
                <span>Adicionar inscrito</span>
              </button>
            ) : !fixedEvent && selectedEvent && isStaff && onNavigate ? (
              <button
                type="button"
                className="v4-evatt-btn-primary"
                onClick={() => onNavigate('eventos', `${selectedEvent.id}/inscricoes`)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  person_add
                </span>
                <span>Abrir gestão do evento</span>
              </button>
            ) : null}
          </div>
        </div>
      </section>

      <Success message={success} />
      <ErrorNotice message={!cancel ? error : ''} />
      <ErrorNotice message={registrations.error} />

      <section className="v4-evatt-metrics" aria-label="Indicadores de inscritos">
        <div className="v4-evatt-metric-card">
          <span className="v4-evatt-metric-label">Total de inscritos</span>
          <strong className="v4-evatt-metric-value">{totalEnrolled}</strong>
        </div>
        <div className="v4-evatt-metric-card">
          <span className="v4-evatt-metric-label">Vagas disponíveis</span>
          <strong className="v4-evatt-metric-value is-primary">{availableSlots}</strong>
        </div>
        <div className="v4-evatt-metric-card">
          <span className="v4-evatt-metric-label">Check-ins realizados</span>
          <strong className="v4-evatt-metric-value">{summary.checkedIn}</strong>
        </div>
        <div className="v4-evatt-metric-card">
          <span className="v4-evatt-metric-label">Órgãos participantes</span>
          <strong className="v4-evatt-metric-value">{summary.organizations}</strong>
        </div>
      </section>

      {!!fixedEvent?.organization_quotas?.length && (
        <details className="v4-evatt-quotas">
          <summary>Vagas distribuídas por órgão ({fixedEvent.organization_quotas.length})</summary>
          <div className="v4-evatt-table-scroll">
            <table className="v4-evatt-table">
              <thead>
                <tr>
                  <th>Órgão</th>
                  <th>Cota</th>
                  <th>Confirmadas</th>
                  <th>Disponíveis</th>
                </tr>
              </thead>
              <tbody>
                {fixedEvent.organization_quotas.map((quota) => (
                  <tr key={quota.organizationId}>
                    <td>{quota.organizationName}</td>
                    <td className="v4-evatt-mono">{quota.capacity}</td>
                    <td className="v4-evatt-mono">{quota.occupied}</td>
                    <td className="v4-evatt-mono">{Math.max(0, quota.capacity - quota.occupied)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      <section className="v4-evatt-table-card" aria-label="Lista de inscritos">
        <div className="v4-evatt-toolbar">
          <div className="v4-evatt-tabs" role="tablist" aria-label="Filtrar por situação">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'all'}
              className={'v4-evatt-tab' + (tab === 'all' ? ' is-active' : '')}
              onClick={() => setTab('all')}
            >
              Todos
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'confirmed'}
              className={'v4-evatt-tab' + (tab === 'confirmed' ? ' is-active' : '')}
              onClick={() => setTab('confirmed')}
            >
              Confirmados
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'checkin'}
              className={'v4-evatt-tab' + (tab === 'checkin' ? ' is-active' : '')}
              onClick={() => setTab('checkin')}
            >
              Check-in
            </button>
            {(summary.cancelled > 0 || tab === 'cancelled') && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'cancelled'}
                className={'v4-evatt-tab' + (tab === 'cancelled' ? ' is-active' : '')}
                onClick={() => setTab('cancelled')}
              >
                Canceladas
              </button>
            )}
          </div>

          <div className="v4-evatt-toolbar-controls">
            {!fixedEventId && (
              <div className="v4-doe-select-wrap v4-evatt-event-select">
                <select
                  aria-label="Filtrar por evento"
                  className="v4-doe-select"
                  value={eventId}
                  onChange={(e) => setEventId(e.target.value)}
                >
                  <option value="">Todos os eventos</option>
                  {events.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
                <span
                  className="material-symbols-outlined v4-doe-select-caret"
                  aria-hidden="true"
                >
                  expand_more
                </span>
              </div>
            )}

            <div className="v4-evatt-search">
              <span className="material-symbols-outlined" aria-hidden="true">
                search
              </span>
              <input
                type="search"
                aria-label="Buscar nome, e-mail ou órgão"
                placeholder="Buscar nome, e-mail ou órgão..."
                value={searchInput}
                maxLength={100}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="v4-evatt-table-scroll">
          <table className="v4-evatt-table">
            <thead>
              <tr>
                <th>Participante</th>
                {!fixedEventId && <th>Evento</th>}
                <th>Órgão / Instituição</th>
                <th>Data da inscrição</th>
                <th>Situação</th>
                <th className="is-right">Credenciamento</th>
              </tr>
            </thead>
            <tbody>
              {regPag.pageItems.map((r) => {
                const isCheckedIn = r.status === 'confirmed' && Boolean(r.attended_at);
                const isCancelled = r.status === 'cancelled';
                const canManualCheckin =
                  isStaff &&
                  r.status === 'confirmed' &&
                  !isCheckedIn &&
                  !r.attendance_finalized &&
                  !['draft', 'cancelled'].includes(r.event_status);
                const canUndoCheckin =
                  isStaff &&
                  isCheckedIn &&
                  !r.attended_by_code &&
                  !r.attendance_finalized;
                const canCancel =
                  r.status === 'confirmed' && !r.attended_at && !r.attendance_closed;
                const orgDisplay =
                  r.organization_code &&
                  !r.organization_name.toUpperCase().includes(r.organization_code.toUpperCase())
                    ? `${r.organization_name} (${r.organization_code})`
                    : r.organization_name;

                return (
                  <tr key={r.id}>
                    <td>
                      <div className="v4-evatt-participant">
                        <span className="v4-evatt-participant-name">{r.participant_name}</span>
                        <span className="v4-evatt-participant-email">{r.work_email}</span>
                      </div>
                    </td>
                    {!fixedEventId && (
                      <td className="v4-evatt-event-col">{r.event_title}</td>
                    )}
                    <td>
                      <div className="v4-evatt-org-cell">
                        <span>{orgDisplay}</span>
                        {r.sector_name && (
                          <span className="v4-evatt-sector-sub">{r.sector_name}</span>
                        )}
                      </div>
                    </td>
                    <td className="v4-evatt-mono">{formatRegistrationDate(r.created_at)}</td>
                    <td>
                      <span
                        className={
                          'v4-evatt-badge ' +
                          (isCancelled
                            ? 'is-cancelled'
                            : isCheckedIn
                              ? 'is-checkin'
                              : 'is-confirmed')
                        }
                      >
                        {isCancelled ? 'Cancelada' : isCheckedIn ? 'Check-in' : 'Confirmado'}
                      </span>
                    </td>
                    <td className="is-right">
                      <div className="v4-evatt-row-actions">
                        {canManualCheckin && (
                          <button
                            type="button"
                            className="v4-evatt-btn-checkin"
                            disabled={rowBusyId === r.id}
                            onClick={() => void handleCheckin(r)}
                          >
                            {rowBusyId === r.id ? 'Salvando…' : 'Fazer check-in'}
                          </button>
                        )}

                        {canUndoCheckin && (
                          <button
                            type="button"
                            className="v4-evatt-btn-undo"
                            disabled={rowBusyId === r.id}
                            onClick={() => void handleUndoCheckin(r)}
                          >
                            {rowBusyId === r.id ? 'Salvando…' : 'Desfazer'}
                          </button>
                        )}

                        {isCheckedIn && r.attended_by_code && (
                          <span className="v4-evatt-code-note">Via código</span>
                        )}

                        {!isStaff &&
                          r.status === 'confirmed' &&
                          r.person_id === ctx.personId &&
                          r.rotating_attendance_enabled !== false &&
                          !r.attended_at && (
                            <AttendanceConfirmation registrationId={r.id} onConfirmed={refresh} />
                          )}

                        {r.status === 'confirmed' &&
                          r.event_status !== 'cancelled' &&
                          registrations.meta?.receiptEmailEnabled && (
                            <RegistrationReceiptActions
                              id={r.id}
                              scope="management"
                              status={r.receipt_email_status}
                              emailEnabled
                              onQueued={() => setRevision((value) => value + 1)}
                            />
                          )}

                        {canCancel && (
                          <button
                            type="button"
                            className="v4-evatt-btn-cancel"
                            aria-label={`Cancelar inscrição de ${r.participant_name}`}
                            title="Cancelar inscrição"
                            onClick={() => {
                              setError('');
                              setCancel(r);
                            }}
                          >
                            <span className="material-symbols-outlined" aria-hidden="true">
                              person_remove
                            </span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {registrations.loading && (
          <div className="v4-evatt-state" role="status">
            Carregando inscritos…
          </div>
        )}

        {!registrations.loading && !registrations.error && !registrations.items.length && (
          <div className="v4-evatt-empty">
            <span className="material-symbols-outlined" aria-hidden="true">
              group_off
            </span>
            <p>Nenhum inscrito encontrado para os filtros aplicados.</p>
          </div>
        )}

        <PaginationBar
          id="att-pagination"
          variant="footer"
          page={regPag.page}
          total={regPag.total}
          onPageChange={regPag.setPage}
          emptyText="Nenhum inscrito encontrado"
          hasMore={registrations.nextOffset !== null}
          loadingMore={registrations.loading}
          onLoadMore={registrations.loadMore}
        />
      </section>

      {cancel && (
        <V4Dialog
          title="Cancelar inscrição?"
          icon="warning"
          tone="danger"
          role="alertdialog"
          size="sm"
          busy={busy}
          onClose={() => setCancel(null)}
        >
          <p style={{ margin: 0, fontSize: '14px', color: 'var(--v4-on-surface)' }}>
            <strong>{cancel.participant_name}</strong> está inscrito em{' '}
            <strong>{cancel.event_title}</strong>.
          </p>
          <p className="v4-dialog-note">
            O cancelamento libera a vaga imediatamente e preserva o registro histórico da ação.
          </p>
          <ErrorNotice message={error} />
          <div className="v4-dialog-actions">
            <button
              type="button"
              className="v4-btn-secondary"
              disabled={busy}
              onClick={() => setCancel(null)}
            >
              Manter inscrição
            </button>
            <button
              type="button"
              className="v4-btn-danger-solid"
              disabled={busy}
              onClick={() => void confirmCancel()}
            >
              {busy ? 'Cancelando…' : 'Confirmar cancelamento'}
            </button>
          </div>
        </V4Dialog>
      )}

      {exportModalOpen && (
        <CustomExportModal
          title="Exportar lista de inscritos"
          subtitle="Selecione os atributos, filtros, ordenação e formato institucional."
          columns={[
            { key: 'name', label: 'Nome' },
            { key: 'organization', label: 'Órgão' },
            { key: 'email', label: 'E-mail' },
            { key: 'phone', label: 'Telefone' },
            { key: 'registered_at', label: 'Data da inscrição' },
            { key: 'attendance', label: 'Presença' },
          ]}
          filterLabel="Filtro de público"
          filterOptions={[
            { value: 'all', label: 'Todos os inscritos' },
            { value: 'present', label: 'Apenas presentes' },
            { value: 'absent', label: 'Apenas não presentes' },
          ]}
          sortOptions={[
            { value: 'name', label: 'Ordem alfabética (A–Z)' },
            { value: 'registered_at', label: 'Ordem de inscrição' },
            { value: 'organization', label: 'Por órgão (A–Z)' },
          ]}
          defaultGroupByOrg
          busy={busy}
          onClose={() => setExportModalOpen(false)}
          onConfirm={handleCustomExport}
        />
      )}

      {toast && (
        <div className="v4-evatt-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
