import { spawnSync, spawn } from 'node:child_process';
import { readFile, writeFile, access } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { preparePilot, directory } from './prepare.js';
import { migrate } from '../../apps/api/src/db/migrate.js';
import { seedDevelopment } from '../../apps/api/src/db/seed.js';

const command = process.argv[2];
if (!['start', 'stop', 'app'].includes(command)) throw Error('Comando do piloto inválido.');
await preparePilot();
const env = parseEnv(await readFile(directory + '/prgd.env', 'utf8'));
if (
  new URL(env.MIGRATION_DATABASE_URL!).pathname !== '/prgd_identity_pilot' ||
  new URL(env.MIGRATION_DATABASE_URL!).hostname !== '127.0.0.1'
)
  throw Error('Banco do piloto inválido.');
if (command === 'app') {
  const child = spawn(process.execPath, ['dist/api/server.js'], {
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  child.on('exit', (code) => process.exit(code ?? 1));
} else {
  const args = [
    'compose',
    '--env-file',
    directory + '/services.env',
    '-f',
    'deploy/identity/compose.yaml',
  ];
  // Nos computadores institucionais, usar Podman. O CI hospedado no GitHub pode
  // selecionar explicitamente a CLI que já existe no seu runner descartável.
  const containerCli = process.env.PRGD_CONTAINER_CLI || 'podman';
  if (!['podman', 'docker'].includes(containerCli)) throw Error('CLI de contêiner inválida.');
  const result = spawnSync(containerCli, [...args, ...(command === 'stop' ? ['down'] : ['up', '-d'])], {
    stdio: 'inherit',
  });
  if (result.error)
    throw Error(`Configure ${containerCli} e o provedor Compose. Consulte docs/piloto-authenticator.md.`);
  if (result.status !== 0)
    throw Error(`${containerCli} não concluiu a operação. Confira a mensagem acima.`);
  if (command === 'stop') console.log('Piloto parado. Cadastros e Authenticator preservados.');
  else {
    const services = parseEnv(await readFile(directory + '/services.env', 'utf8'));
    const origin = 'http://127.0.0.1:8080';
    let ready = false;
    for (let i = 0; i < 120; i++) {
      try {
        if ((await fetch(origin + '/realms/prgd-piloto/.well-known/openid-configuration')).ok) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    if (!ready) throw Error('Identidade ainda não iniciou. Execute identity:start novamente.');
    const owner = new Pool({ connectionString: env.MIGRATION_DATABASE_URL });
    try {
      await migrate(owner);
      // Somente no banco isolado: personas fictícias também usadas nos demais testes.
      await seedDevelopment(owner);
      await owner.query(await readFile('db/roles.sql', 'utf8'));
      const marker = directory + '/users-ready';
      let existing = false;
      try {
        await access(marker);
        existing = true;
      } catch {}
      if (!existing) {
        const response = await fetch(origin + '/realms/master/protocol/openid-connect/token', {
          method: 'POST',
          body: new URLSearchParams({
            grant_type: 'password',
            client_id: 'admin-cli',
            username: 'piloto-admin',
            password: services.PILOT_ADMIN_PASSWORD!,
          }),
        });
        if (!response.ok)
          throw Error('Não foi possível preparar usuários fictícios no serviço de identidade.');
        const token = ((await response.json()) as { access_token: string }).access_token;
        const manifest = JSON.parse(await readFile(directory + '/users.json', 'utf8')) as {
          setup: string;
          accounts: { id: string; person: string; username: string }[];
        };
        for (const account of manifest.accounts) {
          const response = await fetch(origin + '/admin/realms/prgd-piloto/users/' + account.id, {
            headers: { Authorization: 'Bearer ' + token },
          });
          if (!response.ok)
            throw Error('Conta fictícia não importada. Não redefina senhas; consulte o guia.');
          const user = (await response.json()) as {
            id: string;
            username: string;
            attributes?: Record<string, string[]>;
          };
          if (user.id !== account.id || user.username !== account.username)
            throw Error('Identidade não pertence a esta preparação do piloto.');
          await owner.query(
            'INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,$3,$4) ON CONFLICT(issuer,subject) DO NOTHING',
            [randomUUID(), account.person, env.OIDC_ISSUER, account.id],
          );
        }
        await writeFile(marker, 'ok', { mode: 0o600, flag: 'wx' });
      }
    } finally {
      await owner.end();
    }
    console.log(
      'Piloto iniciado. Consulte .local/identity-pilot/contas-iniciais.txt apenas no seu computador. Depois execute npm.cmd run identity:app.',
    );
  }
}
