import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function argumentosDoMonitor({ monitor, fila = 'primeira', diretorio = raiz }) {
  if (!monitor || !/^[a-z0-9_-]{1,40}$/i.test(fila))
    throw Error('Informe --monitor com a pasta local do monitor e um nome simples de fila.');
  const entregador = resolve(monitor, 'entregar.mjs');
  const ambiente = resolve(diretorio, '.env.doe.local');
  if (!existsSync(entregador) || !existsSync(ambiente))
    throw Error('Confira a pasta do monitor e execute npm.cmd run doe:preparar no PRGD.');
  return [
    '--env-file=' + ambiente,
    entregador,
    '--arquivo',
    resolve(diretorio, 'docs/exemplos/doe-resultado-ficticio.json'),
    '--fila',
    resolve(diretorio, '.local/doe-monitor', fila),
    '--agora',
  ];
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({
      options: { monitor: { type: 'string' }, fila: { type: 'string', default: 'primeira' } },
    });
    const child = spawn(process.execPath, argumentosDoMonitor(values), {
      cwd: raiz,
      stdio: 'inherit',
      shell: false,
    });
    child.on('error', () => {
      console.error('Não foi possível iniciar o entregador local do monitor.');
      process.exitCode = 1;
    });
    child.on('exit', (code) => {
      process.exitCode = code ?? 1;
    });
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill('SIGTERM'));
  } catch (erro) {
    console.error(erro.message);
    process.exitCode = 1;
  }
}
