import { programDateLabel, programDay, programTime, type ProgramItem } from './event-program';

export default function EventProgramView({
  activities,
  preview,
}: {
  activities: ProgramItem[];
  preview: boolean;
}) {
  if (!activities.length) return null;
  const days = new Map<string, ProgramItem[]>();
  for (const activity of activities) {
    const day = programDay(activity.startsAt);
    const items = days.get(day);
    if (items) items.push(activity);
    else days.set(day, [activity]);
  }
  const Heading = preview ? 'h4' : 'h2';
  return (
    <section className="showcase-program" aria-label="Programação">
      <Heading>Programação</Heading>
      {Array.from(days, ([day, items]) => (
        <div key={day} className="showcase-program-day">
          <p className="showcase-program-date">
            <time dateTime={day}>{programDateLabel(day)}</time>
          </p>
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <span>
                  {programTime(item.startsAt)}–{programTime(item.endsAt)}
                </span>
                <div>
                  <strong>{item.title}</strong>
                  {(item.speakers || item.room) && (
                    <p>{[item.speakers, item.room].filter(Boolean).join(' · ')}</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
