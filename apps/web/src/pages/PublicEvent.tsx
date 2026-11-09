import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import type { Session } from '../types';
import { ErrorNotice, Success } from '../components/Interface';
import Access from './Access';
import MyRegistration from './MyRegistration';

type PublicData = {
  id: string;
  title: string;
  description: string;
  location: string;
  starts_at: string;
  ends_at: string | null;
  registration_opens_at: string;
  registration_closes_at: string;
  registration_state: 'open' | 'upcoming' | 'closed';
};
const key = 'prgd-public-event-login';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function publicEventDestination() {
  if (location.pathname.startsWith('/eventos/')) return location.pathname.slice('/eventos/'.length);
  if (location.pathname !== '/') return null;
  try {
    const id = sessionStorage.getItem(key);
    if (id && uuid.test(id)) {
      sessionStorage.removeItem(key);
      history.replaceState(null, '', '/eventos/' + id + location.search);
      return id;
    }
  } catch {}
  return null;
}
const date = (value: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Recife',
  }).format(new Date(value));

export default function PublicEvent({
  id,
  session,
  reload,
}: {
  id: string;
  session: Session | null;
  reload: () => Promise<void>;
}) {
  const [event, setEvent] = useState<PublicData | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [login, setLogin] = useState(false);
  const [profile, setProfile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [registered, setRegistered] = useState(false);
  const requestKey = useRef(crypto.randomUUID());
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const data = await api<{ event: PublicData }>(
          '/api/public/eventos/' + encodeURIComponent(id),
        );
        if (active) {
          setEvent(data.event);
          setError('');
        }
      } catch (e) {
        if (active) {
          setEvent(null);
          setError((e as Error).message);
        }
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [id]);
  useEffect(() => {
    if (session?.authenticated) {
      setLogin(false);
      try {
        sessionStorage.removeItem(key);
      } catch {}
    }
  }, [session?.authenticated]);
  async function register() {
    if (!session?.authenticated) {
      try {
        sessionStorage.setItem(key, id);
      } catch {}
      setLogin(true);
      return;
    }
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await api('/api/area-eventos/' + id + '/inscricao', { requestKey: requestKey.current });
      setSuccess('Sua inscrição foi confirmada.');
      setRegistered(true);
      setProfile(false);
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ApiError && e.code === 'PROFILE_REQUIRED') setProfile(true);
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.origin + '/eventos/' + id);
      setSuccess('Link copiado.');
    } catch {
      setError('Não foi possível copiar. Copie o endereço na barra do navegador.');
    }
  }
  return (
    <main className="public-event-page">
      <a
        href="/"
        onClick={() => {
          try {
            sessionStorage.removeItem(key);
          } catch {}
        }}
      >
        PRGD · Ir para o sistema
      </a>
      <ErrorNotice message={error} />
      <Success message={success} />
      {!event ? (
        !error && <p role="status">Carregando evento…</p>
      ) : (
        <article className="panel registration-panel">
          <span className="eyebrow">EVENTO PÚBLICO</span>
          <h1>{event.title}</h1>
          <p className="public-event-description">{event.description}</p>
          <dl>
            <dt>Início</dt>
            <dd>{date(event.starts_at)}</dd>
            {event.ends_at && (
              <>
                <dt>Término</dt>
                <dd>{date(event.ends_at)}</dd>
              </>
            )}
            <dt>Local</dt>
            <dd>{event.location}</dd>
            <dt>Período de inscrição</dt>
            <dd>
              {date(event.registration_opens_at)} a {date(event.registration_closes_at)}
            </dd>
          </dl>
          <p>Horários de Pernambuco (America/Recife).</p>
          <p>
            {event.registration_state === 'open'
              ? 'Inscrições abertas'
              : event.registration_state === 'upcoming'
                ? 'Inscrições em breve'
                : 'Inscrições encerradas'}
          </p>
          <div className="public-event-actions">
            <button className="secondary" onClick={copy}>
              Copiar link
            </button>
            {event.registration_state === 'open' && (
              <button
                className="primary"
                disabled={busy || !session || registered}
                onClick={register}
              >
                Inscrever-se
              </button>
            )}
          </div>
          {!session?.authenticated && (
            <p>A inscrição exige login e está sujeita às regras e vagas do evento.</p>
          )}
          {profile && session?.authenticated && (
            <>
              <MyRegistration onRefreshAccess={reload} />
              <button className="primary" disabled={busy} onClick={register}>
                Tentar inscrição após salvar cadastro
              </button>
            </>
          )}
        </article>
      )}
      {event && login && session && !session.authenticated && (
        <section aria-label="Login para inscrição">
          <p>Entre para voltar a este evento. Após o login, confirme sua inscrição.</p>
          <Access session={session} reload={reload} />
        </section>
      )}
    </main>
  );
}
