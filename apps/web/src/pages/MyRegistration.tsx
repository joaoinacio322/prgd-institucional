import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Organization, Sector } from '../types';
import { Form, ErrorNotice, Success } from '../components/Interface';
import SearchSelect from '../components/SearchSelect';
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
  });
  const [org, setOrg] = useState<Organization | null>(null),
    [sector, setSector] = useState<Sector | null>(null);
  const [ready, setReady] = useState(false),
    [affiliation, setAffiliation] = useState<string | null>(null),
    [email, setEmail] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState('');
  useEffect(() => {
    let active = true;
    api<{
      name: string;
      googleEmail: string | null;
      profile: Profile | null;
      firstAccess: {
        email: string;
        phone: string;
        registration_number: string | null;
        affiliation: string;
      } | null;
    }>('/api/meu-cadastro')
      .then((r) => {
        if (!active) return;
        setEmail(r.googleEmail);
        setAffiliation(r.firstAccess?.affiliation ?? null);
        setFields({
          name: r.profile?.full_name || r.name,
          phone: r.profile?.phone || r.firstAccess?.phone || '',
          workEmail: r.profile?.work_email || r.firstAccess?.email || r.googleEmail || '',
          registrationNumber:
            r.profile?.registration_number || r.firstAccess?.registration_number || '',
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
      .catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, []);
  async function save() {
    if (!org || !sector || busy) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await api('/api/meu-cadastro/salvar', {
        ...fields,
        organizationId: org.id,
        sectorId: sector.id,
      });
      setSuccess(
        'Cadastro salvo. Você já pode se inscrever nos eventos públicos disponíveis, sem aguardar aprovação.',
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
          <span className="eyebrow">DADOS PARA PARTICIPAÇÃO EM EVENTOS</span>
          <h1>Meu cadastro</h1>
        </div>
      </div>
      <ErrorNotice message={error} />
      <Success message={success} />
      {affiliation && (
        <p className="notice">Organização informada no primeiro acesso: {affiliation}</p>
      )}
      {email && (
        <p className="notice">
          Conta Google: {email}. O e-mail profissional abaixo é informado por você.
        </p>
      )}
      <p className="notice">
        As funções de administrador, equipe GRGD e Gestor de TIC são concedidas conforme a
        autorização institucional. Informar órgão, setor ou matrícula não altera suas permissões.
      </p>
      {ready && (
        <section className="panel registration-panel">
          <Form busy={busy} onSubmit={save} submitLabel="Salvar cadastro">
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
            </div>
          </Form>
        </section>
      )}
    </>
  );
}
