import { useRef, useState, type FormEvent } from 'react';
import { ScanLine, Ticket } from 'lucide-react';
import { api } from '../api';
import { Empty, ErrorNotice } from '../components/Interface';
import type { Event } from '../types';

export default function EventCredentialing({
  event,
  onConfigure,
  onPresenceButtonChange,
}: {
  event: Event;
  onConfigure: () => void;
  onPresenceButtonChange: (enabled: boolean) => void;
}) {
  const path = '/api/eventos/' + event.id;
  const enabled = event.status === 'open' && event.lifecycle !== 'finished';
  const individual = Boolean(event.ticket_check_in_enabled);
  const rotating = event.rotating_attendance_enabled !== false;
  const input = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [verified, setVerified] = useState<{ participant: string; eventTitle: string }>();
  const [ticketError, setTicketError] = useState('');
  const [starting, setStarting] = useState(false);
  const [qrError, setQrError] = useState('');
  const [presenceButton, setPresenceButton] = useState(event.presence_button_enabled !== false);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState('');

  async function verify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!code.trim() || checking) return;
    setChecking(true);
    setTicketError('');
    setVerified(undefined);
    try {
      setVerified(await api(path + '/credenciamento/verificar', { code: code.trim() }));
    } catch (cause) {
      setTicketError((cause as Error).message);
    } finally {
      setCode('');
      setChecking(false);
      input.current?.focus();
    }
  }

  async function togglePresenceButton() {
    if (switching) return;
    setSwitching(true);
    setSwitchError('');
    try {
      const result = await api<{ enabled: boolean }>(path + '/presenca/botao', {
        enabled: !presenceButton,
      });
      setPresenceButton(result.enabled);
      onPresenceButtonChange(result.enabled);
    } catch (cause) {
      setSwitchError((cause as Error).message);
    } finally {
      setSwitching(false);
    }
  }

  async function project() {
    setStarting(true);
    setQrError('');
    try {
      await api(path + '/presenca/iniciar-projecao', {});
      window.location.assign(
        '/?projetarPresenca=' + event.id + '#eventos/' + event.id + '/credenciamento',
      );
    } catch (cause) {
      setQrError((cause as Error).message);
      setStarting(false);
    }
  }

  return (
    <section className="event-organizer-overview" aria-label="Credenciamento">
      <div className="section-heading">
        <h2>Credenciamento</h2>
        <button className="secondary" type="button" onClick={onConfigure}>
          Configuração
        </button>
      </div>
      {!individual && !rotating && <Empty>Este evento está configurado sem credenciamento.</Empty>}
      {(individual || rotating) && !enabled && (
        <p className="field-help">
          As ferramentas ficam disponíveis enquanto o evento está publicado e ativo.
        </p>
      )}
      <div className="event-planning">
        {individual && (
          <section>
            <h3>
              <Ticket size={19} aria-hidden="true" /> Credenciamento individual
            </h3>
            <p>Leia o QR Code com um leitor ou cole o código do ingresso digital.</p>
            <form className="event-credentialing-form" onSubmit={(e) => void verify(e)}>
              <label>
                Código do ingresso
                <input
                  ref={input}
                  value={code}
                  maxLength={64}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={!enabled}
                  readOnly={checking}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
              <button
                className="primary"
                type="submit"
                disabled={!enabled || checking || !code.trim()}
              >
                {checking ? 'Conferindo…' : 'Conferir inscrição'}
              </button>
            </form>
            <ErrorNotice message={ticketError} />
            {verified && (
              <div className="notice success" role="status">
                <strong>Inscrição confirmada</strong>
                <div>
                  {verified.participant} · {verified.eventTitle}
                </div>
              </div>
            )}
          </section>
        )}
        {rotating && (
          <section>
            <h3>
              <ScanLine size={19} aria-hidden="true" /> Confirmação de presença
            </h3>
            <p>Projete o QR Code do evento. O código numérico muda a cada 30 segundos.</p>
            <div className="event-presence-switch-row">
              <div>
                <strong>Habilitar botão de confirmar presença</strong>
                <p>
                  O botão aparece para participantes inscritos somente no dia do evento, no horário
                  de Recife.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                className="event-presence-switch"
                aria-label="Habilitar botão de confirmar presença"
                aria-checked={presenceButton}
                disabled={switching}
                onClick={() => void togglePresenceButton()}
              >
                <span aria-hidden="true" />
              </button>
            </div>
            <ErrorNotice message={switchError} />
            <p className="field-help" role="status">
              {presenceButton ? 'Botão ligado' : 'Botão desligado'} · A equipe pode alterar esta
              opção a qualquer momento.
            </p>
            <button
              className="primary"
              type="button"
              disabled={!enabled || starting}
              onClick={() => void project()}
            >
              <ScanLine size={17} aria-hidden="true" />
              {starting ? 'Gerando QR…' : 'Gerar QR de presença'}
            </button>
            <ErrorNotice message={qrError} />
          </section>
        )}
      </div>
    </section>
  );
}
