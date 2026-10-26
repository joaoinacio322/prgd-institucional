import { useEffect, useState } from 'react';
import { api } from '../api';
import { ErrorNotice, formatDate } from './Interface';
type State = {
  state: string;
  confirmedAt: string | null;
  opensAt: string | null;
  closesAt: string | null;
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
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  minLength={6}
                  maxLength={32}
                  pattern={'[A-Za-z0-9\\-]{6,32}'}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  required
                />
              </label>
              <p className="field-help">
                Informe o código divulgado pela organização deste evento. A confirmação será feita
                somente para você.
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
              {state.state === 'waiting'
                ? 'Confirmação de presença a partir de ' + formatDate(state.opensAt!) + '.'
                : state.state === 'closed'
                  ? 'Presença não confirmada. O período de confirmação foi encerrado.'
                  : state.state === 'unconfigured'
                    ? 'A organização ainda não liberou a confirmação de presença.'
                    : 'Confirmação de presença indisponível.'}
            </p>
            {['waiting', 'unconfigured'].includes(state.state) && (
              <button className="text-button" type="button" onClick={() => void refresh()}>
                Atualizar presença
              </button>
            )}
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
