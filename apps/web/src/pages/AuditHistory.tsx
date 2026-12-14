import { DateInput } from '../components/LocalizedInputs';
import { PageFilters } from '../components/WorkspaceLayout';
import { useState } from 'react';
import { api } from '../api';
import type { Audit, Organization } from '../types';
import { ErrorNotice, Empty, Modal, formatDate } from '../components/Interface';
import SearchSelect from '../components/SearchSelect';
import { usePagedSearch } from '../components/usePagedSearch';
export const actionLabels: Record<string, string> = {
  'venue.created': 'Local para eventos cadastrado',
  'venue.updated': 'Local para eventos atualizado',
  'venue.imported': 'Planilha de locais importada',
  'venue.exported': 'Comparativo de locais exportado',
  'attendance.configured': 'Código e período de presença configurados',
  'attendance.confirmed': 'Presença confirmada pelo participante',
  'attendance.manual_confirmed': 'Check-in confirmado manualmente',
  'attendance.manual_undone': 'Check-in manual desfeito',
  'attendance.finalized': 'Presença encerrada',
  'attendance.pdf_exported': 'PDF de participação exportado',
  'attendance.printed': 'Relatório preparado para impressão',
  'attendance.exported': 'Relatório de presença exportado',
  'account.profile_changed': 'Perfil de acesso alterado',
  'access_change.submitted': 'Alteração de acesso solicitada',
  'access_change.approved': 'Alteração de acesso aprovada',
  'access_change.rejected': 'Alteração de acesso reprovada',
  'access_change.cancelled': 'Alteração de acesso cancelada',
  'nsi.approved': 'Gestor de TIC ou substituto autorizado',
  'stakeholder.created': 'Stakeholder cadastrado',
  'stakeholder.identity_linked': 'Login institucional vinculado ao stakeholder',
  'account.institutional_registered': 'Primeiro acesso institucional',
  'profile.updated': 'Cadastro profissional atualizado',
  'registration.self_confirmed': 'Inscrição realizada pela própria pessoa',
  'registration.self_cancelled': 'Inscrição cancelada pela própria pessoa',
  'registration_request.submitted': 'Solicitação de cadastro enviada',
  'registration_request.cancelled': 'Solicitação de cadastro cancelada',
  'registration_request.rejected': 'Solicitação de cadastro não aprovada',
  'registration_request.approved': 'Solicitação de cadastro aprovada',
  'account.created': 'Conta de acesso cadastrada',
  'account.google_registered': 'Conta cadastrada com Google',
  'account.blocked': 'Conta de acesso bloqueada',
  'account.reactivated': 'Conta de acesso reativada',
  'account.sessions_ended': 'Sessões encerradas pela administração',
  'session.ended': 'Sessão encerrada pela pessoa',
  'sessions.others_ended': 'Outras sessões encerradas pela pessoa',
  'membership.approved': 'Vínculo aprovado',
  'membership.revoked': 'Vínculo revogado',
  'membership.renewed': 'Vínculo renovado',
  'organization.updated': 'Órgão atualizado',
  'organization.deleted': 'Órgão excluído dos ativos',
  'sector.updated': 'Setor atualizado',
  'sector.deleted': 'Setor excluído dos ativos',
  'catalog_change.submitted': 'Revisão cadastral solicitada',
  'catalog_change.approved': 'Revisão cadastral aprovada',
  'catalog_change.rejected': 'Revisão cadastral reprovada',
  'catalog_change.cancelled': 'Revisão cadastral cancelada',
  'organization.created': 'Órgão cadastrado',
  'sector.created': 'Setor cadastrado',
  'sectors.created_all': 'Setor cadastrado em todos os órgãos',
  'participant.created': 'Colaborador cadastrado',
  'participant.job_updated': 'Cargo do colaborador atualizado',
  'event.created': 'Evento criado',
  'event.updated': 'Evento atualizado',
  'event.credentialing_operator.created': 'Perfil de credenciamento criado',
  'event.credentialing_operator.revoked': 'Perfil de credenciamento revogado',
  'event.published': 'Evento publicado',
  'event.cancelled': 'Evento cancelado',
  'event.closed': 'Evento encerrado',
  'event.program_updated': 'Programação do evento atualizada',
  'event.showcase.saved': 'Rascunho da divulgação salvo',
  'event.showcase.published': 'Página do evento publicada',
  'event.showcase.withdrawn': 'Divulgação do evento retirada',
  'registration.confirmed': 'Inscrição confirmada',
  'registration.cancelled': 'Inscrição cancelada',
  'registration.receipt_resend_requested': 'Reenvio de comprovante solicitado',
  'registration.receipt_delivery': 'Processamento do e-mail de comprovante',
  'registrations.exported': 'Lista exportada',
  'bootstrap.admin': 'Administrador inicial provisionado',
  'identity.provisioned': 'Identidade provisionada',
};
export default function AuditHistory() {
  const [q, setQ] = useState(''),
    [action, setAction] = useState(''),
    [organization, setOrganization] = useState<Organization | null>(null),
    [dateFilterReset, setDateFilterReset] = useState(0),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [detail, setDetail] = useState<Audit | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const query = new URLSearchParams({ q });
  if (action) query.set('action', action);
  if (organization) query.set('organizationId', organization.id);
  if (from && Number.isFinite(new Date(from).getTime()))
    query.set('from', new Date(from).toISOString());
  if (to && Number.isFinite(new Date(to).getTime())) query.set('to', new Date(to).toISOString());
  const result = usePagedSearch<Audit>('/api/auditoria?' + query.toString());
  async function show(a: Audit) {
    setBusy(true);
    setError('');
    try {
      setDetail(await api<Audit>('/api/auditoria/' + a.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">ADMINISTRAÇÃO DA PRGD</span>
          <h1>Histórico de ações</h1>
        </div>
      </div>
      <PageFilters>
        <section className="panel membership-filters" aria-label="Filtros do histórico">
          <div className="membership-filter-row">
            <label>
              Buscar responsável, pessoa ou registro
              <input
                type="search"
                maxLength={100}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Digite parte do nome"
              />
            </label>
            <label>
              Ação registrada
              <select value={action} onChange={(e) => setAction(e.target.value)}>
                <option value="">Todas as ações</option>
                {Object.entries(actionLabels).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <details>
            <summary>Filtrar por período e órgão</summary>
            <p className="field-help">
              Para vínculos e cadastros, o órgão é o registrado na alteração. Nas demais ações, é a
              referência do vínculo de quem executou. Ações pessoais sem vínculo podem ficar sem
              órgão.
            </p>
            <div className="two-columns">
              <label>
                Desde
                <DateInput withTime key={dateFilterReset} value={from} onValueChange={setFrom} />
              </label>
              <label>
                Até
                <DateInput withTime key={dateFilterReset} value={to} onValueChange={setTo} />
              </label>
            </div>
            <SearchSelect
              label="Órgão de referência da ação"
              endpoint="/api/orgaos"
              value={organization}
              getLabel={(o) => o.code + ' · ' + o.name}
              onChange={setOrganization}
              emptyLabel="Todos os órgãos"
            />
          </details>
          <button
            className="text-button"
            onClick={() => {
              setQ('');
              setAction('');
              setOrganization(null);
              setDateFilterReset((reset) => reset + 1);
              setFrom('');
              setTo('');
            }}
          >
            Limpar filtros
          </button>
        </section>
      </PageFilters>
      <ErrorNotice message={error} />
      <ErrorNotice message={result.error} />
      <div className="panel table-scroll">
        <table>
          <thead>
            <tr>
              <th>Ação</th>
              <th>Responsável</th>
              <th>Pessoa / registro</th>
              <th>Data e hora</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {result.items.map((a) => (
              <tr key={a.id}>
                <td>
                  {actionLabels[a.action] || a.action}
                  <small>{a.organization_name || 'Sem órgão de referência'}</small>
                </td>
                <td>{a.actor_name || 'Operação técnica'}</td>
                <td>{a.person_name || a.resource_type}</td>
                <td>{formatDate(a.created_at)}</td>
                <td>
                  <button className="text-button" disabled={busy} onClick={() => show(a)}>
                    Detalhes
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {result.loading && (
          <p className="empty" role="status">
            Carregando histórico…
          </p>
        )}
        {!result.loading && !result.error && !result.items.length && (
          <Empty>Nenhum registro encontrado para estes filtros.</Empty>
        )}
        {result.nextOffset !== null && (
          <button className="secondary more" disabled={result.loading} onClick={result.loadMore}>
            Carregar mais registros
          </button>
        )}
      </div>
      {detail && (
        <Modal title="Detalhes da ação" onClose={() => setDetail(null)}>
          <dl className="permission-summary">
            <dt>Ação</dt>
            <dd>{actionLabels[detail.action] || detail.action}</dd>
            <dt>Responsável</dt>
            <dd>{detail.actor_name || 'Operação técnica'}</dd>
            <dt>Pessoa</dt>
            <dd>{detail.person_name || 'Não informada neste registro'}</dd>
            <dt>Data e hora</dt>
            <dd>{formatDate(detail.created_at)}</dd>
            <dt>Órgão de referência</dt>
            <dd>{detail.organization_name || 'Sem órgão de referência'}</dd>
            {typeof detail.details.reason === 'string' && (
              <>
                <dt>Motivo registrado</dt>
                <dd>{detail.details.reason}</dd>
              </>
            )}
            {typeof detail.details.previousValidUntil === 'string' && (
              <>
                <dt>Validade anterior</dt>
                <dd>{formatDate(detail.details.previousValidUntil)}</dd>
              </>
            )}
            {typeof detail.details.validUntil === 'string' && (
              <>
                <dt>Validade concedida</dt>
                <dd>{formatDate(detail.details.validUntil)}</dd>
              </>
            )}
            {typeof detail.details.closedSessions === 'number' && (
              <>
                <dt>Sessões encerradas</dt>
                <dd>{detail.details.closedSessions}</dd>
              </>
            )}
          </dl>
          <details className="account-technical">
            <summary>Dados técnicos do registro</summary>
            <dl className="permission-summary">
              <dt>Identificador da ação</dt>
              <dd>{detail.id}</dd>
              <dt>Registro afetado</dt>
              <dd>
                {detail.resource_type} · {detail.resource_id}
              </dd>
            </dl>
            <pre className="audit-data">{JSON.stringify(detail.details, null, 2)}</pre>
          </details>
        </Modal>
      )}
    </>
  );
}
