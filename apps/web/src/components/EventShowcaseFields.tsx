import type { Dispatch, SetStateAction } from 'react';
import { ChevronDown } from 'lucide-react';
import { prepareEventCover } from './event-cover';
import EventMapField from './EventMapField';
import type { ShowcaseDraft } from './EventShowcaseView';
import './event-showcase.css';
import ShowcaseBackgroundField from './ShowcaseBackgroundField';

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

export const emptyShowcase: ShowcaseDraft = {
  description: '',
  organizer: '',
  contact: '',
  accent: '#2563eb',
  backgroundColor: '',
  backgroundImage: null,
  cover: null,
  logo: null,
  useCardCover: false,
  map: null,
};

export default function EventShowcaseFields({
  draft,
  onChange,
  location,
  address,
  online,
  mapVisible = true,
  autoLocate = true,
  cardCover,
  showIdentity = true,
  setError,
  setUploading,
}: {
  draft: ShowcaseDraft;
  onChange: Dispatch<SetStateAction<ShowcaseDraft>>;
  location: string;
  address: string | null;
  online: boolean;
  mapVisible?: boolean;
  autoLocate?: boolean;
  cardCover: string | null;
  showIdentity?: boolean;
  setError: (value: string) => void;
  setUploading: (value: boolean) => void;
}) {
  const cover = draft.useCardCover ? cardCover : draft.cover;
  function field<K extends keyof ShowcaseDraft>(name: K, value: ShowcaseDraft[K]) {
    onChange((previous) => ({ ...previous, [name]: value }));
  }
  return (
    <>
      <label>
        Apresentação
        <textarea
          rows={4}
          maxLength={3000}
          value={draft.description}
          onChange={(e) => field('description', e.target.value)}
        />
      </label>
      <div className="showcase-fields-row">
        <label>
          Organizador
          <input
            maxLength={180}
            placeholder="Ex.: Gerência de Relacionamento do Governo Digital – ATI"
            value={draft.organizer}
            onChange={(e) => field('organizer', e.target.value)}
          />
        </label>
        <label>
          E-mail institucional
          <input
            type="email"
            maxLength={254}
            value={draft.contact}
            onChange={(e) => field('contact', e.target.value)}
          />
        </label>
      </div>
      {showIdentity && (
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
                  onChange((previous) => ({ ...previous, cover: image, useCardCover: false }))
                }
              />
              {cardCover && (
                <label className="showcase-check">
                  <input
                    type="checkbox"
                    checked={draft.useCardCover}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      onChange((previous) => ({ ...previous, useCardCover: checked, cover: null }));
                    }}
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
            Cor de destaque
            <input
              type="color"
              value={draft.accent}
              onChange={(e) => field('accent', e.target.value)}
            />
          </label>
          <ShowcaseBackgroundField
            value={draft.backgroundColor}
            image={draft.backgroundImage}
            onColorChange={(color) =>
              onChange((previous) => ({
                ...previous,
                backgroundColor: color,
                backgroundImage: null,
              }))
            }
            onImageChange={(image) => field('backgroundImage', image)}
            setError={setError}
            setUploading={setUploading}
          />
        </details>
      )}
      <section className="showcase-map-fields" aria-label="Local e marcador da página">
        <strong>Local do evento</strong>
        <p>{location || 'Selecione o local em Formato e local.'}</p>
        {address && <p>{address}</p>}
        {!online && location && mapVisible && (
          <EventMapField
            key={autoLocate ? JSON.stringify([location, address]) : 'manual'}
            location={location}
            address={address}
            autoLocate={autoLocate}
            pin={draft.map}
            onChange={(pin) => field('map', pin)}
          />
        )}
      </section>
    </>
  );
}
