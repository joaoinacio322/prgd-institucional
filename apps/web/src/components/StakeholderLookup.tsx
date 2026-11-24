import { useState } from 'react';
import { ErrorNotice } from './Interface';
import { usePagedSearch } from './usePagedSearch';

type Choice = { id: string };
type Label = [name: string, description?: string];

function Results<T extends Choice>({
  query,
  endpoint,
  describe,
  onSelect,
  disabled,
}: {
  query: string;
  endpoint: string;
  describe: (item: T) => Label;
  onSelect: (item: T) => void;
  disabled: boolean;
}) {
  const result = usePagedSearch<T>(endpoint + '?q=' + encodeURIComponent(query));
  return (
    <>
      <ErrorNotice message={result.error} />
      {result.loading && !result.items.length && <p role="status">Buscando…</p>}
      {!result.loading && !result.error && !result.items.length && (
        <p role="status">Nenhum resultado encontrado.</p>
      )}
      {result.items.length > 0 && (
        <ul className="stakeholder-results" aria-label="Resultados da busca">
          {result.items.map((item) => {
            const [name, description] = describe(item);
            return (
              <li key={item.id}>
                <button type="button" onClick={() => onSelect(item)} disabled={disabled}>
                  <strong>{name}</strong>
                  {description && <small>{description}</small>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {result.nextOffset !== null && (
        <button
          type="button"
          className="text-button"
          onClick={result.loadMore}
          disabled={result.loading || disabled}
        >
          Carregar mais resultados
        </button>
      )}
    </>
  );
}

export default function StakeholderLookup<T extends Choice>({
  label,
  searchLabel,
  placeholder,
  endpoint,
  describe,
  value,
  onChange,
  autoFocus = false,
  disabled,
}: {
  label: string;
  searchLabel: string;
  placeholder: string;
  endpoint: string;
  describe: (item: T) => Label;
  value: T | null;
  onChange: (item: T | null) => void;
  autoFocus?: boolean;
  disabled: boolean;
}) {
  const [q, setQ] = useState('');
  const [focusSearch, setFocusSearch] = useState(autoFocus);
  const selected = value && describe(value);
  return (
    <fieldset className="stakeholder-lookup">
      <legend>{label}</legend>
      {selected ? (
        <div className="stakeholder-selection">
          <div>
            <strong>{selected[0]}</strong>
            {selected[1] && <small>{selected[1]}</small>}
          </div>
          <button
            type="button"
            className="secondary"
            aria-label={'Trocar ' + label.toLowerCase()}
            autoFocus
            disabled={disabled}
            onClick={() => {
              setFocusSearch(true);
              onChange(null);
            }}
          >
            Trocar
          </button>
        </div>
      ) : (
        <>
          <input
            aria-label={searchLabel}
            type="search"
            placeholder={placeholder}
            value={q}
            maxLength={100}
            autoComplete="off"
            autoFocus={focusSearch}
            disabled={disabled}
            onChange={(e) => setQ(e.target.value)}
          />
          {q.trim().length >= 2 && (
            <Results
              query={q.trim()}
              endpoint={endpoint}
              describe={describe}
              onSelect={onChange}
              disabled={disabled}
            />
          )}
        </>
      )}
    </fieldset>
  );
}
