import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { ErrorNotice } from '../components/Interface';
import OrganizationsSubNav from '../components/OrganizationsSubNav';
import PaginationBar, { usePagination } from '../components/PaginationBar';
import type { Context } from '../types';

type SectorCatalogItem = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  active: boolean;
  links: Array<{ organizationCode: string; organizationName: string }>;
};

export default function OrganizationsSectorsTab({
  ctx,
  onNavigate,
}: {
  ctx: Context;
  onNavigate: (view: string) => void;
}) {
  const [sectors, setSectors] = useState<SectorCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api<{ sectors: SectorCatalogItem[] }>('/api/setores-catalogo')
      .then((res) => {
        if (!active) return;
        setSectors(res.sectors ?? []);
      })
      .catch((e) => {
        if (!active) return;
        setError((e as Error).message || 'Não foi possível carregar os setores.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return sectors;
    return sectors.filter(
      (s) =>
        s.code.toLowerCase().includes(term) ||
        s.name.toLowerCase().includes(term) ||
        (s.description ?? '').toLowerCase().includes(term),
    );
  }, [sectors, q]);

  const pag = usePagination(filtered, [q, sectors.length], 10);

  function openManage(sectorCode?: string) {
    if (sectorCode) {
      sessionStorage.setItem('prgd-v4-focus-sector', sectorCode);
    } else {
      sessionStorage.removeItem('prgd-v4-focus-sector');
    }
    onNavigate('setores-gerenciar');
  }

  return (
    <section className="v4-org-hub" aria-label="Setores em Órgãos">
      <OrganizationsSubNav
        active="setores"
        role={ctx.role}
        onNavigate={onNavigate}
        action={
          <button
            type="button"
            className="v4-btn-primary"
            onClick={() => onNavigate('setores-novo')}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              add
            </span>
            <span>Novo setor</span>
          </button>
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
              placeholder="Buscar cadastro..."
              maxLength={100}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        }
      />

      <ErrorNotice message={error} />

      <div className="v4-sector-banner">
        <span>
          Exibindo apenas setores únicos cadastrados (sem duplicidade entre órgãos). O
          gestor/stakeholder diferencia cada atuação.
        </span>
        <button type="button" className="v4-sector-manage-link" onClick={() => openManage()}>
          Gerenciar setores →
        </button>
      </div>

      {loading && !sectors.length ? (
        <div className="v4-empty-card">
          <span className="material-symbols-outlined" aria-hidden="true">
            account_tree
          </span>
          <p className="v4-event-meta">Carregando setores cadastrados…</p>
        </div>
      ) : !filtered.length ? (
        <div className="v4-empty-card">
          <span className="material-symbols-outlined" aria-hidden="true">
            account_tree
          </span>
          <h2 className="v4-agenda-row-title">Nenhum setor encontrado</h2>
          <p className="v4-event-meta">Tente outro termo de busca ou cadastre um novo setor.</p>
        </div>
      ) : (
        <div className="v4-org-list">
          {pag.pageItems.map((s) => {
            const count = s.links?.length ?? 0;
            const singleOrg = count === 1 && s.links?.[0]?.organizationCode;
            const subtitle =
              count === 0
                ? 'Sem órgãos vinculados ainda · Disponível no catálogo único'
                : singleOrg
                  ? `Vinculado a 1 órgão · ${singleOrg}`
                  : `Vinculado a ${count} órgãos · Diferenciado pelo gestor/stakeholder em cada órgão`;
            return (
              <button
                key={s.id}
                type="button"
                className="v4-org-card v4-sector-inline-card"
                onClick={() => openManage(s.code)}
              >
                <div className="v4-sector-inline-copy">
                  <span className="v4-org-card-title">
                    {s.code} — {s.name}
                  </span>
                  <span className="v4-event-meta">{subtitle}</span>
                </div>
                <span className="v4-sector-inline-badge">{s.code}</span>
              </button>
            );
          })}
        </div>
      )}

      <PaginationBar
        id="orgaos-setores-pagination"
        variant="card"
        page={pag.page}
        total={pag.total}
        onPageChange={pag.setPage}
      />
    </section>
  );
}
