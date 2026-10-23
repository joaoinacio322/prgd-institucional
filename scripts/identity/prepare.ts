import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile, access, chmod } from 'node:fs/promises';
import { pilotRealm } from './realm.js';
import { ids } from '../../apps/api/src/db/seed.js';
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
  const setup = randomUUID();
  const accounts = [
    ['administrador', ids.admin],
    ['gestor', ids.managerA],
    ['sem-vinculo', ids.pending],
  ].map(([username, person]) => ({ username, person, id: randomUUID(), password: secret() }));
  await write('users.json', JSON.stringify({ setup, accounts }, null, 2));
  await write(
    'contas-iniciais.txt',
    [
      'CONTAS FICTÍCIAS DO PILOTO — NÃO COMPARTILHAR',
      ...accounts.map((a) => `Usuário: ${a.username} | Senha temporária: ${a.password}`),
    ].join('\n'),
  );
  await write(
    'realm.json',
    JSON.stringify(
      {
        ...pilotRealm(client),
        users: accounts.map((a) => ({
          id: a.id,
          username: a.username,
          enabled: true,
          firstName: a.username,
          lastName: 'Piloto',
          email: a.username + '@piloto.example',
          emailVerified: true,
          attributes: { prgdPilotSetup: [setup] },
          requiredActions: ['UPDATE_PASSWORD', 'CONFIGURE_TOTP'],
          credentials: [{ type: 'password', value: a.password, temporary: true }],
        })),
      },
      null,
      2,
    ),
  );
  await write(
    'prgd.env',
    `NODE_ENV=development\nHOST=127.0.0.1\nPORT=3001\nAPP_ORIGIN=http://127.0.0.1:3001\nAUTH_MODE=oidc\nOIDC_LOCAL_PILOT=true\nOIDC_ISSUER=http://127.0.0.1:8080/realms/prgd-piloto\nOIDC_CLIENT_ID=prgd\nOIDC_CLIENT_SECRET=${client}\nDATABASE_URL=postgresql://prgd_app:${app}@127.0.0.1:5434/prgd_identity_pilot\nMIGRATION_DATABASE_URL=postgresql://prgd_owner:${db}@127.0.0.1:5434/prgd_identity_pilot\n`,
  );
  // Bind mounts são lidos por usuários não-root dentro dos contêineres.
  // O diretório pai continua 0700; demais arquivos permanecem 0600.
  await chmod(directory + '/init.sql', 0o644);
  await chmod(directory + '/realm.json', 0o644);
  await write('ready', 'Configuração privada local. Não compartilhar esta pasta.\n');
}
if (process.argv[1]?.endsWith('prepare.ts')) {
  await preparePilot();
  console.log('Piloto preparado. Seu .env e banco atual não foram alterados.');
}
