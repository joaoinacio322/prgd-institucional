import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { EventPin } from './event-map';

const EventMapPicker = lazy(() => import('./EventMapPicker'));

type MapLookup =
  | { status: 'ready'; pin: EventPin }
  | { status: 'idle' | 'pending' | 'not_found' | 'unavailable' };

export default function EventMapField({
  location,
  address,
  autoLocate,
  pin,
  onChange,
}: {
  location: string;
  address: string | null;
  autoLocate: boolean;
  pin: EventPin | null;
  onChange: (pin: EventPin | null) => void;
}) {
  const [initialPin] = useState(pin);
  const [lookup, setLookup] = useState<MapLookup>({ status: 'idle' });
  const hasPin = Boolean(pin);
  const center = lookup.status === 'ready' ? lookup.pin : initialPin;
  const focus = useMemo(() => (center ? { pin: center, zoom: 17 } : null), [center]);

  useEffect(() => {
    if (!address || !autoLocate || initialPin || hasPin) return;
    let active = true;
    let attempts = 0;
    let retry: ReturnType<typeof setTimeout>;
    async function locate() {
      try {
        const response = await api<MapLookup>('/api/eventos/mapa/posicao', { location, address });
        if (!active) return;
        if (response.status === 'pending' && ++attempts < 7) retry = setTimeout(locate, 2000);
        else setLookup(response.status === 'pending' ? { status: 'unavailable' } : response);
      } catch {
        if (active) setLookup({ status: 'unavailable' });
      }
    }
    setLookup({ status: 'pending' });
    void locate();
    return () => {
      active = false;
      clearTimeout(retry);
    };
  }, [address, autoLocate, hasPin, initialPin, location]);

  const guidance = pin
    ? 'Marcador selecionado. Salve ou publique para usar este ponto na página do evento.'
    : lookup.status === 'pending'
      ? 'Localizando o endereço no mapa…'
      : lookup.status === 'ready'
        ? 'Mapa centralizado na região do endereço. Clique no ponto exato do evento.'
        : lookup.status === 'not_found' || lookup.status === 'unavailable'
          ? 'O endereço não foi localizado automaticamente. Navegue pelo mapa e marque o local.'
          : 'Clique no mapa para marcar o local do evento.';

  return (
    <div className="showcase-map-settings">
      <p className="field-help" role="status">
        {guidance}
      </p>
      <Suspense fallback={<p role="status">Abrindo mapa…</p>}>
        <EventMapPicker pin={pin} focus={focus} onSelect={onChange} />
      </Suspense>
      {pin && (
        <button className="text-button" type="button" onClick={() => onChange(null)}>
          Remover marcador
        </button>
      )}
    </div>
  );
}
