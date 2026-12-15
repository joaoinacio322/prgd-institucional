import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, setCsrf } from '../api';
import grgdLogo from '../assets/grgd-logo.png';
import ValidatorAccessLogin, { type ValidatorEventInfo } from '../components/ValidatorAccessLogin';
import type { Session } from '../types';
import './validator-page.css';

type ScheduledDay = {
  startsAt: string;
  endsAt: string;
};

type ValidatorRecentItem = {
  registrationId: string;
  participantName: string;
  organizationName: string;
  organizationCode: string;
  jobTitle: string;
  protocol: string;
  credentialCode: string;
  qr: string | null;
  attendedAt: string;
  source: string;
};

type ValidatorSummaryResponse = {
  operatorSession?:
    | { mode: 'staff' | 'delegated' }
    | {
        mode: 'operator';
        station: string;
        operatorName: string;
        email: string;
        csrfToken: string;
      };
  event: {
    id: string;
    title: string;
    location: string;
    venueAddress: string | null;
    status: string;
    ticketCheckInEnabled: boolean;
    attendanceFinalized: boolean;
    slug: string | null;
    days: ScheduledDay[];
  };
  counts: {
    confirmed: number;
    present: number;
  };
  recent: ValidatorRecentItem[];
};

type SearchMatch = {
  registrationId: string;
  participantName: string;
  workEmail: string;
  registrationNumber: string;
  organizationName: string;
  organizationCode: string;
  jobTitle: string;
  protocol: string;
  credentialCode: string;
  checkedIn: boolean;
  attendedAt: string | null;
};

type ValidateResponse =
  | {
      outcome: 'valid' | 'already';
      registrationId: string;
      participantName: string;
      organizationName: string;
      organizationCode: string;
      jobTitle: string;
      protocol: string;
      credentialCode: string;
      qr: string;
      attendedAt: string;
      presentCount: number;
    }
  | {
      outcome: 'not_found';
      inputCode: string;
      message: string;
      presentCount: number;
    };

type VisorState =
  | { kind: 'idle' }
  | {
      kind: 'valid' | 'already';
      participantName: string;
      organizationName: string;
      organizationCode: string;
      jobTitle: string;
      protocol: string;
      credentialCode: string;
      qr: string | null;
      attendedAt: string;
    }
  | {
      kind: 'not_found';
      inputCode: string;
      message: string;
      at: string;
    };

type LogEntry = {
  key: string;
  title: string;
  subtitle: string;
  time: string;
  status: 'valid' | 'already' | 'not_found';
};

type PrinterSettings = {
  printer: string;
  labelSize: '60 × 40 mm' | '50 × 30 mm' | '80 × 50 mm';
  autoPrint: boolean;
  fastValidation: boolean;
};

const SETTINGS_KEY = 'prgd_validator_settings_v1';
const DEFAULT_SETTINGS: PrinterSettings = {
  printer: 'Zebra ZD220',
  labelSize: '60 × 40 mm',
  autoPrint: false,
  fastValidation: true,
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROTO_RE = /^PRGD-\d{4}-[0-9A-F]{6}$/i;

const dayMonthFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  day: '2-digit',
  month: '2-digit',
});

const timeFullFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const timeShortFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  hour: '2-digit',
  minute: '2-digit',
});

function formatTimeFull(iso: string) {
  try {
    return timeFullFmt.format(new Date(iso));
  } catch {
    return '--:--:--';
  }
}

function formatTimeShort(iso: string) {
  try {
    return timeShortFmt.format(new Date(iso));
  } catch {
    return '--:--';
  }
}

function loadSettings(): PrinterSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<PrinterSettings>;
    return {
      printer: parsed.printer || DEFAULT_SETTINGS.printer,
      labelSize:
        parsed.labelSize === '50 × 30 mm' ||
        parsed.labelSize === '80 × 50 mm' ||
        parsed.labelSize === '60 × 40 mm'
          ? parsed.labelSize
          : DEFAULT_SETTINGS.labelSize,
      autoPrint: Boolean(parsed.autoPrint),
      fastValidation: parsed.fastValidation !== false,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function isAutoScannableCode(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.toUpperCase().startsWith('PRGD1:')) {
    return UUID_RE.test(trimmed.slice(6).trim());
  }
  return UUID_RE.test(trimmed) || PROTO_RE.test(trimmed);
}

function labelDimensionsMm(size: PrinterSettings['labelSize']): { w: number; h: number } {
  if (size === '50 × 30 mm') return { w: 50, h: 30 };
  if (size === '80 × 50 mm') return { w: 80, h: 50 };
  return { w: 60, h: 40 };
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function ValidatorPage({ eventId }: { eventId: string }) {
  const eventPrintsBadge = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('etiqueta') !== '0';
  }, []);

  const [dark, setDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark',
  );
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [eventInfo, setEventInfo] = useState<ValidatorEventInfo | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [pendingAutoCamera, setPendingAutoCamera] = useState(false);
  const [forbiddenMsg, setForbiddenMsg] = useState('');
  const [pageError, setPageError] = useState('');

  const [summary, setSummary] = useState<ValidatorSummaryResponse | null>(null);
  const [presentCount, setPresentCount] = useState(0);
  const [selectedDay, setSelectedDay] = useState('');
  const [visor, setVisor] = useState<VisorState>({ kind: 'idle' });
  const [recentLog, setRecentLog] = useState<LogEntry[]>([]);

  // Code scan / manual input
  const [codeInput, setCodeInput] = useState('');
  const [validating, setValidating] = useState(false);
  const codeInputRef = useRef<HTMLInputElement>(null);
  const fastScanTimer = useRef<number | undefined>(undefined);

  // Manual search (Desktop + Mobile collapsible)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchMatch[]>([]);
  const [searching, setSearching] = useState(false);
  const [mobSearchOpen, setMobSearchOpen] = useState(false);
  const [mobCodeInput, setMobCodeInput] = useState('');
  const searchTimer = useRef<number | undefined>(undefined);

  // Settings modal
  const [settings, setSettings] = useState<PrinterSettings>(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftPrinter, setDraftPrinter] = useState(settings.printer);
  const [draftSize, setDraftSize] = useState<PrinterSettings['labelSize']>(settings.labelSize);
  const [draftAutoPrint, setDraftAutoPrint] = useState(settings.autoPrint);
  const [draftFastVal, setDraftFastVal] = useState(settings.fastValidation);

  // Live Camera (getUserMedia + BarcodeDetector when available)
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const videoRefDesktop = useRef<HTMLVideoElement>(null);
  const videoRefMobile = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanRafRef = useRef<number | undefined>(undefined);
  const lastCameraScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });

  // Toast
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3000);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    try {
      localStorage.setItem('prgd_theme', dark ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [dark]);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage failure
    }
  }, [settings]);

  // Initial load: try staff session + validator summary (or exclusive operator cookie)
  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setAuthRequired(false);
      setForbiddenMsg('');
      setPageError('');
      try {
        const sess = await api<Session>('/api/session').catch(() => null);
        if (!active) return;
        if (sess?.csrfToken) setCsrf(sess.csrfToken);

        const data = await api<ValidatorSummaryResponse>(`/api/eventos/${eventId}/validador/resumo`);
        if (!active) return;
        if (data.operatorSession?.mode === 'operator') {
          setCsrf(data.operatorSession.csrfToken);
        }
        setSummary(data);
        setPresentCount(data.counts.present);
        if (data.event.days.length > 0) {
          setSelectedDay(`Dia 1 · ${dayMonthFmt.format(new Date(data.event.days[0].startsAt))}`);
        }
        setRecentLog(
          data.recent.map((item) => ({
            key: `db-${item.registrationId}`,
            title: item.participantName,
            subtitle: `${item.organizationCode || item.organizationName} · ${item.protocol}`,
            time: formatTimeShort(item.attendedAt),
            status: 'valid',
          })),
        );
        if (data.recent.length > 0) {
          const latest = data.recent[0];
          setVisor({
            kind: 'valid',
            participantName: latest.participantName,
            organizationName: latest.organizationName,
            organizationCode: latest.organizationCode,
            jobTitle: latest.jobTitle,
            protocol: latest.protocol,
            credentialCode: latest.credentialCode,
            qr: latest.qr,
            attendedAt: latest.attendedAt,
          });
        }
      } catch (err) {
        if (!active) return;
        const msg = (err as Error).message || 'Não foi possível carregar o validador.';
        if (/autentic|sessão|login/i.test(msg)) {
          try {
            const info = await api<ValidatorEventInfo>(`/api/eventos/${eventId}/validador/info`);
            if (!active) return;
            setEventInfo(info);
            setAuthRequired(true);
          } catch (infoErr) {
            if (!active) return;
            setPageError((infoErr as Error).message || 'Evento não encontrado.');
          }
        } else if (/restrit|permiss|autoriz|acesso/i.test(msg)) {
          setForbiddenMsg(msg);
        } else {
          setPageError(msg);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [eventId, reloadNonce]);

  const stopCamera = useCallback(() => {
    if (scanRafRef.current) {
      window.clearTimeout(scanRafRef.current);
      scanRafRef.current = undefined;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRefDesktop.current) videoRefDesktop.current.srcObject = null;
    if (videoRefMobile.current) videoRefMobile.current.srcObject = null;
    setCameraActive(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const printThermalBadge = useCallback(
    (payload: {
      eventTitle: string;
      name: string;
      org: string;
      protocol: string;
      qr: string | null;
      printerName: string;
      size: PrinterSettings['labelSize'];
    }) => {
      const dims = labelDimensionsMm(payload.size);
      const win = window.open('', '_blank', 'width=420,height=320');
      if (!win) {
        showToast(
          `Etiqueta pronta para ${payload.printerName} (${payload.size}) — libere pop-ups para imprimir.`,
        );
        return;
      }
      const qrBlock = payload.qr
        ? `<img src="${payload.qr}" alt="QR Code" style="width:${Math.round(dims.h * 0.62)}mm;height:${Math.round(dims.h * 0.62)}mm;display:block;" />`
        : '';
      win.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiqueta — ${escapeHtml(payload.name)}</title>
        <style>
          @page { size: ${dims.w}mm ${dims.h}mm; margin: 0; }
          * { box-sizing: border-box; }
          body { margin: 0; width: ${dims.w}mm; height: ${dims.h}mm; font-family: "Instrument Sans", Arial, sans-serif; display: flex; align-items: center; justify-content: space-between; padding: 3mm; gap: 2.5mm; background: #fff; color: #191B24; }
          .info { display: flex; flex-direction: column; gap: 1mm; min-width: 0; flex: 1; }
          .ev { font-size: 6.5pt; font-weight: 700; text-transform: uppercase; color: #434655; letter-spacing: 0.3px; }
          .nm { font-size: 10.5pt; font-weight: 700; line-height: 1.15; }
          .org { font-size: 8pt; color: #434655; }
          .proto { font-family: monospace; font-size: 7.5pt; margin-top: 1mm; }
          .qr { flex-shrink: 0; }
        </style></head><body>
          <div class="info">
            <div class="ev">${escapeHtml(payload.eventTitle)} · PRGD</div>
            <div class="nm">${escapeHtml(payload.name)}</div>
            <div class="org">${escapeHtml(payload.org)}</div>
            <div class="proto">${escapeHtml(payload.protocol)}</div>
          </div>
          <div class="qr">${qrBlock}</div>
        </body></html>`);
      win.document.close();
      win.focus();
      setTimeout(() => {
        win.print();
      }, 200);
      showToast(`Imprimindo etiqueta de ${payload.name} em ${payload.printerName} (${payload.size})`);
    },
    [showToast],
  );

  const performValidation = useCallback(
    async (payload: { code?: string; registrationId?: string }) => {
      if (validating) return;
      setValidating(true);
      try {
        const res = await api<ValidateResponse>(`/api/eventos/${eventId}/validador/validar`, payload);
        setPresentCount(res.presentCount);
        const nowIso = new Date().toISOString();

        if (res.outcome === 'not_found') {
          setVisor({
            kind: 'not_found',
            inputCode: res.inputCode,
            message: res.message,
            at: nowIso,
          });
          setRecentLog((prev) => [
            {
              key: `nf-${Date.now()}-${res.inputCode}`,
              title: `Código ${res.inputCode}`,
              subtitle: 'Inscrição não localizada neste evento',
              time: formatTimeShort(nowIso),
              status: 'not_found',
            },
            ...prev.slice(0, 19),
          ]);
        } else {
          setVisor({
            kind: res.outcome,
            participantName: res.participantName,
            organizationName: res.organizationName,
            organizationCode: res.organizationCode,
            jobTitle: res.jobTitle,
            protocol: res.protocol,
            credentialCode: res.credentialCode,
            qr: res.qr,
            attendedAt: res.attendedAt,
          });
          setRecentLog((prev) => [
            {
              key: `${res.outcome}-${Date.now()}-${res.registrationId}`,
              title: res.participantName,
              subtitle: `${res.organizationCode || res.organizationName} · ${res.protocol}`,
              time: formatTimeShort(res.outcome === 'valid' ? res.attendedAt : nowIso),
              status: res.outcome,
            },
            ...prev.filter((item) => item.key !== `db-${res.registrationId}`).slice(0, 19),
          ]);
          if (res.outcome === 'valid' && eventPrintsBadge && settings.autoPrint && summary) {
            printThermalBadge({
              eventTitle: summary.event.title,
              name: res.participantName,
              org: res.organizationCode
                ? `${res.organizationCode} — ${res.organizationName}`
                : res.organizationName,
              protocol: res.protocol,
              qr: res.qr,
              printerName: settings.printer,
              size: settings.labelSize,
            });
          } else if (res.outcome === 'valid') {
            showToast(`Presença confirmada: ${res.participantName}`);
          }
        }
      } catch (err) {
        showToast((err as Error).message || 'Erro ao validar credencial.');
      } finally {
        setValidating(false);
        codeInputRef.current?.focus();
      }
    },
    [eventId, eventPrintsBadge, printThermalBadge, settings, showToast, summary, validating],
  );

  const startCamera = useCallback(async () => {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Câmera não disponível neste navegador. Use o leitor óptico ou digite o código.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRefDesktop.current) {
          videoRefDesktop.current.srcObject = stream;
          void videoRefDesktop.current.play().catch(() => {});
        }
        if (videoRefMobile.current) {
          videoRefMobile.current.srcObject = stream;
          void videoRefMobile.current.play().catch(() => {});
        }
      });

      const DetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
          };
        }
      ).BarcodeDetector;

      if (DetectorCtor) {
        const detector = new DetectorCtor({ formats: ['qr_code'] });
        const tick = async () => {
          if (!streamRef.current) return;
          const activeVideo =
            window.innerWidth <= 768 ? videoRefMobile.current : videoRefDesktop.current;
          if (activeVideo && activeVideo.readyState >= 2) {
            try {
              const found = await detector.detect(activeVideo);
              if (found.length > 0 && found[0].rawValue) {
                const raw = found[0].rawValue.trim();
                const now = Date.now();
                if (
                  raw &&
                  (lastCameraScanRef.current.code !== raw || now - lastCameraScanRef.current.at > 3000)
                ) {
                  lastCameraScanRef.current = { code: raw, at: now };
                  void performValidation({ code: raw });
                }
              }
            } catch {
              // ignore single frame error
            }
          }
          scanRafRef.current = window.setTimeout(() => void tick(), 400);
        };
        scanRafRef.current = window.setTimeout(() => void tick(), 500);
      }
    } catch {
      setCameraError('Permissão de câmera negada ou câmera ausente. Use o leitor óptico ou a busca manual.');
    }
  }, [performValidation]);

  function handleCodeChange(val: string) {
    setCodeInput(val);
    if (!settings.fastValidation) return;
    if (fastScanTimer.current) window.clearTimeout(fastScanTimer.current);
    if (isAutoScannableCode(val)) {
      fastScanTimer.current = window.setTimeout(() => {
        const clean = val.trim();
        setCodeInput('');
        void performValidation({ code: clean });
      }, 240);
    }
  }

  function handleCodeSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = codeInput.trim();
    if (!clean || validating) return;
    if (fastScanTimer.current) window.clearTimeout(fastScanTimer.current);
    setCodeInput('');
    void performValidation({ code: clean });
  }

  function handleMobileCodeSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = mobCodeInput.trim();
    if (!clean || validating) return;
    setMobCodeInput('');
    setMobSearchOpen(false);
    void performValidation({ code: clean });
  }

  // Debounced search against real backend
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q && !mobSearchOpen) {
      setSearchResults([]);
      return;
    }
    if (searchTimer.current) window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => {
      setSearching(true);
      api<{ items: SearchMatch[] }>(
        `/api/eventos/${eventId}/validador/buscar?q=${encodeURIComponent(q)}`,
      )
        .then((res) => setSearchResults(res.items))
        .catch(() => setSearchResults([]))
        .finally(() => setSearching(false));
    }, 220);
    return () => {
      if (searchTimer.current) window.clearTimeout(searchTimer.current);
    };
  }, [eventId, mobSearchOpen, searchQuery]);

  async function confirmManualParticipant(match: SearchMatch) {
    setSearchQuery('');
    setSearchResults([]);
    setMobSearchOpen(false);
    await performValidation({ registrationId: match.registrationId });
  }

  function copyValidatorLink() {
    const url = `${window.location.origin}/validador/${eventId}`;
    if (navigator.clipboard) navigator.clipboard.writeText(url).catch(() => {});
    showToast('Link dedicado do validador copiado!');
  }

  function openSettings() {
    setDraftPrinter(settings.printer);
    setDraftSize(settings.labelSize);
    setDraftAutoPrint(settings.autoPrint);
    setDraftFastVal(settings.fastValidation);
    setSettingsOpen(true);
  }

  function saveSettings() {
    setSettings({
      printer: draftPrinter,
      labelSize: draftSize,
      autoPrint: draftAutoPrint,
      fastValidation: draftFastVal,
    });
    setSettingsOpen(false);
    showToast(`Configurações salvas (${draftPrinter})`);
  }

  function handlePrintCurrentBadge() {
    if (!summary || visor.kind === 'idle' || visor.kind === 'not_found') {
      showToast('Valide um participante antes de imprimir a etiqueta.');
      return;
    }
    printThermalBadge({
      eventTitle: summary.event.title,
      name: visor.participantName,
      org: visor.organizationCode
        ? `${visor.organizationCode} — ${visor.organizationName}`
        : visor.organizationName,
      protocol: visor.protocol,
      qr: visor.qr,
      printerName: settings.printer,
      size: settings.labelSize,
    });
  }

  function handleTestPrint() {
    printThermalBadge({
      eventTitle: summary?.event.title || 'PRGD — EVENTO INSTITUCIONAL',
      name:
        visor.kind === 'valid' || visor.kind === 'already'
          ? visor.participantName
          : 'ETIQUETA DE TESTE',
      org:
        visor.kind === 'valid' || visor.kind === 'already'
          ? visor.organizationName
          : 'ATI — Pernambuco',
      protocol:
        visor.kind === 'valid' || visor.kind === 'already' ? visor.protocol : 'PRGD-TESTE-0001',
      qr: visor.kind === 'valid' || visor.kind === 'already' ? visor.qr : null,
      printerName: draftPrinter,
      size: draftSize,
    });
  }

  const dayOptions = useMemo(() => {
    if (!summary || summary.event.days.length === 0) return [];
    return summary.event.days.map(
      (d, idx) => `Dia ${idx + 1} · ${dayMonthFmt.format(new Date(d.startsAt))}`,
    );
  }, [summary]);

  const validatorDisplayUrl = `${window.location.host}/validador/${eventId.slice(0, 8)}`;

  useEffect(() => {
    if (pendingAutoCamera && summary && !loading) {
      setPendingAutoCamera(false);
      void startCamera();
    }
  }, [loading, pendingAutoCamera, startCamera, summary]);

  async function handleOperatorExit() {
    stopCamera();
    if (summary?.operatorSession?.mode === 'operator') {
      try {
        await api(`/api/eventos/${eventId}/validador/sair`, {});
      } catch {
        // ignore logout failure
      }
      setSummary(null);
      setVisor({ kind: 'idle' });
      setRecentLog([]);
      setReloadNonce((n) => n + 1);
      return;
    }
    if (summary?.operatorSession?.mode === 'delegated') {
      window.location.assign('/');
      return;
    }
    window.location.assign(`/#eventos/${summary?.event.id ?? eventId}/visao-geral`);
  }

  if (loading) {
    return (
      <main className="v4-val-fallback-page">
        <p className="v4-val-loading" role="status">
          Carregando validador de credenciamento…
        </p>
      </main>
    );
  }

  if (authRequired && eventInfo) {
    return (
      <ValidatorAccessLogin
        eventId={eventId}
        eventInfo={eventInfo}
        dark={dark}
        onToggleDark={() => setDark((d) => !d)}
        onAuthenticated={(preferCamera) => {
          if (preferCamera) setPendingAutoCamera(true);
          setReloadNonce((n) => n + 1);
        }}
      />
    );
  }

  if (forbiddenMsg || pageError || !summary) {
    return (
      <main className="v4-val-fallback-page">
        <div className="v4-val-fallback-card">
          <span className="material-symbols-outlined v4-val-fallback-icon" aria-hidden="true">
            {forbiddenMsg ? 'gpp_maybe' : 'qr_code_scanner'}
          </span>
          <h1>{forbiddenMsg ? 'Acesso restrito ao credenciamento' : pageError || 'Evento não encontrado.'}</h1>
          <p>
            {forbiddenMsg ||
              'Verifique se o link do validador está correto ou se o evento ainda está ativo.'}
          </p>
          <a href="/" className="v4-val-btn-primary is-full">
            <span>Voltar para o PRGD</span>
            <span className="material-symbols-outlined" aria-hidden="true">
              arrow_forward
            </span>
          </a>
        </div>
      </main>
    );
  }

  const isExclusiveOperator = summary.operatorSession?.mode === 'operator';
  const presentLabel = `${presentCount} ${presentCount === 1 ? 'presente' : 'presentes'}`;
  const activeParticipant =
    visor.kind === 'valid' || visor.kind === 'already' ? visor : null;

  return (
    <div className="v4-val-root">
      {/* ==================== DESKTOP STANDALONE PDV VIEW ==================== */}
      <div className="v4-val-desktop">
        {/* Dedicated Standalone PDV Header (No Admin Nav) */}
        <header className="v4-val-header">
          <div className="v4-val-header-inner">
            <div className="v4-val-brand">
              <div className="v4-val-grgd-pill">
                <img src={grgdLogo} alt="GRGD" className="v4-val-grgd-img" />
              </div>
              <div className="v4-val-brand-copy">
                <span className="v4-val-brand-title">Validador de Credenciamento</span>
                <span className="v4-val-brand-sub">
                  {summary.event.title}
                  {summary.operatorSession?.mode === 'operator'
                    ? ` · ${summary.operatorSession.station}`
                    : summary.event.location
                      ? ` · ${summary.event.location}`
                      : ''}
                </span>
              </div>
            </div>

            <div className="v4-val-header-actions">
              {dayOptions.length > 0 && (
                <div className="v4-val-day-wrap">
                  <span className="material-symbols-outlined v4-val-cyan-icon" aria-hidden="true">
                    calendar_today
                  </span>
                  <select
                    aria-label="Dia do evento"
                    value={selectedDay}
                    onChange={(e) => {
                      setSelectedDay(e.target.value);
                      showToast(`Validador alternado para ${e.target.value}`);
                    }}
                    className="v4-val-day-select"
                  >
                    {dayOptions.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                  <span className="material-symbols-outlined v4-val-day-chevron" aria-hidden="true">
                    expand_more
                  </span>
                </div>
              )}

              <button
                type="button"
                className="v4-val-hdr-btn"
                onClick={copyValidatorLink}
                title={`Copiar link: ${window.location.origin}/validador/${eventId}`}
                aria-label="Copiar link dedicado"
              >
                <span className="material-symbols-outlined v4-val-cyan-icon" aria-hidden="true">
                  link
                </span>
                <span className="v4-val-link-full">{validatorDisplayUrl}</span>
                <span className="v4-val-link-short">Link</span>
              </button>

              <div className="v4-val-live-pill" aria-live="polite">
                <span className="material-symbols-outlined" aria-hidden="true">
                  how_to_reg
                </span>
                <span>{presentLabel}</span>
              </div>

              <button
                type="button"
                className="v4-val-hdr-btn is-icon-only"
                onClick={() => setDark((d) => !d)}
                aria-label={dark ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
                title={dark ? 'Tema claro' : 'Tema escuro'}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  {dark ? 'light_mode' : 'dark_mode'}
                </span>
              </button>

              <button
                type="button"
                className="v4-val-hdr-btn"
                onClick={openSettings}
                aria-label="Configurar impressora e validação"
              >
                <span className="material-symbols-outlined v4-val-cyan-icon" aria-hidden="true">
                  settings
                </span>
                <span>Configurações</span>
              </button>

              <button
                type="button"
                className="v4-val-hdr-btn"
                onClick={() => void handleOperatorExit()}
                aria-label={isExclusiveOperator ? 'Sair e trocar operador' : 'Sair do validador'}
                title={
                  isExclusiveOperator
                    ? 'Sair e trocar operador'
                    : 'Voltar ao gerenciamento do evento'
                }
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  logout
                </span>
                <span>Sair</span>
              </button>
            </div>
          </div>
        </header>

        {/* Main PDV Workspace (5 + 7 cols) */}
        <main className="v4-val-main">
          {/* Left Column: Fast QR Scanner & Code Input (5 cols) */}
          <section className="v4-val-card v4-val-col-left" aria-label="Leitura rápida (PDV)">
            <div className="v4-val-card-head is-between">
              <div className="v4-val-card-title">
                <span className="material-symbols-outlined" aria-hidden="true">
                  qr_code_scanner
                </span>
                <h1>Leitura rápida (PDV)</h1>
              </div>
              <span className={`v4-val-pill ${cameraActive ? 'is-live' : 'is-tonal'}`}>
                {cameraActive ? 'Câmera ativa' : 'Câmera pronta'}
              </span>
            </div>

            {/* Camera Viewfinder */}
            <div className="v4-val-viewfinder">
              <div className="v4-val-reticle">
                {cameraActive ? (
                  <video
                    ref={videoRefDesktop}
                    className="v4-val-video"
                    playsInline
                    muted
                    autoPlay
                  />
                ) : (
                  <span className="material-symbols-outlined v4-val-reticle-icon" aria-hidden="true">
                    qr_code_2
                  </span>
                )}
              </div>
              <p className="v4-val-viewfinder-copy">
                Aproxime o QR Code do comprovante ou utilize um leitor óptico conectado. A validação
                é instantânea.
              </p>
              <div className="v4-val-cam-actions">
                {cameraActive ? (
                  <button type="button" className="v4-val-cam-btn" onClick={stopCamera}>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      videocam_off
                    </span>
                    <span>Desativar câmera</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="v4-val-cam-btn"
                    onClick={() => void startCamera()}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      photo_camera
                    </span>
                    <span>Ativar câmera</span>
                  </button>
                )}
              </div>
              {cameraError && <p className="v4-val-cam-error">{cameraError}</p>}
            </div>

            {/* Instant Barcode / Manual Input */}
            <form onSubmit={handleCodeSubmit} className="v4-val-code-form">
              <div className="v4-val-code-label-row">
                <label htmlFor="pdv-code" className="v4-val-field-label">
                  Código da credencial
                </label>
                <label className="v4-val-fast-check">
                  <input
                    id="fast-validation-toggle"
                    type="checkbox"
                    checked={settings.fastValidation}
                    onChange={(e) =>
                      setSettings((prev) => ({ ...prev, fastValidation: e.target.checked }))
                    }
                  />
                  <span>Validação rápida</span>
                </label>
              </div>
              <div className="v4-val-code-input-row">
                <input
                  id="pdv-code"
                  ref={codeInputRef}
                  type="text"
                  value={codeInput}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Ler ou digitar código..."
                  onChange={(e) => handleCodeChange(e.target.value)}
                  className="v4-val-mono-input"
                />
                <button
                  type="submit"
                  className="v4-val-btn-primary"
                  disabled={validating || !codeInput.trim()}
                >
                  {validating ? 'Validando…' : 'Validar'}
                </button>
              </div>
              <p className="v4-val-hint">
                {settings.fastValidation
                  ? 'Validação rápida ativa: ao ler no leitor óptico, valida na hora sem apertar o botão.'
                  : 'Validação manual: digite ou leia o código e aperte o botão Validar.'}
              </p>
            </form>

            {/* Manual Fallback Search */}
            <div className="v4-val-search-section">
              <label htmlFor="pdv-search" className="v4-val-field-label is-icon">
                <span className="material-symbols-outlined" aria-hidden="true">
                  person_search
                </span>
                <span>Buscar sem QR Code (Nome, e-mail ou matrícula)</span>
              </label>
              <input
                id="pdv-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Digite nome, e-mail, órgão ou protocolo..."
                className="v4-val-text-input"
              />
              {searchQuery.trim() && (
                <div className="v4-val-search-results">
                  {searching ? (
                    <div className="v4-val-search-empty">Buscando inscritos…</div>
                  ) : searchResults.length === 0 ? (
                    <div className="v4-val-search-empty">
                      Nenhum participante inscrito encontrado.
                    </div>
                  ) : (
                    searchResults.map((match) => (
                      <div key={match.registrationId} className="v4-val-search-row">
                        <div className="v4-val-search-copy">
                          <strong>{match.participantName}</strong>
                          <span>
                            {match.organizationCode || match.organizationName} · {match.protocol}
                            {match.checkedIn ? ' · Já presente' : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="v4-val-btn-primary is-sm"
                          disabled={validating}
                          onClick={() => void confirmManualParticipant(match)}
                        >
                          {match.checkedIn ? 'Conferir' : 'Confirmar'}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Right Column: Large PDV Result Display + Badge Label + Recent Scans (7 cols) */}
          <section className="v4-val-col-right" aria-label="Resultado da validação">
            {/* PDV Result Visor */}
            <div
              className={`v4-val-visor ${
                visor.kind === 'valid'
                  ? 'is-valid'
                  : visor.kind === 'already' || visor.kind === 'not_found'
                    ? 'is-error'
                    : 'is-idle'
              }`}
              role="status"
              aria-live="polite"
            >
              <div className="v4-val-visor-top">
                <div className="v4-val-visor-left">
                  <div className="v4-val-visor-icon-wrap">
                    <span
                      className="material-symbols-outlined v4-val-icon-filled"
                      aria-hidden="true"
                    >
                      {visor.kind === 'valid'
                        ? 'check_circle'
                        : visor.kind === 'already' || visor.kind === 'not_found'
                          ? 'error'
                          : 'qr_code_scanner'}
                    </span>
                  </div>
                  <div className="v4-val-visor-titles">
                    <span className="v4-val-visor-status">
                      {visor.kind === 'valid'
                        ? 'ACESSO LIBERADO · PRESENÇA CONFIRMADA'
                        : visor.kind === 'already'
                          ? 'JÁ VALIDADO ANTERIORMENTE'
                          : visor.kind === 'not_found'
                            ? 'SEM INSCRIÇÃO PARA ESTE EVENTO'
                            : 'AGUARDANDO LEITURA · PRONTO PARA CREDENCIAR'}
                    </span>
                    <h2>
                      {visor.kind === 'valid' || visor.kind === 'already'
                        ? visor.participantName
                        : visor.kind === 'not_found'
                          ? 'Credencial não localizada'
                          : summary.event.title}
                    </h2>
                  </div>
                </div>
                <span className="v4-val-visor-time">
                  {visor.kind === 'valid'
                    ? formatTimeFull(visor.attendedAt)
                    : visor.kind === 'already'
                      ? `Entrada às ${formatTimeShort(visor.attendedAt)}`
                      : visor.kind === 'not_found'
                        ? 'Não autorizado'
                        : `${summary.counts.confirmed} inscritos`}
                </span>
              </div>

              <p className="v4-val-visor-msg">
                {visor.kind === 'valid'
                  ? `Check-in registrado com sucesso. Credencial validada para ${summary.event.title}.`
                  : visor.kind === 'already'
                    ? `Este participante já teve sua presença confirmada às ${formatTimeShort(visor.attendedAt)}. Nenhuma nova marcação foi feita.`
                    : visor.kind === 'not_found'
                      ? visor.message
                      : 'Escaneie o QR Code do comprovante do participante ou utilize a busca manual ao lado para confirmar a presença.'}
              </p>

              {activeParticipant && (
                <div className="v4-val-visor-details">
                  <div className="v4-val-kv">
                    <span className="v4-val-kv-label">Órgão / Instituição</span>
                    <span className="v4-val-kv-title">
                      {activeParticipant.organizationCode
                        ? `${activeParticipant.organizationCode} — ${activeParticipant.organizationName}`
                        : activeParticipant.organizationName}
                    </span>
                  </div>
                  <div className="v4-val-kv">
                    <span className="v4-val-kv-label">Cargo</span>
                    <span className="v4-val-kv-val">
                      {activeParticipant.jobTitle || 'Não informado'}
                    </span>
                  </div>
                  <div className="v4-val-kv">
                    <span className="v4-val-kv-label">Protocolo</span>
                    <span className="v4-val-kv-mono">{activeParticipant.protocol}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Adhesive Badge Label Preview & Print Card */}
            {eventPrintsBadge && (
              <div className="v4-val-card">
                <div className="v4-val-card-head is-between">
                  <div className="v4-val-card-title">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      badge
                    </span>
                    <div className="v4-val-badge-head-copy">
                      <h3>Modelo da etiqueta (Crachá)</h3>
                      <span>
                        Impressora: {settings.printer} ({settings.labelSize}) ·{' '}
                        {settings.autoPrint ? 'Impressão automática ativa' : 'Impressão manual'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="v4-val-btn-primary is-sm"
                    disabled={!activeParticipant}
                    onClick={handlePrintCurrentBadge}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      print
                    </span>
                    <span>Imprimir etiqueta</span>
                  </button>
                </div>

                <div className="v4-val-sticker-wrap">
                  <div className="v4-val-sticker">
                    <div className="v4-val-sticker-info">
                      <span className="v4-val-sticker-ev">
                        {summary.event.title.toUpperCase()} · PRGD
                      </span>
                      <strong className="v4-val-sticker-name">
                        {activeParticipant ? activeParticipant.participantName : 'Aguardando leitura'}
                      </strong>
                      <span className="v4-val-sticker-org">
                        {activeParticipant
                          ? activeParticipant.organizationCode
                            ? `${activeParticipant.organizationCode} — ${activeParticipant.organizationName}`
                            : activeParticipant.organizationName
                          : 'Órgão / Secretaria'}
                      </span>
                      <span className="v4-val-sticker-proto">
                        {activeParticipant ? activeParticipant.protocol : 'PRGD-0000-000000'}
                      </span>
                    </div>
                    <div className="v4-val-sticker-qr" aria-label="QR Code da inscrição">
                      {activeParticipant?.qr ? (
                        <img src={activeParticipant.qr} alt="QR Code da credencial" />
                      ) : (
                        <span className="material-symbols-outlined" aria-hidden="true">
                          qr_code_2
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Recent Scans Log */}
            <div className="v4-val-card is-flush">
              <div className="v4-val-recent-head">
                <div className="v4-val-card-title">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    history
                  </span>
                  <h3>Últimas leituras</h3>
                </div>
                <span className="v4-val-recent-meta">Atualização em tempo real</span>
              </div>

              <div className="v4-val-recent-list">
                {recentLog.length === 0 ? (
                  <div className="v4-val-recent-empty">
                    Nenhuma leitura registrada ainda neste evento.
                  </div>
                ) : (
                  recentLog.map((entry) => (
                    <div key={entry.key} className="v4-val-recent-row">
                      <div className="v4-val-recent-copy">
                        <strong>{entry.title}</strong>
                        <span>{entry.subtitle}</span>
                      </div>
                      <div className="v4-val-recent-right">
                        <span className="v4-val-recent-time">{entry.time}</span>
                        <span
                          className={`v4-val-pill ${
                            entry.status === 'valid'
                              ? 'is-tonal'
                              : entry.status === 'already'
                                ? 'is-muted'
                                : 'is-error'
                          }`}
                        >
                          {entry.status === 'valid'
                            ? 'Válido'
                            : entry.status === 'already'
                              ? 'Já presente'
                              : 'Sem inscrição'}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        </main>
      </div>

      {/* ==================== MOBILE CAMERA-FIRST VIEW (<= 768px) ==================== */}
      <div className="v4-val-mobile">
        {/* Top Floating Camera Header */}
        <header className="v4-val-mob-header">
          <div className="v4-val-mob-brand">
            <div className="v4-val-mob-logo">
              <img src={grgdLogo} alt="GRGD" />
            </div>
            <div className="v4-val-mob-brand-copy">
              <span className="v4-val-mob-title">Validador QR</span>
              <span className="v4-val-mob-sub">{summary.event.title}</span>
            </div>
          </div>

          <div className="v4-val-mob-actions">
            <button
              type="button"
              className="v4-val-mob-icon-btn"
              onClick={copyValidatorLink}
              aria-label="Copiar link do validador"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                link
              </span>
            </button>
            <span className="v4-val-mob-count">{presentCount} pres.</span>
            <button
              type="button"
              className="v4-val-mob-icon-btn"
              onClick={() => void handleOperatorExit()}
              aria-label={isExclusiveOperator ? 'Sair e trocar operador' : 'Sair do validador'}
              title={isExclusiveOperator ? 'Sair e trocar operador' : 'Sair'}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                logout
              </span>
            </button>
          </div>
        </header>

        {/* Day Selector & Manual Search Bar */}
        <div className="v4-val-mob-bar">
          {dayOptions.length > 0 ? (
            <div className="v4-val-day-wrap">
              <span className="material-symbols-outlined v4-val-cyan-icon" aria-hidden="true">
                calendar_today
              </span>
              <select
                aria-label="Dia do evento"
                value={selectedDay}
                onChange={(e) => {
                  setSelectedDay(e.target.value);
                  showToast(`Check-in alterado para ${e.target.value}`);
                }}
                className="v4-val-day-select"
              >
                {dayOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <span className="material-symbols-outlined v4-val-day-chevron" aria-hidden="true">
                expand_more
              </span>
            </div>
          ) : (
            <span />
          )}

          <button
            type="button"
            className="v4-val-hdr-btn"
            onClick={() => setMobSearchOpen((v) => !v)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              person_search
            </span>
            <span>Buscar nome/código</span>
          </button>
        </div>

        {/* Collapsible Manual Search & Code Entry Panel */}
        {mobSearchOpen && (
          <div className="v4-val-mob-search-panel">
            <form onSubmit={handleMobileCodeSubmit} className="v4-val-mob-search-row">
              <input
                type="text"
                value={mobCodeInput}
                onChange={(e) => setMobCodeInput(e.target.value)}
                placeholder="Colar código PRGD1: ou protocolo..."
                className="v4-val-mob-input"
              />
              <button
                type="submit"
                className="v4-val-btn-primary is-sm"
                disabled={validating || !mobCodeInput.trim()}
              >
                Validar
              </button>
            </form>

            <div className="v4-val-mob-search-row">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nome, e-mail ou órgão..."
                className="v4-val-mob-input"
              />
              <button
                type="button"
                className="v4-val-mob-close-btn"
                onClick={() => setMobSearchOpen(false)}
                aria-label="Fechar busca"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <div className="v4-val-mob-results">
              {searching ? (
                <div className="v4-val-mob-empty">Buscando…</div>
              ) : searchResults.length === 0 ? (
                <div className="v4-val-mob-empty">
                  {searchQuery.trim()
                    ? 'Nenhum inscrito encontrado.'
                    : 'Digite para buscar participantes confirmados.'}
                </div>
              ) : (
                searchResults.map((match) => (
                  <div key={match.registrationId} className="v4-val-mob-result-row">
                    <div className="v4-val-mob-result-copy">
                      <strong>{match.participantName}</strong>
                      <span>
                        {match.organizationCode || match.organizationName} · {match.protocol}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="v4-val-btn-primary is-sm"
                      disabled={validating}
                      onClick={() => void confirmManualParticipant(match)}
                    >
                      Validar
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Center Open Camera Viewfinder Area */}
        <section className="v4-val-mob-stage" aria-label="Câmera de leitura QR">
          <div className="v4-val-mob-cam-pill">
            <span className={`v4-val-mob-dot${cameraActive ? ' is-on' : ''}`} aria-hidden="true" />
            <span>
              {cameraActive
                ? 'Câmera ativa · Aponte para o QR Code'
                : 'Toque abaixo para ativar a câmera'}
            </span>
          </div>

          <div
            className="v4-val-mob-reticle"
            role="button"
            tabIndex={0}
            onClick={() => {
              if (cameraActive) stopCamera();
              else void startCamera();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (cameraActive) stopCamera();
                else void startCamera();
              }
            }}
            aria-label={cameraActive ? 'Desativar câmera' : 'Ativar câmera para ler QR Code'}
          >
            {cameraActive ? (
              <video ref={videoRefMobile} className="v4-val-video" playsInline muted autoPlay />
            ) : (
              <span className="material-symbols-outlined v4-val-mob-reticle-icon" aria-hidden="true">
                qr_code_2
              </span>
            )}
          </div>

          {cameraError && <p className="v4-val-cam-error">{cameraError}</p>}
        </section>

        {/* Bottom Overlay Result Card */}
        <section className="v4-val-mob-bottom" aria-live="polite">
          <div
            className={`v4-val-mob-result-card ${
              visor.kind === 'valid'
                ? 'is-valid'
                : visor.kind === 'already'
                  ? 'is-already'
                  : visor.kind === 'not_found'
                    ? 'is-notfound'
                    : 'is-idle'
            }`}
          >
            <div className="v4-val-mob-card-top">
              <div className="v4-val-mob-card-left">
                <span className="material-symbols-outlined v4-val-icon-filled" aria-hidden="true">
                  {visor.kind === 'valid'
                    ? 'check_circle'
                    : visor.kind === 'already'
                      ? 'error'
                      : visor.kind === 'not_found'
                        ? 'person_off'
                        : 'qr_code_scanner'}
                </span>
                <div className="v4-val-mob-card-titles">
                  <span className="v4-val-mob-badge">
                    {visor.kind === 'valid'
                      ? 'VALIDADO · PRESENÇA CONFIRMADA'
                      : visor.kind === 'already'
                        ? 'JÁ VALIDADO ANTERIORMENTE'
                        : visor.kind === 'not_found'
                          ? 'NÃO ENCONTRADO'
                          : 'AGUARDANDO LEITURA'}
                  </span>
                  <h1>
                    {visor.kind === 'valid' || visor.kind === 'already'
                      ? visor.participantName
                      : visor.kind === 'not_found'
                        ? 'Participante não inscrito'
                        : 'Pronto para credenciar'}
                  </h1>
                </div>
              </div>
              <span className="v4-val-mob-time">
                {visor.kind === 'valid' || visor.kind === 'already'
                  ? formatTimeShort(visor.attendedAt)
                  : visor.kind === 'not_found'
                    ? 'Inválido'
                    : `${summary.counts.confirmed} inscr.`}
              </span>
            </div>

            <p className="v4-val-mob-detail">
              {visor.kind === 'valid'
                ? [
                    visor.organizationCode || visor.organizationName,
                    visor.jobTitle || null,
                    visor.protocol,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : visor.kind === 'already'
                  ? `${visor.organizationCode || visor.organizationName} · Presença já confirmada às ${formatTimeShort(visor.attendedAt)}`
                  : visor.kind === 'not_found'
                    ? `Código ${visor.inputCode} sem inscrição ativa neste evento`
                    : `${presentLabel} de ${summary.counts.confirmed} inscritos confirmados`}
            </p>
          </div>
        </section>
      </div>

      {/* ==================== SETTINGS MODAL ==================== */}
      {settingsOpen && (
        <div
          className="v4-val-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="val-settings-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSettingsOpen(false);
          }}
        >
          <div className="v4-val-modal">
            <div className="v4-val-modal-head">
              <div className="v4-val-card-title">
                <span className="material-symbols-outlined" aria-hidden="true">
                  print
                </span>
                <h2 id="val-settings-title">Configurações da Impressora e Validador</h2>
              </div>
              <button
                type="button"
                className="v4-val-modal-close"
                onClick={() => setSettingsOpen(false)}
                aria-label="Fechar configurações"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <div className="v4-val-modal-body">
              {eventPrintsBadge && (
                <>
                  <div className="v4-val-form-field">
                    <label htmlFor="printer-select">Impressora de etiquetas adesivas</label>
                    <div className="v4-val-select-box">
                      <select
                        id="printer-select"
                        value={draftPrinter}
                        onChange={(e) => setDraftPrinter(e.target.value)}
                      >
                        <option value="Zebra ZD220">Zebra ZD220 (USB · Térmica)</option>
                        <option value="Elgin L42 Pro">Elgin L42 Pro (USB · Térmica)</option>
                        <option value="Argox OS-214 Plus">Argox OS-214 Plus (USB)</option>
                        <option value="Impressora padrão">Impressora térmica padrão do sistema</option>
                      </select>
                      <span className="material-symbols-outlined" aria-hidden="true">
                        expand_more
                      </span>
                    </div>
                  </div>

                  <div className="v4-val-form-field">
                    <label htmlFor="label-size-select">Tamanho da etiqueta (crachá)</label>
                    <div className="v4-val-select-box">
                      <select
                        id="label-size-select"
                        value={draftSize}
                        onChange={(e) =>
                          setDraftSize(e.target.value as PrinterSettings['labelSize'])
                        }
                      >
                        <option value="60 × 40 mm">60 × 40 mm (Padrão Crachá)</option>
                        <option value="50 × 30 mm">50 × 30 mm (Compacta)</option>
                        <option value="80 × 50 mm">80 × 50 mm (Grande)</option>
                      </select>
                      <span className="material-symbols-outlined" aria-hidden="true">
                        expand_more
                      </span>
                    </div>
                  </div>

                  <label className="v4-val-toggle-card">
                    <div>
                      <strong>Impressão automática ao validar</strong>
                      <span>
                        Imprime a etiqueta (nome, órgão e QR Code) automaticamente na impressora
                        configurada após validar.
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={draftAutoPrint}
                      onChange={(e) => setDraftAutoPrint(e.target.checked)}
                    />
                  </label>
                </>
              )}

              <label className="v4-val-toggle-card">
                <div>
                  <strong>Validação rápida (leitor óptico)</strong>
                  <span>
                    Valida automaticamente ao escanear o QR Code sem precisar apertar o botão
                    Validar.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={draftFastVal}
                  onChange={(e) => setDraftFastVal(e.target.checked)}
                />
              </label>
            </div>

            <div className="v4-val-modal-foot">
              {eventPrintsBadge && (
                <button type="button" className="v4-val-btn-outline" onClick={handleTestPrint}>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    print
                  </span>
                  <span>Testar impressão</span>
                </button>
              )}
              <div className="v4-val-modal-foot-right">
                <button
                  type="button"
                  className="v4-val-btn-ghost"
                  onClick={() => setSettingsOpen(false)}
                >
                  Cancelar
                </button>
                <button type="button" className="v4-val-btn-primary" onClick={saveSettings}>
                  Salvar configurações
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="v4-val-toast" role="status" aria-live="polite">
          <span className="material-symbols-outlined" aria-hidden="true">
            check_circle
          </span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
