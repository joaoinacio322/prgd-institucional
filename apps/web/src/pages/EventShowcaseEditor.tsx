import { useEffect, useState, type FormEvent } from 'react';
import { Monitor, Smartphone } from 'lucide-react';
import { api, ApiError } from '../api';
import EventShowcaseFields from '../components/EventShowcaseFields';
import EventShowcaseView, {
  type ShowcaseEvent,
  type ShowcaseState,
} from '../components/EventShowcaseView';
import { ErrorNotice, Success } from '../components/Interface';
import type { Event } from '../types';
import type { ProgramItem, ProgramState } from '../components/event-program';
import { showcaseBackgroundStyle } from '../components/ShowcaseBackgroundField';

function registrationState(event: Event): ShowcaseEvent['registration_state'] {
  const now = Date.now();
  if (Date.parse(event.registration_opens_at) > now) return 'upcoming';
  if (Date.parse(event.registration_closes_at) <= now) return 'closed';
  return event.capacity != null && (event.occupied ?? 0) >= event.capacity ? 'full' : 'open';
}

export default function EventShowcaseEditor({
  event,
  state,
  onSave,
  onReload,
}: {
  event: Event & { version: number };
  state: ShowcaseState;
  onSave: (value: ShowcaseState) => void;
  onReload: () => Promise<void>;
}) {
  const [draft, setDraft] = useState(state.draft);
  const [mode, setMode] = useState<'edit' | 'desktop' | 'mobile'>('edit');
  const [program, setProgram] = useState<ProgramItem[]>([]);
  const previewing = mode !== 'edit';
  useEffect(() => {
    if (!previewing) return;
    let active = true;
    void api<ProgramState>('/api/eventos/' + event.id + '/programacao')
      .then(({ activities }) => {
        if (active) setProgram(activities.filter((activity) => activity.visible));
      })
      .catch(() => {
        if (active) setProgram([]);
      });
    return () => {
      active = false;
    };
  }, [event.id, previewing]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [conflict, setConflict] = useState(false);
  const [working, setWorking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const busy = working || uploading;
  const changed = JSON.stringify(draft) !== JSON.stringify(state.draft);
  const venueOutdated = event.version !== state.eventVersion;
  const cover = draft.useCardCover ? (event.cover_image ?? null) : draft.cover;

  async function submit(action: 'save' | 'publish' | 'withdraw') {
    setError('');
    setSuccess('');
    setWorking(true);
    try {
      const updated = await api<ShowcaseState>('/api/eventos/' + event.id + '/divulgacao', {
        action,
        expectedRevision: state.revision,
        ...(action === 'withdraw' ? {} : { draft, expectedEventVersion: event.version }),
      });
      onSave(updated);
      if (action !== 'withdraw') setDraft(updated.draft);
      setConfirmWithdraw(false);
      setSuccess(
        {
          save: 'Rascunho salvo.',
          publish: 'Página do evento publicada.',
          withdraw: 'Divulgação retirada.',
        }[action],
      );
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'SHOWCASE_CHANGED') setConflict(true);
      setError((cause as Error).message);
    } finally {
      setWorking(false);
    }
  }
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void submit(
      (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'publish'
        ? 'publish'
        : 'save',
    );
  }

  return (
    <section className="showcase-editor">
      <div className="showcase-editor-heading">
        <div>
          <h2>Página do evento</h2>
          <p>{state.published ? 'Divulgação publicada' : 'Divulgação em preparação'}</p>
        </div>
        <div className="showcase-switch" aria-label="Modo de visualização" role="group">
          <button type="button" aria-pressed={mode === 'edit'} onClick={() => setMode('edit')}>
            Editar
          </button>
          <button
            type="button"
            aria-pressed={mode === 'desktop'}
            onClick={() => setMode('desktop')}
          >
            <Monitor size={16} aria-hidden="true" /> Prévia desktop
          </button>
          <button type="button" aria-pressed={mode === 'mobile'} onClick={() => setMode('mobile')}>
            <Smartphone size={16} aria-hidden="true" /> Prévia celular
          </button>
        </div>
      </div>
      <ErrorNotice message={error} />
      <Success message={success} />
      {(conflict || venueOutdated) && (
        <button
          className="secondary"
          type="button"
          onClick={() => {
            setWorking(true);
            void onReload()
              .then(() => setConflict(false))
              .catch((e: Error) => setError(e.message))
              .finally(() => setWorking(false));
          }}
          disabled={working}
        >
          Recarregar página do evento
        </button>
      )}
      {!state.canPublish && (
        <p className="field-help">
          A publicação fica disponível para eventos públicos publicados e ainda em andamento ou
          futuros.
        </p>
      )}
      {mode !== 'edit' ? (
        <div
          className={'showcase-preview ' + (mode === 'mobile' ? 'is-mobile' : '')}
          style={showcaseBackgroundStyle(draft.backgroundColor, draft.backgroundImage)}
        >
          <EventShowcaseView
            event={{ ...event, registration_state: registrationState(event), program }}
            page={{
              ...draft,
              cover,
              location: event.location,
              address: event.venue_address ?? null,
            }}
            preview
          />
        </div>
      ) : (
        <form onSubmit={onSubmit}>
          <fieldset className="showcase-fields" disabled={busy || conflict || venueOutdated}>
            <legend>Conteúdo da página</legend>
            <EventShowcaseFields
              draft={draft}
              onChange={setDraft}
              location={event.location}
              address={event.venue_address ?? null}
              online={event.event_format === 'online'}
              autoLocate={event.audience === 'all'}
              cardCover={event.cover_image ?? null}
              setError={setError}
              setUploading={setUploading}
            />
            <div className="showcase-editor-actions">
              <button className="secondary" type="submit">
                Salvar rascunho
              </button>
              <button
                className="primary"
                type="submit"
                value="publish"
                disabled={!state.canPublish}
              >
                {state.published ? 'Publicar alterações' : 'Publicar página'}
              </button>
            </div>
          </fieldset>
          {changed && state.published && (
            <small className="field-help">As alterações aparecem no link depois de publicar.</small>
          )}
        </form>
      )}
      {state.published && (
        <div className="showcase-withdraw">
          {confirmWithdraw ? (
            <>
              <p>Retirar a página pública? O conteúdo ficará salvo para editar e republicar.</p>
              <button
                className="secondary"
                type="button"
                disabled={busy}
                onClick={() => setConfirmWithdraw(false)}
              >
                Manter divulgação
              </button>
              <button
                className="primary red"
                type="button"
                disabled={busy || conflict || venueOutdated}
                onClick={() => void submit('withdraw')}
              >
                Confirmar retirada
              </button>
            </>
          ) : (
            <button
              className="text-button danger"
              type="button"
              disabled={busy || conflict || venueOutdated}
              onClick={() => setConfirmWithdraw(true)}
            >
              Retirar divulgação
            </button>
          )}
        </div>
      )}
    </section>
  );
}
