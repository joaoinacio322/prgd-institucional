export type AttendanceDestination = { mode: 'participant' | 'projector'; eventId: string };
const storageKey = 'prgd-attendance-destination';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Somente identificadores internos são mantidos entre saída e retorno do login. */
export function attendanceDestination(): AttendanceDestination | null {
  const query = new URLSearchParams(location.search);
  const mode = query.has('projetarPresenca') ? 'projector' : 'participant';
  const eventId = query.get(mode === 'projector' ? 'projetarPresenca' : 'presenca');
  if (eventId && uuid.test(eventId)) {
    const target = { mode, eventId } as AttendanceDestination;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(target));
    } catch {}
    return target;
  }
  try {
    const previous = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
    if (
      previous &&
      ['participant', 'projector'].includes(previous.mode) &&
      uuid.test(previous.eventId)
    )
      return previous;
  } catch {}
  return null;
}
export function clearAttendanceDestination() {
  try {
    sessionStorage.removeItem(storageKey);
  } catch {}
  const url = new URL(location.href);
  url.searchParams.delete('presenca');
  url.searchParams.delete('projetarPresenca');
  history.replaceState(null, '', url.pathname + url.search + url.hash);
}
