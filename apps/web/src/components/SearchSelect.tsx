import { useId, useState } from 'react';
import { ErrorNotice } from './Interface';
import { usePagedSearch } from './usePagedSearch';

export default function SearchSelect<T extends { id: string }>({
  label,
  endpoint,
  value,
  onChange,
  getLabel,
  required = false,
  emptyLabel = 'Selecione',
  name,
}: {
  label: string;
  endpoint: string;
  value: T | null;
  onChange: (item: T | null) => void;
  getLabel: (item: T) => string;
  required?: boolean;
  emptyLabel?: string;
  name?: string;
}) {
  const id = useId();
  const [q, setQ] = useState('');
  const result = usePagedSearch<T>(
    `${endpoint}${endpoint.includes('?') ? '&' : '?'}q=${encodeURIComponent(q)}`,
  );
  const options =
    value && !result.items.some((r) => r.id === value.id) ? [value, ...result.items] : result.items;
  return (
    <fieldset className="lookup-field">
      <legend>{label}</legend>
      <label htmlFor={id + '-search'}>Buscar por nome</label>
      <input
        id={id + '-search'}
        type="search"
        maxLength={100}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Digite parte do nome"
      />
      <label htmlFor={id}>Selecionar {label.toLocaleLowerCase('pt-BR')}</label>
      <select
        id={id}
        name={name}
        value={value?.id ?? ''}
        required={required}
        aria-describedby={id + '-help'}
        onChange={(e) => onChange(options.find((r) => r.id === e.target.value) ?? null)}
      >
        <option value="">{emptyLabel}</option>
        {options.map((r) => (
          <option key={r.id} value={r.id}>
            {getLabel(r)}
          </option>
        ))}
      </select>
      <small id={id + '-help'} role="status">
        {result.loading
          ? 'Buscando opções…'
          : `${result.items.length} opções carregadas nesta busca.`}
      </small>
      <ErrorNotice message={result.error} />
      {result.nextOffset !== null && (
        <button
          type="button"
          className="text-button"
          disabled={result.loading}
          onClick={result.loadMore}
        >
          Carregar mais opções
        </button>
      )}
    </fieldset>
  );
}
