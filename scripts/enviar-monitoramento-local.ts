import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export async function sendMonitoringDemo(monitor: string, ensaio = 'primeira') {
  if (!monitor || !/^[a-z0-9_-]{1,40}$/i.test(ensaio))
    throw Error('Informe a pasta do monitor e um nome simples de ensaio.');
  const receptor = process.env.DOE_RECEPTOR_URL;
  if (!receptor) throw Error('Prepare a configuração local DOE primeiro.');
  const url =
    process.env.DOE_MONITORAMENTO_URL ||
    new URL('/api/integracao/doe/monitoramento/eventos', receptor).href;
  if (new URL(url).hostname !== '127.0.0.1')
    throw Error('Esta amostra é exclusiva para o PRGD local em 127.0.0.1.');
  const reference = await import(pathToFileURL(resolve(monitor, 'auditoria-monitor.mjs')).href);
  const config = reference.configuracaoAuditoria({ ...process.env, DOE_MONITORAMENTO_URL: url });
  const folder = resolve(root, '.local/doe-monitoramento', ensaio),
    events = resolve(folder, 'eventos');
  const fixture = JSON.parse(
    await readFile(resolve(root, 'docs/exemplos/doe-monitoramento-demonstracao.json'), 'utf8'),
  ) as { id: string; demonstracao: boolean }[];
  for (const e of fixture) {
    reference.validarEventoMonitor(e);
    if (e.demonstracao !== true || !/^doe-monitor-v1-[a-f0-9]{64}$/.test(e.id))
      throw Error('Amostra inválida.');
  }
  await mkdir(events, { recursive: true });
  for (const e of fixture) {
    const path = resolve(events, e.id + '.json');
    try {
      await writeFile(path, JSON.stringify(e), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      reference.validarEventoMonitor(JSON.parse(await readFile(path, 'utf8')));
    }
  }
  const result = await reference.entregarAuditoria({ pasta: folder, configuracao: config });
  console.log(
    `Demonstração: ${result.confirmados} eventos confirmados; ${result.pendentes} pendentes.`,
  );
  if (result.pendentes) process.exitCode = 1;
  return result;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({
      options: { monitor: { type: 'string' }, ensaio: { type: 'string', default: 'primeira' } },
    });
    await sendMonitoringDemo(values.monitor ?? '', values.ensaio);
  } catch {
    console.error(
      'Envio de demonstração não concluído. Confira o PRGD local, a pasta do monitor e docs/doe-monitoramento.md. Não compartilhe os arquivos de segredo.',
    );
    process.exitCode = 1;
  }
}
