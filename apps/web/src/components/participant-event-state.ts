import type { Event } from '../types';
export function participantEventState(e: Event, now = Date.now()) {
  if (e.status === 'draft') return 'Não publicado';
  if (e.status === 'cancelled') return 'Evento cancelado';
  if (
    e.lifecycle === 'finished' ||
    ((e.effective_ends_at || e.ends_at) &&
      new Date((e.effective_ends_at || e.ends_at)!).getTime() <= now)
  )
    return 'Evento encerrado';
  if (new Date(e.starts_at).getTime() <= now) return 'Evento em andamento';
  if (e.status !== 'open' || new Date(e.registration_closes_at).getTime() <= now)
    return 'Inscrições encerradas';
  if (new Date(e.registration_opens_at).getTime() > now) return 'Inscrições em breve';
  if (e.full || (e.capacity != null && e.occupied != null && e.occupied >= e.capacity) ||
    (e.quota_capacity != null && (e.quota_occupied ?? 0) >= e.quota_capacity))
    return 'Vagas esgotadas';
  return 'Inscrições abertas';
}
