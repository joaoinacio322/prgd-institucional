import { useEffect, useState, useRef } from 'react';
import { Plus } from 'lucide-react';
import { api, catalogItems } from '../api';
import type { Context, Organization, Sector, Page } from '../types';
import { Modal, Form, inputValue, ErrorNotice, Success, Empty } from '../components/Interface';
import SectorCreate from '../components/SectorCreate';
import InstitutionRecordModal, { type InstitutionMode } from '../components/InstitutionRecordModal';
import { sectorTypes } from '../components/InstitutionFields';
type CatalogRow = Record<string, string> & { affiliation_verified?: boolean };
export default function Catalogs({
  kind,
  ctx,
}: {
  kind: 'orgaos' | 'setores' | 'colaboradores';
  ctx: Context;
}) {
  const [rows, setRows] = useState<CatalogRow[]>([]),
    [next, setNext] = useState<number | null>(null),
    [search, setSearch] = useState(''),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [modal, setModal] = useState(false),
    [busy, setBusy] = useState(false),
    [organizations, setOrganizations] = useState<Organization[]>([]),
    [sectors, setSectors] = useState<Sector[]>([]),
    [org, setOrg] = useState(ctx.organizationId);
  const [organizationFilter, setOrganizationFilter] = useState('');
  const [revision, setRevision] = useState(0);
  const [jobPerson, setJobPerson] = useState<CatalogRow | null>(null);
  const generation = useRef(0);
  const [recordAction, setRecordAction] = useState<{ id?: string; mode: InstitutionMode } | null>(
    null,
  );
  const canCreate = kind === 'colaboradores' || ctx.role !== 'manager';
  async function load(offset = 0) {
    const ticket = ++generation.current;
    setError('');
    try {
      const data = await api<Page<CatalogRow>>(
        `/api/${kind}?limit=50&offset=${offset}&q=${encodeURIComponent(search)}` +
          (kind === 'setores' && organizationFilter
            ? '&organizationId=' + encodeURIComponent(organizationFilter)
            : ''),
      );
      if (ticket !== generation.current) return;
      setRows((old) => (offset ? [...old, ...data.items] : data.items));
      setNext(data.nextOffset);
    } catch (e) {
      if (ticket === generation.current) setError((e as Error).message);
    }
  }
  useEffect(() => {
    setRows([]);
    setSearch('');
    setSuccess('');
  }, [kind]);
  useEffect(() => {
    void load();
    return () => {
      generation.current++;
    };
  }, [kind, search, organizationFilter, revision]);
  useEffect(() => {
    if (kind !== 'setores') return;
    let active = true;
    catalogItems<Organization>('/api/orgaos')
      .then((items) => {
        if (active) setOrganizations(items);
      })
      .catch((e) => active && setError((e as Error).message));
    return () => {
      active = false;
    };
  }, [kind]);
  async function open() {
    setError('');
    if (kind === 'orgaos') {
      setRecordAction({ mode: 'create' });
      return;
    }
    if (kind === 'setores') {
      setModal(true);
      return;
    }
    try {
      const items = await catalogItems<Organization>('/api/orgaos');
      setOrganizations(items);
      setOrg(ctx.role === 'manager' ? ctx.organizationId : items[0]?.id || '');
      if (kind === 'colaboradores') setSectors(await catalogItems<Sector>('/api/setores'));
      setModal(true);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function save(data: FormData) {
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
      setModal(false);
      setSuccess('Cadastro salvo.');
      await load();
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
          <span className="eyebrow">CADASTROS INSTITUCIONAIS</span>
          <h1>{kind === 'orgaos' ? 'Órgãos' : kind === 'setores' ? 'Setores' : 'Colaboradores'}</h1>
          <p>
            {kind === 'colaboradores'
              ? 'Participantes vinculados ao órgão e setor. O cadastro não cria conta de login.'
              : 'Organize as informações institucionais usadas nos vínculos e eventos.'}
          </p>
        </div>
        {canCreate && (
          <button className="primary" onClick={open}>
            <Plus size={17} />
            {kind === 'orgaos'
              ? 'Novo órgão'
              : kind === 'setores'
                ? 'Novo setor'
                : 'Novo colaborador'}
          </button>
        )}
      </div>
      <ErrorNotice message={!modal && !jobPerson && !recordAction ? error : ''} />
      <Success message={success} />
      <div className="panel">
        <div className="toolbar">
          <input
            aria-label="Buscar cadastros"
            placeholder="Buscar…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {kind === 'setores' && (
            <select
              aria-label="Filtrar setores por órgão"
              value={organizationFilter}
              onChange={(e) => setOrganizationFilter(e.target.value)}
            >
              <option value="">
                {ctx.role === 'manager' ? 'Todos os setores do meu acesso' : 'Todos os órgãos'}
              </option>
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.code} · {o.name}
                </option>
              ))}
            </select>
          )}
          <span>Até 50 registros por página</span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{kind === 'colaboradores' ? 'Pessoa' : 'Nome'}</th>
                {kind === 'orgaos' ? <th>Sigla ou código</th> : <th>Órgão</th>}
                {kind === 'orgaos' && (
                  <>
                    <th>CNPJ</th>
                    <th>Telefone fixo</th>
                    <th>Ações</th>
                  </>
                )}
                {kind === 'setores' && (
                  <>
                    <th>Sigla</th>
                    <th>Tipo</th>
                    <th>Ações</th>
                  </>
                )}
                {kind === 'colaboradores' && (
                  <>
                    <th>Setor</th>
                    <th>E-mail de trabalho</th>
                    <th>Cargo</th>
                    <th>Ações</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div className="table-name">
                      <span className="avatar">
                        {(r.full_name || r.name).slice(0, 2).toUpperCase()}
                      </span>
                      <strong>{r.full_name || r.name}</strong>
                      {kind === 'colaboradores' && r.affiliation_verified === false && (
                        <small>Órgão declarado pela própria pessoa</small>
                      )}
                    </div>
                  </td>
                  <td>{kind === 'orgaos' ? r.code : r.organization_name}</td>
                  {kind === 'orgaos' && (
                    <>
                      <td>{r.cnpj || 'Não informado'}</td>
                      <td>{r.phone || 'Não informado'}</td>
                    </>
                  )}
                  {kind === 'setores' && (
                    <>
                      <td>{r.code || 'Não informada'}</td>
                      <td>{sectorTypes[r.type] || 'Não informado'}</td>
                    </>
                  )}
                  {kind !== 'colaboradores' && (
                    <td>
                      <div className="catalog-actions">
                        <button
                          className="text-button"
                          onClick={() => setRecordAction({ id: r.id, mode: 'view' })}
                        >
                          Ver ficha
                        </button>
                        {ctx.role !== 'manager' && (
                          <>
                            <button
                              className="text-button"
                              onClick={() => setRecordAction({ id: r.id, mode: 'edit' })}
                            >
                              {ctx.role === 'admin' ? 'Editar' : 'Solicitar edição'}
                            </button>
                            <button
                              className="text-button danger"
                              onClick={() => setRecordAction({ id: r.id, mode: 'delete' })}
                            >
                              {ctx.role === 'admin' ? 'Excluir' : 'Solicitar exclusão'}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  )}
                  {kind === 'colaboradores' && (
                    <>
                      <td>{r.sector_name}</td>
                      <td>{r.work_email}</td>
                      <td>{r.job_title || 'Não informado'}</td>
                      <td>
                        <button
                          className="text-button"
                          onClick={() => {
                            setError('');
                            setJobPerson(r);
                          }}
                        >
                          Definir cargo
                        </button>
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <Empty>Nenhum registro encontrado.</Empty>}
        {next !== null && (
          <button className="secondary more" onClick={() => load(next)}>
            Carregar mais
          </button>
        )}
      </div>
      {recordAction && kind !== 'colaboradores' && (
        <InstitutionRecordModal
          key={recordAction.mode + (recordAction.id || 'new')}
          kind={kind}
          id={recordAction.id}
          mode={recordAction.mode}
          ctx={ctx}
          onClose={() => setRecordAction(null)}
          onSaved={(message) => {
            setRecordAction(null);
            setSuccess(message);
            setRevision((old) => old + 1);
          }}
        />
      )}
      {jobPerson && (
        <Modal title="Definir cargo do colaborador" onClose={() => setJobPerson(null)}>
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
                await load();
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
      {modal && kind === 'setores' && (
        <SectorCreate
          initialOrganizationId={organizationFilter}
          onClose={() => setModal(false)}
          onSaved={(message, organizationId) => {
            setModal(false);
            setSuccess(message);
            setOrganizationFilter(organizationId);
            setRevision((old) => old + 1);
          }}
        />
      )}
      {modal && kind === 'colaboradores' && (
        <Modal title="Novo colaborador" onClose={() => setModal(false)}>
          <ErrorNotice message={error} />
          <Form busy={busy} onSubmit={save}>
            {
              <label>
                Órgão
                <select required value={org} onChange={(e) => setOrg(e.target.value)}>
                  {organizations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            }
            <label>
              Nome completo
              <input name="name" required minLength={3} maxLength={150} />
            </label>
            {kind === 'colaboradores' && (
              <>
                <label>
                  Setor
                  <select name="sectorId" required defaultValue="">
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
              </>
            )}
          </Form>
        </Modal>
      )}
    </>
  );
}
