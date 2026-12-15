import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { ErrorNotice } from '../components/Interface';
import { PhoneInput } from '../components/LocalizedInputs';
import { usePagedSearch } from '../components/usePagedSearch';
import type { Organization, Sector } from '../types';
import './portal-views-v4.css';

type FirstAccessData = {
  fullName: string;
  email: string;
  phone: string;
  jobTitle: string;
  organization: Organization | null;
  sectorId: string;
  sectorName: string | null;
  sectorLocked: boolean;
};

export default function FirstAccessLdapV4({
  onCompleted,
  onLogout,
}: {
  onCompleted: () => void | Promise<void>;
  onLogout?: () => void;
}) {
  const [data, setData] = useState<FirstAccessData | null>(null);
  const [phone, setPhone] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [sectorId, setSectorId] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [orgSearch, setOrgSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api<FirstAccessData>('/api/portal/primeiro-acesso')
      .then((res) => {
        if (!active) return;
        setData(res);
        setPhone(res.phone || '');
        setJobTitle(res.jobTitle || '');
        setSectorId(res.sectorId);
        setOrganizationId(res.organization?.id ?? '');
      })
      .catch((e) => active && setError((e as Error).message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const organizations = usePagedSearch<Organization>(
    data && !data.organization ? `/api/meu-cadastro/orgaos?q=${encodeURIComponent(orgSearch)}` : '',
  );
  const sectors = usePagedSearch<Sector>(
    organizationId ? `/api/meu-cadastro/setores?organizationId=${organizationId}` : '',
  );

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!data || saving) return;
    setSaving(true);
    setError('');
    try {
      await api('/api/portal/primeiro-acesso', {
        phone: phone.trim(),
        jobTitle: jobTitle.trim(),
        organizationId,
        sectorId,
      });
      await onCompleted();
    } catch (err) {
      setError((err as Error).message || 'Não foi possível concluir o cadastro.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="v4-fa-shell">
      <div className="v4-fa-card">
        <div className="v4-fa-banner">
          <div>
            <div className="v4-pv-eyebrow">
              <span className="v4-pv-panel-badge">1º acesso LDAP · ATI</span>
              <span style={{ fontSize: '12px', opacity: 0.85 }}>Autenticação validada</span>
            </div>
            <h1>Bem-vindo ao PRGD! Complete seu cadastro</h1>
          </div>
          <span className="material-symbols-outlined v4-fa-banner-icon" aria-hidden="true">
            verified_user
          </span>
        </div>

        <form className="v4-fa-body" onSubmit={handleSubmit}>
          <ErrorNotice message={error || organizations.error || sectors.error} />

          {loading ? (
            <p className="v4-pv-sub">Carregando dados institucionais…</p>
          ) : (
            data && (
              <>
                <div>
                  <div className="v4-fa-sec-title">
                    <h2>1. Dados importados automaticamente do LDAP</h2>
                    <span className="v4-pv-pill is-muted">Sincronizado da ATI</span>
                  </div>
                  <div className="v4-pv-form-grid">
                    <div className="v4-pv-field">
                      <label htmlFor="fa-name">Nome completo</label>
                      <input id="fa-name" value={data.fullName} readOnly />
                    </div>
                    <div className="v4-pv-field">
                      <label htmlFor="fa-email">E-mail / Login institucional (LDAP)</label>
                      <input
                        id="fa-email"
                        className="is-mono"
                        value={data.email || 'Sincronizado via diretório institucional'}
                        readOnly
                      />
                    </div>
                    {data.organization ? (
                      <div className="v4-pv-field is-full">
                        <label htmlFor="fa-org">Órgão de lotação</label>
                        <input id="fa-org" readOnly value={`${data.organization.code} — ${data.organization.name}`} />
                      </div>
                    ) : (
                      <div className="v4-pv-field is-full">
                        <label htmlFor="fa-org-search">Buscar órgão de lotação</label>
                        <input id="fa-org-search" value={orgSearch} onChange={(e) => {
                          setOrgSearch(e.target.value);
                          setOrganizationId('');
                          setSectorId('');
                        }} />
                        <label htmlFor="fa-org">Órgão de lotação</label>
                        <select id="fa-org" required value={organizationId} onChange={(e) => {
                          setOrganizationId(e.target.value);
                          setSectorId('');
                        }}>
                          <option value="">Selecione seu órgão…</option>
                          {organizations.items.map((org) => (
                            <option key={org.id} value={org.id}>{org.code} — {org.name}</option>
                          ))}
                        </select>
                        {organizations.nextOffset !== null && (
                          <button type="button" onClick={organizations.loadMore}>Carregar mais órgãos</button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <div className="v4-fa-sec-title">
                    <h2>2. Preencha as informações complementares</h2>
                    <span className="v4-pv-pill">Obrigatório</span>
                  </div>
                  <div className="v4-pv-form-grid">
                    <div className="v4-pv-field">
                      <label htmlFor="fa-phone">Telefone / WhatsApp</label>
                      <PhoneInput
                        id="fa-phone"
                        name="phone"
                        value={phone}
                        onValueChange={setPhone}
                        placeholder="(81) 99999-0000"
                        required
                      />
                    </div>
                    <div className="v4-pv-field">
                      <label htmlFor="fa-job">Cargo / Função</label>
                      <input
                        id="fa-job"
                        value={jobTitle}
                        onChange={(e) => setJobTitle(e.target.value)}
                        placeholder="Ex.: Coordenadora de TI"
                        required
                      />
                    </div>
                    <div className="v4-pv-field is-full">
                      <label htmlFor="fa-sector">Setor / Unidade de atuação</label>
                      <select
                        id="fa-sector"
                        required
                        disabled={!organizationId || data.sectorLocked}
                        value={sectorId}
                        onChange={(e) => setSectorId(e.target.value)}
                      >
                        <option value="">Selecione seu setor…</option>
                        {sectorId && sectorId === data.sectorId && data.sectorName &&
                          !sectors.items.some((sector) => sector.id === sectorId) && (
                            <option value={sectorId}>{data.sectorName}</option>
                          )}
                        {sectors.items.map((sector) => (
                          <option key={sector.id} value={sector.id}>{sector.name}</option>
                        ))}
                      </select>
                      {sectors.nextOffset !== null && (
                        <button type="button" onClick={sectors.loadMore}>Carregar mais setores</button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="v4-fa-foot">
                  <span>Nos próximos logins, esses dados já estarão salvos no PRGD.</span>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    {onLogout && (
                      <button type="button" className="v4-pv-btn-outline" onClick={onLogout}>
                        Sair
                      </button>
                    )}
                    <button type="submit" className="v4-pv-btn-primary" disabled={saving || !sectorId || !organizationId}>
                      <span>{saving ? 'Salvando…' : 'Concluir cadastro e entrar'}</span>
                      <span className="material-symbols-outlined" aria-hidden="true">
                        arrow_forward
                      </span>
                    </button>
                  </div>
                </div>
              </>
            )
          )}
        </form>
      </div>
    </div>
  );
}
