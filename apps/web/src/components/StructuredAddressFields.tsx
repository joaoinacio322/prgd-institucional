import { useRef, useState } from 'react';
import { api } from '../api';
import { formatCep } from './LocalizedInputs';

export type StructuredAddress = {
  cep: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  reference: string;
};

export function emptyStructuredAddress(): StructuredAddress {
  return {
    cep: '',
    street: '',
    number: '',
    complement: '',
    neighborhood: '',
    city: '',
    state: 'PE',
    reference: '',
  };
}

export function composeStructuredAddressLine(addr: StructuredAddress): string {
  const streetPart = [addr.street.trim(), addr.number.trim(), addr.complement.trim()]
    .filter(Boolean)
    .join(', ');
  const cityUf = [addr.city.trim(), addr.state.trim().toUpperCase()].filter(Boolean).join('/');
  const area = [addr.neighborhood.trim(), cityUf].filter(Boolean).join(' — ');
  const cepDigits = addr.cep.replace(/\D/g, '');
  const cepPart = cepDigits.length === 8 ? `CEP ${formatCep(cepDigits)}` : '';
  const refPart = addr.reference.trim() ? `Ref.: ${addr.reference.trim()}` : '';
  return [streetPart, area, cepPart, refPart].filter(Boolean).join(' · ');
}

export function parseStructuredAddressLine(raw: string | null | undefined): StructuredAddress {
  const base = emptyStructuredAddress();
  if (!raw || !raw.trim()) return base;
  let text = raw.trim();

  const refMatch = /(?:·|,)\s*Ref\.:\s*(.+)$/i.exec(text);
  if (refMatch) {
    base.reference = refMatch[1].trim();
    text = text.slice(0, refMatch.index).trim();
  }

  const cepMatch = /\bCEP\s*(\d{5})-?(\d{3})\b/i.exec(text);
  if (cepMatch) {
    base.cep = `${cepMatch[1]}-${cepMatch[2]}`;
    text = text
      .replace(cepMatch[0], '')
      .replace(/\s*[·,]\s*$/g, '')
      .trim();
  }

  const cityUfMatch = /([A-Za-zÀ-ÿ\s.-]+?)\s*(?:\/|-)\s*([A-Z]{2})\s*$/.exec(text);
  if (cityUfMatch) {
    base.city = cityUfMatch[1].trim().replace(/^[-·,\s]+/, '');
    base.state = cityUfMatch[2].toUpperCase();
    text = text
      .slice(0, cityUfMatch.index)
      .replace(/\s*[—·,-]+\s*$/g, '')
      .trim();
  }

  const parts = text
    .split(/\s*[·—]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    base.neighborhood = parts[parts.length - 1];
    text = parts.slice(0, -1).join(', ');
  }

  const streetParts = text
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (streetParts.length >= 1) base.street = streetParts[0];
  if (streetParts.length >= 2) base.number = streetParts[1];
  if (streetParts.length >= 3) base.complement = streetParts.slice(2).join(', ');

  return base;
}

export default function StructuredAddressFields({
  value,
  onChange,
  disabled = false,
  required = false,
  idPrefix = 'addr',
  onCepResolved,
  streetPlaceholder = 'Av. Rio Branco',
  referencePlaceholder = 'Ex.: Próximo ao Marco Zero / em frente à praça',
}: {
  value: StructuredAddress;
  onChange: (next: StructuredAddress) => void;
  disabled?: boolean;
  required?: boolean;
  idPrefix?: string;
  onCepResolved?: (next: StructuredAddress) => void;
  streetPlaceholder?: string;
  referencePlaceholder?: string;
}) {
  const [cepBusy, setCepBusy] = useState(false);
  const [cepStatus, setCepStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const lastQueriedCep = useRef('');

  async function lookupCep(cepOverride?: string, snapshot?: StructuredAddress) {
    const base = snapshot ?? value;
    const digits = (cepOverride ?? base.cep).replace(/\D/g, '');
    if (digits.length !== 8) {
      setCepStatus({ kind: 'err', text: 'Informe um CEP válido com 8 dígitos.' });
      return;
    }
    lastQueriedCep.current = digits;
    setCepBusy(true);
    setCepStatus(null);
    try {
      const data = await api<{
        address?: string;
        neighborhood?: string;
        municipality?: string;
        state?: string;
      }>(`/api/locais/cep/${digits}`);
      const next: StructuredAddress = {
        ...base,
        cep: formatCep(digits),
        street: data.address || base.street,
        neighborhood: data.neighborhood || base.neighborhood,
        city: data.municipality || base.city,
        state: (data.state || base.state || 'PE').toUpperCase(),
      };
      onChange(next);
      onCepResolved?.(next);
      setCepStatus({
        kind: 'ok',
        text: 'Endereço preenchido pelo CEP. Informe número, complemento e referência.',
      });
    } catch (err) {
      setCepStatus({
        kind: 'err',
        text: (err as Error).message || 'Não foi possível consultar o CEP. Preencha manualmente.',
      });
    } finally {
      setCepBusy(false);
    }
  }

  function handleCepChange(raw: string) {
    const digits = raw.replace(/\D/g, '').slice(0, 8);
    const formatted = formatCep(digits);
    const next = { ...value, cep: formatted };
    onChange(next);
    if (digits.length < 8) {
      lastQueriedCep.current = '';
      if (cepStatus) setCepStatus(null);
      return;
    }
    if (digits.length === 8 && lastQueriedCep.current !== digits) {
      void lookupCep(digits, next);
    }
  }

  return (
    <div className="v4-cep-block">
      <div className="v4-form-grid-12">
        <div className="v4-col-4 v4-form-field">
          <label htmlFor={`${idPrefix}-cep`}>CEP</label>
          <div className="v4-cep-row">
            <input
              id={`${idPrefix}-cep`}
              type="text"
              inputMode="numeric"
              maxLength={9}
              required={required}
              placeholder="50030-310"
              value={formatCep(value.cep)}
              disabled={disabled || cepBusy}
              onChange={(e) => handleCepChange(e.target.value)}
              className="v4-field-input is-mono"
            />
            <button
              type="button"
              className="v4-btn-tonal v4-cep-btn"
              disabled={disabled || cepBusy}
              onClick={() => void lookupCep()}
            >
              {cepBusy ? '…' : 'Buscar'}
            </button>
          </div>
        </div>

        <div className="v4-col-6 v4-form-field">
          <label htmlFor={`${idPrefix}-street`}>Rua / Logradouro</label>
          <input
            id={`${idPrefix}-street`}
            type="text"
            maxLength={250}
            required={required}
            placeholder={streetPlaceholder}
            value={value.street}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, street: e.target.value })}
            className="v4-field-input"
          />
        </div>

        <div className="v4-col-2 v4-form-field">
          <label htmlFor={`${idPrefix}-number`}>Número</label>
          <input
            id={`${idPrefix}-number`}
            type="text"
            maxLength={30}
            required={required}
            placeholder="193"
            value={value.number}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, number: e.target.value })}
            className="v4-field-input is-mono"
          />
        </div>

        <div className="v4-col-4 v4-form-field">
          <label htmlFor={`${idPrefix}-complement`}>Complemento</label>
          <input
            id={`${idPrefix}-complement`}
            type="text"
            maxLength={160}
            placeholder="Ex.: Térreo, Bloco A"
            value={value.complement}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, complement: e.target.value })}
            className="v4-field-input"
          />
        </div>

        <div className="v4-col-3 v4-form-field">
          <label htmlFor={`${idPrefix}-neighborhood`}>Bairro</label>
          <input
            id={`${idPrefix}-neighborhood`}
            type="text"
            maxLength={120}
            required={required}
            placeholder="Bairro do Recife"
            value={value.neighborhood}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, neighborhood: e.target.value })}
            className="v4-field-input"
          />
        </div>

        <div className="v4-col-3 v4-form-field">
          <label htmlFor={`${idPrefix}-city`}>Cidade</label>
          <input
            id={`${idPrefix}-city`}
            type="text"
            maxLength={120}
            required={required}
            placeholder="Recife"
            value={value.city}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, city: e.target.value })}
            className="v4-field-input"
          />
        </div>

        <div className="v4-col-2 v4-form-field">
          <label htmlFor={`${idPrefix}-state`}>UF</label>
          <input
            id={`${idPrefix}-state`}
            type="text"
            maxLength={2}
            placeholder="PE"
            value={value.state}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...value,
                state: e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 2),
              })
            }
            className="v4-field-input is-mono v4-uf-input"
          />
        </div>

        <div className="v4-col-12 v4-form-field">
          <label htmlFor={`${idPrefix}-reference`}>Ponto de referência</label>
          <input
            id={`${idPrefix}-reference`}
            type="text"
            maxLength={250}
            placeholder={referencePlaceholder}
            value={value.reference}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, reference: e.target.value })}
            className="v4-field-input"
          />
        </div>
      </div>

      {cepStatus && (
        <p
          className={`v4-cep-feedback ${cepStatus.kind === 'err' ? 'is-err' : 'is-ok'}`}
          role={cepStatus.kind === 'err' ? 'alert' : 'status'}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            {cepStatus.kind === 'err' ? 'error' : 'check_circle'}
          </span>
          <span>{cepStatus.text}</span>
        </p>
      )}
    </div>
  );
}
