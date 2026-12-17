import { useEffect, useMemo, useRef, useState } from 'react';
import './pagination-bar.css';

export const DEFAULT_PAGE_SIZE = 10;

export function usePagination<T>(
  items: readonly T[],
  resetDeps: readonly unknown[] = [],
  pageSize = DEFAULT_PAGE_SIZE,
) {
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, resetDeps);

  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const end = Math.min(start + pageSize, total);

  const pageItems = useMemo(
    () => items.slice(start, end),
    [items, start, end],
  );

  return {
    page: safePage,
    setPage,
    total,
    totalPages,
    start,
    end,
    pageItems,
  };
}

function buildPageNumbers(current: number, totalPages: number): (number | 'ellipsis')[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: (number | 'ellipsis')[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(totalPages - 1, current + 1);
  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p++) pages.push(p);
  if (right < totalPages - 1) pages.push('ellipsis');
  pages.push(totalPages);
  return pages;
}

export default function PaginationBar({
  id,
  page,
  total,
  pageSize = DEFAULT_PAGE_SIZE,
  onPageChange,
  variant = 'card',
  emptyText = 'Nenhum registro encontrado',
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}: {
  id?: string;
  page: number;
  total: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
  variant?: 'card' | 'footer' | 'compact';
  emptyText?: string;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
}) {
  const pendingAdvanceRef = useRef(false);
  const prevTotalRef = useRef(total);

  useEffect(() => {
    if (pendingAdvanceRef.current && total > prevTotalRef.current) {
      pendingAdvanceRef.current = false;
      onPageChange(page + 1);
    }
    prevTotalRef.current = total;
  }, [total, page, onPageChange]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const end = Math.min(start + pageSize, total);
  const numbers = buildPageNumbers(safePage, totalPages);

  function handleNext() {
    if (safePage < totalPages) {
      onPageChange(safePage + 1);
    } else if (hasMore && onLoadMore && !loadingMore) {
      pendingAdvanceRef.current = true;
      onLoadMore();
    }
  }

  return (
    <div id={id} className={`v4-pag is-${variant}`}>
      <span className="v4-pag-info">
        {total === 0
          ? emptyText
          : `Página ${safePage} de ${totalPages} · ${start + 1}–${end} de ${total}${hasMore ? '+' : ''} (${pageSize} por pág.)`}
      </span>

      {total > 0 && (
        <div className="v4-pag-controls">
          <button
            type="button"
            className="v4-pag-btn"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
          >
            Anterior
          </button>

          {numbers.map((item, idx) =>
            item === 'ellipsis' ? (
              <span key={`e-${idx}`} className="v4-pag-ellipsis" aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                className={`v4-pag-btn${item === safePage ? ' is-active' : ''}`}
                aria-current={item === safePage ? 'page' : undefined}
                onClick={() => onPageChange(item)}
              >
                {item}
              </button>
            ),
          )}

          <button
            type="button"
            className="v4-pag-btn"
            disabled={(safePage >= totalPages && !hasMore) || loadingMore}
            onClick={handleNext}
          >
            {loadingMore ? 'Carregando…' : 'Próxima'}
          </button>
        </div>
      )}
    </div>
  );
}
