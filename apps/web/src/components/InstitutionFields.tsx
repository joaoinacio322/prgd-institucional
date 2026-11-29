import { PhoneInput } from './LocalizedInputs';
export type InstitutionKind = 'orgaos' | 'setores';
export type InstitutionForm = {
  name: string;
  code: string;
  cnpj: string;
  phone: string;
  address: string;
  latitude: string;
  longitude: string;
  email: string;
  type: string;
};
export function institutionForm(record?: Record<string, unknown>): InstitutionForm {
  const fields: InstitutionForm = {
    name: '',
    code: '',
    cnpj: '',
    phone: '',
    address: '',
    latitude: '',
    longitude: '',
    email: '',
    type: '',
  };
  if (record)
    for (const key of Object.keys(fields) as (keyof InstitutionForm)[])
      fields[key] = record[key] == null ? '' : String(record[key]);
  return fields;
}
export function institutionPayload(kind: InstitutionKind, value: InstitutionForm) {
  return kind === 'orgaos'
    ? {
        name: value.name,
        code: value.code,
        cnpj: value.cnpj,
        phone: value.phone,
        address: value.address,
        latitude: value.latitude.trim() === '' ? null : Number(value.latitude),
        longitude: value.longitude.trim() === '' ? null : Number(value.longitude),
      }
    : {
        name: value.name,
        code: value.code,
        phone: value.phone,
        email: value.email,
        type: value.type || null,
      };
}
export function mapsLink(
  value: Pick<InstitutionForm, 'name' | 'address' | 'latitude' | 'longitude'>,
) {
  const query =
    value.latitude !== '' && value.longitude !== ''
      ? value.latitude + ',' + value.longitude
      : value.address || value.name;
  return query
    ? 'https://www.google.com/maps/search/?' + new URLSearchParams({ api: '1', query }).toString()
    : '';
}
export const fieldLabels: Record<string, string> = {
  name: 'Nome',
  code: 'Sigla',
  cnpj: 'CNPJ',
  phone: 'Telefone',
  address: 'Endereço / referência',
  latitude: 'Latitude',
  longitude: 'Longitude',
  type: 'Tipo',
  email: 'E-mail',
};
export const sectorTypes: Record<string, string> = {
  diretoria: 'Diretoria',
  gerencia: 'Gerência',
  coordenacao: 'Coordenação',
};
export default function InstitutionFields({
  kind,
  value,
  onChange,
  readOnly = false,
  disabled = false,
}: {
  kind: InstitutionKind;
  value: InstitutionForm;
  onChange: (value: InstitutionForm) => void;
  readOnly?: boolean;
  disabled?: boolean;
}) {
  const change = (key: keyof InstitutionForm, text: string) => onChange({ ...value, [key]: text });
  const href = mapsLink(value);
  return (
    <>
      <label>
        {kind === 'orgaos' ? 'Nome do órgão' : 'Nome do setor'}
        <input
          name="name"
          value={value.name}
          onChange={(e) => change('name', e.target.value)}
          required
          minLength={kind === 'orgaos' ? 3 : 2}
          maxLength={kind === 'orgaos' ? 160 : 120}
          readOnly={readOnly}
          disabled={disabled}
        />
      </label>
      <div className="form-grid">
        <label>
          Sigla{kind === 'setores' ? ' (opcional)' : ''}
          <input
            name="code"
            value={value.code}
            onChange={(e) => change('code', e.target.value.toUpperCase())}
            required={kind === 'orgaos'}
            minLength={kind === 'orgaos' ? 2 : undefined}
            maxLength={30}
            pattern="[A-Za-z0-9_-]+"
            readOnly={readOnly}
            disabled={disabled}
          />
        </label>
        {kind === 'orgaos' ? (
          <label>
            CNPJ (opcional)
            <input
              name="cnpj"
              value={value.cnpj}
              onChange={(e) => change('cnpj', e.target.value)}
              placeholder="00.000.000/0000-00"
              maxLength={18}
              readOnly={readOnly}
              disabled={disabled}
            />
          </label>
        ) : (
          <label>
            Tipo
            <select
              aria-label="Tipo do setor"
              value={value.type}
              onChange={(e) => change('type', e.target.value)}
              disabled={disabled || readOnly}
            >
              <option value="">Não informado</option>
              {Object.entries(sectorTypes).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <label>
        {kind === 'orgaos' ? 'Telefone fixo (opcional)' : 'Telefone (opcional)'}
        <PhoneInput
          name="phone"
          value={value.phone}
          onValueChange={(next) => change('phone', next)}
          fixed={kind === 'orgaos'}
          readOnly={readOnly}
          disabled={disabled}
        />
      </label>
      {kind === 'setores' ? (
        <label>
          E-mail (opcional)
          <input
            type="email"
            name="email"
            value={value.email}
            onChange={(e) => change('email', e.target.value)}
            maxLength={200}
            readOnly={readOnly}
            disabled={disabled}
          />
        </label>
      ) : (
        <>
          <label>
            Endereço / referência (opcional)
            <textarea
              name="address"
              value={value.address}
              onChange={(e) => change('address', e.target.value)}
              maxLength={300}
              readOnly={readOnly}
              disabled={disabled}
            />
          </label>
          <div className="form-grid">
            <label>
              Latitude (opcional)
              <input
                type="number"
                step="any"
                min={-90}
                max={90}
                name="latitude"
                value={value.latitude}
                onChange={(e) => change('latitude', e.target.value)}
                readOnly={readOnly}
                disabled={disabled}
              />
            </label>
            <label>
              Longitude (opcional)
              <input
                type="number"
                step="any"
                min={-180}
                max={180}
                name="longitude"
                value={value.longitude}
                onChange={(e) => change('longitude', e.target.value)}
                readOnly={readOnly}
                disabled={disabled}
              />
            </label>
          </div>
          <p className="field-help">
            Informe o endereço do órgão ou as duas coordenadas para indicar sua localização.
          </p>
          {href && (
            <a className="secondary" href={href} target="_blank" rel="noreferrer">
              Abrir no Google Maps
            </a>
          )}
        </>
      )}
    </>
  );
}
