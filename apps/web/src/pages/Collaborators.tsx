import { PageFilters } from '../components/WorkspaceLayout';
import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, catalogItems } from '../api';
import type { Context, Organization, Participant, Sector, Session } from '../types';
import {
  Empty,
  ErrorNotice,
  Form,
  inputValue,
  Modal,
  ProtectedModal,
  Success,
} from '../components/Interface';
import { AccessBadges, profileLabels } from '../components/AccessProfiles';
import PermissionChangeModal from '../components/PermissionChangeModal';
import { usePagedSearch } from '../components/usePagedSearch';
export default function Collaborators({
  ctx,
  authMode,
}: {
  ctx: Context;
  authMode: Session['authMode'];
}) {
  const [q, setQ] = useState(''),
    [orgFilter, setOrgFilter] = useState(''),
    [sectorFilter, setSectorFilter] = useState(''),
    [job, setJob] = useState(''),
    [access, setAccess] = useState(''),
    [profile, setProfile] = useState(''),
    [revision, setRevision] = useState(0),
    [orgs, setOrgs] = useState<Organization[]>([]),
    [sectors, setSectors] = useState<Sector[]>([]),
    [create, setCreate] = useState(false),
    [org, setOrg] = useState(''),
    [jobPerson, setJobPerson] = useState<Participant | null>(null),
    [permissionPerson, setPermissionPerson] = useState(''),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [busy, setBusy] = useState(false);
  const staff = ctx.role === 'admin' || ctx.role === 'grgd';
  const query = new URLSearchParams({ q });
  for (const [key, value] of Object.entries({
    organizationId: orgFilter,
    sectorId: sectorFilter,
    jobTitle: job,
    accessStatus: access,
    accessProfile: profile,
  }))
    if (value) query.set(key, value);
  const result = usePagedSearch<Participant>('/api/colaboradores?' + query.toString(), revision);
  useEffect(() => {
    let active = true;
    Promise.all([catalogItems<Organization>('/api/orgaos'), catalogItems<Sector>('/api/setores')])
      .then(([o, s]) => {
        if (active) {
          setOrgs(o);
          setSectors(s);
        }
      })
      .catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [revision]);
  function clearFilters() {
    setQ('');
    setOrgFilter('');
    setSectorFilter('');
    setJob('');
    setAccess('');
    setProfile('');
  }
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">CADASTROS INSTITUCIONAIS</span>
          <h1>Colaboradores</h1>
          <p>
            Consulte a lotação, o cargo e o acesso ao sistema. O cadastro de colaborador não cria
            uma conta de login.
          </p>
        </div>
        <button
          className="primary"
          onClick={() => {
            setError('');
            setOrg(ctx.role === 'manager' ? ctx.organizationId : orgFilter || orgs[0]?.id || '');
            setCreate(true);
          }}
        >
          <Plus size={17} />
          Novo colaborador
        </button>
      </div>
      <Success message={success} />
      <ErrorNotice
        message={!create && !jobPerson && !permissionPerson ? error || result.error : ''}
      />
      <PageFilters>
        <section className="panel membership-filters" aria-label="Filtros dos colaboradores">
          <div className="collaborator-filters">
            <label>
              Buscar colaborador
              <input
                aria-label="Buscar cadastros"
                type="search"
                value={q}
                maxLength={100}
                placeholder="Nome ou e-mail de trabalho"
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
            <label>
              Órgão
              <select
                aria-label="Filtrar colaboradores por órgão"
                value={orgFilter}
                onChange={(e) => {
                  setOrgFilter(e.target.value);
                  setSectorFilter('');
                }}
              >
                <option value="">{staff ? 'Todos os órgãos' : 'Todo o meu acesso'}</option>
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.code} · {o.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Setor
              <select
                aria-label="Filtrar colaboradores por setor"
                value={sectorFilter}
                onChange={(e) => setSectorFilter(e.target.value)}
              >
                <option value="">Todos os setores do filtro</option>
                {sectors
                  .filter((s) => !orgFilter || s.organization_id === orgFilter)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {!orgFilter ? ' · ' + s.organization_name : ''}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Cargo
              <input
                aria-label="Filtrar colaboradores por cargo"
                value={job}
                maxLength={120}
                placeholder="Digite parte do cargo"
                onChange={(e) => setJob(e.target.value)}
              />
            </label>
            <label>
              Acesso ao sistema
              <select
                aria-label="Acesso ao sistema"
                value={access}
                onChange={(e) => setAccess(e.target.value)}
              >
                <option value="">Todas as situações</option>
                <option value="enabled">Com acesso ao sistema</option>
                <option value="no_access">Sem acesso ao sistema</option>
                <option value="no_account">Sem conta de acesso</option>
                <option value="blocked">Conta bloqueada</option>
                <option value="unavailable">Cadastro ou identidade indisponível</option>
              </select>
            </label>
            <label>
              Tipo de acesso
              <select
                aria-label="Tipo de acesso"
                value={profile}
                onChange={(e) => setProfile(e.target.value)}
              >
                <option value="">Todos os perfis válidos</option>
                {Object.entries(profileLabels).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="membership-actions">
            <button className="text-button" onClick={clearFilters}>
              Limpar filtros
            </button>
            <button className="text-button" onClick={() => setRevision((v) => v + 1)}>
              Atualizar colaboradores
            </button>
          </div>
          <p className="field-help">
            O tipo de acesso considera os vínculos aprovados e válidos neste momento. Cargo e
            lotação, por si só, não concedem permissões.
          </p>
        </section>
      </PageFilters>
      <div className="panel table-scroll" aria-busy={result.loading}>
        <table>
          <thead>
            <tr>
              <th>Pessoa</th>
              <th>Órgão / setor</th>
              <th>E-mail de trabalho</th>
              <th>Cargo</th>
              <th>Acesso ao sistema</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {result.items.map((p) => (
              <tr key={p.id}>
                <td>
                  <strong>{p.full_name}</strong>
                  {p.affiliation_verified === false && (
                    <small>Órgão declarado pela própria pessoa</small>
                  )}
                </td>
                <td>
                  {p.organization_name}
                  <small>{p.sector_name}</small>
                </td>
                <td>{p.work_email}</td>
                <td>{p.job_title || 'Não informado'}</td>
                <td>
                  <AccessBadges status={p.access_status} profiles={p.access_profiles} />
                </td>
                <td>
                  <div className="catalog-actions">
                    <button
                      className="text-button"
                      onClick={() => {
                        setError('');
                        setJobPerson(p);
                      }}
                    >
                      Definir cargo
                    </button>
                    {staff && p.access_status !== 'no_account' && (
                      <button
                        className="text-button"
                        onClick={() => setPermissionPerson(p.person_id)}
                      >
                        {ctx.role === 'admin' ? 'Alterar perfil' : 'Solicitar alteração de perfil'}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {result.loading && (
          <p className="empty" role="status">
            Carregando colaboradores…
          </p>
        )}
        {!result.loading && !result.error && !result.items.length && (
          <Empty>Nenhum colaborador encontrado para estes filtros.</Empty>
        )}
        {result.nextOffset !== null && (
          <button className="secondary more" disabled={result.loading} onClick={result.loadMore}>
            Carregar mais
          </button>
        )}
      </div>
      {permissionPerson && (
        <PermissionChangeModal
          personId={permissionPerson}
          ctx={ctx}
          authMode={authMode}
          onClose={() => setPermissionPerson('')}
          onSaved={(s) => {
            setPermissionPerson('');
            setSuccess(s);
            setRevision((v) => v + 1);
          }}
        />
      )}
      {create && (
        <ProtectedModal title="Novo colaborador" busy={busy} onClose={() => setCreate(false)}>
          <ErrorNotice message={error} />
          <Form
            busy={busy}
            disabled={!orgs.length}
            onSubmit={async (data) => {
              setBusy(true);
              setError('');
              try {
                await api('/api/colaboradores', {
                  organizationId: org,
                  sectorId: inputValue(data, 'sectorId'),
                  name: inputValue(data, 'name'),
                  email: inputValue(data, 'email'),
                  jobTitle: inputValue(data, 'jobTitle'),
                });
                setCreate(false);
                setSuccess('Cadastro salvo.');
                setRevision((v) => v + 1);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Órgão
              <select required value={org} onChange={(e) => setOrg(e.target.value)}>
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Nome completo
              <input name="name" required minLength={3} maxLength={150} />
            </label>
            <label>
              Setor
              <select name="sectorId" key={org} required defaultValue="">
                <option value="" disabled>
                  Selecione o setor
                </option>
                {sectors
                  .filter((s) => s.organization_id === org)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Cargo (opcional)
              <input name="jobTitle" maxLength={120} />
            </label>
            <label>
              E-mail de trabalho
              <input name="email" type="email" required maxLength={200} />
            </label>
          </Form>
        </ProtectedModal>
      )}
      {jobPerson && (
        <Modal title="Definir cargo do colaborador" onClose={() => !busy && setJobPerson(null)}>
          <p className="modal-description">
            {jobPerson.full_name} · {jobPerson.organization_name}
          </p>
          <ErrorNotice message={error} />
          <Form
            busy={busy}
            onSubmit={async (data) => {
              setBusy(true);
              setError('');
              try {
                await api('/api/colaboradores/' + jobPerson.id + '/cargo', {
                  jobTitle: inputValue(data, 'jobTitle'),
                });
                setJobPerson(null);
                setSuccess('Cargo atualizado.');
                setRevision((v) => v + 1);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Cargo
              <input name="jobTitle" maxLength={120} defaultValue={jobPerson.job_title || ''} />
            </label>
            <p className="field-help">
              O cargo será usado nas próximas inscrições em eventos restritos. Deixe em branco para
              remover.
            </p>
          </Form>
        </Modal>
      )}
    </>
  );
}
