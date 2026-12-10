export const defaultAgenda = { period: 'all', registration: 'all', sort: 'soonest' };
export function agendaQuery(value: typeof defaultAgenda) {
  return new URLSearchParams(value).toString();
}
export default function AgendaFilters({
  value,
  onChange,
  includeFinished = false,
}: {
  value: typeof defaultAgenda;
  onChange: (value: typeof defaultAgenda) => void;
  includeFinished?: boolean;
}) {
  return (
    <>
      <label>
        Período
        <select
          aria-label="Período"
          value={value.period}
          onChange={(e) => onChange({ ...value, period: e.target.value })}
        >
          <option value="all">Todos os eventos</option>
          <option value="upcoming">Próximos eventos</option>
          {includeFinished && <option value="finished">Encerrados</option>}
        </select>
      </label>
      <label>
        Inscrições
        <select
          aria-label="Inscrições"
          value={value.registration}
          onChange={(e) => onChange({ ...value, registration: e.target.value })}
        >
          <option value="all">Todas as situações</option>
          <option value="open">Inscrições abertas</option>
        </select>
      </label>
      <label>
        Ordenar por
        <select
          aria-label="Ordenar por"
          value={value.sort}
          onChange={(e) => onChange({ ...value, sort: e.target.value })}
        >
          <option value="soonest">Data: mais próximos primeiro</option>
          <option value="latest">Data: mais distantes primeiro</option>
          <option value="title">Nome do evento (A–Z)</option>
        </select>
      </label>
    </>
  );
}
