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
export async function entregarLocais({ componente, destino, aplicar = false, root = project }) {
  if (!['web', 'api'].includes(componente) || !destino)
    throw Error('Informe --componente web|api e --destino.');
  const m = JSON.parse(
    await readFile(resolve(root, 'docs/entregas/locais-manifesto.json'), 'utf8'),
  );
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
        : /^(apps\/api\/src\/|tests\/(doe-alerts|doe-conference|venues|pdf-text)\.test\.ts$|tests\/(pdf-text|venues)\.ts$|tests\/zz-attendance\.test\.ts$|db\/roles\.sql$|db\/migrations\/02[456]_[^/]+\.sql$|scripts\/assets\/documentos\/[^/]+$|package\.json$)/;
    if (entry.origem !== entry.destino || !allowed.test(entry.destino))
      throw Error('Arquivo fora da lista de entrega autorizada.');
    const path = await safePath(target, entry.destino);
    let data = execFileSync('git', ['-C', root, 'show', `${m.fonte}:${entry.origem}`], {
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 8 * 1024 * 1024,
    });
    if (
      (entry.binario ? createHash('sha256').update(data).digest('hex') : hashLf(data)) !==
      entry.fonte
    )
      throw Error('Integridade da fonte não confere: ' + entry.origem);
    const expected = entry.fonte;
    const digest = (buffer) =>
      entry.binario ? createHash('sha256').update(buffer).digest('hex') : hashLf(buffer);
    if (entry.binario && !/\.(png|ttf)$/.test(entry.destino))
      throw Error('Tipo binário inesperado.');
    if (digest(data) !== expected)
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
    if (entry.destino === 'package.json') {
      if (componente !== 'api' || !before) throw Error('Manifesto API ausente.');
      const manifest = JSON.parse(before);
      const expectedBase = m.apiPackageBase;
      const sorted = (value) => {
        if (Array.isArray(value)) return value.map(sorted);
        if (value && typeof value === 'object')
          return Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, sorted(value[key])]),
          );
        return value;
      };
      if (JSON.stringify(sorted(manifest)) !== JSON.stringify(sorted(expectedBase)))
        throw Error('package.json institucional divergente. Conferir antes de aplicar.');
      manifest.dependencies.exceljs = '4.4.0';
      manifest.dependencies.pdfkit = '0.20.2';
      manifest.devDependencies['@types/pdfkit'] = '0.17.7';
      manifest.devDependencies['pdfjs-dist'] = '6.5.438';
      manifest.overrides = { exceljs: { uuid: '11.1.1' } };
      data = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
      changes.push({ path, destino: entry.destino, before, data });
      continue;
    }
    if (entry.estrategia === 'acrescentar-locais-preservando-release') {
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
          .filter((line) => line !== release && line.trim() !== '')
          .join('\n')
          .trimEnd();
      };
      if (withoutRelease(before) !== withoutRelease(base))
        throw Error('Conteúdo institucional divergente; nada aplicado: db/roles.sql');
      const baseText = normalize(base),
        sourceText = normalize(data);
      if (!sourceText.startsWith(baseText))
        throw Error('Bloco Locais não corresponde à base de permissões.');
      const addition = sourceText.slice(baseText.length);
      if (!addition.trimStart().startsWith('-- Locais são inativados'))
        throw Error('Bloco Locais de permissões inesperado.');
      const text = before.toString('utf8'),
        nl = text.includes('\r\n') ? '\r\n' : '\n';
      data = Buffer.from(text + (text.endsWith('\n') ? nl : nl + nl) + addition.replace(/\n/g, nl));
      changes.push({ path, destino: entry.destino, before, data });
      continue;
    }
    const actual = before === null ? null : digest(before);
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
    throw Error('README já possui esta seção Locais. Conferir antes de reaplicar.');
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  changes.push({
    path: readmePath,
    destino: 'README.md',
    before: readme,
    data: Buffer.from(
      text + (text.endsWith('\n') ? nl : nl + nl) + addition.replace(/\r?\n/g, nl) + nl,
    ),
  });
  const branch = 'entrega/locais-20261120';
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
    const result = await entregarLocais(values);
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
