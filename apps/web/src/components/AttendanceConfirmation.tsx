import { useEffect, useState } from 'react';
import { api } from '../api';
import { ErrorNotice, formatDate } from './Interface';
type State = {
  state: string;
  confirmedAt: string | null;
  opensAt: string | null;
  closesAt: string | null;
  codeMode: 'static' | 'rotating';
};
export default function AttendanceConfirmation({
  registrationId,
  onConfirmed,
}: {
  registrationId: string;
  onConfirmed?: () => void;
}) {
  const [state, setState] = useState<State | null>(null),
    [enter, setEnter] = useState(false),
    [code, setCode] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function refresh() {
    setError('');
    try {
      setState(await api<State>('/api/minhas-inscricoes/' + registrationId + '/presenca'));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    let active = true;
    setState(null);
    setEnter(false);
    setCode('');
    setError('');
    api<State>('/api/minhas-inscricoes/' + registrationId + '/presenca')
      .then((s) => active && setState(s))
      .catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [registrationId]);
  const waiting = ['waiting', 'unconfigured', 'paused', 'outside_day'].includes(state?.state ?? '');
  useEffect(() => {
    if (!waiting) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const result = await api<State>('/api/minhas-inscricoes/' + registrationId + '/presenca');
        if (active) setState(result);
      } catch {
        // A próxima consulta verifica novamente se a confirmação foi liberada.
      }
      if (active) timer = setTimeout(check, 5000);
    }
    timer = setTimeout(check, 5000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [registrationId, waiting]);
  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await api<{ confirmedAt: string }>(
        '/api/minhas-inscricoes/' + registrationId + '/presenca',
        { code: code.trim() },
      );
      setState((s) => ({
        state: 'present',
        confirmedAt: r.confirmedAt,
        opensAt: s?.opensAt ?? null,
        closesAt: s?.closesAt ?? null,
        codeMode: s?.codeMode ?? 'rotating',
      }));
      setCode('');
      setEnter(false);
      onConfirmed?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="attendance-confirmation">
      <ErrorNotice message={error} />
      {!state && !error && <p role="status">Consultando presença…</p>}
      {state?.state === 'present' ? (
        <p className="notice success">Presença confirmada em {formatDate(state.confirmedAt!)}.</p>
      ) : state?.state === 'available' ? (
        <>
          {!enter ? (
            <button className="primary" type="button" onClick={() => setEnter(true)}>
              Confirmar presença
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void confirm();
              }}
            >
              <label>
                Código de presença
                <input
                  aria-label="Código de presença"
                  value={code}
                  onChange={(e) =>
                    setCode(
                      state.codeMode === 'rotating'
                        ? e.target.value.replace(/\D/g, '').slice(0, 6)
                        : e.target.value.toUpperCase(),
                    )
                  }
                  minLength={6}
                  maxLength={state.codeMode === 'rotating' ? 6 : 32}
                  inputMode={state.codeMode === 'rotating' ? 'numeric' : 'text'}
                  pattern={state.codeMode === 'rotating' ? '[0-9]{6}' : '[A-Za-z0-9\\-]{6,32}'}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  required
                />
              </label>
              <p className="field-help">
                {state.codeMode === 'rotating'
                  ? 'Informe os seis dígitos exibidos na apresentação. O código muda a cada 30 segundos.'
                  : 'Informe o código divulgado pela organização deste evento.'}{' '}
                A confirmação será feita somente para você.
              </p>
              <div className="form-actions">
                <button
                  className="secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEnter(false);
                    setCode('');
                  }}
                >
                  Voltar
                </button>
                <button className="primary" disabled={busy}>
                  {busy ? 'Confirmando…' : 'Validar código e confirmar presença'}
                </button>
              </div>
            </form>
          )}
          <small>Disponível até {formatDate(state.closesAt!)}.</small>
        </>
      ) : (
        state && (
          <>
            <p className="field-help">
              {state.state === 'outside_day'
                ? 'O botão de confirmar presença aparece somente no dia do evento.'
                : state.state === 'paused'
                  ? 'A organização desativou temporariamente a confirmação de presença.'
                  : state.state === 'waiting'
                    ? 'Confirmação de presença a partir de ' + formatDate(state.opensAt!) + '.'
                    : state.state === 'closed'
                      ? 'Presença não confirmada. O período de confirmação foi encerrado.'
                      : state.state === 'unconfigured'
                        ? 'A organização ainda não liberou a confirmação de presença.'
                        : 'Confirmação de presença indisponível.'}
            </p>
          </>
        )
      )}
      {!state && error && (
        <button className="text-button" type="button" onClick={() => void refresh()}>
          Tentar novamente
        </button>
      )}
    </div>
  );
}
