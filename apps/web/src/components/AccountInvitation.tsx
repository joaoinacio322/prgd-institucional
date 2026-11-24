import { useState } from 'react';
import { api, ApiError } from '../api';
import { ErrorNotice, Form, inputValue, ProtectedModal } from './Interface';
import Reauthentication from './Reauthentication';
import type { Session } from '../types';

export default function AccountInvitation({
  authMode,
  stakeholder,
  resend,
  onClose,
  onSaved,
}: {
  authMode: Session['authMode'];
  stakeholder?: { id: string; name: string };
  resend?: { id: string; email: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reauth, setReauth] = useState(false);
  async function submit(data: FormData) {
    setBusy(true);
    setError('');
    setReauth(false);
    try {
      const email = inputValue(data, 'email');
      await api(
        '/api/contas/convites',
        resend
          ? { mode: 'resend', personId: resend.id }
          : stakeholder
            ? { mode: 'stakeholder', stakeholderId: stakeholder.id, email }
            : { mode: 'new', name: inputValue(data, 'name'), email },
      );
      onSaved();
    } catch (e) {
      setReauth(e instanceof ApiError && e.status === 428);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ProtectedModal
      title={
        resend ? 'Reenviar convite' : stakeholder ? 'Convidar para o PRGD' : 'Criar usuário padrão'
      }
      busy={busy}
      onClose={onClose}
    >
      {stakeholder && <p>{stakeholder.name}</p>}
      <ErrorNotice message={error} />
      <Reauthentication needed={reauth} authMode={authMode} />
      <Form
        busy={busy}
        onSubmit={submit}
        submitLabel={resend ? 'Reenviar código' : 'Enviar convite'}
      >
        {!resend && !stakeholder && (
          <label>
            Nome completo
            <input name="name" required minLength={3} maxLength={150} />
          </label>
        )}
        {resend ? (
          <p>Será enviado um novo código para {resend.email}.</p>
        ) : (
          <label>
            E-mail
            <input name="email" type="email" required maxLength={254} />
          </label>
        )}
        <small className="field-help">
          O código provisório de oito dígitos é enviado por e-mail e vale por 24 horas.
        </small>
      </Form>
    </ProtectedModal>
  );
}
