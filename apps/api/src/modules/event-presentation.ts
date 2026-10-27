/** Responsável do evento é informação interna da GRGD e da administração. */
export function eventForAccess<T extends { responsible_id?: unknown; responsible_name?: unknown }>(
  event: T,
  staff: boolean,
) {
  if (staff) return event;
  const { responsible_id: _id, responsible_name: _name, ...visible } = event;
  return visible;
}
