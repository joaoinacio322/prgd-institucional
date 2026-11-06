/** Totais globais de vagas são informação interna da GRGD/administração. */
export function eventForAccess<T extends {
  responsible_id?: unknown;
  responsible_name?: unknown;
  capacity?: unknown;
  occupied?: unknown;
}>(event: T, staff: boolean) {
  if (staff) return event;
  const {
    responsible_id: _id,
    responsible_name: _name,
    capacity: _capacity,
    occupied: _occupied,
    ...visible
  } = event;
  return visible;
}
