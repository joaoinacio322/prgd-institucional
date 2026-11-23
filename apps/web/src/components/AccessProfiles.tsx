import type { AccessProfile, AccessStatus, ProfileProposal, ProfileState } from '../types';
import { formatDate } from './Interface';
export const profileLabels: Record<AccessProfile, string> = {
  common: 'Usuário padrão',
  sector_manager: 'Gestão de setor (histórico)',
  nsi_manager: 'Gestor de TIC',
  grgd: 'Equipe GRGD',
  admin: 'Administrador PRGD',
};
export const activeProfileLabels = {
  common: profileLabels.common,
  nsi_manager: profileLabels.nsi_manager,
  grgd: profileLabels.grgd,
  admin: profileLabels.admin,
};
export const accessStatusLabels: Record<AccessStatus, string> = {
  enabled: 'Com acesso',
  no_account: 'Sem conta de acesso',
  blocked: 'Conta bloqueada',
  unavailable: 'Acesso indisponível',
};
export const commonProfile: ProfileProposal = {
  profile: 'common',
  organizationId: null,
  sectorId: null,
  validUntil: null,
  designation: null,
};
export function AccessBadges({
  status,
  profiles,
}: {
  status: AccessStatus;
  profiles: AccessProfile[];
}) {
  return (
    <div className="access-badges">
      <span className={'badge ' + (status === 'enabled' ? 'green' : 'gray')}>
        {accessStatusLabels[status]}
      </span>
      {profiles.map((p) => (
        <small key={p}>{profileLabels[p]}</small>
      ))}
    </div>
  );
}
export function CurrentPermissions({ state, at }: { state: ProfileState; at?: string }) {
  const reference = at ? new Date(at) : new Date();
  const relevant = state.memberships.filter(
    (m) => m.status !== 'revoked' && (!m.valid_until || new Date(m.valid_until) > reference),
  );
  return (
    <div className="permission-current">
      <AccessBadges status={state.account.access_status} profiles={state.account.access_profiles} />
      {relevant.length ? (
        <ul>
          {relevant.map((m) => (
            <li key={m.id}>
              <strong>
                {
                  profileLabels[
                    m.role === 'manager' ? (m.sector_id ? 'sector_manager' : 'nsi_manager') : m.role
                  ]
                }
              </strong>
              <span>
                {m.organization_name} · {m.sector_name || 'Todo o órgão'}
              </span>
              <small>
                {m.status === 'pending' || !m.approved_by
                  ? 'Vínculo pendente'
                  : new Date(m.valid_from) > reference
                    ? 'Vínculo agendado'
                    : !m.organization_active || m.sector_active === false
                      ? 'Abrangência inativa'
                      : 'Vínculo aprovado'}{' '}
                · {m.valid_until ? 'Até ' + formatDate(m.valid_until) : 'Sem vencimento'}
              </small>
            </li>
          ))}
        </ul>
      ) : (
        <p className="field-help">
          Sem vínculos de gestão atuais ou agendados. A conta liberada acessa eventos públicos.
        </p>
      )}
    </div>
  );
}
export function ProposalSummary({
  proposal,
  organizationName,
  sectorName,
}: {
  proposal: ProfileProposal;
  organizationName?: string;
  sectorName?: string;
}) {
  return (
    <dl className="permission-summary">
      <dt>Perfil</dt>
      <dd>{profileLabels[proposal.profile]}</dd>
      {proposal.profile === 'common' ? (
        <>
          <dt>Abrangência</dt>
          <dd>Eventos públicos, sem funções de gestão</dd>
        </>
      ) : (
        <>
          <dt>Órgão</dt>
          <dd>{organizationName || 'Órgão indicado na proposta'}</dd>
          <dt>Abrangência</dt>
          <dd>
            {proposal.profile === 'admin' || proposal.profile === 'grgd'
              ? 'Todos os órgãos, conforme o perfil'
              : proposal.sectorId
                ? sectorName || 'Setor indicado na proposta'
                : 'Todo o órgão'}
          </dd>
          {proposal.designation && (
            <>
              <dt>Indicação</dt>
              <dd>{proposal.designation === 'substituto' ? 'Substituto' : 'Titular'}</dd>
            </>
          )}
          <dt>Validade</dt>
          <dd>{proposal.validUntil ? formatDate(proposal.validUntil) : 'Sem vencimento'}</dd>
        </>
      )}
    </dl>
  );
}
