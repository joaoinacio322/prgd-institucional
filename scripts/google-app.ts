import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { readConfig } from '../apps/api/src/config.js';

if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET)
  throw Error(
    'Preencha GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no arquivo .env.google. Consulte docs/login-google.md.',
  );
if (!existsSync('dist/api/server.js') || !existsSync('apps/web/dist/index.html'))
  throw Error('Execute npm.cmd run build antes de iniciar o Google.');
const env = {
  ...process.env,
  NODE_ENV: 'development',
  HOST: '127.0.0.1',
  PORT: '3002',
  APP_ORIGIN: 'http://localhost:3002',
  AUTH_MODE: 'google',
  OIDC_LOCAL_PILOT: 'false',
  OIDC_ISSUER: 'https://accounts.google.com',
  OIDC_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  OIDC_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
};
readConfig(env);
console.log('PRGD com Google: http://localhost:3002 · usa o banco configurado no .env.');
const child = spawn(process.execPath, ['dist/api/server.js'], { stdio: 'inherit', env });
child.on('error', () => {
  console.error('Não foi possível iniciar o servidor.');
  process.exitCode = 1;
});
child.on('exit', (code) => process.exit(code ?? 1));
