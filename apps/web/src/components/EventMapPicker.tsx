import { useEffect, useRef, useState } from 'react';
import { divIcon, map as createMap, marker, tileLayer, type Map as LeafletMap } from 'leaflet';
import type { EventMapPosition, EventPin } from './event-map';
import 'leaflet/dist/leaflet.css';

const recife: EventMapPosition = { pin: { latitude: -8.0578, longitude: -34.8829 }, zoom: 13 };

export default function EventMapPicker({
  pin,
  focus,
  onSelect,
}: {
  pin: EventPin | null;
  focus: EventMapPosition | null;
  onSelect: (pin: EventPin) => void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<LeafletMap | null>(null);
  const [tiles, setTiles] = useState<'waiting' | 'loaded' | 'failed'>('waiting');

  useEffect(() => {
    if (!surface.current) return;
    const leaflet = createMap(surface.current, {
      minZoom: 3,
      maxZoom: 19,
      scrollWheelZoom: false,
    });
    tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      referrerPolicy: 'strict-origin-when-cross-origin',
    })
      .on('tileload', () => setTiles('loaded'))
      .on('tileerror', () => setTiles((state) => (state === 'loaded' ? state : 'failed')))
      .addTo(leaflet);
    setMap(leaflet);
    return () => {
      leaflet.remove();
    };
  }, []);

  useEffect(() => {
    const position = focus ?? recife;
    map?.setView([position.pin.latitude, position.pin.longitude], position.zoom);
  }, [map, focus]);

  useEffect(() => {
    if (!map || !pin) return;
    const selected = marker([pin.latitude, pin.longitude], {
      icon: divIcon({ className: 'showcase-map-pin', iconSize: [20, 20], iconAnchor: [10, 10] }),
      interactive: false,
      keyboard: false,
    }).addTo(map);
    return () => {
      selected.remove();
    };
  }, [map, pin]);

  function selectPoint(latitude: number, longitude: number) {
    onSelect({ latitude: Number(latitude.toFixed(6)), longitude: Number(longitude.toFixed(6)) });
  }

  useEffect(() => {
    if (!map || tiles !== 'loaded') return;
    const select = (event: { latlng: { lat: number; lng: number } }) => {
      const { lat, lng } = map.wrapLatLng(event.latlng);
      selectPoint(lat, lng);
    };
    map.on('click', select);
    return () => {
      map.off('click', select);
    };
  }, [map, onSelect, tiles]);

  return (
    <div className="showcase-map-picker">
      <p className="field-help">Arraste para navegar e clique no local para marcar o ponto.</p>
      <div
        className="showcase-map-canvas"
        ref={surface}
        role="region"
        aria-label="Mapa para marcar o local"
      />
      {tiles === 'failed' && (
        <p role="status">O fundo do mapa não carregou. Reabra o editor para tentar novamente.</p>
      )}
      <button
        className="secondary"
        type="button"
        disabled={!map || tiles !== 'loaded'}
        onClick={() => {
          if (!map) return;
          const { lat, lng } = map.wrapLatLng(map.getCenter());
          selectPoint(lat, lng);
        }}
      >
        Marcar centro do mapa
      </button>
    </div>
  );
}
