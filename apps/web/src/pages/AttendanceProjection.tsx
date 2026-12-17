import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../api';
import AttendanceManager from '../components/AttendanceManager';
import { formatDate } from '../components/Interface';
import './attendance-projection.css';

type Projection = {
  title: string;
  state: string;
  code: string | null;
  serverNow: number;
  intervalMs: number;
  validFrom: number | null;
  expiresAt: number | null;
  attendanceUrl: string;
  opensAt: string | null;
  closesAt: string | null;
};

type Sample = { data: Projection; receivedAt: number; serverAtReceipt: number };

export default function AttendanceProjection({
  eventId,
  onBack,
}: {
  eventId: string;
  onBack: () => void;
}) {
  const [sample, setSample] = useState<Sample | null>(null);
  const [time, setTime] = useState(performance.now());
  const [error, setError] = useState('');
  const [qr, setQr] = useState('');
  const [configure, setConfigure] = useState(false);
  const [revision, setRevision] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    let active = true;
    let pending = false;
    let timer: ReturnType<typeof setTimeout>;

    async function refresh() {
      if (!active || pending) return;
      pending = true;
      clearTimeout(timer);
      const started = performance.now();
      let next = 5000;
      try {
        const data = await api<Projection>('/api/eventos/' + eventId + '/presenca/projecao');
        const receivedAt = performance.now();
        const serverAtReceipt = data.serverNow + (receivedAt - started) / 2;
        if (active) {
          setSample({ data, receivedAt, serverAtReceipt });
          setError('');
          setTime(receivedAt);
        }
        if (data.expiresAt != null) {
          next = Math.min(5000, Math.max(100, data.expiresAt - serverAtReceipt));
        }
      } catch (e) {
        if (active) setError((e as Error).message);
        next = 2000;
      } finally {
        pending = false;
        if (active) timer = setTimeout(() => void refresh(), next);
      }
    }

    const tick = setInterval(() => setTime(performance.now()), 100);
    const visible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    void refresh();

    return () => {
      active = false;
      clearTimeout(timer);
      clearInterval(tick);
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [eventId, revision]);

  const data = sample?.data;

  useEffect(() => {
    let active = true;
    setQr('');
    if (data?.attendanceUrl) {
      QRCode.toDataURL(data.attendanceUrl, {
        errorCorrectionLevel: 'M',
        width: 600,
        margin: 2,
        color: { dark: '#071A3F', light: '#FFFFFF' },
      })
        .then((image) => active && setQr(image))
        .catch(() => active && setError('Não foi possível preparar o QR Code. Atualize a tela.'));
    }
    return () => {
      active = false;
    };
  }, [data?.attendanceUrl]);

  const now = sample ? sample.serverAtReceipt + (time - sample.receivedAt) : 0;
  const intervalMs = data?.intervalMs ?? 30000;
  const remaining = Math.max(0, (data?.expiresAt ?? 0) - now);
  const code = !error && data?.state === 'available' && remaining > 0 ? data.code : null;
  const progressPct = code ? Math.min(100, Math.max(0, (remaining / intervalMs) * 100)) : 0;

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement
        .requestFullscreen()
        .catch(() => setError('Use F11 para ampliar a tela neste navegador.'));
    }
  }

  return (
    <div className="v4-proj-page">
      {/* Top Projection Controls Bar */}
      <header className="v4-proj-toolbar">
        <button type="button" className="v4-proj-btn" onClick={onBack}>
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
          <span>Voltar ao sistema</span>
        </button>

        <span className="v4-proj-toolbar-center">PRGD · Presença no evento</span>

        <div className="v4-proj-toolbar-actions">
          <button type="button" className="v4-proj-btn" onClick={toggleFullscreen}>
            <span className="material-symbols-outlined" aria-hidden="true">
              {isFullscreen ? 'fullscreen_exit' : 'fullscreen'}
            </span>
            <span>{isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}</span>
          </button>
        </div>
      </header>

      {/* Main Projection Content */}
      <main className="v4-proj-main">
        <div className="v4-proj-heading">
          <span className="v4-proj-eyebrow">CONFIRMAÇÃO DE PRESENÇA</span>
          <h1 className="v4-proj-title">{data?.title ?? 'Preparando a presença do evento'}</h1>
        </div>

        {error && (
          <div className="v4-proj-error" role="alert">
            {error}
          </div>
        )}

        <div className="v4-proj-grid">
          {/* Left White Card: 1. Acesse pelo QR Code (6 cols) */}
          <section className="v4-proj-qr-card" aria-label="QR Code de acesso à presença">
            <h2>1. Acesse pelo QR Code</h2>

            <div className="v4-proj-qr-box">
              {qr ? (
                <img src={qr} alt="QR Code para acessar confirmação de presença" />
              ) : (
                <div className="v4-proj-qr-placeholder" role="status">
                  Preparando QR Code…
                </div>
              )}
            </div>

            <p className="v4-proj-qr-copy">
              Aponte a câmera do celular e faça login na sua conta utilizada na inscrição (ou LDAP).
            </p>
          </section>

          {/* Right Dynamic 30s Code: 2. Informe o código da tela (6 cols) */}
          <section className="v4-proj-code-col" aria-label="Código rotativo de presença">
            <h2>2. Informe o código da tela</h2>

            <div
              className="v4-proj-code-value"
              aria-label="Código atual de presença"
              data-valid-from={data?.validFrom ?? ''}
            >
              {code ?? '••••••'}
            </div>

            <div className="v4-proj-timer-block">
              <div className="v4-proj-countdown-row" role="timer">
                {code ? (
                  <>
                    <span>Renova em</span>
                    <span className="v4-proj-countdown-num">
                      {Math.ceil(remaining / 1000)} s
                    </span>
                  </>
                ) : error ? (
                  <span>Reconectando para atualizar o código…</span>
                ) : data?.state === 'available' ? (
                  <span>Renovando código…</span>
                ) : data?.state === 'waiting' && data.opensAt ? (
                  <span>Disponível a partir de {formatDate(data.opensAt)}</span>
                ) : data?.state === 'closed' ? (
                  <span>Confirmação de presença encerrada</span>
                ) : data?.state === 'legacy' || data?.state === 'unconfigured' ? (
                  <span>Configure a presença para gerar o código rotativo</span>
                ) : data?.state === 'unavailable' ? (
                  <span>Confirmação de presença indisponível</span>
                ) : (
                  <span>Consultando o evento…</span>
                )}
              </div>

              <div
                className="v4-proj-progress-track"
                role="progressbar"
                aria-label="Tempo restante do código"
                aria-valuemin={0}
                aria-valuemax={Math.round(intervalMs / 1000)}
                aria-valuenow={code ? Math.ceil(remaining / 1000) : 0}
              >
                <div
                  className="v4-proj-progress-fill"
                  style={{ width: `${progressPct.toFixed(1)}%` }}
                />
              </div>

              <p className="v4-proj-helper">
                O código muda automaticamente a cada 30 segundos. Use o código que estiver aparecendo
                agora.
              </p>

              {data && ['legacy', 'unconfigured', 'waiting'].includes(data.state) && (
                <button
                  type="button"
                  className="v4-proj-config-cta"
                  onClick={() => setConfigure(true)}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    settings
                  </span>
                  <span>Configurar / liberar presença</span>
                </button>
              )}
            </div>
          </section>
        </div>
      </main>

      {/* Footer Note */}
      <footer className="v4-proj-footer">
        <p>A confirmação é individual e exclusiva para quem possui inscrição neste evento.</p>
      </footer>

      {configure && (
        <AttendanceManager
          eventId={eventId}
          onClose={() => {
            setConfigure(false);
            setRevision((v) => v + 1);
          }}
          onGenerated={() => {
            setConfigure(false);
            setRevision((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}
