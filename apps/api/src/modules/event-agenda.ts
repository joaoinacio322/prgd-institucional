import { z } from 'zod';
export const agendaFields = {
  period: z.enum(['all', 'upcoming', 'finished']).default('all'),
  registration: z.enum(['all', 'open']).default('all'),
  sort: z.enum(['soonest', 'latest', 'title']).default('soonest'),
};
type Agenda = {
  period: 'all' | 'upcoming' | 'finished';
  registration: 'all' | 'open';
  sort: 'soonest' | 'latest' | 'title';
};
// Validated enums select fixed SQL fragments, before pagination.
export function agendaWhere(f: Agenda) {
  return [
    f.period === 'upcoming'
      ? `(e.starts_at>now() OR EXISTS(
          SELECT 1 FROM unnest(e.additional_days) AS schedule(day)
          WHERE e.day_schedule IS NULL AND (schedule.day::date + (e.starts_at AT TIME ZONE 'America/Recife')::time)
            AT TIME ZONE 'America/Recife' > now()
        ) OR EXISTS(
          SELECT 1 FROM jsonb_array_elements(e.day_schedule) AS schedule(day)
          WHERE (schedule.day->>'startsAt')::timestamptz > now()
        )) AND e.status NOT IN ('draft','cancelled')`
      : f.period === 'finished'
        ? "e.effective_ends_at <= now() AND e.status NOT IN ('draft','cancelled')"
        : 'true',
    f.registration === 'open'
      ? "e.status='open' AND e.starts_at>now() AND e.registration_opens_at<=now() AND e.registration_closes_at>now() AND NOT coalesce(e.full,false)"
      : 'true',
  ].join(' AND ');
}
export function agendaOrder(f: Agenda) {
  return {
    soonest: 'e.starts_at ASC,e.id ASC',
    latest: 'e.starts_at DESC,e.id DESC',
    title: 'e.title ASC,e.id ASC',
  }[f.sort];
}
