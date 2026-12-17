import { z } from 'zod';
import { ensure } from '../shared/errors.js';

export const dayScheduleSchema = z
  .array(z.object({ startsAt: z.iso.datetime(), endsAt: z.iso.datetime().nullable() }).strict())
  .min(1)
  .max(31);

type DaySchedule = z.infer<typeof dayScheduleSchema>;
type ScheduleInput = {
  startsAt: string;
  endsAt?: string | null;
  additionalDays?: string[];
  daySchedule?: DaySchedule;
};
export type EventScheduleRecord = {
  starts_at: Date | string;
  ends_at: Date | string | null;
  additional_days: string[];
  day_schedule: DaySchedule | null;
};
export const dateInRecife = (value: string | Date) =>
  new Date(value).toLocaleDateString('sv-SE', { timeZone: 'America/Recife' });
const nextMidnight = (day: string) =>
  new Date(new Date(day + 'T00:00:00-03:00').getTime() + 86400000).toISOString();
const epoch = (value: string | Date | null | undefined) =>
  value ? new Date(value).getTime() : null;

export function scheduledDays(event: EventScheduleRecord): DaySchedule {
  if (event.day_schedule?.length) return event.day_schedule;
  const main = new Date(event.starts_at);
  const localTime = main.toLocaleTimeString('en-GB', {
    timeZone: 'America/Recife',
    hourCycle: 'h23',
  });
  const starts = [
    main.toISOString(),
    ...event.additional_days.map((day) => new Date(`${day}T${localTime}-03:00`).toISOString()),
  ];
  return starts.map((startsAt, index) => {
    const end = event.ends_at && new Date(event.ends_at).toISOString();
    return {
      startsAt,
      endsAt:
        index === starts.length - 1 &&
        end &&
        end > startsAt &&
        end < nextMidnight(dateInRecife(startsAt))
          ? end
          : null,
    };
  });
}

export function eventSchedule(data: ScheduleInput, before?: EventScheduleRecord) {
  const previousDays = before?.additional_days ?? [];
  const firstDay = dateInRecife(data.startsAt);
  const sameStart = epoch(data.startsAt) === epoch(before?.starts_at);
  const sameEnd = (value: string | Date | null) => epoch(value) === epoch(before?.ends_at);
  const sameDays = (dates: string[]) => JSON.stringify(dates) === JSON.stringify(previousDays);

  if (data.daySchedule) {
    const [first, ...additional] = data.daySchedule;
    const days = additional.map(({ startsAt }) => dateInRecife(startsAt));
    ensure(
      epoch(first.startsAt) === epoch(data.startsAt) &&
        days.every((day, index) => day > (days[index - 1] ?? firstDay)),
      400,
      'Informe dias adicionais diferentes e posteriores à primeira data, em ordem de data.',
    );
    for (const day of data.daySchedule)
      ensure(
        !day.endsAt ||
          (new Date(day.endsAt) > new Date(day.startsAt) &&
            dateInRecife(day.endsAt) === dateInRecife(day.startsAt)),
        400,
        'A hora final precisa ser posterior à inicial no mesmo dia.',
      );
    const last = data.daySchedule.at(-1)!;
    const endsAt = last.endsAt ?? (days.length ? nextMidnight(days.at(-1)!) : null);
    const schedule = data.daySchedule.map(({ startsAt, endsAt }) => ({
      startsAt: new Date(startsAt).toISOString(),
      endsAt: endsAt ? new Date(endsAt).toISOString() : null,
    }));
    const previous = before?.day_schedule;
    const equalSchedule =
      previous?.length === schedule.length &&
      schedule.every(
        (day, i) => day.startsAt === previous[i].startsAt && day.endsAt === previous[i].endsAt,
      );
    return {
      days,
      endsAt,
      schedule,
      changed: !equalSchedule || !sameDays(days) || !sameEnd(endsAt),
    };
  }

  const days = [...(data.additionalDays ?? previousDays)].sort();
  ensure(
    new Set(days).size === days.length && days.every((day) => day > firstDay),
    400,
    'Informe dias adicionais diferentes e posteriores à primeira data.',
  );
  if (before?.day_schedule) {
    ensure(
      sameStart && sameDays(days) && (data.endsAt === undefined || sameEnd(data.endsAt)),
      400,
      'Envie a programação por dia para alterar os horários deste evento.',
    );
    return { days, endsAt: before.ends_at, schedule: before.day_schedule, changed: false };
  }
  if (before && sameStart && sameDays(days) && data.endsAt === undefined)
    return { days, endsAt: before.ends_at, schedule: null, changed: false };
  const lastDay = days.at(-1);
  const endsAt = lastDay
    ? nextMidnight(lastDay)
    : data.additionalDays !== undefined && (!sameStart || !sameDays(days))
      ? null
      : data.endsAt === undefined
        ? (before?.ends_at ?? null)
        : data.endsAt;
  return { days, endsAt, schedule: null, changed: !sameDays(days) || !sameEnd(endsAt) };
}
