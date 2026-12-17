import { useEffect, useState, type FormEvent } from 'react';
import { api, setCsrf } from '../api';
import grgdLogo from '../assets/grgd-logo.png';
import './validator-access-login.css';

export type ValidatorEventInfo = {
  id: string;
  title: string;
  location: string;
  venueAddress: string | null;
  status: string;
  slug: string | null;
  days: Array<{ startsAt: string; endsAt: string }>;
};

const fullDateFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
});

function formatEventDate(days: ValidatorEventInfo['days']): string {
  if (!days || days.length === 0) return '';
  try {
    return fullDateFmt.format(new Date(days[0].startsAt));
  } catch {
    return '';
  }
}

export default function ValidatorAccessLogin({
  eventId,
  eventInfo,
  dark,
  onToggleDark,
  onAuthenticated,
}: {
  eventId: string;
  eventInfo: ValidatorEventInfo;
  dark: boolean;
  onToggleDark: () => void;
  onAuthenticated: (preferCamera?: boolean) => void;
}) {
  const [fontScale, setFontScale] = useState(0);
  const [email, setEmail] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preferCamera, setPreferCamera] = useState(false);

  useEffect(() => {
    document.documentElement.style.fontSize = `${16 + fontScale}px`;
    return () => {
      document.documentElement.style.fontSize = '';
    };
  }, [fontScale]);

  function adjustFont(delta: number) {
    setFontScale((cur) => (delta === 0 ? 0 : Math.max(-2, Math.min(2, cur + delta))));
  }

  async function handleSubmit(e: FormEvent, openCamera = preferCamera) {
    e.preventDefault();
    if (busy || !email.trim() || !accessCode.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await api<{
        authenticated: boolean;
        csrfToken: string;
        operator: { id: string; station: string; operatorName: string; email: string };
      }>(`/api/eventos/${eventId}/validador/entrar`, {
        email: email.trim(),
        accessCode: accessCode.trim(),
      });
      setCsrf(res.csrfToken);
      onAuthenticated(openCamera);
    } catch (err) {
      setError((err as Error).message || 'E-mail ou senha do evento inválidos.');
    } finally {
      setBusy(false);
    }
  }

  const eventDate = formatEventDate(eventInfo.days);
  const displayUrl = `${window.location.host}/validador/${eventInfo.slug || eventId.slice(0, 8)}`;

  return (
    <div className="v4-valauth-page">
      {/* Top Institutional Bar */}
      <div className="v4-valauth-topbar">
        <div className="v4-valauth-topbar-inner">
          <div className="v4-valauth-gov">
            <span className="material-symbols-outlined" aria-hidden="true">
              wb_sunny
            </span>
            <span>Governo de Pernambuco</span>
          </div>

          <div className="v4-valauth-a11y" role="group" aria-label="Controles de acessibilidade">
            <button
              type="button"
              className="v4-valauth-a11y-btn"
              onClick={() => adjustFont(-1)}
              aria-label="Diminuir fonte"
            >
              -A
            </button>
            <button
              type="button"
              className="v4-valauth-a11y-btn"
              onClick={() => adjustFont(0)}
              aria-label="Fonte padrão"
            >
              A
            </button>
            <button
              type="button"
              className="v4-valauth-a11y-btn"
              onClick={() => adjustFont(1)}
              aria-label="Aumentar fonte"
            >
              A+
            </button>
            <span className="v4-valauth-sep" aria-hidden="true" />
            <button
              type="button"
              className="v4-valauth-a11y-btn is-icon"
              onClick={onToggleDark}
              aria-label={dark ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                {dark ? 'light_mode' : 'dark_mode'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Centered Auth Workspace */}
      <main className="v4-valauth-main">
        {/* GRGD Brand Lockup */}
        <div className="v4-valauth-brand-pill">
          <div className="v4-valauth-brand-logo">
            <img src={grgdLogo} alt="GRGD" />
          </div>
          <div className="v4-valauth-brand-copy">
            <strong>PRGD · Credenciamento</strong>
            <span>Módulo exclusivo da equipe de recepção</span>
          </div>
        </div>

        {/* Auth Card */}
        <section className="v4-valauth-card" aria-label="Acesso ao validador de credenciamento">
          <div className="v4-valauth-card-head">
            <div className="v4-valauth-card-title">
              <span className="v4-valauth-bar" aria-hidden="true" />
              <h1>Entrar no validador</h1>
            </div>
            <span className="v4-valauth-pill">Acesso restrito</span>
          </div>

          {/* Event Context Banner */}
          <div className="v4-valauth-event-box">
            <span className="v4-valauth-event-eyebrow">Evento vinculado</span>
            <strong className="v4-valauth-event-title">{eventInfo.title}</strong>
            {(eventDate || eventInfo.location) && (
              <span className="v4-valauth-event-meta">
                {[eventDate, eventInfo.location].filter(Boolean).join(' · ')}
              </span>
            )}
            <span className="v4-valauth-event-url" title={`${window.location.origin}/validador/${eventId}`}>
              {displayUrl}
            </span>
          </div>

          {/* Scope Notice */}
          <div className="v4-valauth-notice">
            <span className="material-symbols-outlined" aria-hidden="true">
              qr_code_scanner
            </span>
            <p>
              Use o e-mail cadastrado e a senha automática enviada para você (padrão{' '}
              <code>PRGD_XX@ati</code>). Esta senha é válida apenas para este evento e dá acesso
              exclusivo ao validador.
            </p>
          </div>

          {error && (
            <div className="v4-valauth-error" role="alert">
              <span className="material-symbols-outlined" aria-hidden="true">
                error
              </span>
              <span>{error}</span>
            </div>
          )}

          {/* Login Form */}
          <form onSubmit={(e) => void handleSubmit(e)} className="v4-valauth-form">
            <div className="v4-valauth-field">
              <label htmlFor="op-email">E-mail cadastrado</label>
              <input
                id="op-email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operador@ati.pe.gov.br"
                disabled={busy}
              />
            </div>

            <div className="v4-valauth-field">
              <label htmlFor="op-password">Senha do evento (enviada por e-mail)</label>
              <div className="v4-valauth-pass-wrap">
                <input
                  id="op-password"
                  type={showPass ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={accessCode}
                  onChange={(e) => setAccessCode(e.target.value)}
                  placeholder="PRGD_XX@ati"
                  className="is-mono"
                  disabled={busy}
                />
                <button
                  type="button"
                  className="v4-valauth-pass-toggle"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label={showPass ? 'Ocultar senha' : 'Mostrar senha'}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {showPass ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="v4-valauth-submit"
              disabled={busy || !email.trim() || !accessCode.trim()}
            >
              <span className="v4-valauth-submit-left">
                <span className="material-symbols-outlined" aria-hidden="true">
                  qr_code_2
                </span>
                <span>{busy ? 'Validando acesso…' : 'Entrar e iniciar credenciamento'}</span>
              </span>
              <span className="material-symbols-outlined" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          </form>

          <div className="v4-valauth-card-foot">
            <span>Operando no celular?</span>
            <button
              type="button"
              className="v4-valauth-cam-link"
              onClick={() => {
                setPreferCamera((v) => !v);
              }}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                photo_camera
              </span>
              <span>
                {preferCamera ? 'Câmera automática ativada' : 'Abrir câmera em tela cheia'}
              </span>
            </button>
          </div>
        </section>
      </main>

      {/* Institutional Footer */}
      <footer className="v4-valauth-footer">
        <div className="v4-valauth-footer-inner">
          <span>ATI/PE · Gerência de Relacionamento do Governo Digital</span>
          <span className="is-mono">Posto de credenciamento · Acesso isolado</span>
        </div>
      </footer>
    </div>
  );
}
