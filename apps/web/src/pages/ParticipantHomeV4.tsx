import { useEffect, useState } from 'react';
import { api } from '../api';
import { Empty, ErrorNotice } from '../components/Interface';
import './portal-views-v4.css';

type ParticipantPortalData = {
  events: {
    id: string;
    title: string;
    starts_at: string;
    ends_at: string | null;
    location: string | null;
    event_format: string | null;
    public_slug: string | null;
    summary: string | null;
  }[];
  registrations: {
    id: string;
    event_id: string;
    event_title: string;
    starts_at: string;
    event_format?: string | null;
    public_slug: string | null;
    status: string;
    receipt_token: string | null;
  }[];
};

function fmtShortDayMonth(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

function fmtLongDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatLabel(fmt?: string | null) {
  if (fmt === 'online') return 'Online';
  if (fmt === 'hibrido') return 'Híbrido';
  return 'Presencial';
}

export default function ParticipantHomeV4() {
  const [data, setData] = useState<ParticipantPortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api<ParticipantPortalData>('/api/portal/participante')
      .then((res) => active && setData(res))
      .catch((e) => active && setError((e as Error).message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <p className="v4-pv-sub">Carregando eventos públicos e inscrições…</p>;
  if (error || !data) return <ErrorNotice message={error || 'Não foi possível carregar o portal.'} />;

  return (
    <div className="v4-pv-page">
      <header className="v4-pv-head">
        <div className="v4-pv-head-copy">
          <div className="v4-pv-eyebrow">
            <span className="v4-pv-pill">Eventos · PRGD</span>
          </div>
          <h1 className="v4-pv-title">Eventos públicos e inscrições</h1>
          <p className="v4-pv-sub">
            Consulte os eventos abertos ao público, realize sua inscrição e acesse seus comprovantes
            com QR Code.
          </p>
        </div>
      </header>

      <div className="v4-pv-grid-8-4">
        <section className="v4-pv-col" aria-label="Eventos públicos">
          {!data.events.length ? (
            <Empty>Nenhum evento público aberto no momento.</Empty>
          ) : (
            data.events.map((ev, idx) => (
              <article key={ev.id} className="v4-pv-card">
                <div className="v4-pv-card-top">
                  <span className="v4-pv-pill">
                    Evento Público · {formatLabel(ev.event_format)}
                  </span>
                  <span className="v4-pv-date">{fmtLongDate(ev.starts_at)}</span>
                </div>
                <h2 className="v4-pv-card-title">{ev.title}</h2>
                <p className="v4-pv-card-meta">
                  {ev.location || 'Local informado na programação'} ·{' '}
                  {ev.summary || 'Aberto a servidores e público interessado.'}
                </p>
                <div className="v4-pv-card-actions">
                  {ev.public_slug ? (
                    <a
                      className={idx === 0 ? 'v4-pv-btn-primary' : 'v4-pv-btn-outline'}
                      href={`/eventos/${ev.public_slug}`}
                    >
                      {idx === 0 ? 'Fazer inscrição' : 'Ver programação'}
                    </a>
                  ) : (
                    <span className="v4-pv-strip-note">Divulgação pública em preparação</span>
                  )}
                </div>
              </article>
            ))
          )}
        </section>

        <aside className="v4-pv-panel" aria-label="Minhas inscrições">
          <div className="v4-pv-panel-head">
            <span>Minhas inscrições</span>
            <span className="v4-pv-panel-badge">
              {data.registrations.length}{' '}
              {data.registrations.length === 1 ? 'ativa' : 'ativas'}
            </span>
          </div>
          <div className="v4-pv-panel-body">
            {!data.registrations.length ? (
              <Empty>Você ainda não possui inscrições confirmadas.</Empty>
            ) : (
              data.registrations.map((r, idx) => {
                const proto = r.receipt_token
                  ? `#${r.receipt_token.slice(0, 12).toUpperCase()}`
                  : `#${r.id.slice(0, 8).toUpperCase()}`;
                const featured = idx === 0;
                return (
                  <div
                    key={r.id}
                    className={'v4-pv-reg-card' + (featured ? ' is-featured' : '')}
                  >
                    <div className="v4-pv-reg-meta-row">
                      <span>
                        {fmtShortDayMonth(r.starts_at)} · {formatLabel(r.event_format)}
                      </span>
                      <span className="v4-pv-reg-proto">{proto}</span>
                    </div>
                    <strong className="v4-pv-reg-title">{r.event_title}</strong>
                    {r.id && (
                      <a
                        className={featured ? 'v4-pv-btn-primary' : 'v4-pv-btn-outline'}
                        style={{ width: '100%' }}
                        href={`/inscricoes/${r.id}/comprovante`}
                      >
                        <span
                          className="material-symbols-outlined"
                          aria-hidden="true"
                          style={!featured ? { color: 'var(--v4-primary, #0c2856)' } : undefined}
                        >
                          qr_code_2
                        </span>
                        <span>Abrir comprovante QR</span>
                      </a>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
