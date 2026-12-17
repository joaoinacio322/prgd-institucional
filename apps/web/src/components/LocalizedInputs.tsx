import { useState, type ComponentPropsWithoutRef } from 'react';

type InputProps = Omit<
  ComponentPropsWithoutRef<'input'>,
  'type' | 'value' | 'defaultValue' | 'onChange' | 'maxLength' | 'minLength' | 'pattern'
> & {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
};

const isoDate = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;

function updateMaskedText(input: HTMLInputElement, text: string) {
  const raw = input.value;
  if (raw === text) return;
  const offset = input.selectionStart ?? raw.length;
  const digitsBeforeCursor = raw.slice(0, offset).replace(/\D/g, '').length;
  let cursor = 0;
  let remaining = digitsBeforeCursor;
  while (cursor < text.length && remaining > 0) {
    if (/\d/.test(text[cursor++])) remaining--;
  }
  input.value = text;
  const position = offset === raw.length ? text.length : cursor;
  input.setSelectionRange(position, position);
}

export function localDateTimeInputValue(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function formatInputDate(value: string) {
  const match = isoDate.exec(value);
  if (!match) return value;
  const [, year, month, day, hour, minute] = match;
  return day + '/' + month + '/' + year + (hour ? ' ' + hour + ':' + minute : '');
}

function maskDate(value: string, withTime: boolean) {
  const digits = formatInputDate(value)
    .replace(/\D/g, '')
    .slice(0, withTime ? 12 : 8);
  const date = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)]
    .filter(Boolean)
    .join('/');
  const time = [digits.slice(8, 10), digits.slice(10, 12)].filter(Boolean).join(':');
  return time ? date + ' ' + time : date;
}

function parseInputDate(value: string, withTime: boolean) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2}))?$/.exec(value);
  if (!match) return '';
  const [, day, month, year, hour, minute] = match;
  if (year === '0000' || withTime !== Boolean(hour)) return '';
  const date = year + '-' + month + '-' + day;
  const utc = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(utc.getTime()) || utc.toISOString().slice(0, 10) !== date) return '';
  if (!withTime) return date;
  if (Number(hour) > 23 || Number(minute) > 59) return '';
  return date + 'T' + hour + ':' + minute;
}

export function DateInput({
  name,
  value,
  defaultValue = '',
  onValueChange,
  disabled,
  withTime = false,
  ...props
}: InputProps & { withTime?: boolean }) {
  const [draft, setDraft] = useState<{ text: string; value: string }>();
  const text =
    draft && (value === undefined || draft.value === value)
      ? draft.text
      : formatInputDate(value ?? defaultValue);
  const canonical = parseInputDate(text, withTime);
  return (
    <>
      <input
        {...props}
        type="text"
        inputMode="numeric"
        placeholder={withTime ? 'DD/MM/AAAA HH:mm' : 'DD/MM/AAAA'}
        title={
          withTime
            ? 'Informe uma data e hora válidas (DD/MM/AAAA HH:mm).'
            : 'Informe uma data válida (DD/MM/AAAA).'
        }
        disabled={disabled}
        value={text}
        ref={(input) =>
          input?.setCustomValidity(
            text && !canonical
              ? withTime
                ? 'Informe uma data e hora válidas.'
                : 'Informe uma data válida.'
              : '',
          )
        }
        onChange={(event) => {
          const next = maskDate(event.currentTarget.value, withTime);
          const parsed = parseInputDate(next, withTime);
          updateMaskedText(event.currentTarget, next);
          setDraft({ text: next, value: parsed });
          if (parsed !== value) onValueChange?.(parsed);
        }}
      />
      {name && <input type="hidden" name={name} value={canonical} disabled={disabled} />}
    </>
  );
}

function phoneDigits(value: string) {
  const digits = value.replace(/\D/g, '');
  return /^55\d{10,11}$/.test(digits) ? digits.slice(2) : digits;
}

export function formatPhone(value: string) {
  if (!/^[+\d\s().-]+$/.test(value)) return value;
  const digits = phoneDigits(value);
  if (!digits || digits.length > 11) return value;
  if (digits.length < 3) return '(' + digits;
  const prefix = digits.length === 11 ? 7 : 6;
  return (
    '(' +
    digits.slice(0, 2) +
    ') ' +
    digits.slice(2, prefix) +
    (digits.length > prefix ? '-' + digits.slice(prefix) : '')
  );
}

export function formatCep(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  return digits.length > 5 ? digits.slice(0, 5) + '-' + digits.slice(5) : digits;
}

export function PhoneInput({
  value,
  defaultValue = '',
  onValueChange,
  fixed = false,
  ...props
}: InputProps & { fixed?: boolean }) {
  const [draft, setDraft] = useState(defaultValue);
  return (
    <input
      {...props}
      type="tel"
      inputMode="tel"
      maxLength={15}
      placeholder={props.placeholder ?? (fixed ? '(00) 0000-0000' : '(00) 00000-0000')}
      pattern={
        fixed
          ? String.raw`\([1-9][0-9]\) [0-9]{4}-[0-9]{4}`
          : String.raw`\([1-9][0-9]\) [0-9]{4,5}-[0-9]{4}`
      }
      title={
        fixed
          ? 'Informe o telefone fixo com DDD.'
          : 'Informe o telefone com DDD e 10 ou 11 dígitos.'
      }
      value={formatPhone(value ?? draft)}
      onChange={(event) => {
        const digits = phoneDigits(event.currentTarget.value).slice(0, 11);
        updateMaskedText(event.currentTarget, formatPhone(digits));
        if (value === undefined) setDraft(digits);
        onValueChange?.(digits);
      }}
    />
  );
}
