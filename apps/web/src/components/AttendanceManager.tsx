import { useEffect, useState } from 'react';
import { api } from '../api';
import { Modal, ErrorNotice, Form, inputValue, formatDate } from './Interface';
type Settings = {
  version: number;
  opens_at: string;
  closes_at: string;
  finalized_at: string | null;
};
type Data = {
  event: { title: string; starts_at: string; status: string };
  settings: Settings | null;
  present: number;
};
function localDate(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export default function AttendanceManager({
  eventId,
  onClose,
}: {
  eventId: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [code, setCode] = useState(''),
    [ending, setEnding] = useState(false),
    [revision, setRevision] = useState(0);
  async function load() {
    setData(await api<Data>('/api/eventos/' + eventId + '/presenca'));
  }
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, [eventId]);
  async function save(f: FormData) {
    if (!data || busy) return;
    setBusy(true);
    setError('');
    setCode('');
    try {
      const result = await api<{ code: string }>(
        '/api/eventos/' + eventId + '/presenca/configurar',
        {
          expectedVersion: data.settings?.version ?? 0,
          opensAt: new Date(inputValue(f, 'opens')).toISOString(),
          closesAt: new Date(inputValue(f, 'closes')).toISOString(),
          ...(inputValue(f, 'code') ? { code: inputValue(f, 'code') } : {}),
          reason: inputValue(f, 'reason'),
        },
      );
      setCode(result.code);
      await load();
      setRevision((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function end(f: FormData) {
    if (!data?.settings || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/eventos/' + eventId + '/presenca/encerrar', {
        expectedVersion: data.settings.version,
        reason: inputValue(f, 'reason'),
      });
      setCode('');
      setEnding(false);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const closed =
    data?.settings &&
    (data.settings.finalized_at || new Date(data.settings.closes_at).getTime() <= Date.now());
  return (
    <Modal title="Gerenciar presença" onClose={() => !busy && onClose()}>
      <ErrorNotice message={error} />
      {!data ? (
        <p role="status">Carregando configuração…</p>
      ) : (
        <>
          <h3>{data.event.title}</h3>
          <p>{data.present} presença(s) confirmada(s).</p>
          {code && (
            <div className="attendance-code notice success" role="status">
              <span>Código de presença</span>
              <strong>{code}</strong>
              <span>
                Guarde e divulgue aos participantes no evento. O código será exibido apenas nesta
                tela após a geração.
              </span>
            </div>
          )}
          {closed ? (
            <p className="notice">
              Período de presença encerrado. Consulte o relatório consolidado em Inscrições →
              Relatório de presença.
            </p>
          ) : ending ? (
            <>
              <p className="notice">
                Ao encerrar, o código deixará de funcionar e os inscritos sem confirmação serão
                considerados ausentes. Esta ação é definitiva.
              </p>
              <Form busy={busy} onSubmit={end} submitLabel="Encerrar e consolidar relatório">
                <label>
                  Motivo do encerramento
                  <textarea name="reason" minLength={5} maxLength={500} required />
                </label>
              </Form>
              <button className="secondary" disabled={busy} onClick={() => setEnding(false)}>
                Voltar à configuração
              </button>
            </>
          ) : ['draft', 'cancelled'].includes(data.event.status) ? (
            <p className="notice">Publique um evento válido para liberar a presença.</p>
          ) : (
            <>
              <p className="field-help">
                Defina quando os inscritos poderão confirmar a própria presença. Horários no fuso
                deste computador. Ao salvar novamente, o código anterior deixa de funcionar e as
                presenças registradas são preservadas.
              </p>
              {data.settings && (
                <p className="field-help">
                  Período atual: {formatDate(data.settings.opens_at)} até{' '}
                  {formatDate(data.settings.closes_at)}.
                </p>
              )}
              <Form
                key={revision}
                busy={busy}
                onSubmit={save}
                submitLabel={
                  data.settings
                    ? 'Gerar novo código e salvar período'
                    : 'Gerar código e liberar presença'
                }
              >
                <div className="form-grid">
                  <label>
                    Abertura da presença
                    <input
                      name="opens"
                      type="datetime-local"
                      defaultValue={localDate(data.settings?.opens_at ?? data.event.starts_at)}
                      required
                    />
                  </label>
                  <label>
                    Encerramento da presença
                    <input
                      name="closes"
                      type="datetime-local"
                      defaultValue={localDate(
                        data.settings?.closes_at ??
                          new Date(
                            new Date(data.event.starts_at).getTime() + 14400000,
                          ).toISOString(),
                      )}
                      required
                    />
                  </label>
                </div>
                <label>
                  Código personalizado (opcional)
                  <input
                    name="code"
                    minLength={6}
                    maxLength={32}
                    pattern={'[A-Za-z0-9\\-]{6,32}'}
                    autoComplete="off"
                    placeholder="Deixe vazio para gerar automaticamente"
                  />
                </label>
                <p className="field-help">
                  De 6 a 32 letras, números ou hífens. Cada código funciona somente neste evento.
                </p>
                <label>
                  Motivo da configuração
                  <textarea name="reason" required minLength={5} maxLength={500} />
                </label>
              </Form>
              {data.settings && (
                <button
                  className="text-button danger"
                  disabled={
                    busy ||
                    new Date(data.event.starts_at).getTime() > Date.now() ||
                    new Date(data.settings.opens_at).getTime() > Date.now()
                  }
                  onClick={() => {
                    setError('');
                    setEnding(true);
                  }}
                >
                  Encerrar presença antecipadamente
                </button>
              )}
            </>
          )}
        </>
      )}
    </Modal>
  );
}
