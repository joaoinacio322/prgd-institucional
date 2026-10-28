import { PageFilters } from '../components/WorkspaceLayout';
import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, catalogItems } from '../api';
import type { Context, Organization, Page } from '../types';
import { Empty, ErrorNotice, Success } from '../components/Interface';
import SectorCreate from '../components/SectorCreate';
import InstitutionRecordModal, { type InstitutionMode } from '../components/InstitutionRecordModal';
import { sectorTypes } from '../components/InstitutionFields';
type CatalogRow = Record<string, string>;
export default function Catalogs({ kind, ctx }: { kind: 'orgaos' | 'setores'; ctx: Context }) {
  const [rows, setRows] = useState<CatalogRow[]>([]),
    [next, setNext] = useState<number | null>(null),
    [search, setSearch] = useState(''),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [organizations, setOrganizations] = useState<Organization[]>([]),
    [organizationFilter, setOrganizationFilter] = useState(''),
    [revision, setRevision] = useState(0),
    [createSector, setCreateSector] = useState(false),
    [loading, setLoading] = useState(false),
    [recordAction, setRecordAction] = useState<{ id?: string; mode: InstitutionMode } | null>(null);
  const generation = useRef(0);
  async function load(offset = 0) {
    const ticket = ++generation.current;
    setError('');
    setLoading(true);
    try {
      const query = new URLSearchParams({ limit: '50', offset: String(offset), q: search });
      if (kind === 'setores' && organizationFilter) query.set('organizationId', organizationFilter);
      const data = await api<Page<CatalogRow>>('/api/' + kind + '?' + query);
      if (ticket !== generation.current) return;
      setRows((old) => (offset ? [...old, ...data.items] : data.items));
      setNext(data.nextOffset);
    } catch (e) {
      if (ticket === generation.current) setError((e as Error).message);
    } finally {
      if (ticket === generation.current) setLoading(false);
    }
  }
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
      .then((items) => active && setOrganizations(items))
      .catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [kind]);
  return (
    <>
      <div className="section-heading">
        <div>
          <span className="eyebrow">CADASTROS INSTITUCIONAIS</span>
          <h1>{kind === 'orgaos' ? 'Órgãos' : 'Setores'}</h1>
          <p>Organize as informações institucionais usadas nos vínculos e eventos.</p>
        </div>
        {ctx.role !== 'manager' && (
          <button
            className="primary"
            onClick={() => {
              setError('');
              if (kind === 'orgaos') setRecordAction({ mode: 'create' });
              else setCreateSector(true);
            }}
          >
            <Plus size={17} />
            {kind === 'orgaos' ? 'Novo órgão' : 'Novo setor'}
          </button>
        )}
      </div>
      <ErrorNotice message={!createSector && !recordAction ? error : ''} />
      <Success message={success} />
      <div className="panel">
        <PageFilters>
          <div className="toolbar">
            <label>
              Buscar cadastro
              <input
                aria-label="Buscar cadastros"
                placeholder="Buscar…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            {kind === 'setores' && (
              <label>
                Órgão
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
              </label>
            )}
            <span>Até 50 registros por página</span>
          </div>
        </PageFilters>
        <div className="table-scroll" aria-busy={loading}>
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>{kind === 'orgaos' ? 'Sigla ou código' : 'Órgão'}</th>
                {kind === 'orgaos' ? (
                  <>
                    <th>CNPJ</th>
                    <th>Telefone fixo</th>
                  </>
                ) : (
                  <>
                    <th>Sigla</th>
                    <th>Tipo</th>
                  </>
                )}
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div className="table-name">
                      <span className="avatar">{r.name.slice(0, 2).toUpperCase()}</span>
                      <strong>{r.name}</strong>
                    </div>
                  </td>
                  <td>{kind === 'orgaos' ? r.code : r.organization_name}</td>
                  {kind === 'orgaos' ? (
                    <>
                      <td>{r.cnpj || 'Não informado'}</td>
                      <td>{r.phone || 'Não informado'}</td>
                    </>
                  ) : (
                    <>
                      <td>{r.code || 'Não informada'}</td>
                      <td>{sectorTypes[r.type] || 'Não informado'}</td>
                    </>
                  )}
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {loading && (
          <p className="empty" role="status">
            Carregando cadastros…
          </p>
        )}
        {!loading && !error && !rows.length && <Empty>Nenhum registro encontrado.</Empty>}
        {next !== null && (
          <button className="secondary more" disabled={loading} onClick={() => void load(next)}>
            Carregar mais
          </button>
        )}
      </div>
      {recordAction && (
        <InstitutionRecordModal
          key={recordAction.mode + (recordAction.id || 'new')}
          kind={kind}
          id={recordAction.id}
          mode={recordAction.mode}
          ctx={ctx}
          onClose={() => setRecordAction(null)}
          onSaved={(s) => {
            setRecordAction(null);
            setSuccess(s);
            setRevision((v) => v + 1);
          }}
        />
      )}
      {createSector && (
        <SectorCreate
          initialOrganizationId={organizationFilter}
          onClose={() => setCreateSector(false)}
          onSaved={(s, org) => {
            setCreateSector(false);
            setSuccess(s);
            setOrganizationFilter(org);
            setRevision((v) => v + 1);
          }}
        />
      )}
    </>
  );
}
