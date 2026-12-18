import { DateInput, localDateTimeInputValue } from './LocalizedInputs';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ErrorNotice, formatDate, inputValue } from './Interface';
import V4Dialog from './V4Dialog';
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
    <V4Dialog
      title="Gerenciar presença"
      icon="qr_code_2"
      size="md"
      busy={busy}
      onClose={() => !busy && onClose()}
    >
      <ErrorNotice message={error} />
      {!data ? (
        <p role="status" className="v4-dialog-note">
          Carregando configuração…
        </p>
      ) : (
        <>
          <div className="v4-dialog-kv-box">
            <strong style={{ fontSize: '15px' }}>{data.event.title}</strong>
            <span className="v4-dialog-note">{data.present} presença(s) confirmada(s).</span>
          </div>
          {generated && (
            <div className="v4-info-banner" role="status">
              <span className="material-symbols-outlined" aria-hidden="true">
                check_circle
              </span>
              <span>
                Código rotativo gerado. Abra a tela de projeção para exibir o QR Code e o código de
                seis dígitos.
              </span>
            </div>
          )}
          {data.settings?.code_mode === 'rotating' && !closed && (
            <div>
              <a
                className="v4-btn-primary"
                href={'/?projetarPresenca=' + eventId}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  open_in_new
                </span>
                <span>Abrir tela de projeção</span>
              </a>
            </div>
          )}
          {closed ? (
            <div className="v4-info-banner">
              <span className="material-symbols-outlined" aria-hidden="true">
                event_available
              </span>
              <span>
                Período de presença encerrado. Consulte o relatório consolidado em Inscrições →
                Relatório de presença.
              </span>
            </div>
          ) : ending ? (
            <>
              <div className="v4-dialog-alert-danger">
                <span className="material-symbols-outlined" aria-hidden="true">
                  warning
                </span>
                <span>
                  Ao encerrar, o código deixará de funcionar e os inscritos sem confirmação serão
                  considerados ausentes. Esta ação é definitiva.
                </span>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void end(new FormData(e.currentTarget));
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
              >
                <div className="v4-form-field">
                  <label htmlFor="v4-att-end-reason">Motivo do encerramento</label>
                  <textarea
                    id="v4-att-end-reason"
                    className="v4-field-input"
                    name="reason"
                    minLength={5}
                    maxLength={500}
                    rows={2}
                    required
                    disabled={busy}
                  />
                </div>
                <div className="v4-dialog-actions">
                  <button
                    type="button"
                    className="v4-btn-secondary"
                    disabled={busy}
                    onClick={() => setEnding(false)}
                  >
                    Voltar à configuração
                  </button>
                  <button type="submit" className="v4-btn-danger-solid" disabled={busy}>
                    {busy ? 'Encerrando…' : 'Encerrar e consolidar relatório'}
                  </button>
                </div>
              </form>
            </>
          ) : ['draft', 'cancelled'].includes(data.event.status) ? (
            <div className="v4-info-banner">
              <span className="material-symbols-outlined" aria-hidden="true">
                info
              </span>
              <span>Publique um evento válido para liberar a presença.</span>
            </div>
          ) : (
            <>
              <p className="v4-dialog-note">
                Defina quando os inscritos poderão confirmar a própria presença. Horários no fuso
                deste computador. O código de seis dígitos muda a cada 30 segundos. Ao gerar
                novamente, o código anterior deixa de funcionar e as presenças registradas são
                preservadas.
              </p>
              {data.settings && (
                <div className="v4-info-banner">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    schedule
                  </span>
                  <span>
                    Período atual: {formatDate(data.settings.opens_at)} até{' '}
                    {formatDate(data.settings.closes_at)}.
                  </span>
                </div>
              )}
              <div>
                <button
                  type="button"
                  className="v4-btn-secondary"
                  onClick={() => setReleaseNow((v) => !v)}
                >
                  {releaseNow ? 'Usar horário programado' : 'Liberar presença agora'}
                </button>
              </div>
              {releaseNow && (
                <div className="v4-info-banner">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    bolt
                  </span>
                  <span>
                    Ao salvar, a confirmação será liberada imediatamente, inclusive antes do início do
                    evento. Informe o motivo e confirme no botão abaixo.
                  </span>
                </div>
              )}
              <form
                key={revision}
                onSubmit={(e) => {
                  e.preventDefault();
                  void save(new FormData(e.currentTarget));
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
              >
                <div className="v4-modal-grid-2">
                  <div className="v4-form-field">
                    <label htmlFor="v4-att-opens">Abertura da presença</label>
                    <DateInput
                      id="v4-att-opens"
                      className="v4-field-input"
                      name="opens"
                      withTime
                      defaultValue={localDateTimeInputValue(
                        data.settings?.opens_at ?? data.event.starts_at,
                      )}
                      required
                    />
                  </div>
                  <div className="v4-form-field">
                    <label htmlFor="v4-att-closes">Encerramento da presença</label>
                    <DateInput
                      id="v4-att-closes"
                      className="v4-field-input"
                      name="closes"
                      withTime
                      defaultValue={localDateTimeInputValue(
                        data.settings?.closes_at ??
                          data.event.ends_at ??
                          new Date(
                            new Date(data.event.starts_at).getTime() + 14400000,
                          ).toISOString(),
                      )}
                      required
                    />
                  </div>
                </div>
                <p className="v4-dialog-note">
                  O QR Code permanece fixo para o evento. O código numérico renova automaticamente a
                  cada 30 segundos na tela de projeção.
                </p>
                <div className="v4-form-field">
                  <label htmlFor="v4-att-reason">Motivo da configuração</label>
                  <textarea
                    id="v4-att-reason"
                    className="v4-field-input"
                    name="reason"
                    rows={2}
                    required
                    minLength={5}
                    maxLength={500}
                    disabled={busy}
                  />
                </div>
                <div className="v4-dialog-actions">
                  {data.settings && (
                    <button
                      type="button"
                      className="v4-btn-danger-outline"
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
                  <button type="submit" className="v4-btn-primary" disabled={busy}>
                    {busy
                      ? 'Salvando…'
                      : releaseNow
                        ? 'Confirmar liberação imediata'
                        : data.settings?.code_mode === 'rotating'
                          ? 'Salvar período e reiniciar código'
                          : 'Gerar código do evento'}
                  </button>
                </div>
              </form>
            </>
          )}
        </>
      )}
    </V4Dialog>
  );
}
