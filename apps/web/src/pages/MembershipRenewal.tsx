import { DateInput } from '../components/LocalizedInputs';
import { useState } from 'react';
import { api, ApiError } from '../api';
import type { Grant, Session } from '../types';
import { Modal, Form, ErrorNotice, formatDate, roleLabel } from '../components/Interface';
import Reauthentication from '../components/Reauthentication';
export default function MembershipRenewal({
  grant,
  authMode,
  onClose,
  onRenewed,
}: {
  grant: Grant;
  authMode: Session['authMode'];
  onClose: () => void;
  onRenewed: () => void;
}) {
  const [validUntil, setUntil] = useState(''),
    [reason, setReason] = useState(''),
    [review, setReview] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [reauth, setReauth] = useState(false);
  async function save() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/vinculos/' + grant.id + '/renovar', {
        expectedValidUntil: grant.valid_until,
        validUntil: new Date(validUntil).toISOString(),
        reason: reason.trim(),
      });
      onRenewed();
    } catch (e) {
      setError((e as Error).message);
      setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={review ? 'Confirmar renovação do vínculo' : 'Renovar vínculo'}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <ErrorNotice message={error} />
      <Reauthentication needed={reauth} authMode={authMode} />
      <dl className="permission-summary">
        <dt>Pessoa</dt>
        <dd>{grant.full_name}</dd>
        <dt>Perfil e abrangência</dt>
        <dd>
          {roleLabel[grant.role]} ·{' '}
          {grant.role === 'manager'
            ? grant.organization_name + ' · ' + (grant.sector_name || 'Todos os setores')
            : 'Todos os órgãos'}
        </dd>
        <dt>Validade anterior</dt>
        <dd>{grant.valid_until ? formatDate(grant.valid_until) : 'Sem vencimento'}</dd>
      </dl>
      <p className="field-help">
        O vínculo antigo será encerrado e preservado no histórico. O sucessor terá o mesmo perfil,
        órgão e setor, começando agora. A pessoa deverá selecionar o novo vínculo ao retomar o
        acesso.
      </p>
      {review ? (
        <>
          <dl className="permission-summary">
            <dt>Nova validade</dt>
            <dd>{formatDate(new Date(validUntil).toISOString())}</dd>
            <dt>Motivo</dt>
            <dd>{reason}</dd>
          </dl>
          <div className="form-actions">
            <button className="secondary" disabled={busy} onClick={() => setReview(false)}>
              Voltar e ajustar
            </button>
            <button className="primary" disabled={busy} onClick={save}>
              {busy ? 'Renovando…' : 'Confirmar renovação'}
            </button>
          </div>
        </>
      ) : (
        <Form
          busy={busy}
          submitLabel="Revisar renovação"
          onSubmit={async () => {
            const d = new Date(validUntil);
            if (
              !Number.isFinite(d.getTime()) ||
              d <= new Date() ||
              d <= new Date(grant.valid_until!)
            ) {
              setError('Informe uma validade futura e posterior à anterior.');
              return;
            }
            setError('');
            setReview(true);
          }}
        >
          <label>
            Nova validade
            <DateInput
              withTime
              required
              value={validUntil}
              onValueChange={(next) => setUntil(next)}
            />
          </label>
          <label>
            Motivo da renovação
            <textarea
              required
              minLength={3}
              maxLength={300}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        </Form>
      )}
    </Modal>
  );
}
