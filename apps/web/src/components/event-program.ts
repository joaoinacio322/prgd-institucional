export type ProgramItem = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  speakers: string;
  room: string;
};
export type ProgramState = {
  revision: number;
  days: { startsAt: string; endsAt: string | null }[];
  activities: (ProgramItem & { visible: boolean })[];
};
export const programDay = (value: string) =>
  new Date(value).toLocaleDateString('sv-SE', { timeZone: 'America/Recife' });
export const programDateLabel = (value: string) =>
  new Date(value + 'T12:00:00-03:00').toLocaleDateString('pt-BR', {
    timeZone: 'America/Recife',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
export const programTime = (value: string) =>
  new Date(value).toLocaleTimeString('pt-BR', {
    timeZone: 'America/Recife',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
