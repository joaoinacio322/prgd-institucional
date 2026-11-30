import { useState, type Dispatch, type SetStateAction } from 'react';
import { ChevronDown } from 'lucide-react';
import { prepareEventCover } from './event-cover';
import { eventMapLink, eventMapSearch, readEventMapPin } from './event-map';
import type { ShowcaseDraft } from './EventShowcaseView';
import './event-showcase.css';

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
  cardCover,
  setError,
  setUploading,
}: {
  draft: ShowcaseDraft;
  onChange: Dispatch<SetStateAction<ShowcaseDraft>>;
  location: string;
  address: string | null;
  online: boolean;
  cardCover: string | null;
  setError: (value: string) => void;
  setUploading: (value: boolean) => void;
}) {
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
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
      </details>
      <section className="showcase-map-fields" aria-label="Local e marcador da página">
        <strong>Local do evento</strong>
        <p>{location || 'Selecione o local em Formato e local.'}</p>
        {address && <p>{address}</p>}
        {!online && location && (
          <>
            <p className="field-help">O PRGD localiza o endereço quando a página é publicada.</p>
            <details className="showcase-identity">
              <summary>
                Ajustar marcador manualmente <ChevronDown size={18} aria-hidden="true" />
              </summary>
              <a
                className="text-button"
                href={eventMapSearch(location, address)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Buscar endereço no OpenStreetMap
              </a>
              <p className="field-help">
                No mapa, escolha Compartilhar, marque Incluir marcador e cole o link aqui.
              </p>
              <div className="showcase-pin-entry">
                <label>
                  Link do marcador ou coordenadas
                  <input
                    type="text"
                    placeholder="Link do mapa ou latitude, longitude"
                    maxLength={900}
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.preventDefault();
                    }}
                  />
                </label>
                <button
                  className="secondary"
                  type="button"
                  disabled={!pinInput.trim()}
                  onClick={() => {
                    const pin = readEventMapPin(pinInput);
                    setPinError(
                      pin
                        ? ''
                        : 'Use um link do OpenStreetMap com marcador ou coordenadas válidas.',
                    );
                    if (pin) {
                      field('map', pin);
                      setPinInput('');
                    }
                  }}
                >
                  Usar marcador
                </button>
              </div>
              {pinError && <p role="alert">{pinError}</p>}
              {draft.map && (
                <div className="showcase-pin-entry">
                  <a
                    href={eventMapLink(draft.map)}
                    className="text-button"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Conferir marcador selecionado
                  </a>
                  <button className="text-button" type="button" onClick={() => field('map', null)}>
                    Remover marcador
                  </button>
                </div>
              )}
            </details>
          </>
        )}
      </section>
    </>
  );
}
