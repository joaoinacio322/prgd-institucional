import { useMemo, useState } from 'react';
import './custom-export-modal.css';

export type ExportColumnOption = {
  key: string;
  label: string;
};

export type ExportFilterOption = {
  value: string;
  label: string;
};

export type ExportSortOption = {
  value: string;
  label: string;
};

export type ExportFormatOption = 'xlsx' | 'csv' | 'pdf';

export type CustomExportSelection = {
  columns: string[];
  filterValue: string;
  sortBy: string;
  groupByOrganization: boolean;
  format: ExportFormatOption;
};

export default function CustomExportModal({
  title,
  subtitle,
  columns,
  defaultColumns,
  filterLabel,
  filterOptions,
  defaultFilter,
  sortOptions,
  defaultSort,
  defaultGroupByOrg = false,
  busy = false,
  onClose,
  onConfirm,
}: {
  title: string;
  subtitle: string;
  columns: ExportColumnOption[];
  defaultColumns?: string[];
  filterLabel: string;
  filterOptions: ExportFilterOption[];
  defaultFilter?: string;
  sortOptions: ExportSortOption[];
  defaultSort?: string;
  defaultGroupByOrg?: boolean;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (selection: CustomExportSelection) => void | Promise<void>;
}) {
  const [selectedCols, setSelectedCols] = useState<string[]>(
    defaultColumns && defaultColumns.length ? defaultColumns : columns.map((c) => c.key),
  );
  const [filterValue, setFilterValue] = useState(defaultFilter ?? filterOptions[0]?.value ?? '');
  const [sortBy, setSortBy] = useState(defaultSort ?? sortOptions[0]?.value ?? '');
  const [groupByOrganization, setGroupByOrganization] = useState(defaultGroupByOrg);
  const [format, setFormat] = useState<ExportFormatOption>('xlsx');

  function toggleCol(key: string) {
    setSelectedCols((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  const orderedCols = useMemo(
    () => columns.filter((c) => selectedCols.includes(c.key)).map((c) => c.key),
    [columns, selectedCols],
  );

  const filterText = filterOptions.find((f) => f.value === filterValue)?.label ?? '';
  const sortText = sortOptions.find((s) => s.value === sortBy)?.label ?? '';
  const formatText =
    format === 'xlsx' ? 'Planilha (.xlsx)' : format === 'csv' ? 'Planilha (.csv)' : 'Documento PDF';

  return (
    <div className="v4-exp-backdrop" role="dialog" aria-modal="true" aria-labelledby="export-modal-title">
      <div className="v4-exp-modal">
        <div className="v4-exp-head">
          <div className="v4-exp-head-left">
            <span className="v4-exp-icon-badge" aria-hidden="true">
              <span className="material-symbols-outlined">ios_share</span>
            </span>
            <div>
              <h2 id="export-modal-title">{title}</h2>
              <p>{subtitle}</p>
            </div>
          </div>
          <button type="button" className="v4-exp-close" aria-label="Fechar" onClick={onClose}>
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        <div className="v4-exp-body">
          {/* 1. Atributos selecionáveis */}
          <div className="v4-exp-sec">
            <div className="v4-exp-sec-top">
              <span className="v4-exp-sec-label">1. Atributos selecionáveis</span>
              <div className="v4-exp-quick-links">
                <button
                  type="button"
                  className="v4-exp-text-btn"
                  onClick={() => setSelectedCols(columns.map((c) => c.key))}
                >
                  Marcar todos
                </button>
                <button
                  type="button"
                  className="v4-exp-text-btn"
                  onClick={() => setSelectedCols([])}
                >
                  Limpar
                </button>
              </div>
            </div>

            <div className="v4-exp-cols-grid">
              {columns.map((c) => {
                const checked = selectedCols.includes(c.key);
                return (
                  <label
                    key={c.key}
                    className={`v4-exp-check-card${checked ? ' is-checked' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCol(c.key)}
                    />
                    <span>{c.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* 2. Filtro de público / escopo */}
          <div className="v4-exp-sec">
            <span className="v4-exp-sec-label">2. {filterLabel}</span>
            <div className="v4-exp-radio-pills">
              {filterOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`v4-exp-radio-pill${filterValue === opt.value ? ' active' : ''}`}
                  aria-pressed={filterValue === opt.value}
                  onClick={() => setFilterValue(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* 3. Ordenação e agrupamento */}
          <div className="v4-exp-sec">
            <span className="v4-exp-sec-label">3. Ordenação e agrupamento</span>
            <div className="v4-exp-sort-row">
              <div className="v4-exp-select-wrap">
                <select
                  id="export-sort"
                  aria-label="Ordenação da exportação"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                >
                  {sortOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <span className="material-symbols-outlined" aria-hidden="true">
                  expand_more
                </span>
              </div>

              <label className={`v4-exp-check-card${groupByOrganization ? ' is-checked' : ''}`}>
                <input
                  id="export-group-org"
                  type="checkbox"
                  checked={groupByOrganization}
                  onChange={(e) => setGroupByOrganization(e.target.checked)}
                />
                <span>Separar por órgão</span>
              </label>
            </div>
          </div>

          {/* 4. Formato de saída */}
          <div className="v4-exp-sec">
            <span className="v4-exp-sec-label">4. Formato de saída</span>
            <div className="v4-exp-formats">
              <button
                type="button"
                className={`v4-exp-fmt-card${format === 'xlsx' ? ' active' : ''}`}
                onClick={() => setFormat('xlsx')}
              >
                <strong>Planilha (.xlsx)</strong>
                <small>Excel formatado por órgão</small>
              </button>
              <button
                type="button"
                className={`v4-exp-fmt-card${format === 'csv' ? ' active' : ''}`}
                onClick={() => setFormat('csv')}
              >
                <strong>Planilha (.csv)</strong>
                <small>Compatível com LibreOffice/BI</small>
              </button>
              <button
                type="button"
                className={`v4-exp-fmt-card${format === 'pdf' ? ' active' : ''}`}
                onClick={() => setFormat('pdf')}
              >
                <strong>Documento PDF</strong>
                <small>Modelo institucional PRGD</small>
              </button>
            </div>
          </div>

          {/* Resumo dinâmico */}
          <div id="export-summary-text" className="v4-exp-summary">
            <strong>Resumo:</strong> {orderedCols.length}{' '}
            {orderedCols.length === 1 ? 'coluna selecionada' : 'colunas selecionadas'} · Filtro:{' '}
            <b>{filterText}</b> · Ordenação: <b>{sortText}</b> ·{' '}
            {groupByOrganization ? 'Agrupado por órgão (A–Z)' : 'Lista única'} · Formato:{' '}
            <b>{formatText}</b>.
          </div>
        </div>

        <div className="v4-exp-foot">
          <button type="button" className="v4-pv-btn-outline" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button
            type="button"
            className="v4-pv-btn-primary"
            disabled={busy || orderedCols.length === 0}
            onClick={() =>
              void onConfirm({
                columns: orderedCols,
                filterValue,
                sortBy,
                groupByOrganization,
                format,
              })
            }
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              download
            </span>
            <span>{busy ? 'Gerando…' : 'Gerar exportação'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
