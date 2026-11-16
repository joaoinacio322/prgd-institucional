import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename, unlink, realpath, lstat } from 'node:fs/promises';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const hashLf = (data) =>
  createHash('sha256').update(data.toString('utf8').replace(/\r\n/g, '\n')).digest('hex');
const git = (dir, ...args) =>
  execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 8 * 1024 * 1024,
  }).trim();
async function existing(path) {
  try {
    return await readFile(path);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}
async function safePath(root, path) {
  if (!path || path.includes('..') || path.includes('\\') || path.startsWith('/'))
    throw Error('Caminho de entrega inválido.');
  let current = root;
  for (const part of path.split('/')) {
    current = join(current, part);
    try {
      if ((await lstat(current)).isSymbolicLink())
        throw Error('Links simbólicos não são aceitos no destino.');
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  return current;
}
async function replace(path, data) {
  const temporary = path + '.prgd-' + randomUUID();
  await mkdir(dirname(path), { recursive: true });
  try {
    await writeFile(temporary, data, { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await unlink(temporary).catch((e) => {
      if (e.code !== 'ENOENT') throw e;
    });
  }
}
export async function entregarDoe({ componente, destino, aplicar = false, root = project }) {
  if (!['web', 'api'].includes(componente) || !destino)
    throw Error('Informe --componente web|api e --destino.');
  const m = JSON.parse(await readFile(resolve(root, 'docs/entregas/doe-manifesto.json'), 'utf8'));
  const c = m.componentes[componente];
  const expectedOrigin = `https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-${componente}.git`;
  if (
    !/^[a-f0-9]{40}$/.test(m.fonte) ||
    !/^[a-f0-9]{7,40}$/.test(c.baseInstitucional) ||
    c.origin !== expectedOrigin
  )
    throw Error('Manifesto de entrega inválido.');
  const target = await realpath(resolve(destino));
  if (relative(target, await realpath(git(target, 'rev-parse', '--show-toplevel'))) !== '')
    throw Error('O destino precisa ser a raiz do repositório institucional.');
  if (git(target, 'remote', 'get-url', 'origin').replace(/\/$/, '') !== c.origin)
    throw Error('Origin não corresponde ao projeto institucional esperado.');
  if (git(target, 'status', '--porcelain', '--untracked-files=all'))
    throw Error('Destino possui alterações locais. Preserve e confira antes de continuar.');
  const head = git(target, 'rev-parse', 'HEAD');
  if (!head.startsWith(c.baseInstitucional) || head !== git(target, 'rev-parse', 'origin/main'))
    throw Error(
      'HEAD/origin/main não correspondem à base institucional conferida. Atualize as referências e revise a divergência.',
    );
  const changes = [];
  for (const entry of c.arquivos) {
    const allowed =
      componente === 'web'
        ? /^apps\/web\/src\//
        : /^(apps\/api\/src\/|tests\/doe[^/]*\.ts$|db\/roles\.sql$|db\/migrations\/02[123]_[^/]+\.sql$|tests\/fixtures\/doe[^/]*\.json$|scripts\/(preparar-doe-local|enviar-amostra-doe-local)\.mjs$)/;
    const expectedPath =
      componente === 'api' &&
      [
        'docs/exemplos/doe-resultado-ficticio.json',
        'docs/exemplos/doe-monitoramento-demonstracao.json',
      ].includes(entry.origem)
        ? entry.origem.replace('docs/exemplos/', 'tests/fixtures/')
        : entry.origem;
    if (expectedPath !== entry.destino || !allowed.test(entry.destino))
      throw Error('Arquivo fora da lista de entrega autorizada.');
    const path = await safePath(target, entry.destino);
    let data = execFileSync('git', ['-C', root, 'show', `${m.fonte}:${entry.origem}`], {
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 8 * 1024 * 1024,
    });
    if (hashLf(data) !== entry.fonte)
      throw Error('Integridade da fonte não confere: ' + entry.origem);
    const adaptations = {
      'tests/doe-fixture.ts': [
        '../docs/exemplos/doe-resultado-ficticio.json',
        './fixtures/doe-resultado-ficticio.json',
      ],
      'tests/doe-monitor-fixture.ts': [
        '../docs/exemplos/doe-monitoramento-demonstracao.json',
        './fixtures/doe-monitoramento-demonstracao.json',
      ],
      'scripts/enviar-amostra-doe-local.mjs': [
        'docs/exemplos/doe-resultado-ficticio.json',
        'tests/fixtures/doe-resultado-ficticio.json',
      ],
    };
    if (componente === 'api' && adaptations[entry.origem]) {
      const [from, to] = adaptations[entry.origem];
      const text = data.toString('utf8');
      if (text.split(from).length !== 2)
        throw Error('Caminho de amostra inesperado: ' + entry.origem);
      data = Buffer.from(text.replace(from, to));
    }
    const expected = entry.aplicacao ?? entry.fonte;
    if (hashLf(data) !== expected)
      throw Error('Integridade da aplicação não confere: ' + entry.destino);
    const before = await existing(path);
    if (before === null) {
      let ignored = false;
      try {
        git(target, 'check-ignore', '--quiet', '--', entry.destino);
        ignored = true;
      } catch (error) {
        if (error.status !== 1) throw error;
      }
      if (ignored)
        throw Error('Arquivo excluído por .gitignore; conferir antes de aplicar: ' + entry.destino);
    }
    if (entry.estrategia === 'acrescentar-doe-preservando-release') {
      if (componente !== 'api' || entry.origem !== 'db/roles.sql' || !before)
        throw Error('Estratégia de permissões inválida.');
      const base = execFileSync('git', ['-C', root, 'show', `${m.baseIntegrada}:db/roles.sql`], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      if (hashLf(base) !== entry.base)
        throw Error('Integridade da base de permissões não confere.');
      const release =
        'GRANT SELECT,INSERT,UPDATE,DELETE ON event_organization_releases TO prgd_app;';
      const normalize = (buffer) => buffer.toString('utf8').replace(/\r\n/g, '\n');
      const withoutRelease = (buffer) => {
        const lines = normalize(buffer).split('\n');
        if (lines.filter((line) => line === release).length !== 1)
          throw Error('Permissão de liberação ausente ou duplicada; nada aplicado.');
        return lines
          .filter((line) => line !== release)
          .join('\n')
          .trimEnd();
      };
      if (withoutRelease(before) !== withoutRelease(base))
        throw Error('Conteúdo institucional divergente; nada aplicado: db/roles.sql');
      const baseText = normalize(base),
        sourceText = normalize(data);
      if (!sourceText.startsWith(baseText))
        throw Error('Bloco DOE não corresponde à base de permissões.');
      const addition = sourceText.slice(baseText.length);
      if (!addition.startsWith('-- Alertas DOE recebidos'))
        throw Error('Bloco DOE de permissões inesperado.');
      const text = before.toString('utf8'),
        nl = text.includes('\r\n') ? '\r\n' : '\n';
      data = Buffer.from(text + (text.endsWith('\n') ? nl : nl + nl) + addition.replace(/\n/g, nl));
      changes.push({ path, destino: entry.destino, before, data });
      continue;
    }
    const actual = before === null ? null : hashLf(before);
    if (actual !== entry.base && actual !== expected)
      throw Error('Conteúdo institucional divergente; nada aplicado: ' + entry.destino);
    if (actual !== expected) changes.push({ path, destino: entry.destino, before, data });
  }
  const readmePath = await safePath(target, 'README.md');
  const readme = await existing(readmePath);
  if (!readme) throw Error('README institucional ausente; conferir antes da entrega.');
  const block = await readFile(resolve(root, c.readmeAcrescimo));
  if (hashLf(block) !== c.sha256Readme)
    throw Error('Integridade do acréscimo de README não confere.');
  const text = readme.toString('utf8'),
    addition = block.toString('utf8').trim();
  if (text.includes(addition.split('\n')[0]))
    throw Error('README já possui esta seção DOE. Conferir antes de reaplicar.');
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  changes.push({
    path: readmePath,
    destino: 'README.md',
    before: readme,
    data: Buffer.from(
      text + (text.endsWith('\n') ? nl : nl + nl) + addition.replace(/\r?\n/g, nl) + nl,
    ),
  });
  const branch = 'entrega/doe-20261116';
  const current = git(target, 'branch', '--show-current');
  if (current !== branch && git(target, 'branch', '--list', branch))
    throw Error('Branch de entrega já existe. Conferir antes de continuar.');
  if (aplicar) {
    if (
      git(target, 'status', '--porcelain', '--untracked-files=all') ||
      git(target, 'rev-parse', 'HEAD') !== head ||
      git(target, 'rev-parse', 'origin/main') !== head
    )
      throw Error('Destino foi alterado durante a conferência. Nada aplicado.');
    if (current !== branch) git(target, 'switch', '-c', branch);
    const written = [];
    try {
      for (const entry of changes) {
        const now = await existing(entry.path);
        if ((now === null) !== (entry.before === null) || (now && !now.equals(entry.before)))
          throw Error('Arquivo alterado durante a aplicação: ' + entry.destino);
        await replace(entry.path, entry.data);
        written.push(entry);
      }
    } catch (e) {
      for (const entry of written.reverse()) {
        const now = await existing(entry.path);
        if (now && now.equals(entry.data)) {
          if (entry.before === null) await unlink(entry.path);
          else await replace(entry.path, entry.before);
        }
      }
      throw e;
    }
  }
  return {
    componente,
    modo: aplicar ? 'aplicado' : 'somente conferência',
    base: head,
    fonte: m.fonte,
    branch: aplicar ? branch : current,
    arquivos: changes.map((e) => e.destino),
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({
      options: {
        componente: { type: 'string' },
        destino: { type: 'string' },
        aplicar: { type: 'boolean', default: false },
      },
    });
    const result = await entregarDoe(values);
    console.log(
      `${result.componente.toUpperCase()}: ${result.modo}; ${result.arquivos.length} arquivos; branch ${result.branch}.`,
    );
    console.log(`Base: ${result.base}; fonte: ${result.fonte}.`);
    console.log(result.arquivos.join('\n'));
    console.log(
      result.modo === 'aplicado'
        ? 'Conferir diff e executar build/testes antes de commit e push. Nenhum envio realizado.'
        : 'Nada alterado. Após conferir, usar os mesmos argumentos com --aplicar.',
    );
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
