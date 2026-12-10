import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { api } from '../api';
import { ErrorNotice, Success } from '../components/Interface';
import {
  programDateLabel,
  programDay,
  programTime,
  type ProgramState,
} from '../components/event-program';
import '../components/event-showcase.css';

type ActivityForm = Omit<ProgramState['activities'][number], 'startsAt' | 'endsAt'> & {
  day: string;
  starts: string;
  ends: string;
};

export default function EventProgramEditor({
  eventId,
  isPublic,
}: {
  eventId: string;
  isPublic: boolean;
}) {
  const path = '/api/eventos/' + eventId + '/programacao';
  const [program, setProgram] = useState<ProgramState>();
  const [activities, setActivities] = useState<ActivityForm[]>([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  function apply(value: ProgramState) {
    setProgram(value);
    setActivities(
      value.activities.map(({ startsAt, endsAt, ...activity }) => ({
        ...activity,
        day: programDay(startsAt),
        starts: programTime(startsAt),
        ends: programTime(endsAt),
      })),
    );
  }

  useEffect(() => {
    let active = true;
    api<ProgramState>(path)
      .then((value) => {
        if (active) apply(value);
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [path]);

  async function save() {
    if (!program || saving) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      apply(
        await api<ProgramState>(path, {
          expectedRevision: program.revision,
          activities: activities.map(({ day, starts, ends, ...activity }) => ({
            ...activity,
            startsAt: new Date(`${day}T${starts}:00-03:00`).toISOString(),
            endsAt: new Date(`${day}T${ends}:00-03:00`).toISOString(),
          })),
        }),
      );
      setSuccess('Programação salva.');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function update(id: string, fields: Partial<ActivityForm>) {
    setActivities((items) =>
      items.map((activity) => (activity.id === id ? { ...activity, ...fields } : activity)),
    );
  }

  return (
    <section className="event-organizer-overview" aria-label="Editar programação">
      <h2>Programação</h2>
      <ErrorNotice message={error} />
      <Success message={success} />
      {!program && !error && <p role="status">Carregando programação…</p>}
      {program && (
        <form
          className="event-program-editor"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={saving}>
            <p>Horários de Recife. Selecione o dia e informe o início e o fim de cada atividade.</p>
            <div className="event-program-items">
              {activities.map((activity, index) => (
                <fieldset key={activity.id} className="event-program-item">
                  <legend>Atividade {index + 1}</legend>
                  <div className="event-program-fields">
                    <label className="event-program-title">
                      Título da atividade
                      <input
                        value={activity.title}
                        required
                        maxLength={160}
                        onChange={(event) => update(activity.id, { title: event.target.value })}
                      />
                    </label>
                    <label>
                      Dia
                      <select
                        value={activity.day}
                        onChange={(event) => update(activity.id, { day: event.target.value })}
                      >
                        {program.days.map(({ startsAt, endsAt }) => {
                          const day = programDay(startsAt);
                          return (
                            <option key={day} value={day}>
                              {programDateLabel(day)} · {programTime(startsAt)}
                              {endsAt ? '–' + programTime(endsAt) : ' em diante'}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                    <label>
                      Início
                      <input
                        type="time"
                        required
                        value={activity.starts}
                        onChange={(event) => update(activity.id, { starts: event.target.value })}
                      />
                    </label>
                    <label>
                      Fim
                      <input
                        type="time"
                        required
                        value={activity.ends}
                        onChange={(event) => update(activity.id, { ends: event.target.value })}
                      />
                    </label>
                    <label className="event-program-title">
                      Palestrantes
                      <input
                        value={activity.speakers}
                        maxLength={240}
                        onChange={(event) => update(activity.id, { speakers: event.target.value })}
                      />
                    </label>
                    <label className="event-program-title">
                      Sala ou espaço
                      <input
                        value={activity.room}
                        maxLength={120}
                        onChange={(event) => update(activity.id, { room: event.target.value })}
                      />
                    </label>
                  </div>
                  <div className="event-program-actions">
                    {isPublic && (
                      <label className="showcase-check">
                        <input
                          type="checkbox"
                          checked={activity.visible}
                          onChange={(event) =>
                            update(activity.id, { visible: event.target.checked })
                          }
                        />{' '}
                        Divulgar na página do evento
                      </label>
                    )}
                    <button
                      type="button"
                      className="text-button danger"
                      onClick={() =>
                        setActivities((items) => items.filter((item) => item.id !== activity.id))
                      }
                    >
                      <X size={16} aria-hidden="true" /> Remover atividade
                    </button>
                  </div>
                </fieldset>
              ))}
            </div>
            <div className="event-program-actions">
              <button
                type="button"
                className="secondary"
                disabled={activities.length >= 120}
                onClick={() =>
                  setActivities((items) => [
                    ...items,
                    {
                      id: crypto.randomUUID(),
                      day: programDay(program.days[0].startsAt),
                      title: '',
                      starts: '',
                      ends: '',
                      speakers: '',
                      room: '',
                      visible: false,
                    },
                  ])
                }
              >
                <Plus size={16} aria-hidden="true" /> Nova atividade
              </button>
              {(activities.length > 0 || program.activities.length > 0) && (
                <button type="submit" className="primary">
                  {saving ? 'Salvando…' : 'Salvar programação'}
                </button>
              )}
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
