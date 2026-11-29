import { CalendarDays, ExternalLink, Link2, Pencil, Users } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import EventSchedule from './EventSchedule';
import { prepareEventCover } from './event-cover';
import { ErrorNotice, Modal, Success } from './Interface';
import { publicEventPath, type PublicEvent } from './public-event-types';
import { EventPresentation } from '../pages/PublicEvent';

type PageSettings = Pick<
  PublicEvent,
  'description' | 'location' | 'organizer' | 'contact' | 'accent' | 'coverImage' | 'logoImage'
> & {
  useCardCover: boolean;
  visible: boolean;
  revision: number;
};
type Overview = {
  event: Pick<PublicEvent, 'id' | 'title' | 'starts_at' | 'additional_days' | 'day_schedule'> & {
    eligible: boolean;
    audience: string;
    status: string;
    confirmed: number;
    capacity: number | null;
    registration_state: PublicEvent['registrationState'];
    cover_image: string | null;
    description: string;
    location: string;
    venue_address: string | null;
  };
  page: (PageSettings & { slug: string }) | null;
};

export default function EventPageManager({
  eventId,
  close,
  edit,
}: {
  eventId: string;
  close: () => void;
  edit: () => void;
}) {
  const [overview, setOverview] = useState<Overview>();
  const [settings, setSettings] = useState<PageSettings>();
  const [slug, setSlug] = useState('');
  const [published, setPublished] = useState(false);
  const [tab, setTab] = useState<'overview' | 'page' | 'preview'>('overview');
  const [mobilePreview, setMobilePreview] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const path = '/api/eventos/' + eventId + '/pagina';
  useEffect(() => {
    let active = true;
    api<Overview>(path)
      .then((data) => {
        if (!active) return;
        setOverview(data);
        setSlug(data.page?.slug ?? '');
        setPublished(data.event.eligible && data.page?.visible === true);
        if (data.page) {
          const { slug: _slug, ...fields } = data.page;
          setSettings(fields);
        } else {
          setSettings({
            description: '',
            location: '',
            organizer: 'GRGD · ATI/PE',
            contact: null,
            accent: '#157a9b',
            coverImage: null,
            logoImage: null,
            useCardCover: false,
            visible: false,
            revision: 0,
          });
        }
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [path]);

  const event = overview?.event;
  function patch(fields: Partial<PageSettings>) {
    setSettings((current) => current && { ...current, ...fields });
    setStatus('');
    setDirty(true);
  }
  async function image(key: 'coverImage' | 'logoImage', file: File) {
    setBusy(true);
    setError('');
    try {
      patch({ [key]: await prepareEventCover(file) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!settings || busy) return;
    setError('');
    setStatus('');
    setBusy(true);
    try {
      const body = event?.eligible ? settings : { ...settings, visible: false };
      const result = await api<{ slug: string; revision: number }>(path, body);
      setSettings({ ...body, revision: result.revision });
      setSlug(result.slug);
      setPublished(body.visible);
      setDirty(false);
      setStatus(body.visible ? 'Página publicada.' : 'Configuração salva.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const url = slug && publicEventPath(slug);
  async function copy() {
    try {
      await navigator.clipboard.writeText(new URL(url, location.origin).href);
      setStatus('Link copiado.');
    } catch {
      setError('Abra a página e copie o endereço na barra do navegador.');
    }
  }
  return (
    <Modal
      title="Gerenciar evento"
      className="event-manager-modal"
      confirmOnDirty={dirty}
      dismissOnEscape
      onClose={() => {
        if (!busy) close();
      }}
    >
      <ErrorNotice message={error} />
      <Success message={status} />
      {!event || !settings ? (
        !error && <p role="status">Carregando evento…</p>
      ) : (
        <>
          <nav className="event-manager-tabs" aria-label="Gerenciamento do evento">
            <button
              type="button"
              className="secondary"
              aria-pressed={tab === 'overview'}
              onClick={() => setTab('overview')}
            >
              Visão geral
            </button>
            <button
              type="button"
              className="secondary"
              aria-pressed={tab === 'page'}
              onClick={() => setTab('page')}
            >
              Página do evento
            </button>
            <button
              type="button"
              className="secondary"
              aria-pressed={tab === 'preview'}
              onClick={() => setTab('preview')}
            >
              Prévia
            </button>
          </nav>
          {tab === 'overview' && (
            <section className="event-manager-overview">
              <h3>{event.title}</h3>
              <p>
                {event.status === 'draft'
                  ? 'Evento salvo sem publicar'
                  : event.audience === 'restricted'
                    ? 'Evento restrito'
                    : 'Evento público'}{' '}
                · {published ? 'Página publicada' : 'Página indisponível ao público'}
              </p>
              <div>
                <CalendarDays size={18} aria-hidden="true" />
                <EventSchedule event={event} />
              </div>
              <div>
                <Users size={18} aria-hidden="true" />
                {event.confirmed}{' '}
                {event.confirmed === 1 ? 'inscrição confirmada' : 'inscrições confirmadas'}
                {event.capacity == null
                  ? ' · Sem limite de vagas'
                  : ' · ' + event.capacity + ' vagas'}
              </div>
              <button className="secondary" onClick={edit} disabled={dirty}>
                <Pencil size={16} aria-hidden="true" /> Editar dados do evento
              </button>
            </section>
          )}
          {tab === 'page' && (
            <form className="event-page-form" onSubmit={save}>
              {!event.eligible && (
                <p className="notice">
                  A página só pode ficar visível enquanto o evento público estiver publicado e
                  vigente.
                </p>
              )}
              <label>
                Descrição para divulgação
                <textarea
                  rows={3}
                  maxLength={3000}
                  value={settings.description}
                  onChange={(e) => patch({ description: e.target.value })}
                />
              </label>
              <label>
                Local e endereço para divulgação
                <textarea
                  rows={2}
                  maxLength={600}
                  value={settings.location}
                  onChange={(e) => patch({ location: e.target.value })}
                />
              </label>
              <button
                className="text-button"
                type="button"
                onClick={() =>
                  patch({
                    description: event.description,
                    location: [event.location, event.venue_address]
                      .filter(Boolean)
                      .join(' · ')
                      .slice(0, 600),
                  })
                }
              >
                Preencher descrição e local com os dados do evento
              </button>
              <div className="event-page-fields">
                <label>
                  Organização
                  <input
                    maxLength={180}
                    value={settings.organizer}
                    onChange={(e) => patch({ organizer: e.target.value })}
                  />
                </label>
                <label>
                  E-mail institucional público
                  <input
                    type="email"
                    maxLength={254}
                    value={settings.contact ?? ''}
                    onChange={(e) => patch({ contact: e.target.value || null })}
                  />
                </label>
              </div>
              <fieldset className="event-page-identity">
                <legend>Identidade visual</legend>
                <label className="event-color">
                  Cor de destaque
                  <input
                    type="color"
                    value={settings.accent}
                    onChange={(e) => patch({ accent: e.target.value })}
                  />
                </label>
                <div className="event-page-fields">
                  {(['coverImage', 'logoImage'] as const).map((key) => (
                    <div key={key}>
                      <label>
                        {key === 'coverImage' ? 'Capa da página' : 'Logomarca do evento'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          disabled={busy}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file) void image(key, file);
                          }}
                        />
                      </label>
                      {settings[key] && (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => patch({ [key]: null })}
                        >
                          {key === 'coverImage' ? 'Remover capa' : 'Remover logomarca'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {event.cover_image && !settings.coverImage && (
                  <label className="event-page-check">
                    <input
                      type="checkbox"
                      checked={settings.useCardCover}
                      onChange={(e) => patch({ useCardCover: e.target.checked })}
                    />{' '}
                    Usar a imagem do cartão como capa
                  </label>
                )}
              </fieldset>
              <label className="event-page-check">
                <input
                  type="checkbox"
                  disabled={!event.eligible}
                  checked={event.eligible && settings.visible}
                  onChange={(e) => patch({ visible: e.target.checked })}
                />{' '}
                Disponibilizar pelo link público
              </label>
              <button className="primary" disabled={busy} type="submit">
                {busy ? 'Salvando…' : 'Salvar página'}
              </button>
            </form>
          )}
          {tab === 'preview' && (
            <section className="event-preview">
              <div className="event-manager-tabs" aria-label="Tamanho da prévia">
                <button
                  type="button"
                  className="secondary"
                  aria-pressed={!mobilePreview}
                  onClick={() => setMobilePreview(false)}
                >
                  Desktop
                </button>
                <button
                  type="button"
                  className="secondary"
                  aria-pressed={mobilePreview}
                  onClick={() => setMobilePreview(true)}
                >
                  Celular
                </button>
              </div>
              <div className={mobilePreview ? 'event-preview-mobile' : undefined}>
                <EventPresentation
                  event={{
                    ...event,
                    ...settings,
                    coverImage:
                      settings.coverImage ?? (settings.useCardCover ? event.cover_image : null),
                    registrationState: event.registration_state,
                  }}
                />
              </div>
            </section>
          )}
          {published && url && (
            <div className="event-manager-links">
              <a href={url} target="_blank" rel="noopener noreferrer" className="secondary">
                <ExternalLink size={16} aria-hidden="true" /> Abrir página pública
              </a>
              <button className="secondary" type="button" onClick={() => void copy()}>
                <Link2 size={16} aria-hidden="true" /> Copiar link
              </button>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
