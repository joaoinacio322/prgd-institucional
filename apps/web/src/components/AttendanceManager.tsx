import { useEffect, useState } from 'react';
import { api } from '../api';
import { Modal, ErrorNotice, Form, inputValue, formatDate } from './Interface';
type Settings = {
  version: number;
  opens_at: string;
  closes_at: string;
  finalized_at: string | null;
  code_mode: 'static' | 'rotating';
};
type Data = {
  event: { title: string; starts_at: string; ends_at?: string | null; status: string };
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
  onGenerated,
}: {
  eventId: string;
  onClose: () => void;
  onGenerated?: () => void;
}) {
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [releaseNow, setReleaseNow] = useState(false),
    [generated, setGenerated] = useState(false),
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
    setGenerated(false);
    try {
      await api('/api/eventos/' + eventId + '/presenca/configurar', {
        expectedVersion: data.settings?.version ?? 0,
        opensAt: new Date(inputValue(f, 'opens')).toISOString(),
        closesAt: new Date(inputValue(f, 'closes')).toISOString(),
        reason: inputValue(f, 'reason'),
        releaseNow,
      });
      setGenerated(true);
      await load();
      setRevision((v) => v + 1);
      onGenerated?.();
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
      setGenerated(false);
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
    (data.settings.finalized_at ||
      new Date(data.settings.closes_at).getTime() <= Date.now() ||
      Boolean(data.event.ends_at && new Date(data.event.ends_at).getTime() <= Date.now()));
  return (
    <Modal title="Gerenciar presença" onClose={() => !busy && onClose()}>
      <ErrorNotice message={error} />
      {!data ? (
        <p role="status">Carregando configuração…</p>
      ) : (
        <>
          <h3>{data.event.title}</h3>
          <p>{data.present} presença(s) confirmada(s).</p>
          {generated && (
            <p className="notice success">
              Código rotativo gerado. Abra a tela de projeção para exibir o QR Code e o código de
              seis dígitos.
            </p>
          )}
          {data.settings?.code_mode === 'rotating' && !closed && (
            <a
              className="primary attendance-project-link"
              href={'/?projetarPresenca=' + eventId}
              target="_blank"
              rel="noopener noreferrer"
            >
              Abrir tela de projeção
            </a>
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
                deste computador. O código de seis dígitos muda a cada 30 segundos. Ao gerar
                novamente, o código anterior deixa de funcionar e as presenças registradas são
                preservadas.
              </p>
              {data.settings && (
                <p className="field-help">
                  Período atual: {formatDate(data.settings.opens_at)} até{' '}
                  {formatDate(data.settings.closes_at)}.
                </p>
              )}
              <button type="button" className="secondary" onClick={() => setReleaseNow((v) => !v)}>
                Liberar presença agora
              </button>
              {releaseNow && (
                <p className="notice">
                  Ao salvar, a confirmação será liberada imediatamente, inclusive antes do início do
                  evento. Informe o motivo e confirme no botão abaixo.
                </p>
              )}
              <Form
                key={revision}
                busy={busy}
                onSubmit={save}
                submitLabel={
                  releaseNow
                    ? 'Confirmar liberação imediata'
                    : data.settings?.code_mode === 'rotating'
                      ? 'Salvar período e reiniciar código'
                      : 'Gerar código do evento'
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
                          data.event.ends_at ??
                          new Date(
                            new Date(data.event.starts_at).getTime() + 14400000,
                          ).toISOString(),
                      )}
                      required
                    />
                  </label>
                </div>
                <p className="field-help">
                  O QR Code permanece fixo para o evento. O código numérico renova automaticamente a
                  cada 30 segundos na tela de projeção.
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
