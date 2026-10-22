import { z } from 'zod';
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_ORIGIN: z.string().url().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1),
  DATABASE_SSL_CA: z.string().optional(),
  AUTH_MODE: z.enum(['disabled', 'development', 'oidc']).default('disabled'),
  SESSION_TTL_MINUTES: z.coerce.number().int().min(5).max(480).default(30),
  OIDC_ISSUER: z.string().url().optional(),
  OIDC_CLIENT_ID: z.string().optional(),
  OIDC_CLIENT_SECRET: z.string().optional(),
  TRUST_PROXY: z.enum(['false', 'loopback']).default('false'),
});
export type Config = z.infer<typeof schema>;
export function readConfig(input: NodeJS.ProcessEnv = process.env): Config {
  const c = schema.parse(input);
  const url = new URL(c.APP_ORIGIN);
  if (url.pathname !== '/' || url.search || url.hash)
    throw Error('APP_ORIGIN deve conter somente a origem, sem caminho.');
  c.APP_ORIGIN = url.origin;
  if (
    c.AUTH_MODE === 'development' &&
    (c.NODE_ENV === 'production' || !['127.0.0.1', '::1', 'localhost'].includes(c.HOST))
  )
    throw Error('Autenticação demonstrativa só é permitida fora de produção e em loopback.');
  if (c.NODE_ENV === 'production' && (c.AUTH_MODE !== 'oidc' || url.protocol !== 'https:'))
    throw Error('Produção exige AUTH_MODE=oidc e APP_ORIGIN HTTPS.');
  if (
    c.AUTH_MODE === 'oidc' &&
    (!c.OIDC_ISSUER?.startsWith('https://') || !c.OIDC_CLIENT_ID || !c.OIDC_CLIENT_SECRET)
  )
    throw Error('OIDC exige emissor HTTPS, identificação e segredo do cliente.');
  return c;
}
