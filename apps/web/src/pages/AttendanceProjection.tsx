import { useEffect, useState } from 'react';
import { Maximize, ArrowLeft, Settings } from 'lucide-react';
import QRCode from 'qrcode';
import { api } from '../api';
import AttendanceManager from '../components/AttendanceManager';
import { ErrorNotice, formatDate } from '../components/Interface';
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
  const [sample, setSample] = useState<Sample | null>(null),
    [time, setTime] = useState(performance.now()),
    [error, setError] = useState(''),
    [qr, setQr] = useState(''),
    [configure, setConfigure] = useState(false),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true,
      pending = false,
      timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      if (!active || pending) return;
      pending = true;
      clearTimeout(timer);
      const started = performance.now();
      let next = 5000;
      try {
        const data = await api<Projection>('/api/eventos/' + eventId + '/presenca/projecao');
        const receivedAt = performance.now(),
          serverAtReceipt = data.serverNow + (receivedAt - started) / 2;
        if (active) {
          setSample({ data, receivedAt, serverAtReceipt });
          setError('');
          setTime(receivedAt);
        }
        if (data.expiresAt != null)
          next = Math.min(5000, Math.max(100, data.expiresAt - serverAtReceipt));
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
    if (data?.attendanceUrl)
      QRCode.toDataURL(data.attendanceUrl, { errorCorrectionLevel: 'M', width: 420, margin: 4 })
        .then((image) => active && setQr(image))
        .catch(() => active && setError('Não foi possível preparar o QR Code. Atualize a tela.'));
    return () => {
      active = false;
    };
  }, [data?.attendanceUrl]);
  const now = sample ? sample.serverAtReceipt + (time - sample.receivedAt) : 0;
  const remaining = Math.max(0, (data?.expiresAt ?? 0) - now);
  const code = !error && data?.state === 'available' && remaining > 0 ? data.code : null;
  return (
    <main className="attendance-projection">
      <header className="projection-toolbar">
        <button onClick={onBack}>
          <ArrowLeft size={18} />
          Voltar ao sistema
        </button>
        <span>PRGD · Presença no evento</span>
        <div>
          <button onClick={() => setConfigure(true)}>
            <Settings size={18} />
            Configurar presença
          </button>
          <button
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else
                void document.documentElement
                  .requestFullscreen()
                  .catch(() => setError('Use F11 para ampliar a tela neste navegador.'));
            }}
          >
            <Maximize size={18} />
            Tela cheia
          </button>
        </div>
      </header>
      <div className="projection-content">
        <span className="projection-eyebrow">CONFIRMAÇÃO DE PRESENÇA</span>
        <h1>{data?.title ?? 'Preparando a presença do evento'}</h1>
        <ErrorNotice message={error} />
        <div className="projection-grid">
          <section className="projection-qr">
            <h2>1. Acesse pelo QR Code</h2>
            {qr ? (
              <img src={qr} alt="QR Code para acessar a presença deste evento" />
            ) : (
              <div className="projection-qr-placeholder" role="status">
                Preparando QR Code…
              </div>
            )}
            <p>
              Faça login na sua conta do PRGD e clique em <strong>Confirmar presença</strong>.
            </p>
            {data && (
              <a href={data.attendanceUrl} target="_blank" rel="noopener noreferrer">
                {data.attendanceUrl}
              </a>
            )}
          </section>
          <section className="projection-numeric">
            <h2>2. Informe o código da tela</h2>
            <div
              className="projection-code"
              aria-label="Código atual de presença"
              data-valid-from={data?.validFrom ?? ''}
            >
              {code ?? '••••••'}
            </div>
            <p className="projection-clock" role="timer">
              {code ? (
                <>
                  Renova em <strong>{Math.ceil(remaining / 1000)} s</strong>
                </>
              ) : error ? (
                'Reconectando para atualizar o código…'
              ) : data?.state === 'available' ? (
                'Renovando código…'
              ) : data?.state === 'waiting' ? (
                'Disponível a partir de ' + formatDate(data.opensAt!)
              ) : data?.state === 'closed' ? (
                'Confirmação de presença encerrada'
              ) : data?.state === 'legacy' || data?.state === 'unconfigured' ? (
                'Configure a presença para gerar o código rotativo'
              ) : data?.state === 'unavailable' ? (
                'Confirmação de presença indisponível'
              ) : (
                'Consultando o evento…'
              )}
            </p>
            <progress
              aria-label="Tempo restante do código"
              max={data?.intervalMs ?? 30000}
              value={code ? remaining : 0}
            />
            <p>
              O código muda automaticamente a cada 30 segundos. Use o código que estiver aparecendo
              agora.
            </p>
            {data && ['legacy', 'unconfigured', 'waiting'].includes(data.state) && (
              <button className="primary" onClick={() => setConfigure(true)}>
                Configurar / liberar presença
              </button>
            )}
          </section>
        </div>
        <p className="projection-note">
          A confirmação é individual e exclusiva para quem possui inscrição neste evento.
        </p>
      </div>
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
    </main>
  );
}
