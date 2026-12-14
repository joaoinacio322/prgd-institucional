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
  const ItemHeading = preview ? 'h5' : 'h3';
  const dayEntries = Array.from(days);
  const activeDay = selectedDay && days.has(selectedDay) ? selectedDay : dayEntries[0][0];
  const multiDay = dayEntries.length > 1;

  return (
    <section id="programacao" className="v4-pub-card" aria-label="Programação do evento">
      <header className="v4-pub-prog-head">
        <div className="v4-pub-sec-title">
          <span className="v4-pub-accent-bar" aria-hidden="true" />
          <div>
            <Heading className="v4-pub-h2">
              {multiDay ? 'Programação por dia' : 'Programação'}
            </Heading>
            <p className="v4-pub-sec-sub">
              {multiDay
                ? 'Selecione o dia para ver os horários e salas'
                : 'Horários, atividades e salas do evento'}
            </p>
          </div>
        </div>

        {multiDay && (
          <div className="v4-pub-day-tabs" role="tablist" aria-label="Dias do evento">
            {dayEntries.map(([day], index) => {
              const active = activeDay === day;
              return (
                <button
                  key={day}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  id={`program-tab-${day}`}
                  aria-controls={`program-panel-${day}`}
                  className={'v4-pub-day-tab' + (active ? ' is-active' : '')}
                  onClick={() => setSelectedDay(day)}
                >
                  Dia {index + 1} · {programDateLabel(day)}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {dayEntries.map(([day, items]) => (
        <div
          key={day}
          id={`program-panel-${day}`}
          role={multiDay ? 'tabpanel' : undefined}
          aria-labelledby={multiDay ? `program-tab-${day}` : undefined}
          hidden={activeDay !== day}
          className="v4-pub-timeline-wrap"
        >
          {!multiDay && (
            <p className="v4-pub-single-date">
              <time dateTime={day}>{programDateLabel(day)}</time>
            </p>
          )}
          <div className="v4-pub-timeline">
            {items.map((item) => (
              <div key={item.id} className="v4-pub-timeline-item">
                <span className="v4-pub-timeline-dot" aria-hidden="true" />
                <div className="v4-pub-timeline-meta">
                  <time dateTime={item.startsAt} className="v4-pub-timeline-time">
                    {programTime(item.startsAt)} – {programTime(item.endsAt)}
                  </time>
                  {item.room && <span className="v4-pub-room-pill">{item.room}</span>}
                </div>
                <ItemHeading className="v4-pub-timeline-title">{item.title}</ItemHeading>
                {item.speakers && <p className="v4-pub-timeline-speakers">{item.speakers}</p>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
