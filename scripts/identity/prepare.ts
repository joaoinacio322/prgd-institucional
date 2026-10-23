import { randomBytes } from 'node:crypto';
import { mkdir, writeFile, access } from 'node:fs/promises';
import { pilotRealm } from './realm.js';
export const directory = '.local/identity-pilot';
export async function preparePilot() {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    await access(directory + '/ready');
    return;
  } catch {}
  // Não sobrescrever arquivos de uma preparação interrompida nem redefinir credenciais.
  const secret = () => randomBytes(32).toString('hex');
  const db = secret(),
    idp = secret(),
    app = secret(),
    admin = secret(),
    client = secret();
  const write = (name: string, value: string) =>
    writeFile(directory + '/' + name, value, { mode: 0o600, flag: 'wx' });
  await write(
    'services.env',
    `PILOT_DB_PASSWORD=${db}\nPILOT_IDP_PASSWORD=${idp}\nPILOT_ADMIN_PASSWORD=${admin}\n`,
  );
  await write(
    'init.sql',
    `CREATE ROLE prgd_idp LOGIN PASSWORD '${idp}';\nCREATE DATABASE keycloak OWNER prgd_idp;\nCREATE ROLE prgd_app LOGIN PASSWORD '${app}';\n`,
  );
  await write('realm.json', JSON.stringify(pilotRealm(client), null, 2));
  await write(
    'prgd.env',
    `NODE_ENV=development\nHOST=127.0.0.1\nPORT=3001\nAPP_ORIGIN=http://127.0.0.1:3001\nAUTH_MODE=oidc\nOIDC_LOCAL_PILOT=true\nOIDC_ISSUER=http://127.0.0.1:8080/realms/prgd-piloto\nOIDC_CLIENT_ID=prgd\nOIDC_CLIENT_SECRET=${client}\nDATABASE_URL=postgresql://prgd_app:${app}@127.0.0.1:5434/prgd_identity_pilot\nMIGRATION_DATABASE_URL=postgresql://prgd_owner:${db}@127.0.0.1:5434/prgd_identity_pilot\n`,
  );
  await write('ready', 'Configuração privada local. Não compartilhar esta pasta.\n');
}
if (process.argv[1]?.endsWith('prepare.ts')) {
  await preparePilot();
  console.log('Piloto preparado. Seu .env e banco atual não foram alterados.');
}
