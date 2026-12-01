import { useState } from 'react';
import { Ticket } from 'lucide-react';
import { api } from '../api';
import { ErrorNotice } from './Interface';
import type { ReceiptEmailStatus } from '../types';
import RegistrationTicket from './RegistrationTicket';

const emailLabels: Record<ReceiptEmailStatus, string> = {
  pending: 'E-mail na fila',
  sending: 'Enviando e-mail…',
  sent: 'E-mail enviado',
  failed: 'Falha no envio do e-mail',
  unavailable: 'E-mail de acesso indisponível',
};

export default function RegistrationReceiptActions({
  id,
  scope,
  emailEnabled = false,
  status = null,
  onQueued,
}: {
  id: string;
  scope: 'mine' | 'management';
  emailEnabled?: boolean;
  status?: ReceiptEmailStatus | null;
  onQueued?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showTicket, setShowTicket] = useState(false);
  const path =
    (scope === 'mine' ? '/api/minhas-inscricoes/' : '/api/inscricoes/') + id + '/comprovante';
  async function resend() {
    setBusy(true);
    setError('');
    try {
      await api(path + '/reenviar', {});
      onQueued?.();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {scope === 'mine' && (
        <button className="secondary" type="button" onClick={() => setShowTicket(true)}>
          <Ticket size={16} aria-hidden="true" /> Comprovante de inscrição
        </button>
      )}
      {showTicket && <RegistrationTicket path={path} onClose={() => setShowTicket(false)} />}
      {emailEnabled && (
        <div className="registration-receipt-email">
          {status && <small role="status">{emailLabels[status]}</small>}
          <button
            type="button"
            className="text-button"
            disabled={busy || status === 'pending' || status === 'sending'}
            onClick={() => void resend()}
          >
            {busy ? 'Solicitando…' : 'Reenviar comprovante'}
          </button>
          <ErrorNotice message={error} />
        </div>
      )}
    </>
  );
}
