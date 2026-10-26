import { useEffect, useState } from 'react';
import { catalogItems } from '../api';
import type { AccessProfile, Organization, ProfileProposal, Sector } from '../types';
import { ErrorNotice } from './Interface';
import { commonProfile, profileLabels } from './AccessProfiles';
function localDate(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export default function AccessProfileEditor({
  value,
  onChange,
  label = 'Novo perfil',
}: {
  value: ProfileProposal;
  onChange: (v: ProfileProposal) => void;
  label?: string;
}) {
  const [orgs, setOrgs] = useState<Organization[]>([]),
    [sectors, setSectors] = useState<Sector[]>([]),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    catalogItems<Organization>('/api/orgaos')
      .then((rows) => active && setOrgs(rows))
      .catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    setSectors([]);
    if (value.profile === 'sector_manager' && value.organizationId) {
      catalogItems<Sector>('/api/setores?organizationId=' + value.organizationId)
        .then((rows) => active && setSectors(rows))
        .catch((e) => active && setError(e.message));
    }
    return () => {
      active = false;
    };
  }, [value.profile, value.organizationId]);
  return (
    <>
      <ErrorNotice message={error} />
      <label>
        {label}
        <select
          aria-label={label}
          value={value.profile}
          onChange={(e) => {
            const profile = e.target.value as AccessProfile;
            onChange(
              profile === 'common'
                ? { ...commonProfile }
                : {
                    ...value,
                    profile,
                    sectorId: null,
                    designation: profile === 'nsi_manager' ? 'titular' : null,
                    validUntil: profile === 'admin' ? null : value.validUntil,
                  },
            );
          }}
        >
          {Object.entries(profileLabels).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {value.profile === 'common' ? (
        <p className="notice">
          A pessoa continuará entrando pelo mesmo login e acessará somente a área de eventos
          públicos.
        </p>
      ) : (
        <>
          <label>
            Órgão autorizado
            <select
              aria-label="Órgão autorizado"
              required
              value={value.organizationId || ''}
              onChange={(e) =>
                onChange({ ...value, organizationId: e.target.value || null, sectorId: null })
              }
            >
              <option value="">Selecione o órgão</option>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.code} · {o.name}
                </option>
              ))}
            </select>
          </label>
          {value.profile === 'sector_manager' && (
            <label>
              Setor autorizado
              <select
                aria-label="Setor autorizado"
                required
                value={value.sectorId || ''}
                onChange={(e) => onChange({ ...value, sectorId: e.target.value || null })}
              >
                <option value="">Selecione o setor</option>
                {sectors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {value.profile === 'nsi_manager' && (
            <label>
              Indicação
              <select
                aria-label="Indicação"
                value={value.designation || 'titular'}
                onChange={(e) =>
                  onChange({ ...value, designation: e.target.value as 'titular' | 'substituto' })
                }
              >
                <option value="titular">Titular</option>
                <option value="substituto">Substituto</option>
              </select>
            </label>
          )}
          {value.profile !== 'admin' && (
            <label>
              Validade do acesso (opcional)
              <input
                type="datetime-local"
                value={localDate(value.validUntil)}
                onChange={(e) =>
                  onChange({
                    ...value,
                    validUntil: e.target.value ? new Date(e.target.value).toISOString() : null,
                  })
                }
              />
            </label>
          )}
          {(value.profile === 'admin' || value.profile === 'grgd') && (
            <p className="field-help">
              O órgão identifica o vínculo institucional. O perfil permite atuação em todos os
              órgãos, conforme suas funções.
            </p>
          )}
        </>
      )}
    </>
  );
}
