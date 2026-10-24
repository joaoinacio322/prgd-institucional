import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Organization, Sector, RegistrationRequest, RegistrationKind } from '../types';
import { Form, ErrorNotice, Success, Modal, formatDate, Empty } from '../components/Interface';
import SearchSelect from '../components/SearchSelect';
import { usePagedSearch } from '../components/usePagedSearch';
import { kindLabels, requestStatusLabels, scopeLabels } from './registration-labels';

type Profile = {
  full_name: string;
  phone: string;
  work_email: string;
  registration_number: string;
  organization_id: string;
  organization_name: string;
  sector_id: string;
  sector_name: string;
};
export default function MyRegistration({
  onRefreshAccess,
}: {
  onRefreshAccess: () => Promise<void>;
}) {
  const [fields, setFields] = useState({
    name: '',
    phone: '',
    workEmail: '',
    registrationNumber: '',
    justification: '',
  });
  const [org, setOrg] = useState<Organization | null>(null),
    [sector, setSector] = useState<Sector | null>(null);
  const [kind, setKind] = useState<RegistrationKind>('participant');
  const [ready, setReady] = useState(false),
    [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [revision, setRevision] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState('');
  const [cancel, setCancel] = useState<RegistrationRequest | null>(null);
  const history = usePagedSearch<RegistrationRequest>('/api/meu-cadastro/solicitacoes', revision);
  const pending = history.items.find((r) => r.status === 'pending');
  useEffect(() => {
    let alive = true;
    api<{ name: string; googleEmail: string | null; profile: Profile | null }>('/api/meu-cadastro')
      .then((r) => {
        if (!alive) return;
        setGoogleEmail(r.googleEmail);
        setFields({
          name: r.profile?.full_name || r.name,
          phone: r.profile?.phone || '',
          workEmail: r.profile?.work_email || r.googleEmail || '',
          registrationNumber: r.profile?.registration_number || '',
          justification: '',
        });
        if (r.profile) {
          setOrg({ id: r.profile.organization_id, name: r.profile.organization_name, code: '' });
          setSector({
            id: r.profile.sector_id,
            name: r.profile.sector_name,
            organization_id: r.profile.organization_id,
            organization_name: r.profile.organization_name,
          });
        }
        setReady(true);
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);
  async function submit() {
    if (!org || !sector || busy) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await api('/api/meu-cadastro/solicitacoes', {
        ...fields,
        organizationId: org.id,
        sectorId: sector.id,
        requestedKind: kind,
      });
      setSuccess('Solicitação enviada para análise. Seu acesso não foi ampliado.');
      setRevision((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function cancelRequest() {
    if (!cancel || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/meu-cadastro/solicitacoes/' + cancel.id + '/cancelar', {});
      setCancel(null);
      setRevision((v) => v + 1);
      setSuccess(
        'Solicitação cancelada. O histórico foi preservado; você pode enviar uma correção.',
      );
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
          <span className="eyebrow">SEUS DADOS INSTITUCIONAIS</span>
          <h1>Meu cadastro</h1>
          <p>Complete seus dados profissionais e acompanhe a revisão pela administração.</p>
        </div>
        <button className="secondary" onClick={onRefreshAccess}>
          Atualizar acesso
        </button>
      </div>
      <ErrorNotice message={error || history.error} />
      <Success message={success} />
      {googleEmail && (
        <p className="notice">
          Conta Google confirmada: {googleEmail}. O e-mail profissional abaixo é uma informação
          declarada e será revisado.
        </p>
      )}
      <p className="notice">
        Ser participante não concede acesso de gestor nem inscreve você automaticamente em eventos.
        Órgão, setor e função informados dependem de aprovação.
      </p>
      {pending ? (
        <section className="panel registration-panel">
          <h2>Solicitação em análise</h2>
          <p>
            {pending.organization_name} · {pending.sector_name} ·{' '}
            {kindLabels[pending.requested_kind]}
          </p>
          <p>Aguarde a revisão. Para corrigir os dados, cancele esta solicitação e envie outra.</p>
          <button className="secondary" disabled={busy} onClick={() => setCancel(pending)}>
            Cancelar solicitação
          </button>
        </section>
      ) : (
        ready &&
        !history.loading &&
        !history.error && (
          <section className="panel registration-panel">
            <h2>Dados para revisão</h2>
            <Form busy={busy} onSubmit={submit} submitLabel="Enviar solicitação">
              <div className="form-grid">
                <label>
                  Nome completo
                  <input
                    required
                    minLength={3}
                    maxLength={150}
                    value={fields.name}
                    onChange={(e) => setFields({ ...fields, name: e.target.value })}
                  />
                </label>
                <label>
                  Telefone profissional
                  <input
                    required
                    type="tel"
                    minLength={8}
                    maxLength={30}
                    value={fields.phone}
                    onChange={(e) => setFields({ ...fields, phone: e.target.value })}
                  />
                </label>
                <label>
                  E-mail profissional
                  <input
                    required
                    type="email"
                    maxLength={200}
                    value={fields.workEmail}
                    onChange={(e) => setFields({ ...fields, workEmail: e.target.value })}
                  />
                </label>
                <label>
                  Matrícula (se houver)
                  <input
                    maxLength={40}
                    value={fields.registrationNumber}
                    onChange={(e) => setFields({ ...fields, registrationNumber: e.target.value })}
                  />
                </label>
                <SearchSelect<Organization>
                  label="Órgão de atuação"
                  endpoint="/api/meu-cadastro/orgaos"
                  value={org}
                  required
                  onChange={(v) => {
                    setOrg(v);
                    setSector(null);
                  }}
                  getLabel={(v) => (v.code ? v.code + ' · ' + v.name : v.name)}
                />
                {org && (
                  <SearchSelect<Sector>
                    key={org.id}
                    label="Setor de atuação"
                    endpoint={'/api/meu-cadastro/setores?organizationId=' + org.id}
                    value={sector}
                    required
                    onChange={setSector}
                    getLabel={(v) => v.name}
                  />
                )}
                <label>
                  Participação solicitada
                  <select
                    value={kind}
                    onChange={(e) => setKind(e.target.value as RegistrationKind)}
                  >
                    {Object.entries(kindLabels).map(([v, label]) => (
                      <option key={v} value={v}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Justificativa da solicitação
                  <textarea
                    required
                    minLength={3}
                    maxLength={500}
                    value={fields.justification}
                    onChange={(e) => setFields({ ...fields, justification: e.target.value })}
                  />
                </label>
              </div>
              {!org && (
                <p className="field-help">
                  Selecione o órgão para carregar seus setores. Se não estiverem cadastrados,
                  solicite o cadastro à administração.
                </p>
              )}
            </Form>
          </section>
        )
      )}
      <section className="panel registration-panel">
        <div className="section-heading">
          <h2>Minhas solicitações</h2>
          <button
            className="text-button"
            disabled={history.loading}
            onClick={() => setRevision((v) => v + 1)}
          >
            Atualizar solicitações
          </button>
        </div>
        <p className="field-help">
          O histórico registra a decisão. O acesso atual depende de vínculos ainda válidos.
        </p>
        {history.loading && <p role="status">Carregando solicitações…</p>}
        {!history.loading && !history.items.length && <Empty>Nenhuma solicitação enviada.</Empty>}
        {history.items.map((r) => (
          <details className="request-card" key={r.id}>
            <summary>
              {requestStatusLabels[r.status]} · {r.organization_name} · {formatDate(r.created_at)}
            </summary>
            <dl className="permission-summary">
              <dt>Nome informado</dt>
              <dd>{r.full_name}</dd>
              <dt>Telefone</dt>
              <dd>{r.phone}</dd>
              <dt>E-mail profissional declarado</dt>
              <dd>{r.work_email}</dd>
              <dt>Matrícula</dt>
              <dd>{r.registration_number || 'Não informada'}</dd>
              <dt>Setor</dt>
              <dd>{r.sector_name}</dd>
              <dt>Participação solicitada</dt>
              <dd>{kindLabels[r.requested_kind]}</dd>
              <dt>Justificativa</dt>
              <dd>{r.justification}</dd>
              {r.approved_kind && (
                <>
                  <dt>Aprovação</dt>
                  <dd>
                    {kindLabels[r.approved_kind]} ·{' '}
                    {r.approved_scope && scopeLabels[r.approved_scope]}
                  </dd>
                  <dt>Validade do vínculo concedido</dt>
                  <dd>{r.valid_until ? formatDate(r.valid_until) : 'Sem vínculo de gestão'}</dd>
                </>
              )}
              {r.reviewed_at && (
                <>
                  <dt>Responsável e data</dt>
                  <dd>
                    {r.reviewer_name} · {formatDate(r.reviewed_at)}
                  </dd>
                  <dt>Motivo registrado</dt>
                  <dd>{r.review_reason}</dd>
                </>
              )}
            </dl>
          </details>
        ))}
        {history.nextOffset !== null && (
          <button className="secondary more" disabled={history.loading} onClick={history.loadMore}>
            Carregar mais solicitações
          </button>
        )}
      </section>
      {cancel && (
        <Modal title="Cancelar solicitação" onClose={() => !busy && setCancel(null)}>
          <p>
            Confirma o cancelamento do pedido para {cancel.organization_name}? O registro
            permanecerá no histórico.
          </p>
          <ErrorNotice message={error} />
          <button className="primary" disabled={busy} onClick={cancelRequest}>
            Confirmar cancelamento
          </button>
        </Modal>
      )}
    </>
  );
}
