import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { Context, ProfileProposal, ProfileState, Session } from '../types';
import { ErrorNotice, Form, inputValue, ProtectedModal } from './Interface';
import Reauthentication from './Reauthentication';
import AccessProfileEditor from './AccessProfileEditor';
import { commonProfile, CurrentPermissions } from './AccessProfiles';
function initialProposal(s: ProfileState): ProfileProposal {
  const priority = { admin: 3, grgd: 2, manager: 1 };
  const m = s.memberships
    .filter(
      (m) =>
        m.status === 'active' &&
        m.approved_by &&
        m.organization_active &&
        m.sector_active !== false &&
        new Date(m.valid_from) <= new Date() &&
        (!m.valid_until || new Date(m.valid_until) > new Date()),
    )
    .sort(
      (a, b) =>
        priority[b.role] - priority[a.role] || Number(!!a.sector_id) - Number(!!b.sector_id),
    )[0];
  if (!m) return { ...commonProfile };
  const profile = m.role === 'manager' ? (m.sector_id ? 'sector_manager' : 'nsi_manager') : m.role;
  return {
    profile,
    organizationId: m.organization_id,
    sectorId: m.sector_id,
    validUntil: m.valid_until,
    designation:
      profile === 'nsi_manager' && m.manager_designation === 'substituto'
        ? 'substituto'
        : profile === 'nsi_manager'
          ? 'titular'
          : null,
  };
}
export default function PermissionChangeModal({
  personId,
  ctx,
  authMode,
  onClose,
  onSaved,
}: {
  personId: string;
  ctx: Context;
  authMode: Session['authMode'];
  onClose: () => void;
  onSaved: (s: string) => void;
}) {
  const [state, setState] = useState<ProfileState | null>(null),
    [proposal, setProposal] = useState<ProfileProposal>({ ...commonProfile }),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [reauth, setReauth] = useState(false),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setState(null);
    setError('');
    api<ProfileState>('/api/contas/' + personId + '/permissoes')
      .then((s) => {
        if (!active) return;
        setState(s);
        setProposal(initialProposal(s));
      })
      .catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [personId, revision]);
  async function save(data: FormData) {
    if (!state || busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await api<{ status: string }>('/api/contas/' + personId + '/perfil', {
        expectedVersion: state.version,
        proposal,
        reason: inputValue(data, 'reason'),
      });
      onSaved(
        r.status === 'pending'
          ? 'Alteração enviada para aprovação do administrador PRGD. As permissões atuais foram preservadas.'
          : 'Perfil atualizado. Os vínculos anteriores foram encerrados; o histórico e a conta de login foram preservados.',
      );
    } catch (e) {
      setError((e as Error).message);
      setReauth(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED');
    } finally {
      setBusy(false);
    }
  }
  const self = personId === ctx.personId;
  return (
    <ProtectedModal
      title={ctx.role === 'admin' ? 'Alterar perfil de acesso' : 'Solicitar alteração de perfil'}
      busy={busy}
      onClose={onClose}
    >
      <ErrorNotice message={error} />
      <Reauthentication authMode={authMode} needed={reauth} />
      {state ? (
        <>
          <h3>{state.account.full_name}</h3>
          <h4>Permissões atuais</h4>
          <CurrentPermissions state={state} />
          <p className="notice">
            A troca encerra todos os vínculos de gestão atuais ou agendados e aplica o perfil
            escolhido. Colaborador, inscrições e histórico serão preservados.
          </p>
          {self && <p className="notice">Outro administrador deve revisar seu próprio perfil.</p>}
          <Form
            busy={busy}
            disabled={self}
            onSubmit={save}
            submitLabel={
              ctx.role === 'admin' ? 'Confirmar troca de perfil' : 'Enviar para aprovação'
            }
          >
            <AccessProfileEditor value={proposal} onChange={setProposal} />
            <label>
              {ctx.role === 'admin' ? 'Motivo da troca de perfil' : 'Justificativa da solicitação'}
              <textarea name="reason" required minLength={3} maxLength={300} rows={3} />
            </label>
          </Form>
        </>
      ) : (
        !error && <p role="status">Carregando permissões…</p>
      )}
      {error && (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => setRevision((r) => r + 1)}
        >
          Recarregar permissões
        </button>
      )}
    </ProtectedModal>
  );
}
