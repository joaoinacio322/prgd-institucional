import { useRef, type CSSProperties } from 'react';
import { prepareEventCover } from './event-cover';

const colors = [
  { label: 'Padrão PRGD', value: '' },
  { label: 'Azul', value: '#87b9e8' },
  { label: 'Verde', value: '#91d4c1' },
  { label: 'Areia', value: '#e8cfa6' },
  { label: 'Lilás', value: '#c5b9e8' },
];

export function showcaseBackgroundStyle(
  color?: string,
  image?: string | null,
): CSSProperties | undefined {
  if (image?.startsWith('data:image/webp;base64,'))
    return {
      backgroundImage: `linear-gradient(rgba(245,248,252,.76),rgba(245,248,252,.76)),url("${image}")`,
      backgroundPosition: 'center',
      backgroundSize: 'cover',
    };
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return undefined;
  return {
    background: `linear-gradient(160deg, color-mix(in srgb, ${color} 24%, white), color-mix(in srgb, ${color} 10%, white))`,
  };
}

export default function ShowcaseBackgroundField({
  value,
  image,
  onColorChange,
  onImageChange,
  setError,
  setUploading,
}: {
  value: string;
  image: string | null;
  onColorChange: (value: string) => void;
  onImageChange: (value: string | null) => void;
  setError: (value: string) => void;
  setUploading: (value: boolean) => void;
}) {
  const uploadInput = useRef<HTMLInputElement>(null);
  const custom = !image && value !== '' && !colors.some((color) => color.value === value);
  return (
    <fieldset className="showcase-background-field">
      <legend>Plano de fundo da página</legend>
      <p className="field-help">
        Escolha uma cor ou envie uma imagem própria. Você verá o resultado na prévia da página.
      </p>
      <div className="showcase-background-options">
        {colors.map((color) => (
          <label key={color.label}>
            <input
              type="radio"
              name="showcase-background"
              checked={!image && value === color.value}
              onChange={() => onColorChange(color.value)}
            />
            <span
              className="showcase-background-swatch"
              style={showcaseBackgroundStyle(color.value)}
              aria-hidden="true"
            />
            {color.label}
          </label>
        ))}
        <label>
          <input
            type="radio"
            name="showcase-background"
            checked={custom}
            onChange={() => onColorChange(custom ? value : '#b8c9dc')}
          />
          Cor personalizada
          <input
            type="color"
            aria-label="Escolher cor personalizada do plano de fundo"
            value={custom ? value : '#b8c9dc'}
            onChange={(e) => onColorChange(e.target.value)}
          />
        </label>
        <label>
          <input
            type="radio"
            name="showcase-background"
            checked={Boolean(image)}
            onChange={() => uploadInput.current?.click()}
          />
          Minha imagem
        </label>
      </div>
      <label className="showcase-background-upload">
        Enviar imagem de fundo
        <input
          ref={uploadInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={async (event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (!file) return;
            setUploading(true);
            setError('');
            try {
              onImageChange(await prepareEventCover(file));
            } catch (error) {
              setError((error as Error).message);
            } finally {
              setUploading(false);
            }
          }}
        />
      </label>
      {image && (
        <div className="showcase-background-upload-preview">
          <img src={image} alt="Prévia do plano de fundo" />
          <button type="button" className="text-button" onClick={() => onImageChange(null)}>
            Remover imagem de fundo
          </button>
        </div>
      )}
    </fieldset>
  );
}
