import { createHash } from 'node:crypto';
import { z } from 'zod';
export const venueResources = {
  cadeiras: 'Cadeiras',
  iluminacao: 'Iluminação',
  som: 'Sonorização',
  projetor: 'Projetor',
  microfone: 'Microfone',
  internet: 'Internet / Wi-Fi',
  ar_condicionado: 'Ar-condicionado',
  acessibilidade: 'Acessibilidade',
  palco: 'Palco',
  tela: 'Tela de projeção',
  coffee_break: 'Espaço para coffee break',
  operador: 'Operador de equipamentos',
  mesas: 'Mesas',
  estacionamento: 'Estacionamento',
  banheiro_acessivel: 'Banheiro acessível',
};
export const venueNatures = {
  estadual: 'Público estadual',
  federal: 'Público federal',
  municipal: 'Público municipal',
  privado: 'Privado',
  entidade: 'Entidade / associação',
  outro: 'Outra natureza',
  nao_informado: 'Não informada',
};
export const venueCategories = {
  estadual: 'Estadual',
  municipal: 'Municipal',
  privado: 'Privado',
  outro: 'Outro',
};
export const venueCategory = (nature: keyof typeof venueNatures) =>
  nature === 'estadual' || nature === 'municipal' || nature === 'privado' ? nature : 'outro';
export const venueStatuses = {
  ativo: 'Ativo',
  indisponivel: 'Temporariamente indisponível',
  inativo: 'Arquivado',
};
export const resourceKeys = Object.keys(venueResources) as (keyof typeof venueResources)[];
export const venueText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine(
      (v) => !/[\p{Cs}\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v),
      'Texto contém caracteres inválidos.',
    );
const optionalText = (max: number) =>
  venueText(max)
    .nullable()
    .default(null)
    .transform((v) => v || null);
const contactPhone = z
  .string()
  .regex(/^[0-9]{10,11}$/, 'Informe o DDD e o número de telefone, com 10 ou 11 dígitos.')
  .nullable()
  .default(null);
const quantity = z.number().int().min(0).max(1000000).nullable().default(null);
const resources = z
  .object(
    Object.fromEntries(
      resourceKeys.map((k) => [k, z.boolean().nullable().default(null)]),
    ) as Record<keyof typeof venueResources, z.ZodDefault<z.ZodNullable<z.ZodBoolean>>>,
  )
  .strict()
  .default(
    () =>
      Object.fromEntries(resourceKeys.map((k) => [k, null])) as Record<
        keyof typeof venueResources,
        boolean | null
      >,
  );
export const venueFields = z
  .object({
    name: venueText(180).refine((v) => v.length > 0, 'Informe este campo.'),
    space: venueText(180).refine((v) => v.length > 0, 'Informe este campo.'),
    neighborhood: optionalText(120),
    municipality: optionalText(120),
    address: optionalText(500),
    postal_code: z
      .string()
      .regex(/^[0-9]{8}$/)
      .nullable()
      .default(null),
    state: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullable()
      .default(null),
    address_number: optionalText(30),
    address_reference: optionalText(250),
    capacity: quantity,
    nature: z
      .enum(
        Object.keys(venueNatures) as [keyof typeof venueNatures, ...(keyof typeof venueNatures)[]],
      )
      .default('nao_informado'),
    administrator: optionalText(180),
    status: z.enum(['ativo', 'indisponivel', 'inativo']).default('ativo'),
    chair_count: quantity,
    microphone_count: quantity,
    chair_type: optionalText(500),
    usage: optionalText(1000),
    dimensions: optionalText(500),
    stage_dimensions: optionalText(500),
    photos_url: optionalText(2000).refine((v) => {
      if (!v) return true;
      try {
        const u = new URL(v);
        return u.protocol === 'https:' && !u.username && !u.password;
      } catch {
        return false;
      }
    }, 'Informe um link HTTPS válido, sem credenciais.'),
    contact: optionalText(500),
    contact_name_1: optionalText(150),
    contact_phone_1: contactPhone,
    contact_name_2: optionalText(150),
    contact_phone_2: contactPhone,
    email: optionalText(254).refine(
      (v) => !v || z.email().safeParse(v).success,
      'Informe um e-mail válido.',
    ),
    notes: optionalText(4000),
    resources,
  })
  .strict();
export function checkVenue(v: z.infer<typeof venueFields>, ctx: z.RefinementCtx) {
  for (const [resource, field] of [
    ['cadeiras', 'chair_count'],
    ['microfone', 'microphone_count'],
  ] as const) {
    const known = v.resources[resource],
      n = v[field];
    if (n !== null && ((known !== true && n > 0) || (known === true && n === 0)))
      ctx.addIssue({
        code: 'custom',
        path: [field],
        message: 'Confira a quantidade e a disponibilidade do recurso.',
      });
  }
}
export const venueBody = venueFields.superRefine(checkVenue);
export const venueUpdate = venueFields
  .extend({ version: z.number().int().min(1).max(2147483646) })
  .superRefine(checkVenue);
export type VenueData = z.infer<typeof venueFields>;
export type Venue = VenueData & {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
  updated_by_name: string;
};
export const venueColumns = Object.keys(venueFields.shape) as (keyof VenueData)[];
export const venueIdentity = (v: VenueData) =>
  createHash('sha256')
    .update(
      JSON.stringify(
        [
          v.name,
          v.space,
          v.neighborhood,
          v.municipality,
          v.address,
          ...(v.address_number ? [v.address_number] : []),
        ].map((s) =>
          (s ?? '')
            .normalize('NFKD')
            .replace(/\p{M}/gu, '')
            .trim()
            .replace(/\s+/g, ' ')
            .toLowerCase(),
        ),
      ),
    )
    .digest('hex');
