import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import atiLogo from '../assets/ati-logo.png';
import { eventMapEmbed } from '../components/event-map';
import { formatShortAddress, type InstitutionDetail } from '../components/InstitutionFields';
import { Empty, ErrorNotice, Success } from '../components/Interface';
import OrganizationFormV4 from '../components/OrganizationFormV4';
import OrganizationProfileV4 from '../components/OrganizationProfileV4';
import OrganizationsSubNav from '../components/OrganizationsSubNav';
import PaginationBar, { usePagination } from '../components/PaginationBar';
import V4Dialog from '../components/V4Dialog';
import type { Context, Page } from '../types';

type CatalogRow = Record<string, string | number | null | undefined>;

type OrgRelated = {
  sectors: { id: string; name: string; code?: string | null; type?: string | null }[];
  stakeholders: { id: string; full_name: string; tic_manager: boolean }[];
  venues: {
    id: string;
    name: string;
    space?: string | null;
    capacity?: number | null;
    municipality?: string | null;
    neighborhood?: string | null;
  }[];
};

function str(val: unknown) {
  return val == null ? '' : String(val);
}

function OrgAvatar({
  code,
  logoImage,
  large = false,
}: {
  code: string;
  logoImage?: string;
  large?: boolean;
}) {
  const isAti = code.trim().toUpperCase() === 'ATI';
  const cls = large ? 'v4-ficha-avatar-lg' : 'v4-org-avatar';
  return (
    <span className={cls} aria-hidden="true">
      {logoImage ? (
        <img src={logoImage} alt="" />
      ) : isAti ? (
        <img src={atiLogo} width={191} height={222} alt="" />
      ) : (
        <span
          className="material-symbols-outlined"
          style={{ fontSize: large ? '26px' : '22px' }}
        >
          account_balance
        </span>
      )}
    </span>
  );
}

export default function Catalogs({
  ctx,
  onNavigate,
}: {
  ctx: Context;
  onNavigate?: (view: string) => void;
}) {
  const staff = ctx.role === 'admin' || ctx.role === 'grgd';
  const [rows, setRows] = useState<CatalogRow[]>([]),
    [next, setNext] = useState<number | null>(null),
    [search, setSearch] = useState(''),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [revision, setRevision] = useState(0),
    [loading, setLoading] = useState(false),
    [selectedId, setSelectedId] = useState(''),
    [related, setRelated] = useState<OrgRelated | null>(null),
    [profileView, setProfileView] = useState<{ id: string; focus?: 'dados' | 'locais' } | null>(
      null,
    ),
    [editFromProfile, setEditFromProfile] = useState(false),
    [recordAction, setRecordAction] = useState<{ id?: string; mode: 'create' | 'edit' } | null>(null),
    [deleteModal, setDeleteModal] = useState<{
      id: string;
      name: string;
      code: string;
      version: number;
      impact: Record<string, number> | null;
    } | null>(null),
    [deleteLoading, setDeleteLoading] = useState(false),
    [deleteBusy, setDeleteBusy] = useState(false),
    [deleteReason, setDeleteReason] = useState(''),
    [deleteError, setDeleteError] = useState('');

  async function openDeleteModal(orgId: string, name: string, code: string) {
    setDeleteReason('');
    setDeleteError('');
    setDeleteLoading(true);
    setDeleteModal({ id: orgId, name, code, version: 0, impact: null });
    try {
      const detail = await api<InstitutionDetail>(`/api/orgaos/${orgId}`);
      setDeleteModal({
        id: orgId,
        name: str(detail.record.name) || name,
        code: str(detail.record.code) || code,
        version: Number(detail.record.version ?? 0),
        impact: detail.impact ?? null,
      });
    } catch (e) {
      setDeleteError((e as Error).message);
    } finally {
      setDeleteLoading(false);
    }
  }

  async function confirmDeleteOrg() {
    if (!deleteModal || deleteReason.trim().length < 3) {
      setDeleteError('Informe o motivo da exclusão (mínimo 3 caracteres).');
      return;
    }
    setDeleteBusy(true);
    setDeleteError('');
    try {
      const result = await api<{ status?: string }>(`/api/orgaos/${deleteModal.id}/excluir`, {
        expectedVersion: deleteModal.version,
        reason: deleteReason.trim(),
      });
      setDeleteModal(null);
      setSuccess(
        result.status === 'pending'
          ? 'Solicitação enviada para aprovação do administrador PRGD.'
          : 'Cadastro excluído dos ativos. Histórico preservado.',
      );
      setRevision((v) => v + 1);
    } catch (e) {
      setDeleteError((e as Error).message);
    } finally {
      setDeleteBusy(false);
    }
  }
  const generation = useRef(0);

  async function load(offset = 0) {
    const ticket = ++generation.current;
    setError('');
    setLoading(true);
    try {
      const query = new URLSearchParams({ limit: '100', offset: String(offset), q: search });
      const data = await api<Page<CatalogRow>>('/api/orgaos?' + query);
      if (ticket !== generation.current) return;
      setRows((old) => (offset ? [...old, ...data.items] : data.items));
      setNext(data.nextOffset);
    } catch (e) {
      if (ticket === generation.current) setError((e as Error).message);
    } finally {
      if (ticket === generation.current) setLoading(false);
    }
  }

  useEffect(() => {
    setSelectedId('');
    setProfileView(null);
    void load();
    return () => {
      generation.current++;
    };
  }, [search, revision]);

  const orgPag = usePagination(rows, [search, revision], 10);
  const activeRow = rows.find((r) => str(r.id) === selectedId) ?? orgPag.pageItems[0] ?? rows[0] ?? null;
  const activeRowId = str(activeRow?.id);
  const activeOrgName = str(activeRow?.name);
  const activeOrgCode = str(activeRow?.code);

  useEffect(() => {
    if (!activeRowId) {
      setRelated(null);
      return;
    }
    let active = true;
    Promise.all([
      api<{
        sectors: Array<{
          id: string;
          code: string;
          name: string;
          area: string;
          links: Array<{ sectorId: string; organizationId: string }>;
        }>;
      }>('/api/setores-catalogo')
        .then((res) => {
          const items: OrgRelated['sectors'] = [];
          for (const def of res.sectors ?? []) {
            const match = def.links.find((l) => l.organizationId === activeRowId);
            if (match) {
              items.push({
                id: match.sectorId || def.id,
                name: def.name,
                code: def.code,
                type: def.area || null,
              });
            }
          }
          return { items, nextOffset: null };
        })
        .catch(() => ({ items: [] as OrgRelated['sectors'], nextOffset: null })),
      staff
        ? api<
            Page<{ id: string; full_name: string; organization_name: string; tic_manager: boolean }>
          >(`/api/stakeholders?q=${encodeURIComponent(activeOrgName)}&limit=50`).catch(() => ({
            items: [],
            nextOffset: null,
          }))
        : Promise.resolve({ items: [], nextOffset: null }),
      staff
        ? api<
            Page<{
              id: string;
              name: string;
              space?: string | null;
              capacity?: number | null;
              municipality?: string | null;
              neighborhood?: string | null;
            }>
          >(
            `/api/locais?administrator=${encodeURIComponent(activeOrgCode || activeOrgName)}&status=todos&limit=50`,
          ).catch(() => ({ items: [], nextOffset: null }))
        : Promise.resolve({ items: [], nextOffset: null }),
    ]).then(([secRes, stRes, venueRes]) => {
      if (!active) return;
      const orgStakeholders = stRes.items.filter(
        (s) => s.organization_name.toLowerCase() === activeOrgName.toLowerCase(),
      );
      setRelated({
        sectors: secRes.items,
        stakeholders: orgStakeholders,
        venues: venueRes.items,
      });
    });
    return () => {
      active = false;
    };
  }, [activeRowId, activeOrgName, activeOrgCode, staff, revision]);

  const hasCoords = Boolean(str(activeRow?.latitude) && str(activeRow?.longitude));
  const activeShortAddress = activeRow
    ? formatShortAddress({
        street: str(activeRow.street),
        neighborhood: str(activeRow.neighborhood),
        city: str(activeRow.city),
        state: str(activeRow.state),
        address: str(activeRow.address),
      })
    : '';

  // Dedicated full-page Create / Edit screen (Stitch V4)
  if (recordAction && (recordAction.mode === 'create' || recordAction.mode === 'edit')) {
    return (
      <OrganizationFormV4
        key={recordAction.mode + (recordAction.id || 'new')}
        mode={recordAction.mode}
        id={recordAction.id}
        ctx={ctx}
        onNavigate={onNavigate}
        backLabel={editFromProfile ? 'Voltar para ficha do órgão' : 'Voltar para Órgãos'}
        onCancel={() => {
          const targetId = recordAction.id;
          setRecordAction(null);
          if (editFromProfile && targetId) {
            setProfileView({ id: targetId });
          }
          setEditFromProfile(false);
        }}
        onSaved={(s, savedId) => {
          setRecordAction(null);
          setSuccess(s);
          setRevision((v) => v + 1);
          if (editFromProfile && savedId) {
            setProfileView({ id: savedId });
          }
          setEditFromProfile(false);
        }}
      />
    );
  }

  // Dedicated full-page Ficha Completa do Órgão screen (Stitch V4)
  if (profileView) {
    return (
      <OrganizationProfileV4
        key={profileView.id + revision}
        id={profileView.id}
        ctx={ctx}
        focusSection={profileView.focus}
        onBack={() => setProfileView(null)}
        onEdit={() => {
          setEditFromProfile(true);
          setRecordAction({ id: profileView.id, mode: 'edit' });
        }}
        onManageVenues={onNavigate ? () => onNavigate('locais') : undefined}
      />
    );
  }

  return (
    <section className="v4-org-hub" aria-label="Órgãos">
      <OrganizationsSubNav
        active="orgaos"
        role={ctx.role}
        onNavigate={onNavigate}
        action={
          ctx.role !== 'manager' ? (
            <button
              type="button"
              className="v4-btn-primary"
              onClick={() => {
                setError('');
                setEditFromProfile(false);
                setRecordAction({ mode: 'create' });
              }}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                add
              </span>
              <span>Novo órgão</span>
            </button>
          ) : undefined
        }
        toolbarRight={
          <div className="v4-agenda-search">
            <span className="material-symbols-outlined v4-search-icon" aria-hidden="true">
              search
            </span>
            <input
              type="search"
              className="v4-search-input"
              aria-label="Buscar cadastros"
              placeholder="Buscar cadastro..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        }
      />

      <ErrorNotice message={!recordAction ? error : ''} />
      <Success message={success} />

      <div className="v4-bento-grid" aria-busy={loading}>
        {/* Left (8 cols): Interactive List */}
        <div className="v4-agenda-list">
          {orgPag.pageItems.map((r) => {
            const id = str(r.id);
            const selected = id === activeRowId;
            const code = str(r.code);
            const name = str(r.name);
            const shortAddr = formatShortAddress({
              street: str(r.street),
              neighborhood: str(r.neighborhood),
              city: str(r.city),
              state: str(r.state),
              address: str(r.address),
            });
            const metaParts = [
              shortAddr || null,
              str(r.legal_nature) || null,
              str(r.cnpj) ? `CNPJ ${str(r.cnpj)}` : null,
            ].filter(Boolean);
            return (
              <button
                key={id}
                type="button"
                className={'v4-org-card' + (selected ? ' is-selected' : '')}
                aria-pressed={selected}
                onClick={() => setSelectedId(id)}
              >
                <div className="v4-org-card-left">
                  <OrgAvatar code={code} logoImage={str(r.logo_image)} />
                  <div className="v4-event-info">
                    <div className="v4-org-title-row">
                      <span className="v4-event-name">{name}</span>
                      {code && <span className="v4-sigla-pill">{code}</span>}
                    </div>
                    <span className="v4-event-meta">
                      {metaParts.length ? metaParts.join(' · ') : 'Cadastro institucional ativo'}
                    </span>
                  </div>
                </div>
                <span className="material-symbols-outlined" aria-hidden="true">
                  chevron_right
                </span>
              </button>
            );
          })}

          {loading && (
            <p className="empty" role="status">
              Carregando cadastros…
            </p>
          )}
          {!loading && !error && !rows.length && <Empty>Nenhum registro encontrado.</Empty>}
          <PaginationBar
            id="orgaos-pagination"
            variant="card"
            page={orgPag.page}
            total={orgPag.total}
            onPageChange={orgPag.setPage}
            hasMore={next !== null}
            loadingMore={loading}
            onLoadMore={() => next !== null && void load(next)}
          />
        </div>

        {/* Right (4 cols): Sticky Ficha Institucional */}
        {activeRow && (
          <aside className="v4-inspector" aria-label="Ficha institucional">
            <div className="v4-inspector-head">
              <div className="v4-inspector-head-title">
                <span className="material-symbols-outlined" aria-hidden="true">
                  account_balance
                </span>
                <span>Ficha institucional</span>
              </div>
              {str(activeRow.code) && (
                <span className="v4-inspector-status">{str(activeRow.code)}</span>
              )}
            </div>

            <div className="v4-inspector-body">
              <div className="v4-ficha-header-card">
                    <OrgAvatar
                      code={str(activeRow.code)}
                      logoImage={str(activeRow.logo_image)}
                      large
                    />
                    <div className="v4-event-info">
                      <h2
                        className="v4-inspector-title"
                        style={{ fontSize: '18px', lineHeight: '24px' }}
                      >
                        {str(activeRow.name)}
                      </h2>
                      <span className="v4-mono-meta" style={{ color: 'var(--v4-primary)' }}>
                        {str(activeRow.website) || str(activeRow.code) || 'Órgão estadual'}
                      </span>
                    </div>
                  </div>

                  <div className="v4-ficha-kv">
                    <div className="v4-ficha-kv-row">
                      <span className="v4-ficha-kv-label">CNPJ</span>
                      <span className="v4-ficha-kv-value is-mono">
                        {str(activeRow.cnpj) || 'Não informado'}
                      </span>
                    </div>
                    <div className="v4-ficha-kv-row">
                      <span className="v4-ficha-kv-label">Setores</span>
                      <span className="v4-ficha-kv-value">
                        {related?.sectors.length
                          ? related.sectors.map((s) => s.code || s.name).join(', ')
                          : 'Nenhum vinculado'}
                      </span>
                    </div>
                    {staff && (
                      <div className="v4-ficha-kv-row">
                        <span className="v4-ficha-kv-label">Stakeholder</span>
                        <span className="v4-ficha-kv-value">
                          {related?.stakeholders.length
                            ? related.stakeholders.map((s) => s.full_name).join(', ')
                            : 'Nenhum vinculado'}
                        </span>
                      </div>
                    )}
                    <div className="v4-ficha-kv-row">
                      <span className="v4-ficha-kv-label">Endereço</span>
                      <span className="v4-ficha-kv-value">
                        {activeShortAddress || 'Não informado'}
                      </span>
                    </div>
                  </div>

                  {/* Compact Address-Generated Map Preview (Stitch V4) */}
                  <button
                    type="button"
                    className="v4-ficha-map-card"
                    onClick={() => setProfileView({ id: activeRowId, focus: 'dados' })}
                  >
                    <div className="v4-ficha-map-visual">
                      {hasCoords ? (
                        <iframe
                          className="v4-ficha-map-iframe"
                          title={`Prévia do mapa de ${str(activeRow.name)}`}
                          src={eventMapEmbed({
                            latitude: Number(activeRow.latitude),
                            longitude: Number(activeRow.longitude),
                          })}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          sandbox="allow-scripts allow-same-origin"
                        />
                      ) : (
                        <svg
                          viewBox="0 0 320 120"
                          preserveAspectRatio="xMidYMid slice"
                          style={{ width: '100%', height: '100%', display: 'block' }}
                          aria-hidden="true"
                        >
                          <rect width="320" height="120" fill="#EEF4FF" />
                          <path d="M0 30H320M0 65H320M0 98H320" stroke="#CBD5E1" strokeWidth="2" />
                          <path
                            d="M45 0V120M115 0V120M195 0V120M265 0V120"
                            stroke="#CBD5E1"
                            strokeWidth="2"
                          />
                          <path
                            d="M0 72C90 58 180 86 320 62"
                            stroke="#93C5FD"
                            strokeWidth="6"
                            fill="none"
                          />
                          <path
                            d="M20 110L160 56L290 24"
                            stroke="#1D4ED8"
                            strokeWidth="2.5"
                            strokeDasharray="4 3"
                            fill="none"
                          />
                          <circle cx="160" cy="56" r="14" fill="#1D4ED8" fillOpacity="0.18" />
                          <circle
                            cx="160"
                            cy="56"
                            r="6"
                            fill="#0A2558"
                            stroke="#FFFFFF"
                            strokeWidth="2"
                          />
                        </svg>
                      )}
                      <div className="v4-ficha-map-bar">
                        <span className="v4-mono-meta">
                          {hasCoords
                            ? `${Number(activeRow.latitude).toFixed(4)}, ${Number(activeRow.longitude).toFixed(4)}`
                            : activeShortAddress
                              ? 'Endereço cadastrado'
                              : 'Mapa por endereço'}
                        </span>
                        <span className="v4-text-link">Ampliar mapa →</span>
                      </div>
                    </div>
                  </button>

                  <div className="v4-ficha-btn-stack">
                    <button
                      type="button"
                      className="v4-btn-primary"
                      style={{ width: '100%', justifyContent: 'center' }}
                      onClick={() => setProfileView({ id: activeRowId, focus: 'dados' })}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        badge
                      </span>
                      <span>Ver ficha completa</span>
                    </button>

                    <div className="v4-ficha-btn-row">
                      {staff ? (
                        <button
                          type="button"
                          className="v4-btn-secondary"
                          style={{
                            justifyContent: 'center',
                            fontSize: '12.5px',
                            padding: '8px 10px',
                          }}
                          onClick={() => setProfileView({ id: activeRowId, focus: 'locais' })}
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">
                            apartment
                          </span>
                          <span>Ver locais ({related?.venues.length ?? 0})</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="v4-btn-secondary"
                          style={{
                            justifyContent: 'center',
                            fontSize: '12.5px',
                            padding: '8px 10px',
                          }}
                          onClick={() => setProfileView({ id: activeRowId, focus: 'dados' })}
                        >
                          Ver ficha
                        </button>
                      )}

                      {ctx.role !== 'manager' && (
                        <button
                          type="button"
                          className="v4-btn-secondary"
                          style={{
                            justifyContent: 'center',
                            fontSize: '12.5px',
                            padding: '8px 10px',
                          }}
                          onClick={() => {
                            setEditFromProfile(false);
                            setRecordAction({ id: activeRowId, mode: 'edit' });
                          }}
                        >
                          {ctx.role === 'admin' ? 'Editar ficha' : 'Solicitar edição'}
                        </button>
                      )}
                    </div>

                    {ctx.role !== 'manager' && (
                      <button
                        type="button"
                        className="v4-btn-danger-outline"
                        onClick={() => void openDeleteModal(activeRowId, str(activeRow.name), str(activeRow.code))}
                      >
                        {ctx.role === 'admin' ? 'Excluir órgão' : 'Solicitar exclusão'}
                      </button>
                    )}
                  </div>
            </div>
          </aside>
        )}
      </div>

      {deleteModal && (
        <V4Dialog
          title={ctx.role === 'grgd' ? 'Solicitar exclusão do órgão' : 'Excluir órgão'}
          subtitle={`${deleteModal.code ? `${deleteModal.code} · ` : ''}${deleteModal.name}`}
          icon="delete_forever"
          tone="danger"
          role="alertdialog"
          size="sm"
          busy={deleteBusy}
          dismissOnBackdrop
          onClose={() => setDeleteModal(null)}
        >
            <ErrorNotice message={deleteError} />

            {ctx.role === 'admin' && deleteModal.id === ctx.organizationId ? (
              <>
                <div className="v4-info-banner">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    block
                  </span>
                  <span>
                    Você não pode excluir o próprio órgão administrador enquanto houver vínculo ativo.
                  </span>
                </div>
                <div className="v4-dialog-actions">
                  <button
                    type="button"
                    className="v4-btn-secondary"
                    onClick={() => setDeleteModal(null)}
                  >
                    Fechar
                  </button>
                </div>
              </>
            ) : deleteLoading ? (
              <p className="v4-event-meta">Carregando impactos cadastrais…</p>
            ) : (
              <>
                {deleteModal.impact && (
                  <div className="v4-ficha-section">
                    <span className="v4-ficha-section-label">Vínculos afetados</span>
                    <div className="v4-chip-list">
                      <span className="v4-pill-tonal">
                        {deleteModal.impact.sectors ?? 0} setor(es) ativo(s)
                      </span>
                      <span className="v4-pill-tonal">
                        {deleteModal.impact.memberships ?? 0} vínculo(s) de gestão
                      </span>
                      <span className="v4-pill-tonal">
                        {deleteModal.impact.participants ?? 0} colaborador(es)
                      </span>
                      <span className="v4-pill-tonal">
                        {deleteModal.impact.registrations ?? 0} inscrição(ões)
                      </span>
                    </div>
                  </div>
                )}

                <div className="v4-form-field">
                  <label htmlFor="v4-org-delete-reason">
                    {ctx.role === 'grgd'
                      ? 'Justificativa da solicitação para revisão do administrador'
                      : 'Motivo da exclusão (preserva o histórico em auditoria)'}
                  </label>
                  <textarea
                    id="v4-org-delete-reason"
                    rows={2}
                    minLength={3}
                    maxLength={300}
                    placeholder="Ex.: Órgão incorporado ou cadastro duplicado"
                    value={deleteReason}
                    onChange={(e) => setDeleteReason(e.target.value)}
                    disabled={deleteBusy}
                    className="v4-field-input"
                  />
                </div>

                <div className="v4-dialog-actions">
                  <button
                    type="button"
                    className="v4-btn-secondary"
                    disabled={deleteBusy}
                    onClick={() => setDeleteModal(null)}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="v4-btn-danger-solid"
                    disabled={deleteBusy || deleteReason.trim().length < 3}
                    onClick={() => void confirmDeleteOrg()}
                  >
                    {deleteBusy
                      ? 'Processando…'
                      : ctx.role === 'grgd'
                        ? 'Solicitar exclusão'
                        : 'Confirmar exclusão'}
                  </button>
                </div>
              </>
            )}
        </V4Dialog>
      )}
    </section>
  );
}
