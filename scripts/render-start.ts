/** Inicialização exclusiva da homologação temporária no Render. Nunca carrega seeds. */
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { Pool } from 'pg';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { bootstrapRenderAdmin } from './bootstrap-render-admin.js';

if (process.env.RENDER !== 'true') throw Error('Inicialização exclusiva do Render.');
const ownerUrl = process.env.MIGRATION_DATABASE_URL;
const missing = ['MIGRATION_DATABASE_URL', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET'].filter(
  (k) => !process.env[k],
);
if (missing.length) throw Error('Configure no painel Environment do Render: ' + missing.join(', '));
const origin = process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL;
const config = readConfig({
  ...process.env,
  NODE_ENV: 'production',
  HOST: '0.0.0.0',
  AUTH_MODE: 'google',
  APP_ORIGIN: origin,
  DATABASE_URL: ownerUrl,
});
const connection = new URL(ownerUrl!);
if (!connection.password) throw Error('A conexão de migração precisa de senha.');
// Senha estável e exclusiva para o runtime, sem transmitir a credencial proprietária ao servidor HTTP.
const password = createHmac('sha256', decodeURIComponent(connection.password))
  .update('prgd-render-runtime-v1')
  .digest('hex');
const db = new Pool({ connectionString: ownerUrl, max: 1, connectionTimeoutMillis: 10000 });
try {
  await db.query('SELECT pg_advisory_lock(73002102)');
  await migrate(db);
  const existing = (
    await db.query(
      "SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname='prgd_app'",
    )
  ).rows[0];
  if (existing && Object.values(existing).some(Boolean))
    throw Error('O usuário de runtime possui privilégios excessivos.');
  if (!existing) await db.query(`CREATE ROLE prgd_app LOGIN PASSWORD '${password}'`);
  else await db.query(`ALTER ROLE prgd_app LOGIN PASSWORD '${password}'`);
  const owned = (
    await db.query(
      "SELECT 1 FROM pg_class WHERE relowner=(SELECT oid FROM pg_roles WHERE rolname='prgd_app') LIMIT 1",
    )
  ).rows;
  if (owned.length) throw Error('O runtime não pode ser proprietário de tabelas.');
  await db.query(await readFile('db/roles.sql', 'utf8'));
  console.log('Migrações aplicadas e permissões limitadas conferidas.');
  // Opt-in de uma única operação, nunca por e-mail público de cadastro ou primeiro login.
  const bootstrapKeys = [
    'PRGD_BOOTSTRAP_ADMIN_EMAIL',
    'PRGD_BOOTSTRAP_ADMIN_ORG_CODE',
    'PRGD_BOOTSTRAP_ADMIN_CONFIRM',
  ] as const;
  if (bootstrapKeys.some((key) => process.env[key] !== undefined && process.env[key] !== '')) {
    const [email, orgCode, confirmation] = bootstrapKeys.map((key) => process.env[key]);
    if (!email || !orgCode || confirmation !== 'CONFIRMAR_BOOTSTRAP_UNICO')
      throw Error('Bootstrap administrativo incompleto ou não confirmado no Environment.');
    const result = await bootstrapRenderAdmin(db, email, orgCode);
    console.log(
      result === 'created'
        ? 'Primeiro administrador habilitado com auditoria.'
        : 'Bootstrap administrativo já registrado; nenhum acesso foi alterado.',
    );
  }
} finally {
  await db.query('SELECT pg_advisory_unlock(73002102)').catch(() => {});
  await db.end();
}
connection.username = 'prgd_app';
connection.password = password;
const env: NodeJS.ProcessEnv = {
  ...process.env,
  NODE_ENV: 'production',
  HOST: config.HOST,
  AUTH_MODE: config.AUTH_MODE,
  APP_ORIGIN: config.APP_ORIGIN,
  DATABASE_URL: connection.toString(),
};
delete env.MIGRATION_DATABASE_URL;
delete env.PRGD_BOOTSTRAP_ADMIN_EMAIL;
delete env.PRGD_BOOTSTRAP_ADMIN_ORG_CODE;
delete env.PRGD_BOOTSTRAP_ADMIN_CONFIRM;
const child = spawn(process.execPath, ['dist/api/server.js'], { env, stdio: 'inherit' });
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => child.kill(signal));
child.once('error', () => {
  console.error('Não foi possível iniciar o servidor.');
  process.exitCode = 1;
});
child.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
