import type { Event } from '../types';
import { formatDate } from './Interface';

const hourInRecife = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  hour: '2-digit',
  minute: '2-digit',
});

export default function EventSchedule({
  event,
}: {
  event: Pick<Event, 'day_schedule' | 'starts_at' | 'additional_days'>;
}) {
  const days = event.day_schedule;
  if (days?.length)
    return (
      <ul className="event-schedule-lines">
        {days.map(({ startsAt, endsAt }) => (
          <li key={startsAt}>
            {formatDate(startsAt)}
            {endsAt && ` até ${hourInRecife.format(new Date(endsAt))}`}
          </li>
        ))}
      </ul>
    );
  return (
    <>
      <span>{formatDate(event.starts_at)}</span>
      {!!event.additional_days?.length && (
        <span className="event-schedule-legacy">
          Dias adicionais:{' '}
          {event.additional_days.map((day) => day.split('-').reverse().join('/')).join(', ')}
          {' · mesma hora de início'}
        </span>
      )}
    </>
  );
}
