export type EventPin = { latitude: number; longitude: number };

export function eventMapSearch(location: string, address: string | null) {
  return (
    'https://www.openstreetmap.org/search?' +
    new URLSearchParams({
      query: (address || location).split(' · ').slice(0, 4).join(', '),
    })
  );
}

export function eventMapLink({ latitude, longitude }: EventPin) {
  const marker = new URLSearchParams({ mlat: String(latitude), mlon: String(longitude) });
  return 'https://www.openstreetmap.org/?' + marker + '#map=17/' + latitude + '/' + longitude;
}

export function eventMapEmbed({ latitude, longitude }: EventPin) {
  const bbox = [
    Math.max(-180, longitude - 0.004),
    Math.max(-90, latitude - 0.0025),
    Math.min(180, longitude + 0.004),
    Math.min(90, latitude + 0.0025),
  ];
  return (
    'https://www.openstreetmap.org/export/embed.html?' +
    new URLSearchParams({
      bbox: bbox.join(','),
      layer: 'mapnik',
      marker: [latitude, longitude].join(','),
    })
  );
}

export function readEventMapPin(value: string): EventPin | null {
  let pair = value
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/)
    ?.slice(1);
  if (!pair) {
    try {
      const url = new URL(value.trim());
      if (url.origin !== 'https://www.openstreetmap.org') return null;
      const lat = url.searchParams.get('mlat');
      const lon = url.searchParams.get('mlon');
      if (lat?.trim() && lon?.trim()) pair = [lat, lon];
    } catch {
      return null;
    }
  }
  if (!pair) return null;
  const [latitude, longitude] = pair.map(Number);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  )
    return null;
  return { latitude, longitude };
}
