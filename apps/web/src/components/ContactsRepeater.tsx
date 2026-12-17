import { PhoneInput } from './LocalizedInputs';

export type ContactEntry = {
  name: string;
  phone: string;
  email: string;
};

export function emptyContact(): ContactEntry {
  return { name: '', phone: '', email: '' };
}

export function normalizeContacts(
  list: ContactEntry[] | null | undefined,
  fallback?: Partial<ContactEntry>[],
): ContactEntry[] {
  const source =
    Array.isArray(list) && list.length > 0
      ? list
      : (fallback ?? []).filter((c) => (c.name || c.phone || c.email)?.trim());
  const cleaned = source.map((c) => ({
    name: String(c.name ?? ''),
    phone: String(c.phone ?? '').replace(/\D/g, '').slice(0, 11),
    email: String(c.email ?? ''),
  }));
  return cleaned.length > 0 ? cleaned : [emptyContact()];
}

export function cleanContactsForSave(list: ContactEntry[]): ContactEntry[] {
  return list
    .map((c) => ({
      name: c.name.trim(),
      phone: c.phone.replace(/\D/g, '').slice(0, 11),
      email: c.email.trim().toLowerCase(),
    }))
    .filter((c) => c.name || c.phone || c.email);
}

export default function ContactsRepeater({
  contacts,
  onChange,
  disabled = false,
  idPrefix = 'contact',
  nameLabel = 'Nome da pessoa / responsável',
  namePlaceholder = 'Ex.: Mariana Alves (Portaria)',
  phoneLabel = 'Telefone / WhatsApp',
  phonePlaceholder = '(81) 3183-0000',
  emailLabel = 'E-mail',
  emailPlaceholder = 'contato@ati.pe.gov.br',
}: {
  contacts: ContactEntry[];
  onChange: (next: ContactEntry[]) => void;
  disabled?: boolean;
  idPrefix?: string;
  nameLabel?: string;
  namePlaceholder?: string;
  phoneLabel?: string;
  phonePlaceholder?: string;
  emailLabel?: string;
  emailPlaceholder?: string;
}) {
  const rows = contacts.length > 0 ? contacts : [emptyContact()];

  function updateRow(index: number, patch: Partial<ContactEntry>) {
    onChange(rows.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function removeRow(index: number) {
    if (rows.length <= 1) {
      onChange([emptyContact()]);
      return;
    }
    onChange(rows.filter((_, i) => i !== index));
  }

  return (
    <div className="v4-contacts-list">
      {rows.map((row, index) => (
        <div key={index} className="v4-contact-row">
          <div className="v4-contact-col-name v4-form-field">
            <label htmlFor={`${idPrefix}-name-${index}`}>{nameLabel}</label>
            <input
              id={`${idPrefix}-name-${index}`}
              type="text"
              maxLength={150}
              placeholder={namePlaceholder}
              value={row.name}
              disabled={disabled}
              onChange={(e) => updateRow(index, { name: e.target.value })}
              className="v4-field-input"
            />
          </div>

          <div className="v4-contact-col-phone v4-form-field">
            <label htmlFor={`${idPrefix}-phone-${index}`}>{phoneLabel}</label>
            <PhoneInput
              id={`${idPrefix}-phone-${index}`}
              placeholder={phonePlaceholder}
              value={row.phone}
              disabled={disabled}
              onValueChange={(digits) => updateRow(index, { phone: digits })}
              className="v4-field-input is-mono"
            />
          </div>

          <div className="v4-contact-col-email v4-form-field">
            <label htmlFor={`${idPrefix}-email-${index}`}>{emailLabel}</label>
            <input
              id={`${idPrefix}-email-${index}`}
              type="email"
              maxLength={200}
              placeholder={emailPlaceholder}
              value={row.email}
              disabled={disabled}
              onChange={(e) => updateRow(index, { email: e.target.value })}
              className="v4-field-input"
            />
          </div>

          <div className="v4-contact-col-action">
            <button
              type="button"
              className="v4-contact-del-btn"
              aria-label="Remover contato"
              title={rows.length <= 1 ? 'Limpar contato' : 'Remover contato'}
              disabled={disabled}
              onClick={() => removeRow(index)}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                delete
              </span>
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
