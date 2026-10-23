import { useState } from 'react';
import { api, ApiError } from '../api';
import type { AccessSession, Session } from '../types';
import {
  Form,
  Modal,
  ErrorNotice,
  Success,
  Empty,
  formatDate,
  roleLabel,
  inputValue,
} from '../components/Interface';
import { usePagedSearch } from '../components/usePagedSearch';
import Reauthentication from '../components/Reauthentication';
export default function Sessions({
  authMode,
  onCurrentEnded,
  account,
}: {
  authMode: Session['authMode'];
  onCurrentEnded?: () => Promise<void>;
  account?: { id: string; name: string; self: boolean };
}) {
  const [revision, setRevision] = useState(0),
    [target, setTarget] = useState<AccessSession | 'others' | 'all' | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [reauth, setReauth] = useState(false);
  const result = usePagedSearch<AccessSession>(
    account ? '/api/contas/' + account.id + '/sessoes' : '/api/sessoes',
    revision,
  );
  function open(t: typeof target) {
    setTarget(t);
    setError('');
    setSuccess('');
    setReauth(false);
  }
  async function end(data: FormData) {
    if (!target || busy) return;
    setBusy(true);
    setError('');
    try {
      const path =
        target === 'all'
          ? '/api/contas/' + account!.id + '/sessoes/encerrar'
          : target === 'others'
            ? '/api/sessoes/outras/encerrar'
            : '/api/sessoes/' + target.id + '/encerrar';
      const r = await api<{ currentSession?: boolean; closedSessions?: number }>(
        path,
        target === 'all' ? { reason: inputValue(data, 'reason') } : {},
      );
      setTarget(null);
      setRevision((v) => v + 1);
      setSuccess(
        r.currentSession
          ? 'Sessão encerrada.'
          : `${r.closedSessions ?? 1} sessão(ões) encerrada(s). A conta e os vínculos foram preservados.`,
      );
      if (r.currentSession && onCurrentEnded) await onCurrentEnded();
    } catch (e) {
      setError((e as Error).message);
      setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {!account && (
        <div className="section-heading">
          <div>
            <span className="eyebrow">SEU ACESSO</span>
            <h1>Minhas sessões</h1>
            <p>
              Confira as entradas registradas no PRGD e encerre as que não precisam continuar
              abertas.
            </p>
          </div>
        </div>
      )}
      {account && (
        <p>
          Sessões registradas para <strong>{account.name}</strong>.
        </p>
      )}
      <p className="field-help">
        Os horários mostram entradas ainda não expiradas; não indicam atividade em tempo real.
        Encerrar uma sessão atua no PRGD. A sessão no serviço de identidade pode continuar aberta.
      </p>
      <Success message={success} />
      {!target && <ErrorNotice message={error} />}
      <div className="membership-actions session-actions">
        <button className="secondary" onClick={() => setRevision((v) => v + 1)}>
          Atualizar sessões
        </button>
        {!account ? (
          <button className="secondary" onClick={() => open('others')}>
            Encerrar outras sessões
          </button>
        ) : !account.self ? (
          <button className="secondary" onClick={() => open('all')}>
            Encerrar todas as sessões
          </button>
        ) : (
          <span className="field-help">Use Minhas sessões para gerenciar a própria conta.</span>
        )}
      </div>
      <ErrorNotice message={result.error} />
      <div className="panel table-scroll">
        <table>
          <thead>
            <tr>
              <th>Entrada</th>
              <th>Expira em</th>
              <th>Vínculo selecionado</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {result.items.map((s) => (
              <tr key={s.id}>
                <td>
                  {formatDate(s.created_at)}
                  {s.is_current && <small>Esta sessão</small>}
                </td>
                <td>{formatDate(s.expires_at)}</td>
                <td>
                  {s.organization_name || 'Sem vínculo selecionado'}
                  {s.role && <small>{roleLabel[s.role]}</small>}
                </td>
                <td>
                  {!account && (
                    <button className="text-button danger" onClick={() => open(s)}>
                      Encerrar
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {result.loading && (
          <p className="empty" role="status">
            Carregando sessões…
          </p>
        )}
        {!result.loading && !result.error && !result.items.length && (
          <Empty>Nenhuma sessão encontrada.</Empty>
        )}
        {result.nextOffset !== null && (
          <button className="secondary more" disabled={result.loading} onClick={result.loadMore}>
            Carregar mais sessões
          </button>
        )}
      </div>
      {target && (
        <Modal
          title={
            target === 'all'
              ? 'Encerrar sessões desta conta'
              : target === 'others'
                ? 'Encerrar outras sessões'
                : 'Encerrar esta sessão'
          }
          onClose={() => {
            if (!busy) setTarget(null);
          }}
        >
          <ErrorNotice message={error} />
          <Reauthentication needed={reauth} authMode={authMode} />
          <p>
            {target === 'others'
              ? 'Esta sessão continuará aberta. As demais entradas serão encerradas.'
              : target === 'all'
                ? 'A pessoa precisará entrar novamente. A conta continuará liberada e os vínculos serão preservados.'
                : target.is_current
                  ? 'Você será encaminhado para a entrada do sistema.'
                  : 'Essa entrada será encerrada; a sessão que você está usando continuará aberta.'}
          </p>
          <Form busy={busy} onSubmit={end} submitLabel="Confirmar encerramento">
            {target === 'all' && (
              <label>
                Motivo do encerramento
                <textarea name="reason" required minLength={3} maxLength={300} rows={3} />
              </label>
            )}
          </Form>
        </Modal>
      )}
    </>
  );
}
