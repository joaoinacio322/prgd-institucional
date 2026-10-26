export function eventLifecycle(
  e: { status: string; starts_at: Date | string; ends_at?: Date | string | null },
  now = Date.now(),
) {
  return e.status === 'cancelled'
    ? 'cancelled'
    : e.status === 'draft'
      ? 'draft'
      : e.ends_at && new Date(e.ends_at).getTime() <= now
        ? 'finished'
        : new Date(e.starts_at).getTime() > now
          ? 'scheduled'
          : 'in_progress';
}
