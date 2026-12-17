import { z } from 'zod';
import { eventImage } from './event-image.js';

export function validCnpj(value: string) {
  if (!/^[A-Z0-9]{12}\d{2}$/.test(value) || /^(.)\1{13}$/.test(value)) return false;
  function digit(base: string) {
    let sum = 0,
      weight = 2;
    for (let i = base.length - 1; i >= 0; i--) {
      sum += (base.charCodeAt(i) - 48) * weight;
      weight = weight === 9 ? 2 : weight + 1;
    }
    const remainder = sum % 11;
    return String(remainder < 2 ? 0 : 11 - remainder);
  }
  const first = digit(value.slice(0, 12));
  return value.slice(-2) === first + digit(value.slice(0, 12) + first);
}
const cnpj = z
  .string()
  .trim()
  .max(24)
  .default('')
  .refine((v) => /^[A-Za-z0-9./\s-]*$/.test(v), 'CNPJ inválido.')
  .transform((v) => v.replace(/[.\/\s-]/g, '').toUpperCase())
  .refine((v) => !v || validCnpj(v), 'CNPJ inválido. Confira os dígitos verificadores.');
function phone(fixed: boolean) {
  return z
    .string()
    .trim()
    .max(30)
    .default('')
    .refine((v) => /^[+\d\s().-]*$/.test(v), 'Telefone inválido.')
    .transform((v) => {
      let n = v.replace(/\D/g, '');
      if ((n.length === 12 || n.length === 13) && n.startsWith('55')) n = n.slice(2);
      return n;
    })
    .refine(
      (v) => !v || (fixed ? /^[1-9]\d{9}$/.test(v) : /^[1-9]\d{9,10}$/.test(v)),
      fixed ? 'Informe telefone fixo com DDD e 10 dígitos.' : 'Informe telefone com DDD.',
    );
}
export const catalogName = (max: number) =>
  z
    .string()
    .trim()
    .min(2)
    .max(max)
    .transform((v) => v.replace(/\s+/g, ' '));
export const catalogCode = z
  .string()
  .trim()
  .max(30)
  .transform((v) => v.toUpperCase())
  .refine(
    (v) => v.length <= 30 && /^[A-Z0-9_-]+$/.test(v),
    'Use letras, números, hífen ou sublinhado na sigla.',
  );
export const sectorData = z
  .object({
    name: catalogName(120),
    code: z.union([z.literal(''), catalogCode]).default(''),
    phone: phone(false),
    email: z
      .union([z.literal(''), z.string().trim().email().max(200)])
      .default('')
      .transform((v) => v.toLowerCase()),
    type: z.enum(['diretoria', 'gerencia', 'coordenacao']).nullable().default(null),
  })
  .strict();
export const organizationContact = z
  .object({
    name: z.string().trim().max(150).default(''),
    phone: phone(false),
    email: z
      .union([z.literal(''), z.string().trim().email().max(200)])
      .default('')
      .transform((v) => v.toLowerCase()),
  })
  .strict();
export const organizationData = z
  .object({
    name: catalogName(160).refine((v) => v.length >= 3),
    code: catalogCode.refine((v) => v.length >= 2),
    cnpj,
    phone: phone(true),
    address: z.string().trim().max(300).default(''),
    latitude: z.number().finite().min(-90).max(90).nullable().default(null),
    longitude: z.number().finite().min(-180).max(180).nullable().default(null),
    legal_nature: z.string().trim().max(80).default(''),
    email: z
      .union([z.literal(''), z.string().trim().email().max(200)])
      .default('')
      .transform((v) => v.toLowerCase()),
    website: z.string().trim().max(200).default(''),
    siafe_code: z.string().trim().max(30).default(''),
    cep: z.string().trim().max(12).default(''),
    street: z.string().trim().max(200).default(''),
    address_number: z.string().trim().max(30).default(''),
    address_complement: z.string().trim().max(160).default(''),
    neighborhood: z.string().trim().max(120).default(''),
    city: z.string().trim().max(120).default(''),
    state: z
      .string()
      .trim()
      .max(2)
      .default('')
      .transform((v) => v.toUpperCase()),
    reference_point: z.string().trim().max(200).default(''),
    contacts: z.array(organizationContact).max(20).default([]),
    logo_image: eventImage.nullable().default(null),
  })
  .strict()
  .refine(
    (v) => (v.latitude === null) === (v.longitude === null),
    'Informe latitude e longitude juntas.',
  );
export type OrganizationData = z.infer<typeof organizationData>;
export type SectorData = z.infer<typeof sectorData>;
