import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { transaction } from '../db/database.js';

export const eventPinSchema = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
type Pin = z.infer<typeof eventPinSchema>;
type ResolvedMap = { status: 'ready'; pin: Pin } | { status: 'not_found' | 'unavailable' };
type MapResult = ResolvedMap | { status: 'pending' };
type CacheRow = { status: MapResult['status']; pin: Pin | null; fresh: boolean };

const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const roadName = (value: string) =>
  fold(value).replace(
    /^(r|av|estr|trav|pr) /,
    (prefix) =>
      ({
        'r ': 'rua ',
        'av ': 'avenida ',
        'estr ': 'estrada ',
        'trav ': 'travessa ',
        'pr ': 'praca ',
      })[prefix] ?? prefix,
  );
const postalDigits = (value: string) => value.replace(/\D/g, '');

function readAddress(snapshot: string) {
  const parts = snapshot.split(/\s*[·,]\s*/).filter(Boolean);
  const number = parts[1]?.match(/^\d+(?:\s*[a-z])?(?:[/-]\d+)?$/i)?.[0];
  const cityAndState = parts.slice(2).find((part) => /\s*-\s*[A-Z]{2}$/i.test(part));
  const cityIndex = cityAndState
    ? parts.indexOf(cityAndState)
    : parts.findIndex((part, index) => index > 2 && /^[A-Z]{2}$/i.test(part)) - 1;
  const city =
    cityAndState?.replace(/\s*-\s*[A-Z]{2}$/i, '') ??
    (cityIndex >= 2 ? parts[cityIndex] : undefined);
  const state = cityAndState?.slice(-2) ?? (city ? parts[cityIndex + 1] : undefined);
  const neighborhood = cityIndex > 2 ? parts.slice(2, cityIndex).join(', ') : '';
  const cepPart = parts[cityIndex + (cityAndState ? 1 : 2)];
  const cep = cepPart?.match(/^(?:CEP\s*)?(\d{5}-?\d{3})$/i)?.[1];
  return number && city && state && parts[0]
    ? { street: parts[0], number, city, state: state.toUpperCase(), neighborhood, cep }
    : null;
}
type Address = NonNullable<ReturnType<typeof readAddress>>;
const candidatesSchema = z
  .array(
    z.object({
      lat: z.string(),
      lon: z.string(),
      address: z.record(z.string(), z.string()).default({}),
    }),
  )
  .max(5);

function exactPin(result: z.infer<typeof candidatesSchema>, address: Address): Pin | null {
  const pins: Pin[] = [];
  for (const { lat, lon, address: found } of result) {
    const street = found.road ?? found.pedestrian ?? found.residential ?? found.square;
    const state = found['ISO3166-2-lvl4'];
    const postcodeMatches =
      address.cep && found.postcode && postalDigits(address.cep) === postalDigits(found.postcode);
    if (
      found.country_code !== 'br' ||
      !street ||
      roadName(street) !== roadName(address.street) ||
      !found.house_number ||
      fold(found.house_number) !== fold(address.number) ||
      ![found.city, found.town, found.village, found.municipality].some(
        (city) => city && fold(city) === fold(address.city),
      ) ||
      (state && state !== 'BR-' + address.state) ||
      (address.cep && found.postcode && !postcodeMatches) ||
      (!state && !postcodeMatches)
    )
      continue;
    const pin = eventPinSchema.safeParse({ latitude: Number(lat), longitude: Number(lon) });
    if (lat.trim() && lon.trim() && pin.success) pins.push(pin.data);
  }
  const first = pins[0];
  return first &&
    pins.every(
      (pin) => Math.hypot(pin.latitude - first.latitude, pin.longitude - first.longitude) < 0.0005,
    )
    ? first
    : null;
}

async function lookup(endpoint: string, terms: Record<string, string>, address: Address) {
  const url = new URL(endpoint);
  for (const [key, value] of Object.entries({
    addressdetails: '1',
    format: 'jsonv2',
    countrycodes: 'br',
    limit: '5',
    ...terms,
  }))
    url.searchParams.set(key, value);
  const response = await fetch(url, {
    signal: AbortSignal.timeout(3000),
    redirect: 'error',
    headers: {
      Accept: 'application/json',
      'User-Agent': 'PRGD-Eventos/1.0 (https://github.com/joaoinacio322/prgd-institucional)',
    },
  });
  if (!response.ok) throw new Error('Serviço de localização indisponível.');
  return exactPin(candidatesSchema.parse(await response.json()), address);
}

async function getPin(endpoint: string, name: string, address: Address): Promise<ResolvedMap> {
  const street = address.number + ' ' + address.street;
  const query = [street, address.neighborhood, address.city, address.cep, 'Brasil']
    .filter(Boolean)
    .join(', ');
  let pin = await lookup(endpoint, { q: query }, address);
  if (!pin) {
    // A política do Nominatim exige um intervalo mínimo entre as consultas.
    await sleep(1100);
    const venue = name.split(' — ')[0]?.trim();
    const fallback: Record<string, string> =
      venue && fold(venue) !== fold(address.street)
        ? { q: [venue, address.city, 'Brasil'].join(', ') }
        : { street, city: address.city };
    pin = await lookup(endpoint, fallback, address);
  }
  return pin ? { status: 'ready', pin } : { status: 'not_found' };
}

async function cached(db: Pool | PoolClient, key: string): Promise<MapResult | undefined> {
  const {
    rows: [record],
  } = await db.query<CacheRow>(
    'SELECT status,pin,retry_at>now() AS fresh FROM event_map_cache WHERE address_key=$1',
    [key],
  );
  if (!record?.fresh) return;
  return record.status === 'ready' && record.pin
    ? { status: 'ready', pin: record.pin }
    : { status: record.status === 'ready' ? 'unavailable' : record.status };
}

export async function resolvePublishedMap(
  db: Pool,
  endpoint: string,
  location: string,
  snapshot: string | null,
): Promise<MapResult> {
  const address = snapshot && readAddress(snapshot);
  if (!address) return { status: 'not_found' };
  const key = createHash('sha256')
    .update(JSON.stringify([endpoint, fold(location), address]))
    .digest('hex');
  const hit = await cached(db, key);
  if (hit) return hit;
  const reservation = await transaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(73002112)');
    const updated = await cached(client, key);
    if (updated) return updated;
    const recent = await client.query(
      "SELECT 1 FROM event_map_cache WHERE requested_at > now() - interval '9 seconds' LIMIT 1",
    );
    if (recent.rowCount) return { status: 'pending' } as const;
    await client.query(
      `INSERT INTO event_map_cache(address_key,retry_at,status) VALUES($1,now()+interval '10 seconds','pending')
       ON CONFLICT(address_key) DO UPDATE SET requested_at=now(),retry_at=EXCLUDED.retry_at,status='pending',pin=NULL`,
      [key],
    );
  });
  if (reservation) return reservation;
  let result: ResolvedMap;
  try {
    result = await getPin(endpoint, location, address);
  } catch {
    result = { status: 'unavailable' };
  }
  const hours = { ready: 2160, not_found: 24, unavailable: 1 };
  await db.query(
    `UPDATE event_map_cache SET status=$2,pin=$3,retry_at=now()+$4*interval '1 hour'
     WHERE address_key=$1`,
    [key, result.status, 'pin' in result ? JSON.stringify(result.pin) : null, hours[result.status]],
  );
  return result;
}
