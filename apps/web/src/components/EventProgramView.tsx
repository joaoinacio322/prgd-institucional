import { useState } from 'react';
import { programDateLabel, programDay, programTime, type ProgramItem } from './event-program';

export default function EventProgramView({
  activities,
  preview,
}: {
  activities: ProgramItem[];
  preview: boolean;
}) {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  if (!activities.length) return null;
  const days = new Map<string, ProgramItem[]>();
  for (const activity of activities) {
    const day = programDay(activity.startsAt);
    const items = days.get(day);
    if (items) items.push(activity);
    else days.set(day, [activity]);
  }
  const Heading = preview ? 'h4' : 'h2';
  const dayEntries = Array.from(days);
  const activeDay = selectedDay && days.has(selectedDay) ? selectedDay : dayEntries[0][0];
  return (
    <section className="showcase-program" aria-label="Programação">
      <div className="showcase-program-header"><div><Heading>Programação</Heading><p>Atividades organizadas por dia, horário e sala</p></div>
        {dayEntries.length > 1 && <div className="showcase-program-tabs" role="tablist" aria-label="Dias do evento">{dayEntries.map(([day], index) => <button key={day} type="button" role="tab" aria-selected={activeDay === day} id={`program-tab-${day}`} aria-controls={`program-panel-${day}`} onClick={() => setSelectedDay(day)}>Dia {index + 1} · {programDateLabel(day)}</button>)}</div>}</div>
      {dayEntries.map(([day, items]) => (
        <div key={day} id={`program-panel-${day}`} role={dayEntries.length > 1 ? 'tabpanel' : undefined} aria-labelledby={dayEntries.length > 1 ? `program-tab-${day}` : undefined} hidden={activeDay !== day} className="showcase-program-day">
          {dayEntries.length === 1 && <p className="showcase-program-date"><time dateTime={day}>{programDateLabel(day)}</time></p>}
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <time dateTime={item.startsAt}>
                  {programTime(item.startsAt)}–{programTime(item.endsAt)}
                </time>
                <div>
                  <strong>{item.title}</strong>
                  {item.speakers && <p>{item.speakers}</p>}
                </div>
                {item.room && <span className="showcase-program-room">{item.room}</span>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
