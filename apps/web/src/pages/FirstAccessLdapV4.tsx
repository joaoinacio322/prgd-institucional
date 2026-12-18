import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { ErrorNotice } from '../components/Interface';
import { PhoneInput } from '../components/LocalizedInputs';
import type { EffectivePermissions } from '../types';
import './portal-views-v4.css';

type FirstAccessData = {
  personId: string;
  fullName: string;
  login?: string;
  email: string;
  phone: string;
  jobTitle: string;
  ldapOrgCode?: string;
  organization: { id: string; code: string; name: string } | null;
  sectorId: string;
  sectors: { id: string; code: string | null; name: string }[];
  permissions: EffectivePermissions;
  hasPreDelegation: boolean;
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
        setSectorId(res.sectorId || res.sectors[0]?.id || '');
      })
      .catch((e) => active && setError((e as Error).message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!data || saving) return;
    setSaving(true);
    setError('');
    try {
      await api(
        '/api/meu-cadastro',
        {
          fullName: data.fullName,
          phone: phone.trim(),
          jobTitle: jobTitle.trim(),
          organizationId: data.organization?.id ?? null,
          sectorId: sectorId || null,
        },
        'PUT',
      );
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
          <ErrorNotice message={error} />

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
                      <label htmlFor="fa-login">Login LDAP</label>
                      <input
                        id="fa-login"
                        className="is-mono"
                        value={data.login || 'Sincronizado via diretório'}
                        readOnly
                      />
                    </div>
                    <div className="v4-pv-field">
                      <label htmlFor="fa-email">E-mail institucional (LDAP)</label>
                      <input
                        id="fa-email"
                        className="is-mono"
                        value={data.email || 'Sincronizado via diretório institucional'}
                        readOnly
                      />
                    </div>
                    <div className="v4-pv-field">
                      <label htmlFor="fa-org">Órgão de lotação (LDAP)</label>
                      <input
                        id="fa-org"
                        value={
                          data.organization
                            ? `${data.organization.code} — ${data.organization.name}`
                            : data.ldapOrgCode || 'Não vinculado no diretório'
                        }
                        readOnly
                      />
                    </div>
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
                        value={sectorId}
                        onChange={(e) => setSectorId(e.target.value)}
                      >
                        <option value="">Selecione seu setor…</option>
                        {data.sectors.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                            {s.code ? ` (${s.code})` : ''}
                          </option>
                        ))}
                      </select>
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
                    <button type="submit" className="v4-pv-btn-primary" disabled={saving}>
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
