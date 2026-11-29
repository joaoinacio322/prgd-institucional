import type { Event } from '../types';

export type RegistrationState = 'open' | 'upcoming' | 'full' | 'closed';

export type PublicEvent = Pick<
  Event,
  'id' | 'title' | 'starts_at' | 'additional_days' | 'day_schedule'
> & {
  description: string;
  location: string;
  organizer: string;
  contact: string | null;
  accent: string;
  coverImage: string | null;
  logoImage: string | null;
  registrationState: RegistrationState;
};

export const publicEventPath = (slug: string) => '/eventos/' + encodeURIComponent(slug);

const destinationKey = 'prgd:public-event-destination';
export function publicRegistrationDestination() {
  const id = new URLSearchParams(window.location.search).get('evento');
  const valid = (value: string | null): value is string =>
    !!value && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
  if (valid(id)) return id;
  const stored = sessionStorage.getItem(destinationKey);
  return valid(stored) ? stored : null;
}
export function rememberPublicRegistration(id: string) {
  sessionStorage.setItem(destinationKey, id);
}
export function clearPublicRegistration() {
  sessionStorage.removeItem(destinationKey);
  const url = new URL(window.location.href);
  if (url.searchParams.has('evento')) {
    url.searchParams.delete('evento');
    window.history.replaceState(null, '', url);
  }
}
