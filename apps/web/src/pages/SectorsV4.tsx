import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { ErrorNotice } from '../components/Interface';
import { formatPhone } from '../components/LocalizedInputs';
import PaginationBar, { usePagination } from '../components/PaginationBar';
import './sectors-v4.css';

export type SectorAgencyLink = {
  sectorId: string;
  organizationId: string;
  organizationCode: string;
  organizationName: string;
  responsibleName: string;
  responsibleRole: string;
  responsiblePhone: string;
  responsibleEmail: string;
  employmentType: 'proprio' | 'cedido';
  originOrg: string;
};

export type CatalogSectorItem = {
  id: string;
  code: string;
  name: string;
  area: string;
  description: string;
  active: boolean;
  links: SectorAgencyLink[];
};

type CatalogResponse = {
  canManage: boolean;
  organizations: Array<{ id: string; code: string; name: string }>;
  sectors: CatalogSectorItem[];
};

export default function SectorsV4({
  onNavigate,
}: {
  onNavigate: (view: string, subHash?: string) => void;
}) {
  const [data, setData] = useState<CatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);

  // Edit sector modal
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');

  // Link / Edit agency modal
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<SectorAgencyLink | null>(null);
  const [linkOrgId, setLinkOrgId] = useState('');
  const [linkRespName, setLinkRespName] = useState('');
  const [linkRespRole, setLinkRespRole] = useState('');
  const [linkRespPhone, setLinkRespPhone] = useState('');
  const [linkRespEmail, setLinkRespEmail] = useState('');
  const [linkEmpType, setLinkEmpType] = useState<'proprio' | 'cedido'>('proprio');
  const [linkOriginOrg, setLinkOriginOrg] = useState('');

  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3400);
  }

  async function loadCatalog(preferId?: string) {
    setLoading(true);
    setError('');
    try {
      const res = await api<CatalogResponse>('/api/setores-catalogo');
      setData(res);
      setActiveId((prev) => {
        const focusCode = sessionStorage.getItem('prgd-v4-focus-sector');
        if (focusCode) {
          sessionStorage.removeItem('prgd-v4-focus-sector');
          const byCode = res.sectors.find(
            (s) => s.code.toUpperCase() === focusCode.toUpperCase(),
          );
          if (byCode) return byCode.id;
        }
        const target = preferId ?? prev;
        if (target && res.sectors.some((s) => s.id === target)) return target;
        return res.sectors[0]?.id ?? null;
      });
    } catch (err) {
      setError((err as Error).message || 'Não foi possível carregar o catálogo de setores.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadCatalog();
  }, []);

  const filteredSectors = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    if (!q) return data.sectors;
    return data.sectors.filter(
      (s) =>
        s.code.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q),
    );
  }, [data, search]);

  const activeSector = useMemo(() => {
    if (!data || data.sectors.length === 0) return null;
    return data.sectors.find((s) => s.id === activeId) ?? data.sectors[0];
  }, [data, activeId]);

  const sectorPag = usePagination(filteredSectors, [search], 10);
  const activeLinks = activeSector?.links ?? [];
  const agencyPag = usePagination(activeLinks, [activeSector?.id], 10);

  function openEditModal() {
    if (!activeSector) return;
    setEditName(activeSector.name);
    setEditDesc(activeSector.description);
    setEditModalOpen(true);
  }

  async function handleSaveSectorEdit(e: FormEvent) {
    e.preventDefault();
    if (!activeSector || saving) return;
    setSaving(true);
    setError('');
    try {
      const updated = await api<CatalogResponse>(
        `/api/setores-catalogo/${activeSector.id}`,
        { name: editName.trim(), description: editDesc.trim() },
        'PUT',
      );
      setData(updated);
      setEditModalOpen(false);
      showToast(`Setor ${activeSector.code} atualizado.`);
    } catch (err) {
      setError((err as Error).message || 'Não foi possível atualizar o setor.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleArchive() {
    if (!activeSector || saving) return;
    setSaving(true);
    setError('');
    try {
      const nextActive = !activeSector.active;
      const updated = await api<CatalogResponse>(
        `/api/setores-catalogo/${activeSector.id}`,
        { name: activeSector.name, description: activeSector.description, active: nextActive },
        'PUT',
      );
      setData(updated);
      showToast(
        nextActive
          ? `Setor ${activeSector.code} reativado no catálogo.`
          : `Setor ${activeSector.code} arquivado.`,
      );
    } catch (err) {
      setError((err as Error).message || 'Não foi possível alterar o status do setor.');
    } finally {
      setSaving(false);
    }
  }

  function openLinkModal(existing?: SectorAgencyLink) {
    if (!data || !activeSector) return;
    if (existing) {
      setEditingLink(existing);
      setLinkOrgId(existing.organizationId);
      setLinkRespName(existing.responsibleName);
      setLinkRespRole(existing.responsibleRole);
      setLinkRespPhone(formatPhone(existing.responsiblePhone));
      setLinkRespEmail(existing.responsibleEmail);
      setLinkEmpType(existing.employmentType);
      setLinkOriginOrg(existing.originOrg);
    } else {
      setEditingLink(null);
      const linkedIds = new Set(activeSector.links.map((l) => l.organizationId));
      const firstUnlinked =
        data.organizations.find((o) => !linkedIds.has(o.id)) ?? data.organizations[0];
      setLinkOrgId(firstUnlinked?.id ?? '');
      setLinkRespName('');
      setLinkRespRole('');
      setLinkRespPhone('');
      setLinkRespEmail('');
      setLinkEmpType('proprio');
      setLinkOriginOrg('');
    }
    setLinkModalOpen(true);
  }

  async function handleSaveLink(e: FormEvent) {
    e.preventDefault();
    if (!activeSector || !linkOrgId || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await api<CatalogResponse & { addedCount: number }>(
        `/api/setores-catalogo/${activeSector.id}/vinculos`,
        {
          organizationId: linkOrgId,
          responsibleName: linkRespName.trim(),
          responsibleRole: linkRespRole.trim(),
          responsiblePhone: linkRespPhone.trim(),
          responsibleEmail: linkRespEmail.trim(),
          employmentType: linkEmpType,
          originOrg: linkEmpType === 'cedido' ? linkOriginOrg.trim() : '',
        },
        'POST',
      );
      setData(res);
      setLinkModalOpen(false);
      showToast(
        editingLink
          ? `Responsável atualizado em ${activeSector.code}.`
          : `Órgão vinculado ao setor ${activeSector.code}.`,
      );
    } catch (err) {
      setError((err as Error).message || 'Não foi possível salvar o vínculo.');
    } finally {
      setSaving(false);
    }
  }

  async function handleLinkAll() {
    if (!activeSector || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await api<CatalogResponse & { addedCount: number }>(
        `/api/setores-catalogo/${activeSector.id}/vinculos`,
        { linkAll: true },
        'POST',
      );
      setData(res);
      showToast(
        res.addedCount > 0
          ? `${res.addedCount} ${res.addedCount === 1 ? 'órgão vinculado' : 'órgãos vinculados'} ao setor ${activeSector.code}.`
          : `Todos os órgãos ativos já estão vinculados ao setor ${activeSector.code}.`,
      );
    } catch (err) {
      setError((err as Error).message || 'Não foi possível vincular todos os órgãos.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUnlink(link: SectorAgencyLink) {
    if (!activeSector || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await api<CatalogResponse>(
        `/api/setores-catalogo/${activeSector.id}/vinculos/${link.sectorId}`,
        undefined,
        'DELETE',
      );
      setData(res);
      showToast(`${link.organizationCode} desvinculado de ${activeSector.code}.`);
    } catch (err) {
      setError((err as Error).message || 'Não foi possível desvincular o órgão.');
    } finally {
      setSaving(false);
    }
  }

  const canManage = Boolean(data?.canManage);

  return (
    <div className="v4-sec-page">
      {/* Contextual Back Bar & Header */}
      <section className="v4-sec-header-wrap">
        <a
          href="#setores"
          className="v4-sec-backlink"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('setores');
          }}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar para Órgãos e Setores</span>
        </a>

        <div className="v4-sec-header-row">
          <div className="v4-sec-header-copy">
            <div className="v4-sec-eyebrow-row">
              <span className="v4-sec-eyebrow-pill">Catálogo único</span>
              <span className="v4-sec-eyebrow-meta">Sem duplicidade entre órgãos</span>
            </div>
            <h1 className="v4-sec-title">Setores cadastrados</h1>
            <p className="v4-sec-sub">
              Cada setor é registrado uma única vez no catálogo. O que diferencia a atuação em cada
              órgão é o gestor ou stakeholder designado para aquele setor.
            </p>
          </div>

          {canManage && (
            <a
              href="#setores/novo"
              className="v4-sec-btn-primary"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('setores-novo');
              }}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                add
              </span>
              <span>Novo setor</span>
            </a>
          )}
        </div>
      </section>

      <ErrorNotice message={error} />

      {/* Search Bar */}
      <section className="v4-sec-searchbar">
        <div className="v4-sec-searchbar-left">
          <span className="material-symbols-outlined" aria-hidden="true">
            account_tree
          </span>
          <span>
            {loading && !data
              ? 'Carregando catálogo…'
              : `${data?.sectors.length ?? 0} ${
                  (data?.sectors.length ?? 0) === 1
                    ? 'setor único cadastrado'
                    : 'setores únicos cadastrados'
                }`}
          </span>
        </div>

        <div className="v4-sec-search-wrap">
          <span className="material-symbols-outlined" aria-hidden="true">
            search
          </span>
          <input
            id="search-sector"
            type="search"
            className="v4-sec-search-input"
            placeholder="Buscar setor por sigla ou nome..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </section>

      {loading && !data ? (
        <div className="v4-sec-empty" role="status">
          Carregando setores do catálogo único…
        </div>
      ) : data && data.sectors.length === 0 ? (
        <div className="v4-sec-empty">
          <span>Nenhum setor cadastrado no catálogo único ainda.</span>
          {canManage && (
            <button
              type="button"
              className="v4-sec-btn-primary"
              onClick={() => onNavigate('setores-novo')}
            >
              Cadastrar primeiro setor
            </button>
          )}
        </div>
      ) : (
        /* Split 5+7 Layout */
        <section className="v4-sec-grid-5-7">
          {/* Left (5 cols): Deduplicated Sector Catalog */}
          <div className="v4-sec-list">
            {filteredSectors.length === 0 ? (
              <div className="v4-sec-empty">Nenhum setor encontrado para "{search}".</div>
            ) : (
              sectorPag.pageItems.map((sec) => {
                const isSelected = activeSector?.id === sec.id;
                const count = sec.links.length;
                const respCount = sec.links.filter((l) => l.responsibleName.trim().length > 0).length;
                const countText =
                  count === 0
                    ? 'Sem órgãos vinculados'
                    : `Presente em ${count} ${count === 1 ? 'órgão' : 'órgãos'} · ${respCount} ${
                        respCount === 1 ? 'gestor designado' : 'gestores/stakeholders'
                      }`;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    className={`v4-sec-item${isSelected ? ' is-selected' : ''}`}
                    onClick={() => setActiveId(sec.id)}
                  >
                    <div className="v4-sec-item-copy">
                      <div className="v4-sec-item-top">
                        <span className="v4-sec-code-pill">{sec.code}</span>
                        <span className="v4-sec-item-name">{sec.name}</span>
                        {!sec.active && <span className="v4-sec-archived-pill">Arquivado</span>}
                      </div>
                      <span className="v4-sec-item-meta">{countText}</span>
                    </div>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      chevron_right
                    </span>
                  </button>
                );
              })
            )}
            <PaginationBar
              id="sector-catalog-pagination"
              variant="card"
              page={sectorPag.page}
              total={sectorPag.total}
              onPageChange={sectorPag.setPage}
              emptyText="Nenhum setor encontrado"
            />
          </div>

          {/* Right (7 cols): Sector Detail + Stakeholder Differentiation per Agency */}
          {activeSector && (
            <aside className="v4-sec-detail-card" aria-label={`Detalhes do setor ${activeSector.code}`}>
              <div className="v4-sec-navy-head">
                <div className="v4-sec-navy-left">
                  <span className="v4-sec-navy-code">{activeSector.code}</span>
                  <h2 title={activeSector.name}>{activeSector.name}</h2>
                  <span
                    className={
                      activeSector.active ? 'v4-sec-badge-active' : 'v4-sec-badge-inactive'
                    }
                  >
                    {activeSector.active ? 'Ativo' : 'Arquivado'}
                  </span>
                </div>

                <div className="v4-sec-navy-right">
                  <span className="v4-sec-navy-count">
                    {activeSector.links.length}{' '}
                    {activeSector.links.length === 1 ? 'órgão' : 'órgãos'}
                  </span>
                  {canManage && (
                    <>
                      <button
                        type="button"
                        className="v4-sec-navy-btn"
                        disabled={saving}
                        onClick={openEditModal}
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">
                          edit
                        </span>
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        className="v4-sec-navy-btn is-danger"
                        disabled={saving}
                        onClick={() => void handleToggleArchive()}
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">
                          {activeSector.active ? 'archive' : 'unarchive'}
                        </span>
                        <span>{activeSector.active ? 'Arquivar' : 'Reativar'}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="v4-sec-detail-body">
                <p className="v4-sec-sub">
                  {activeSector.description || 'Setor institucional cadastrado no catálogo único.'}
                </p>

                <div className="v4-sec-links-bar">
                  <div>
                    <div className="v4-sec-links-bar-title">
                      Órgãos vinculados e Gestor / Stakeholder
                    </div>
                    <div className="v4-sec-links-bar-sub">
                      Cada órgão vinculado define seu próprio responsável pelo setor
                    </div>
                  </div>

                  {canManage && (
                    <div className="v4-sec-links-actions">
                      <button
                        type="button"
                        className="v4-sec-btn-outline"
                        disabled={saving}
                        onClick={() => void handleLinkAll()}
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">
                          select_all
                        </span>
                        <span>Vincular todos</span>
                      </button>
                      <button
                        type="button"
                        className="v4-sec-btn-primary is-sm"
                        disabled={saving}
                        onClick={() => openLinkModal()}
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">
                          add_link
                        </span>
                        <span>Vincular órgão</span>
                      </button>
                    </div>
                  )}
                </div>

                {activeSector.links.length === 0 ? (
                  <div className="v4-sec-empty">
                    <span>Setor cadastrado no catálogo, ainda sem órgãos vinculados.</span>
                    {canManage && (
                      <button
                        type="button"
                        className="v4-sec-btn-tonal"
                        onClick={() => openLinkModal()}
                      >
                        Vincular primeiro órgão
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="v4-sec-agencies-grid">
                      {agencyPag.pageItems.map((link) => {
                      const hasResp = link.responsibleName.trim().length > 0;
                      const isCedido = link.employmentType === 'cedido';
                      return (
                        <div key={link.sectorId} className="v4-sec-agency-card">
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            <div className="v4-sec-agency-head">
                              <div style={{ minWidth: 0 }}>
                                <div className="v4-sec-agency-code">{link.organizationCode}</div>
                                <div className="v4-sec-agency-name">{link.organizationName}</div>
                              </div>
                              <span
                                className={`v4-sec-emp-pill${hasResp && isCedido ? ' is-cedido' : ''}`}
                              >
                                {hasResp
                                  ? isCedido
                                    ? 'Cedido'
                                    : 'Quadro próprio'
                                  : 'Sem responsável'}
                              </span>
                            </div>

                            {hasResp ? (
                              <div className="v4-sec-resp-info">
                                <div className="v4-sec-resp-line is-name">
                                  <span className="material-symbols-outlined" aria-hidden="true">
                                    person
                                  </span>
                                  <span>{link.responsibleName}</span>
                                </div>
                                {link.responsibleRole && (
                                  <span style={{ paddingLeft: '22px' }}>{link.responsibleRole}</span>
                                )}
                                {link.responsiblePhone && (
                                  <div className="v4-sec-resp-line">
                                    <span className="material-symbols-outlined" aria-hidden="true">
                                      call
                                    </span>
                                    <span className="v4-sec-resp-mono">
                                      {formatPhone(link.responsiblePhone)}
                                    </span>
                                  </div>
                                )}
                                {link.responsibleEmail && (
                                  <div className="v4-sec-resp-line">
                                    <span className="material-symbols-outlined" aria-hidden="true">
                                      mail
                                    </span>
                                    <span style={{ overflowWrap: 'anywhere' }}>
                                      {link.responsibleEmail}
                                    </span>
                                  </div>
                                )}
                                {isCedido && (
                                  <div className="v4-sec-resp-line is-origin">
                                    <span className="material-symbols-outlined" aria-hidden="true">
                                      swap_horiz
                                    </span>
                                    <span>
                                      Cedido{link.originOrg ? ` · Origem: ${link.originOrg}` : ''}
                                    </span>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="v4-sec-resp-line" style={{ padding: '6px 0' }}>
                                <span className="material-symbols-outlined" aria-hidden="true">
                                  person_off
                                </span>
                                <span style={{ fontSize: '12.5px' }}>
                                  Nenhum responsável definido para este órgão no momento.
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="v4-sec-agency-foot">
                            <a
                              href="#orgaos"
                              className="v4-sec-backlink"
                              onClick={(e) => {
                                e.preventDefault();
                                onNavigate('orgaos');
                              }}
                            >
                              <span>Ver órgão</span>
                              <span className="material-symbols-outlined" aria-hidden="true">
                                arrow_forward
                              </span>
                            </a>

                            {canManage && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <button
                                  type="button"
                                  className={`v4-sec-link-btn${hasResp ? '' : ' is-add'}`}
                                  onClick={() => openLinkModal(link)}
                                >
                                  <span
                                    className="material-symbols-outlined"
                                    style={{ fontSize: '15px' }}
                                    aria-hidden="true"
                                  >
                                    {hasResp ? 'edit' : 'person_add'}
                                  </span>
                                  <span>
                                    {hasResp ? 'Alterar responsável' : 'Adicionar responsável'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  className="v4-sec-unlink-btn"
                                  aria-label={`Desvincular ${link.organizationCode}`}
                                  title="Desvincular órgão"
                                  disabled={saving}
                                  onClick={() => void handleUnlink(link)}
                                >
                                  <span
                                    className="material-symbols-outlined"
                                    style={{ fontSize: '18px' }}
                                    aria-hidden="true"
                                  >
                                    link_off
                                  </span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    </div>
                    <PaginationBar
                      id="sector-agencies-pagination"
                      variant="compact"
                      page={agencyPag.page}
                      total={agencyPag.total}
                      onPageChange={agencyPag.setPage}
                      emptyText="Nenhum órgão vinculado"
                    />
                  </>
                )}
              </div>
            </aside>
          )}
        </section>
      )}

      {/* Edit Sector Modal */}
      {editModalOpen && activeSector && (
        <div
          className="v4-sec-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sec-edit-title"
        >
          <div className="v4-sec-modal">
            <div className="v4-sec-modal-head">
              <h2 id="sec-edit-title">Editar setor {activeSector.code}</h2>
              <button
                type="button"
                className="v4-sec-modal-close"
                aria-label="Fechar"
                onClick={() => setEditModalOpen(false)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <form
              onSubmit={handleSaveSectorEdit}
              style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div className="v4-sec-grid-12">
                <div className="v4-sec-field v4-sec-col-4">
                  <label htmlFor="ns-sigla">Sigla</label>
                  <input
                    id="ns-sigla"
                    type="text"
                    readOnly
                    className="v4-sec-input is-mono is-upper"
                    value={activeSector.code}
                  />
                </div>
                <div className="v4-sec-field v4-sec-col-12" style={{ gridColumn: 'span 8' }}>
                  <label htmlFor="ns-nome">Nome do setor</label>
                  <input
                    id="ns-nome"
                    type="text"
                    required
                    minLength={3}
                    maxLength={120}
                    className="v4-sec-input"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                  />
                </div>
                <div className="v4-sec-field v4-sec-col-12">
                  <label htmlFor="ns-desc">Descrição resumida</label>
                  <input
                    id="ns-desc"
                    type="text"
                    required
                    minLength={3}
                    maxLength={600}
                    className="v4-sec-input"
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                  />
                </div>
              </div>

              <div className="v4-sec-modal-foot">
                <button
                  type="button"
                  className="v4-sec-btn-neutral"
                  onClick={() => setEditModalOpen(false)}
                >
                  Cancelar
                </button>
                <button type="submit" className="v4-sec-btn-primary" disabled={saving}>
                  {saving ? 'Salvando…' : 'Salvar alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Link / Edit Agency Modal */}
      {linkModalOpen && activeSector && data && (
        <div
          className="v4-sec-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sec-link-title"
        >
          <div className="v4-sec-modal">
            <div className="v4-sec-modal-head">
              <div>
                <h2 id="sec-link-title">
                  {editingLink
                    ? `Alterar responsável — ${activeSector.code} (${editingLink.organizationCode})`
                    : `Vincular órgão ao setor ${activeSector.code}`}
                </h2>
                <p className="v4-sec-sub" style={{ fontSize: '13px' }}>
                  {editingLink
                    ? 'Atualize a pessoa responsável, contato ou vínculo funcional neste órgão'
                    : 'Selecione o órgão e informe o gestor ou stakeholder responsável'}
                </p>
              </div>
              <button
                type="button"
                className="v4-sec-modal-close"
                aria-label="Fechar"
                onClick={() => setLinkModalOpen(false)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <form
              onSubmit={handleSaveLink}
              style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div className="v4-sec-field">
                <label htmlFor="vo-orgao">Órgão do sistema</label>
                <div className="v4-sec-select-wrap">
                  <select
                    id="vo-orgao"
                    className="v4-sec-select"
                    disabled={Boolean(editingLink)}
                    value={linkOrgId}
                    onChange={(e) => setLinkOrgId(e.target.value)}
                  >
                    {data.organizations.map((org) => (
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

              <div className="v4-sec-grid-12">
                <div className="v4-sec-field v4-sec-col-6">
                  <label htmlFor="vo-stakeholder">Gestor / Stakeholder (opcional)</label>
                  <input
                    id="vo-stakeholder"
                    type="text"
                    className="v4-sec-input"
                    placeholder="Nome completo (ou deixe em branco)"
                    value={linkRespName}
                    onChange={(e) => setLinkRespName(e.target.value)}
                  />
                </div>
                <div className="v4-sec-field v4-sec-col-6">
                  <label htmlFor="vo-cargo">Cargo / Função</label>
                  <input
                    id="vo-cargo"
                    type="text"
                    className="v4-sec-input"
                    placeholder="Ex.: Gestor de TIC"
                    value={linkRespRole}
                    onChange={(e) => setLinkRespRole(e.target.value)}
                  />
                </div>

                <div className="v4-sec-field v4-sec-col-6">
                  <label htmlFor="vo-tel">Telefone / WhatsApp</label>
                  <input
                    id="vo-tel"
                    type="tel"
                    maxLength={15}
                    className="v4-sec-input is-mono"
                    placeholder="(81) 99999-0000"
                    value={linkRespPhone}
                    onChange={(e) => setLinkRespPhone(formatPhone(e.target.value))}
                  />
                </div>
                <div className="v4-sec-field v4-sec-col-6">
                  <label htmlFor="vo-email">E-mail institucional</label>
                  <input
                    id="vo-email"
                    type="email"
                    className="v4-sec-input"
                    placeholder="nome@orgao.pe.gov.br"
                    value={linkRespEmail}
                    onChange={(e) => setLinkRespEmail(e.target.value)}
                  />
                </div>

                <div className="v4-sec-field v4-sec-col-6">
                  <label htmlFor="vo-vinculo">Vínculo funcional</label>
                  <div className="v4-sec-select-wrap">
                    <select
                      id="vo-vinculo"
                      className="v4-sec-select"
                      value={linkEmpType}
                      onChange={(e) => setLinkEmpType(e.target.value as 'proprio' | 'cedido')}
                    >
                      <option value="proprio">Quadro próprio</option>
                      <option value="cedido">Servidor cedido</option>
                    </select>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      expand_more
                    </span>
                  </div>
                </div>

                {linkEmpType === 'cedido' && (
                  <div className="v4-sec-field v4-sec-col-6">
                    <label htmlFor="vo-origem">Órgão de origem</label>
                    <input
                      id="vo-origem"
                      type="text"
                      className="v4-sec-input"
                      placeholder="Ex.: ATI-PE, SEPLAG-PE"
                      value={linkOriginOrg}
                      onChange={(e) => setLinkOriginOrg(e.target.value)}
                    />
                  </div>
                )}
              </div>

              <div className="v4-sec-modal-foot">
                <button
                  type="button"
                  className="v4-sec-btn-neutral"
                  onClick={() => setLinkModalOpen(false)}
                >
                  Cancelar
                </button>
                <button type="submit" className="v4-sec-btn-primary" disabled={saving}>
                  {saving ? 'Salvando…' : editingLink ? 'Salvar responsável' : 'Salvar vínculo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toast && (
        <div className="v4-sec-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
