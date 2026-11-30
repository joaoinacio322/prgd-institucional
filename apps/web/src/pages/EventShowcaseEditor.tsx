import { useState, type FormEvent } from 'react';
import { ChevronDown, Monitor, Smartphone } from 'lucide-react';
import { api, ApiError } from '../api';
import { prepareEventCover } from '../components/event-cover';
import EventShowcaseView, {
  type ShowcaseDraft,
  type ShowcaseEvent,
  type ShowcaseState,
} from '../components/EventShowcaseView';
import { ErrorNotice, Success } from '../components/Interface';
import type { Event } from '../types';

function ImageField({
  label,
  image,
  onSelect,
  setError,
  setBusy,
}: {
  label: string;
  image: string | null;
  onSelect: (image: string | null) => void;
  setError: (text: string) => void;
  setBusy: (busy: boolean) => void;
}) {
  return (
    <div className="showcase-image-field">
      <label>
        {label}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={async ({ currentTarget }) => {
            const file = currentTarget.files?.[0];
            currentTarget.value = '';
            if (!file) return;
            setBusy(true);
            setError('');
            try {
              onSelect(await prepareEventCover(file));
            } catch (error) {
              setError((error as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {image && (
        <div>
          <img src={image} alt="" />
          <button className="text-button" type="button" onClick={() => onSelect(null)}>
            Remover {label.toLowerCase()}
          </button>
        </div>
      )}
    </div>
  );
}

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
  event: Event;
  state: ShowcaseState;
  onSave: (value: ShowcaseState) => void;
  onReload: () => Promise<void>;
}) {
  const [draft, setDraft] = useState(state.draft);
  const [mode, setMode] = useState<'edit' | 'desktop' | 'mobile'>('edit');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [conflict, setConflict] = useState(false);
  const [working, setWorking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const busy = working || uploading;
  const changed = JSON.stringify(draft) !== JSON.stringify(state.draft);
  const cover = draft.useCardCover ? (event.cover_image ?? null) : draft.cover;

  async function submit(action: 'save' | 'publish' | 'withdraw') {
    setError('');
    setSuccess('');
    setWorking(true);
    try {
      const updated = await api<ShowcaseState>('/api/eventos/' + event.id + '/divulgacao', {
        action,
        expectedRevision: state.revision,
        ...(action === 'withdraw' ? {} : { draft }),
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

  function field<K extends keyof ShowcaseDraft>(name: K, value: ShowcaseDraft[K]) {
    setDraft((previous) => ({ ...previous, [name]: value }));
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
      {conflict && (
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
        <div className={'showcase-preview ' + (mode === 'mobile' ? 'is-mobile' : '')}>
          <EventShowcaseView
            event={{ ...event, registration_state: registrationState(event) }}
            page={{ ...draft, cover }}
            preview
          />
        </div>
      ) : (
        <form onSubmit={onSubmit}>
          <fieldset className="showcase-fields" disabled={busy || conflict}>
            <legend>Conteúdo da página</legend>
            <label>
              Apresentação{' '}
              <textarea
                rows={4}
                maxLength={3000}
                value={draft.description}
                onChange={(e) => field('description', e.target.value)}
              />
            </label>
            <div className="showcase-fields-row">
              <label>
                Local para divulgação
                <input
                  maxLength={300}
                  placeholder="Nome do local e endereço público"
                  value={draft.location}
                  onChange={(e) => field('location', e.target.value)}
                />
              </label>
              <label>
                E-mail institucional{' '}
                <input
                  type="email"
                  maxLength={254}
                  value={draft.contact}
                  onChange={(e) => field('contact', e.target.value)}
                />
              </label>
            </div>
            <details className="showcase-identity">
              <summary>
                Identidade visual <ChevronDown size={18} aria-hidden="true" />
              </summary>
              <div className="showcase-fields-row">
                <div>
                  <ImageField
                    label="Capa"
                    image={cover}
                    setError={setError}
                    setBusy={setUploading}
                    onSelect={(image) =>
                      setDraft((previous) => ({ ...previous, cover: image, useCardCover: false }))
                    }
                  />
                  {event.cover_image && (
                    <label className="showcase-check">
                      <input
                        type="checkbox"
                        checked={draft.useCardCover}
                        onChange={(e) =>
                          setDraft((previous) => ({
                            ...previous,
                            useCardCover: e.target.checked,
                            cover: null,
                          }))
                        }
                      />
                      Usar imagem do cartão
                    </label>
                  )}
                </div>
                <ImageField
                  label="Logomarca"
                  image={draft.logo}
                  setError={setError}
                  setBusy={setUploading}
                  onSelect={(image) => field('logo', image)}
                />
              </div>
              <label className="showcase-accent">
                Cor de destaque{' '}
                <input
                  type="color"
                  value={draft.accent}
                  onChange={(e) => field('accent', e.target.value)}
                />
              </label>
            </details>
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
                disabled={busy || conflict}
                onClick={() => void submit('withdraw')}
              >
                Confirmar retirada
              </button>
            </>
          ) : (
            <button
              className="text-button danger"
              type="button"
              disabled={busy || conflict}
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
