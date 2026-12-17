import { z } from 'zod';
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_ORIGIN: z.string().url().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1),
  DATABASE_SSL_CA: z.string().optional(),
  EVENT_MAP_GEOCODER_URL: z.url({ protocol: /^https$/ }).default('https://nominatim.openstreetmap.org/search'),
  DOE_INTEGRACAO_TOKEN: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  DOE_STAKEHOLDERS_TOKEN: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  AUTH_MODE: z.enum(['disabled', 'development', 'oidc', 'google', 'ldap']).default('disabled'),
  SESSION_TTL_MINUTES: z.coerce.number().int().min(5).max(480).default(30),
  LDAP_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  LDAP_URL: z.string().optional(),
  LDAP_STARTTLS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  LDAP_TLS_CA: z.string().optional(),
  LDAP_BASE_DN: z.string().optional(),
  LDAP_BIND_DN: z.string().optional(),
  LDAP_BIND_PASSWORD: z.string().optional(),
  LDAP_USER_FILTER: z
    .string()
    .min(1)
    .default('(|(mail={{username}})(uid={{username}})(sAMAccountName={{username}}))'),
  LDAP_ATTR_UID: z.string().min(1).default('uid'),
  LDAP_ATTR_EMAIL: z.string().min(1).default('mail'),
  LDAP_ATTR_NAME: z.string().min(1).default('cn'),
  LDAP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(8000),
  LDAP_AUTO_REGISTER: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  OIDC_ISSUER: z.string().url().optional(),
  OIDC_LOCAL_PILOT: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  OIDC_LDAP_AUTO_REGISTER: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  OIDC_CLIENT_ID: z.string().optional(),
  OIDC_CLIENT_SECRET: z.string().optional(),
  PASSWORD_LOGIN: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  PASSWORD_PEPPER: z
    .string()
    .regex(/^[0-9a-f]{64}$/i)
    .optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.email().optional(),
  EVENT_RECEIPT_EMAIL: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  TRUST_PROXY: z.enum(['false', 'loopback']).default('false'),
});
export type Config = z.infer<typeof schema>;
export function readConfig(input: NodeJS.ProcessEnv = process.env): Config {
  const c = schema.parse(input);
  if (c.DOE_STAKEHOLDERS_TOKEN && c.DOE_STAKEHOLDERS_TOKEN === c.DOE_INTEGRACAO_TOKEN)
    throw Error(
      'Configure credenciais distintas para a consulta de stakeholders e o recebimento DOE.',
    );
  const url = new URL(c.APP_ORIGIN);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw Error('APP_ORIGIN deve conter somente a origem, sem caminho.');
  c.APP_ORIGIN = url.origin;
  if (
    c.AUTH_MODE === 'development' &&
    (c.NODE_ENV === 'production' || !['127.0.0.1', '::1', 'localhost'].includes(c.HOST))
  )
    throw Error('Autenticação demonstrativa só é permitida fora de produção e em loopback.');
  if (
    c.NODE_ENV === 'production' &&
    (!['oidc', 'google', 'ldap'].includes(c.AUTH_MODE) || url.protocol !== 'https:')
  )
    throw Error('Produção exige autenticação OIDC, LDAP ou Google e APP_ORIGIN HTTPS.');
  const loopback = (host: string) => ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host);
  if (
    c.OIDC_LOCAL_PILOT &&
    (c.NODE_ENV === 'production' || !loopback(c.HOST) || !loopback(url.hostname))
  )
    throw Error('O piloto de identidade exige execução local fora de produção.');
  if (c.OIDC_LDAP_AUTO_REGISTER && (c.AUTH_MODE !== 'oidc' || c.OIDC_LOCAL_PILOT))
    throw Error('O cadastro automático LDAP exige o provedor OIDC institucional.');
  if (
    c.PASSWORD_LOGIN &&
    (c.AUTH_MODE === 'disabled' ||
      !c.PASSWORD_PEPPER ||
      !c.SMTP_HOST ||
      !c.SMTP_FROM ||
      Boolean(c.SMTP_USER) !== Boolean(c.SMTP_PASSWORD))
  )
    throw Error('Configure a autenticação e o envio SMTP para habilitar o acesso por senha.');
  if (c.EVENT_RECEIPT_EMAIL &&
      (!c.SMTP_HOST || !c.SMTP_FROM || Boolean(c.SMTP_USER) !== Boolean(c.SMTP_PASSWORD)))
    throw Error('Configure o SMTP antes de habilitar o envio de comprovantes de inscrição.');
  if (c.AUTH_MODE === 'google') {
    if (c.OIDC_LOCAL_PILOT) throw Error('Google não utiliza o piloto HTTP do Keycloak.');
    if (c.OIDC_ISSUER && c.OIDC_ISSUER !== 'https://accounts.google.com')
      throw Error('O modo Google aceita somente o emissor oficial do Google.');
    c.OIDC_ISSUER = 'https://accounts.google.com';
  }
  if (c.AUTH_MODE === 'oidc' || c.AUTH_MODE === 'google') {
    if (!c.OIDC_ISSUER || !c.OIDC_CLIENT_ID || !c.OIDC_CLIENT_SECRET)
      throw Error('OIDC exige emissor, identificação e segredo do cliente.');
    const issuer = new URL(c.OIDC_ISSUER);
    if (issuer.username || issuer.password || issuer.search || issuer.hash)
      throw Error('O emissor não pode conter credenciais, query ou fragmento.');
    if (
      issuer.protocol !== 'https:' &&
      !(c.OIDC_LOCAL_PILOT && issuer.protocol === 'http:' && loopback(issuer.hostname))
    )
      throw Error('OIDC exige HTTPS; HTTP é permitido somente no piloto explícito em loopback.');
    if (c.OIDC_LOCAL_PILOT && !loopback(issuer.hostname))
      throw Error('O piloto local não pode usar emissor fora de loopback.');
    if (url.protocol === 'http:' && (!loopback(c.HOST) || !loopback(url.hostname)))
      throw Error('Retorno OIDC em HTTP é permitido somente em loopback.');
  }
  if (c.AUTH_MODE === 'ldap') c.LDAP_ENABLED = true;
  if (c.LDAP_ENABLED) {
    if (!c.LDAP_URL || !c.LDAP_BASE_DN)
      throw Error('LDAP exige LDAP_URL e LDAP_BASE_DN configurados.');
    if (Boolean(c.LDAP_BIND_DN) !== Boolean(c.LDAP_BIND_PASSWORD))
      throw Error('Configure LDAP_BIND_DN e LDAP_BIND_PASSWORD em conjunto.');
    const ldapUrl = new URL(c.LDAP_URL);
    if (!['ldap:', 'ldaps:'].includes(ldapUrl.protocol))
      throw Error('LDAP_URL deve usar o protocolo ldaps:// ou ldap://.');
    if (ldapUrl.username || ldapUrl.password)
      throw Error('LDAP_URL não pode conter credenciais na URL.');
    if (
      ldapUrl.protocol === 'ldap:' &&
      !c.LDAP_STARTTLS &&
      (c.NODE_ENV === 'production' || !loopback(ldapUrl.hostname))
    )
      throw Error('LDAP exige LDAPS (ldaps://) ou StartTLS fora de loopback de teste.');
    if (!c.LDAP_USER_FILTER.includes('{{username}}'))
      throw Error('LDAP_USER_FILTER deve conter o marcador {{username}}.');
  }
  return c;
}
