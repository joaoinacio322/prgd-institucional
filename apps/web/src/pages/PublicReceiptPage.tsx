import { useEffect, useRef, useState } from 'react';
import { api, setCsrf } from '../api';
import grgdLogo from '../assets/grgd-logo.png';
import { ErrorNotice } from '../components/Interface';
import { formatPhone } from '../components/LocalizedInputs';
import type { Session } from '../types';
import './public-receipt.css';

type ReceiptData = {
  id: string;
  eventId?: string;
  eventSlug?: string | null;
  protocol?: string;
  title: string;
  name: string;
  createdAt?: string;
  attendedAt?: string | null;
  attendanceClosed?: boolean;
  identityMethod?: 'ldap' | 'password' | 'development';
  participant?: {
    email: string;
    phone: string;
    organizationName: string;
    organizationCode: string;
    sectorName: string;
    jobTitle: string;
  };
  location: string;
  address: string | null;
  cover: string | null;
  days: { startsAt: string; endsAt: string | null }[];
  credential: { code: string; qr: string };
};

const shortDay = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  day: '2-digit',
});

const shortDayMonth = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  day: '2-digit',
  month: 'short',
});

const shortDayMonthYear = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const numericDate = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const timeFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  hour: '2-digit',
  minute: '2-digit',
});

function formatDaysLine(days: { startsAt: string; endsAt: string | null }[]): string {
  if (!days.length) return '';
  const first = new Date(days[0].startsAt);
  const last = new Date(days[days.length - 1].startsAt);
  let datePart = shortDayMonthYear.format(first);
  if (days.length > 1) {
    if (first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear()) {
      datePart = `${shortDay.format(first)} a ${shortDayMonthYear.format(last)}`;
    } else {
      datePart = `${shortDayMonthYear.format(first)} a ${shortDayMonthYear.format(last)}`;
    }
  }
  const startTime = timeFmt.format(first);
  const endTime = days[0].endsAt ? ` às ${timeFmt.format(new Date(days[0].endsAt))}` : '';
  return `${datePart} · ${startTime}${endTime}`;
}

function icsTimestamp(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcs(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function downloadEventIcs(ticket: ReceiptData) {
  const first = ticket.days[0];
  if (!first) return;
  const startIso = first.startsAt;
  const endIso =
    first.endsAt ?? new Date(Date.parse(first.startsAt) + 2 * 60 * 60 * 1000).toISOString();
  const fullLocation = [ticket.location, ticket.address].filter(Boolean).join(' — ');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PRGD ATI-PE//Comprovante de Inscricao//PT-BR',
    'BEGIN:VEVENT',
    `UID:${ticket.id}@prgd.pe.gov.br`,
    `DTSTAMP:${icsTimestamp(new Date().toISOString())}`,
    `DTSTART:${icsTimestamp(startIso)}`,
    `DTEND:${icsTimestamp(endIso)}`,
    `SUMMARY:${escapeIcs(ticket.title)}`,
    `LOCATION:${escapeIcs(fullLocation)}`,
    `DESCRIPTION:${escapeIcs(`Credencial PRGD: ${ticket.credential.code}`)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `evento-prgd-${ticket.id.slice(0, 8)}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function PublicReceiptPage({ id }: { id: string }) {
  const [dark, setDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark',
  );
  const [loading, setLoading] = useState(true);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [ticket, setTicket] = useState<ReceiptData | null>(null);
  const [error, setError] = useState('');
  const [cancelled, setCancelled] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3200);
  }

  useEffect(() => {
    const saved = localStorage.getItem('prgd-theme');
    if (saved) {
      document.documentElement.dataset.theme = saved;
      setDark(saved === 'dark');
    }
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    const value = next ? 'dark' : 'light';
    document.documentElement.dataset.theme = value;
    localStorage.setItem('prgd-theme', value);
  }

  useEffect(() => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      setError('Comprovante não encontrado.');
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    setUnauthenticated(false);
    api<Session>('/api/session')
      .then(async (session) => {
        if (!active) return;
        setCsrf(session.csrfToken);
        if (!session.authenticated) {
          setUnauthenticated(true);
          return;
        }
        const data = await api<ReceiptData>(`/api/minhas-inscricoes/${id}/comprovante/dados`);
        if (!active) return;
        setTicket(data);
        document.title = `Comprovante · ${data.title} · PRGD`;
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  async function confirmCancel() {
    if (!ticket || cancelBusy) return;
    setCancelBusy(true);
    setActionError('');
    try {
      await api(`/api/minhas-inscricoes/${ticket.id}/cancelar`, {});
      setCancelOpen(false);
      setCancelled(true);
      showToast('Inscrição cancelada');
    } catch (err) {
      setCancelOpen(false);
      setActionError((err as Error).message);
    } finally {
      setCancelBusy(false);
    }
  }

  function handleCopyCode() {
    if (!ticket) return;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(ticket.credential.code).catch(() => {});
    }
    showToast('Código da credencial copiado!');
  }

  function handleDownloadPdf() {
    if (!ticket) return;
    const link = document.createElement('a');
    link.href = `/api/minhas-inscricoes/${ticket.id}/comprovante`;
    link.download = `comprovante-inscricao-${ticket.id}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('Comprovante salvo em PDF');
  }

  if (loading) {
    return (
      <main className="v4-rcp-fallback-page">
        <p className="v4-rcp-loading" role="status">
          Carregando comprovante de inscrição…
        </p>
      </main>
    );
  }

  if (unauthenticated) {
    return (
      <main className="v4-rcp-fallback-page">
        <div className="v4-rcp-fallback-card">
          <span className="material-symbols-outlined v4-rcp-fallback-icon" aria-hidden="true">
            lock
          </span>
          <h1>Autenticação necessária</h1>
          <p>
            Faça login no PRGD com a mesma conta utilizada na inscrição para visualizar e baixar seu
            comprovante com QR Code.
          </p>
          <a href="/" className="v4-rcp-btn-primary is-full">
            <span>Entrar no PRGD</span>
            <span className="material-symbols-outlined" aria-hidden="true">
              arrow_forward
            </span>
          </a>
        </div>
      </main>
    );
  }

  if (!ticket || error) {
    return (
      <main className="v4-rcp-fallback-page">
        <div className="v4-rcp-fallback-card">
          <span className="material-symbols-outlined v4-rcp-fallback-icon" aria-hidden="true">
            confirmation_number
          </span>
          <h1>{error || 'Comprovante não encontrado.'}</h1>
          <p>
            Verifique se esta inscrição está confirmada e vinculada à sua conta atual no PRGD.
          </p>
          <a href="/" className="v4-rcp-btn-primary is-full">
            <span>Ir para o PRGD</span>
            <span className="material-symbols-outlined" aria-hidden="true">
              arrow_forward
            </span>
          </a>
        </div>
      </main>
    );
  }

  const backEventHref = ticket.eventSlug ? `/eventos/${ticket.eventSlug}` : '/';
  const updateProfileHref = ticket.eventSlug
    ? `/eventos/${ticket.eventSlug}/inscricao`
    : ticket.eventId
      ? `/?evento=${ticket.eventId}`
      : '/';
  const checkedIn = Boolean(ticket.attendedAt);
  const checkinDateObj = ticket.attendedAt ? new Date(ticket.attendedAt) : null;
  const checkinTimeLabel = checkinDateObj ? timeFmt.format(checkinDateObj) : '';
  const checkinDateLabel = checkinDateObj ? numericDate.format(checkinDateObj) : '';
  const firstDay = ticket.days[0] ? new Date(ticket.days[0].startsAt) : null;
  const openingLabel = firstDay
    ? `${shortDayMonth.format(firstDay)} · ${timeFmt.format(firstDay)}`
    : 'A confirmar';
  const mapsQuery = [ticket.location, ticket.address].filter(Boolean).join(', ');
  const mapsUrl = mapsQuery
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`
    : null;
  const orgDisplay = ticket.participant?.organizationName
    ? [
        ticket.participant.organizationName,
        ticket.participant.organizationCode ? `(${ticket.participant.organizationCode})` : '',
      ]
        .filter(Boolean)
        .join(' ')
    : 'Não informado';
  const sectorSuffix = ticket.participant?.sectorName ? ` · ${ticket.participant.sectorName}` : '';

  return (
    <div className="v4-rcp-shell">
      {/* Institutional Public Top Bar */}
      <header className="v4-rcp-topbar">
        <div className="v4-rcp-topbar-inner">
          <div className="v4-rcp-brand-row">
            <div className="v4-rcp-gov-chip">
              <span className="v4-rcp-gov-dot" aria-hidden="true" />
              <span>Governo de Pernambuco</span>
            </div>
            <span className="v4-rcp-vsep" aria-hidden="true" />
            <a href="/" className="v4-rcp-prgd-link">
              <span className="v4-rcp-grgd-mini">
                <img src={grgdLogo} alt="" aria-hidden="true" />
              </span>
              <strong className="v4-rcp-prgd-code">PRGD</strong>
            </a>
          </div>

          <div className="v4-rcp-top-right">
            <button
              type="button"
              className="v4-rcp-theme-btn"
              onClick={toggleTheme}
              aria-label="Alternar tema claro e escuro"
              title="Alternar tema"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                {dark ? 'light_mode' : 'dark_mode'}
              </span>
            </button>
            <a href={backEventHref} className="v4-rcp-back-link">
              <span className="material-symbols-outlined" aria-hidden="true">
                arrow_back
              </span>
              <span>Voltar para página do evento</span>
            </a>
          </div>
        </div>
      </header>

      <main className="v4-rcp-main">
        {cancelled ? (
          <section className="v4-rcp-cancelled-card">
            <span className="material-symbols-outlined v4-rcp-cancelled-icon" aria-hidden="true">
              event_busy
            </span>
            <h1>Inscrição cancelada</h1>
            <p>
              Sua inscrição em <strong>{ticket.title}</strong> foi cancelada. Sua vaga foi liberada
              e o QR Code anterior foi invalidado.
            </p>
            <div className="v4-rcp-cancelled-actions">
              <a href={backEventHref} className="v4-rcp-btn-primary">
                <span>Voltar para página do evento</span>
              </a>
              <a href="/" className="v4-rcp-btn-outline">
                <span>Ir para o PRGD</span>
              </a>
            </div>
          </section>
        ) : (
          <>
            {/* Confirmation Status Banner (#071A3F) */}
            <section className="v4-rcp-banner">
              <div className="v4-rcp-banner-left">
                <div className="v4-rcp-verified-box" aria-hidden="true">
                  <span className="material-symbols-outlined">verified</span>
                </div>
                <div className="v4-rcp-banner-copy">
                  <div className="v4-rcp-banner-pills">
                    <span className="v4-rcp-banner-pill">Inscrição confirmada</span>
                    <span className="v4-rcp-protocol">
                      Protocolo #{ticket.protocol || ticket.id.slice(0, 8).toUpperCase()}
                    </span>
                  </div>
                  <h1 className="v4-rcp-banner-title">{ticket.title}</h1>
                  <p className="v4-rcp-banner-sub">
                    {formatDaysLine(ticket.days)}
                    {ticket.location ? ` · ${ticket.location}` : ''}
                  </p>
                </div>
              </div>

              <div className="v4-rcp-banner-state">
                <span className="v4-rcp-banner-state-label">Estado da credencial</span>
                <div className={`v4-rcp-state-pill${checkedIn ? ' is-checked' : ''}`}>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {checkedIn ? 'check_circle' : 'schedule'}
                  </span>
                  <span>
                    {checkedIn ? `Presença confirmada · ${checkinTimeLabel}` : 'Aguardando check-in'}
                  </span>
                </div>
              </div>
            </section>

            <ErrorNotice message={actionError} />

            {/* Main Credential Grid (7 cols + 5 cols) */}
            <section className="v4-rcp-grid">
              {/* Left Column (7 cols): Participant & Event Details */}
              <div className="v4-rcp-col-left">
                {/* Card 1: Dados do participante */}
                <article className="v4-rcp-card">
                  <div className="v4-rcp-card-head is-between">
                    <div className="v4-rcp-card-title">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        badge
                      </span>
                      <h2>Dados do participante</h2>
                    </div>
                    <span className="v4-rcp-pill is-tonal">
                      {ticket.identityMethod === 'ldap' ? 'Validado via LDAP' : 'Conta PRGD'}
                    </span>
                  </div>

                  <div className="v4-rcp-kv-grid">
                    <div className="v4-rcp-kv-item is-span2">
                      <span className="v4-rcp-kv-label">Nome completo</span>
                      <strong className="v4-rcp-kv-title">{ticket.name}</strong>
                    </div>

                    <div className="v4-rcp-kv-item">
                      <span className="v4-rcp-kv-label">E-mail institucional</span>
                      <span className="v4-rcp-kv-val">
                        {ticket.participant?.email || 'Não informado'}
                      </span>
                    </div>

                    <div className="v4-rcp-kv-item">
                      <span className="v4-rcp-kv-label">Telefone / WhatsApp</span>
                      <span className="v4-rcp-kv-val is-mono">
                        {ticket.participant?.phone
                          ? formatPhone(ticket.participant.phone)
                          : 'Não informado'}
                      </span>
                    </div>

                    <div className="v4-rcp-kv-item">
                      <span className="v4-rcp-kv-label">Órgão / Secretaria</span>
                      <span className="v4-rcp-kv-val">
                        {orgDisplay}
                        {sectorSuffix}
                      </span>
                    </div>

                    <div className="v4-rcp-kv-item">
                      <span className="v4-rcp-kv-label">Cargo / Função</span>
                      <span className="v4-rcp-kv-val">
                        {ticket.participant?.jobTitle || 'Não informado'}
                      </span>
                    </div>
                  </div>

                  <div className="v4-rcp-card-foot is-between">
                    <a href={updateProfileHref} className="v4-rcp-link-primary">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        edit
                      </span>
                      <span>Atualizar dados cadastrais</span>
                    </a>

                    {!checkedIn && (
                      <button
                        type="button"
                        className="v4-rcp-link-danger"
                        onClick={() => setCancelOpen(true)}
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">
                          cancel
                        </span>
                        <span>Cancelar inscrição</span>
                      </button>
                    )}
                  </div>
                </article>

                {/* Card 2: Local e orientações de acesso */}
                <article className="v4-rcp-card">
                  <div className="v4-rcp-card-head">
                    <div className="v4-rcp-card-title">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        location_on
                      </span>
                      <h2>Local e orientações de acesso</h2>
                    </div>
                  </div>

                  <div className="v4-rcp-kv-grid">
                    <div className="v4-rcp-kv-item">
                      <span className="v4-rcp-kv-label">Local do evento</span>
                      <strong className="v4-rcp-kv-title">{ticket.location || 'A definir'}</strong>
                      {ticket.address && <span className="v4-rcp-kv-sub">{ticket.address}</span>}
                    </div>

                    <div className="v4-rcp-kv-item">
                      <span className="v4-rcp-kv-label">Abertura do credenciamento</span>
                      <strong className="v4-rcp-kv-title is-tabular">{openingLabel}</strong>
                      <span className="v4-rcp-kv-sub">
                        Horário de Recife · Apresente documento oficial com foto
                      </span>
                    </div>
                  </div>

                  <div className="v4-rcp-card-foot">
                    <button
                      type="button"
                      className="v4-rcp-btn-outline"
                      onClick={() => {
                        downloadEventIcs(ticket);
                        showToast('Evento adicionado ao seu calendário (.ics)');
                      }}
                    >
                      <span className="material-symbols-outlined is-primary" aria-hidden="true">
                        calendar_add_on
                      </span>
                      <span>Adicionar à agenda</span>
                    </button>

                    {mapsUrl && (
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="v4-rcp-btn-outline"
                      >
                        <span className="material-symbols-outlined is-primary" aria-hidden="true">
                          map
                        </span>
                        <span>Como chegar</span>
                      </a>
                    )}
                  </div>
                </article>
              </div>

              {/* Right Column (5 cols): QR Code Pass & Participation Status */}
              <div className="v4-rcp-col-right">
                {/* Card 3: QR Code de acesso */}
                <article className="v4-rcp-card v4-rcp-qr-card">
                  <div className="v4-rcp-card-head is-between">
                    <h2 className="v4-rcp-qr-title">QR Code de acesso</h2>
                    <span className={`v4-rcp-pill ${checkedIn ? 'is-solid' : 'is-tonal'}`}>
                      {checkedIn ? `Check-in às ${checkinTimeLabel}` : 'Aguardando check-in'}
                    </span>
                  </div>

                  <div className="v4-rcp-qr-frame">
                    <div className="v4-rcp-qr-canvas">
                      <img
                        src={ticket.credential.qr}
                        alt={`QR Code do ingresso ${ticket.credential.code}`}
                        width={196}
                        height={196}
                      />
                    </div>
                  </div>

                  <div className="v4-rcp-code-block">
                    <span className="v4-rcp-kv-label">Código da credencial</span>
                    <button
                      type="button"
                      className="v4-rcp-code-btn"
                      onClick={handleCopyCode}
                      title="Clique para copiar o código da credencial"
                    >
                      <span>{ticket.credential.code}</span>
                      <span className="material-symbols-outlined" aria-hidden="true">
                        content_copy
                      </span>
                    </button>
                  </div>

                  <p className="v4-rcp-qr-instr">
                    {checkedIn
                      ? `Presença registrada na recepção em ${checkinDateLabel} às ${checkinTimeLabel}. Bom evento!`
                      : 'Apresente este QR Code na recepção do evento para realizar seu check-in instantâneo.'}
                  </p>

                  <div className="v4-rcp-qr-actions">
                    <button
                      type="button"
                      className="v4-rcp-btn-primary is-full"
                      onClick={handleDownloadPdf}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        download
                      </span>
                      <span>Baixar comprovante</span>
                    </button>
                  </div>
                </article>

                {/* Card 4: Certificado de participação */}
                <article className="v4-rcp-card">
                  <div className="v4-rcp-cert-head">
                    <div className="v4-rcp-card-title">
                      <span
                        className={`material-symbols-outlined${checkedIn ? '' : ' is-muted'}`}
                        aria-hidden="true"
                      >
                        workspace_premium
                      </span>
                      <h3>Certificado de participação</h3>
                    </div>
                    <span className={`v4-rcp-pill ${checkedIn ? 'is-tonal' : 'is-muted'}`}>
                      {checkedIn ? 'Presença validada' : 'Bloqueado'}
                    </span>
                  </div>

                  <p className="v4-rcp-cert-desc">
                    {checkedIn
                      ? `Sua presença foi confirmada em ${checkinDateLabel} às ${checkinTimeLabel}. Você já pode baixar seu comprovante oficial em PDF.`
                      : 'Seu comprovante de participação será liberado automaticamente assim que o check-in for registrado pela equipe do evento.'}
                  </p>

                  {checkedIn && (
                    <button
                      type="button"
                      className="v4-rcp-btn-tonal is-full"
                      onClick={handleDownloadPdf}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        workspace_premium
                      </span>
                      <span>Baixar comprovante oficial (PDF)</span>
                    </button>
                  )}
                </article>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Cancel Confirmation Modal */}
      {cancelOpen && (
        <div
          className="v4-rcp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !cancelBusy) setCancelOpen(false);
          }}
        >
          <div className="v4-rcp-modal-box">
            <div className="v4-rcp-modal-head">
              <span className="material-symbols-outlined v4-rcp-modal-warn" aria-hidden="true">
                warning
              </span>
              <div>
                <h3 id="cancel-title">Cancelar inscrição?</h3>
                <p>
                  Sua vaga será liberada para outros servidores e o QR Code atual será invalidado.
                </p>
              </div>
            </div>
            <div className="v4-rcp-modal-actions">
              <button
                type="button"
                className="v4-rcp-btn-outline"
                disabled={cancelBusy}
                onClick={() => setCancelOpen(false)}
              >
                Manter inscrição
              </button>
              <button
                type="button"
                className="v4-rcp-btn-danger"
                disabled={cancelBusy}
                onClick={() => void confirmCancel()}
              >
                {cancelBusy ? 'Cancelando…' : 'Confirmar cancelamento'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="v4-rcp-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
