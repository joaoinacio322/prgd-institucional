/** Fragmentos SQL internos: os parâmetros e aliases são constantes do código. */
export const eventEndSql =
  "coalesce(e.ends_at, (((e.starts_at AT TIME ZONE 'America/Recife')::date + 1)::timestamp AT TIME ZONE 'America/Recife'))";
export const eventUpcomingSql = `(${eventEndSql}>now())`;
export function historicalRows(staff: string, person: string) {
  return `(${staff}::boolean OR ${eventUpcomingSql} OR t.person_id=${person}::uuid)`;
}
export function ownEvent(person: string) {
  return `EXISTS(SELECT 1 FROM registrations hr JOIN participants ht ON ht.id=hr.participant_id WHERE hr.event_id=e.id AND ht.person_id=${person}::uuid)`;
}
