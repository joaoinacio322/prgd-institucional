const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const key = 'prgd:event-registration';

export function eventRegistrationDestination() {
  const params = new URLSearchParams(location.search);
  const query = params.get('evento');
  if (query === null && (params.has('presenca') || params.has('projetarPresenca'))) return;
  try {
    if (query !== null) {
      if (uuid.test(query)) sessionStorage.setItem(key, query);
      else sessionStorage.removeItem(key);
    }
    const saved = sessionStorage.getItem(key);
    if (saved && uuid.test(saved)) return saved;
  } catch {
    // Mantém o destino da navegação atual quando o navegador bloqueia o armazenamento.
  }
  return query && uuid.test(query) ? query : undefined;
}

export function clearEventRegistrationDestination() {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // A URL ainda pode ser atualizada quando o armazenamento está indisponível.
  }
  const url = new URL(location.href);
  if (url.searchParams.has('evento')) {
    url.searchParams.delete('evento');
    history.replaceState(null, '', url);
  }
}
