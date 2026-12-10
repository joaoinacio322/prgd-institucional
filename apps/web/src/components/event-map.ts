export type EventPin = { latitude: number; longitude: number };
export type EventMapPosition = { pin: EventPin; zoom: number };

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
