import {
  cleanContactsForSave,
  normalizeContacts,
  type ContactEntry,
} from './ContactsRepeater';
import { formatCep, PhoneInput } from './LocalizedInputs';

export type InstitutionKind = 'orgaos' | 'setores';

export type InstitutionDetail = {
  record: Record<string, any>;
  impact: Record<string, number> | null;
};

export const legalNatures = [
  'Órgão da Administração Direta',
  'Autarquia Estadual',
  'Empresa Pública',
  'Fundação Estadual',
  'Sociedade de Economia Mista',
] as const;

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
  legal_nature: string;
  website: string;
  siafe_code: string;
  cep: string;
  street: string;
  address_number: string;
  address_complement: string;
  neighborhood: string;
  city: string;
  state: string;
  reference_point: string;
  contacts: ContactEntry[];
  logo_image: string;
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
    legal_nature: '',
    website: '',
    siafe_code: '',
    cep: '',
    street: '',
    address_number: '',
    address_complement: '',
    neighborhood: '',
    city: '',
    state: 'PE',
    reference_point: '',
    contacts: [{ name: '', phone: '', email: '' }],
    logo_image: '',
  };
  if (record) {
    for (const key of Object.keys(fields) as (keyof InstitutionForm)[]) {
      if (key === 'contacts') continue;
      if (record[key] != null) fields[key] = String(record[key]);
      else if (key === 'state' && record[key] == null) fields[key] = 'PE';
    }
    const rawContacts = Array.isArray(record.contacts)
      ? (record.contacts as ContactEntry[])
      : undefined;
    fields.contacts = normalizeContacts(rawContacts, [
      {
        name: '',
        phone: fields.phone,
        email: fields.email,
      },
    ]);
  }
  return fields;
}

export function formatStructuredAddress(
  value: Partial<
    Pick<
      InstitutionForm,
      | 'street'
      | 'address_number'
      | 'address_complement'
      | 'neighborhood'
      | 'city'
      | 'state'
      | 'cep'
      | 'reference_point'
      | 'address'
    >
  >,
) {
  const street = [
    (value.street ?? '').trim(),
    (value.address_number ?? '').trim(),
    (value.address_complement ?? '').trim(),
  ]
    .filter(Boolean)
    .join(', ');
  const neighborhood = (value.neighborhood ?? '').trim();
  const city = (value.city ?? '').trim();
  const state = (value.state ?? '').trim();
  const cityUf = [city, state].filter(Boolean).join('/');
  const locality = [neighborhood, cityUf].filter(Boolean).join(', ');
  if (street || locality) {
    return [street, locality].filter(Boolean).join(' — ');
  }
  return (value.address ?? '').trim();
}

export function formatShortAddress(
  value: Partial<
    Pick<
      InstitutionForm,
      'street' | 'address_number' | 'neighborhood' | 'city' | 'state' | 'address'
    >
  >,
) {
  const street = [(value.street ?? '').trim(), (value.address_number ?? '').trim()]
    .filter(Boolean)
    .join(', ');
  const neighborhood = (value.neighborhood ?? '').trim();
  const city = (value.city ?? '').trim();
  const state = (value.state ?? '').trim();
  const cityUf = [city, state].filter(Boolean).join('/');
  const locality = [neighborhood, cityUf].filter(Boolean).join(', ');
  if (street && locality) return `${street} · ${locality}`;
  if (locality) return locality;
  if (street) return street;
  return (value.address ?? '').trim();
}

export function composeGeocodeAddress(
  value: Partial<
    Pick<
      InstitutionForm,
      'street' | 'address_number' | 'neighborhood' | 'city' | 'state' | 'cep' | 'address'
    >
  >,
) {
  const street = [(value.street ?? '').trim(), (value.address_number ?? '').trim()]
    .filter(Boolean)
    .join(', ');
  const neighborhood = (value.neighborhood ?? '').trim();
  const city = (value.city ?? '').trim();
  const state = (value.state ?? '').trim().toUpperCase();
  const cepDigits = (value.cep ?? '').replace(/\D/g, '');
  const cepFmt = cepDigits.length === 8 ? `CEP ${formatCep(cepDigits)}` : '';
  if (street && city && state) {
    return [street, neighborhood, `${city} - ${state}`, cepFmt].filter(Boolean).join(', ');
  }
  return (value.address ?? '').trim();
}

export async function prepareOrgLogo(file: File): Promise<string> {
  const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
  if (!allowed.includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('Escolha uma imagem PNG, JPEG, WebP ou SVG de até 5 MB.');
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler o arquivo de logotipo.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Não foi possível processar o logotipo.');
    const natW = img.naturalWidth || 256;
    const natH = img.naturalHeight || 256;
    for (const maxSize of [256, 192, 128]) {
      const scale = Math.min(1, maxSize / Math.max(natW, natH));
      canvas.width = Math.max(1, Math.round(natW * scale));
      canvas.height = Math.max(1, Math.round(natH * scale));
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/webp', 0.86);
      if (dataUrl.startsWith('data:image/webp;base64,') && dataUrl.length <= 120000) {
        return dataUrl;
      }
    }
    throw new Error('O logotipo ficou muito grande. Escolha uma imagem menor.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function institutionPayload(kind: InstitutionKind, value: InstitutionForm) {
  if (kind === 'setores') {
    return {
      name: value.name,
      code: value.code,
      phone: value.phone,
      email: value.email,
      type: value.type || null,
    };
  }
  const computedAddress = formatStructuredAddress(value) || value.address.trim();
  const cepDigits = value.cep.replace(/\D/g, '');
  const formattedCep = cepDigits.length === 8 ? formatCep(cepDigits) : value.cep.trim();
  const cleanedContacts = cleanContactsForSave(value.contacts ?? []);
  const firstFixedPhone = cleanedContacts.find((c) => /^[1-9]\d{9}$/.test(c.phone))?.phone ?? '';
  const legacyFixedPhone = /^[1-9]\d{9}$/.test(value.phone.replace(/\D/g, ''))
    ? value.phone.replace(/\D/g, '')
    : '';
  const primaryEmail = cleanedContacts.find((c) => c.email)?.email ?? value.email.trim();
  return {
    name: value.name,
    code: value.code,
    cnpj: value.cnpj,
    phone: firstFixedPhone || legacyFixedPhone,
    address: computedAddress,
    latitude: value.latitude.trim() === '' ? null : Number(value.latitude),
    longitude: value.longitude.trim() === '' ? null : Number(value.longitude),
    legal_nature: value.legal_nature.trim(),
    email: primaryEmail,
    website: value.website.trim(),
    siafe_code: value.siafe_code.trim(),
    cep: formattedCep,
    street: value.street.trim(),
    address_number: value.address_number.trim(),
    address_complement: value.address_complement.trim(),
    neighborhood: value.neighborhood.trim(),
    city: value.city.trim(),
    state: value.state.trim().toUpperCase(),
    reference_point: value.reference_point.trim(),
    contacts: cleanedContacts,
    logo_image: value.logo_image.trim() ? value.logo_image.trim() : null,
  };
}

export function mapsLink(
  value: Pick<
    InstitutionForm,
    'name' | 'address' | 'latitude' | 'longitude' | 'street' | 'neighborhood' | 'city' | 'state'
  >,
) {
  const structured = formatStructuredAddress(value);
  const query =
    value.latitude !== '' && value.longitude !== ''
      ? value.latitude + ',' + value.longitude
      : structured || value.address || value.name;
  return query
    ? 'https://www.google.com/maps/search/?' + new URLSearchParams({ api: '1', query }).toString()
    : '';
}

export const fieldLabels: Record<string, string> = {
  name: 'Nome',
  code: 'Sigla',
  cnpj: 'CNPJ',
  phone: 'Telefone',
  address: 'Endereço oficial',
  latitude: 'Latitude',
  longitude: 'Longitude',
  type: 'Tipo',
  email: 'E-mail institucional',
  legal_nature: 'Natureza jurídica',
  website: 'Portal oficial',
  siafe_code: 'Código SIAFE',
  cep: 'CEP',
  street: 'Logradouro',
  address_number: 'Número',
  address_complement: 'Complemento',
  neighborhood: 'Bairro',
  city: 'Cidade',
  state: 'UF',
  reference_point: 'Ponto de referência',
  contacts: 'Contatos institucionais',
  logo_image: 'Logotipo institucional',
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
