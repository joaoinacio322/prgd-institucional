import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
// @ts-ignore Script Node independente das dependências de aplicação.
import { entregarLocais, hashLf } from '../scripts/entregar-locais-gitlab.mjs';
const git = (p: string, ...args: string[]) =>
  execFileSync('git', ['-C', p, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
async function write(p: string, content: string) {
  await mkdir(dirname(p), { recursive: true });
  await writeFile(p, content);
}
async function fixture(component = 'web') {
  const dir = await mkdtemp(resolve(tmpdir(), 'prgd-entrega-doe-')),
    source = resolve(dir, 'source'),
    target = resolve(dir, 'target');
  for (const p of [source, target]) {
    await mkdir(p);
    git(p, 'init', '-b', 'main');
    git(p, 'config', 'user.name', 'Teste fictício');
    git(p, 'config', 'user.email', 'teste@example.invalid');
  }
  const path = component === 'web' ? 'apps/web/src/styles.css' : 'db/roles.sql';
  await write(resolve(source, path), 'base\n');
  git(source, 'add', '.');
  git(source, 'commit', '-m', 'base');
  await write(resolve(source, path), 'novo\n');
  git(source, 'add', '.');
  git(source, 'commit', '-m', 'fonte');
  const sha = git(source, 'rev-parse', 'HEAD');
  await write(resolve(target, path), 'base\r\n');
  await write(resolve(target, 'README.md'), 'Documento institucional próprio.\r\n');
  for (const p of ['Dockerfile', '.gitlab-ci.yml', 'nginx.conf'])
    await write(resolve(target, p), 'preservar\n');
  git(target, 'add', '.');
  git(target, 'commit', '-m', 'institucional');
  const base = git(target, 'rev-parse', 'HEAD');
  git(target, 'update-ref', 'refs/remotes/origin/main', base);
  git(
    target,
    'remote',
    'add',
    'origin',
    `https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-${component}.git`,
  );
  const block = '## Alertas e Monitoramento DOE\n\nSeção institucional.\n';
  await write(resolve(source, 'docs/gitlab/acrescimo.md'), block);
  const manifest = {
    fonte: sha,
    componentes: {
      [component]: {
        origin: `https://gitlab.pe.gov.br/ati/grgd-dpg/prgd/prgd-${component}.git`,
        baseInstitucional: base,
        readmeAcrescimo: 'docs/gitlab/acrescimo.md',
        sha256Readme: hashLf(Buffer.from(block)),
        arquivos: [
          {
            origem: path,
            destino: path,
            base: hashLf(Buffer.from('base\n')),
            fonte: hashLf(Buffer.from('novo\n')),
          },
        ],
      },
    },
  };
  await write(resolve(source, 'docs/entregas/locais-manifesto.json'), JSON.stringify(manifest));
  return {
    dir,
    source,
    target,
    path,
    manifest,
    args: { root: source, componente: component, destino: target },
    save: () =>
      writeFile(resolve(source, 'docs/entregas/locais-manifesto.json'), JSON.stringify(manifest)),
  };
}
test('entrega: conferência não altera arquivos/branch; aplicação preserva README e infraestrutura, sem commit ou push', async () => {
  for (const component of ['web', 'api']) {
    const f = await fixture(component);
    try {
      const head = git(f.target, 'rev-parse', 'HEAD');
      const plan = await entregarLocais(f.args);
      assert.equal(plan.modo, 'somente conferência');
      assert.equal(git(f.target, 'status', '--porcelain'), '');
      assert.equal(git(f.target, 'branch', '--show-current'), 'main');
      const r = await entregarLocais({ ...f.args, aplicar: true });
      assert.equal(r.branch, 'entrega/locais-20261120');
      assert.equal(git(f.target, 'rev-parse', 'HEAD'), head);
      assert.equal(await readFile(resolve(f.target, f.path), 'utf8'), 'novo\n');
      assert.ok(
        (await readFile(resolve(f.target, 'README.md'), 'utf8')).startsWith(
          'Documento institucional próprio.\r\n',
        ),
      );
      for (const p of ['Dockerfile', '.gitlab-ci.yml', 'nginx.conf'])
        assert.equal(await readFile(resolve(f.target, p), 'utf8'), 'preservar\n');
      await assert.rejects(entregarLocais({ ...f.args, aplicar: true }), /alterações locais/);
    } finally {
      await rm(f.dir, { recursive: true, force: true });
    }
  }
});
test('entrega: origin errado, HEAD divergente, mudanças locais e payload alterado são recusados antes de escrever', async () => {
  for (const scenario of ['origin', 'head', 'dirty', 'payload', 'late-invalid', 'ignored']) {
    const f = await fixture();
    try {
      if (scenario === 'origin')
        git(f.target, 'remote', 'set-url', 'origin', 'https://example.invalid/outro.git');
      if (scenario === 'head') {
        f.manifest.componentes.web.baseInstitucional = '0000000';
        await f.save();
      }
      if (scenario === 'dirty') await write(resolve(f.target, 'pessoal.txt'), 'preservar');
      if (scenario === 'payload') {
        f.manifest.componentes.web.arquivos[0].fonte = '0'.repeat(64);
        await f.save();
      }
      if (scenario === 'ignored') {
        await write(resolve(f.target, '.gitignore'), 'apps/web/src/novo.ts\n');
        git(f.target, 'add', '.');
        git(f.target, 'commit', '-m', 'ignorar arquivo');
        const head = git(f.target, 'rev-parse', 'HEAD');
        git(f.target, 'update-ref', 'refs/remotes/origin/main', head);
        f.manifest.componentes.web.baseInstitucional = head;
        await write(resolve(f.source, 'apps/web/src/novo.ts'), 'novo arquivo\n');
        git(f.source, 'add', 'apps/web/src/novo.ts');
        git(f.source, 'commit', '-m', 'arquivo novo');
        f.manifest.fonte = git(f.source, 'rev-parse', 'HEAD');
        f.manifest.componentes.web.arquivos.push({
          origem: 'apps/web/src/novo.ts',
          destino: 'apps/web/src/novo.ts',
          base: null as any,
          fonte: hashLf(Buffer.from('novo arquivo\n')),
        });
        await f.save();
      }
      if (scenario === 'late-invalid') {
        f.manifest.componentes.web.arquivos.push({
          ...f.manifest.componentes.web.arquivos[0],
          origem: 'Dockerfile',
          destino: 'Dockerfile',
        });
        await f.save();
      }
      await assert.rejects(entregarLocais({ ...f.args, aplicar: true }));
      assert.equal(await readFile(resolve(f.target, f.path), 'utf8'), 'base\r\n');
      assert.equal(
        await readFile(resolve(f.target, 'README.md'), 'utf8'),
        'Documento institucional próprio.\r\n',
      );
      assert.equal(git(f.target, 'branch', '--show-current'), 'main');
    } finally {
      await rm(f.dir, { recursive: true, force: true });
    }
  }
});
test('entrega: diretório com link simbólico não recebe arquivos fora do repositório', async () => {
  const f = await fixture();
  try {
    const outside = resolve(f.dir, 'outside');
    await mkdir(outside);
    await rm(resolve(f.target, 'apps'), { recursive: true });
    await symlink(outside, resolve(f.target, 'apps'), 'dir');
    git(f.target, 'add', '.');
    git(f.target, 'commit', '-m', 'link');
    const h = git(f.target, 'rev-parse', 'HEAD');
    git(f.target, 'update-ref', 'refs/remotes/origin/main', h);
    f.manifest.componentes.web.baseInstitucional = h;
    await f.save();
    await assert.rejects(entregarLocais({ ...f.args, aplicar: true }), /Links simbólicos/);
    assert.equal(
      await readFile(resolve(f.target, 'README.md'), 'utf8'),
      'Documento institucional próprio.\r\n',
    );
  } finally {
    await rm(f.dir, { recursive: true, force: true });
  }
});

test('entrega: preserva roles institucional com GRANT de liberação no final, acrescentando só DOE e recusando outras mudanças', async () => {
  const release = 'GRANT SELECT,INSERT,UPDATE,DELETE ON event_organization_releases TO prgd_app;';
  const base = `-- base institucional\nGRANT SELECT ON events TO prgd_app;\n${release}\nREVOKE UPDATE ON audit_events FROM prgd_app;\n\n`;
  const addition =
    '-- Locais são inativados, preservando o cadastro e sua auditoria.\nGRANT SELECT,INSERT ON event_venues TO prgd_app;\nREVOKE UPDATE,DELETE,TRUNCATE ON event_venues FROM prgd_app;\n';
  for (const variant of [
    'base',
    'movido',
    'movido-com-linhas-vazias',
    'alterado',
    'duplicado',
    'fonte-adulterada',
  ]) {
    const f = await fixture('api');
    try {
      await write(resolve(f.source, 'db/roles.sql'), base);
      git(f.source, 'add', 'db/roles.sql');
      git(f.source, 'commit', '-m', 'permissões base');
      const baseSha = git(f.source, 'rev-parse', 'HEAD');
      await write(resolve(f.source, 'db/roles.sql'), base + addition);
      git(f.source, 'add', 'db/roles.sql');
      git(f.source, 'commit', '-m', 'permissões DOE');
      const institution =
        (variant === 'base'
          ? base
          : base
              .replace(release + '\n', '')
              .trimEnd()
              .replace(
                'REVOKE UPDATE',
                variant === 'movido-com-linhas-vazias' ? '\n\nREVOKE UPDATE' : 'REVOKE UPDATE',
              ) +
            '\n\n\n' +
            release +
            '\n'
        ).replace(/\n/g, '\r\n') +
        (variant === 'alterado'
          ? 'GRANT ALL ON people TO prgd_app;\r\n'
          : variant === 'duplicado'
            ? release + '\r\n'
            : '');
      await write(resolve(f.target, 'db/roles.sql'), institution);
      git(f.target, 'add', 'db/roles.sql');
      git(f.target, 'commit', '-m', 'permissões institucionais');
      const targetSha = git(f.target, 'rev-parse', 'HEAD');
      git(f.target, 'update-ref', 'refs/remotes/origin/main', targetSha);
      const m = f.manifest as any;
      m.baseIntegrada = baseSha;
      m.fonte = git(f.source, 'rev-parse', 'HEAD');
      m.componentes.api.baseInstitucional = targetSha;
      Object.assign(m.componentes.api.arquivos[0], {
        base: hashLf(Buffer.from(base)),
        fonte: hashLf(Buffer.from(base + addition)),
        aplicacao: hashLf(Buffer.from(base + addition)),
        estrategia: 'acrescentar-locais-preservando-release',
      });
      if (variant === 'fonte-adulterada') m.componentes.api.arquivos[0].fonte = '0'.repeat(64);
      await f.save();
      if (['alterado', 'duplicado', 'fonte-adulterada'].includes(variant)) {
        await assert.rejects(entregarLocais({ ...f.args, aplicar: true }));
        assert.equal(await readFile(resolve(f.target, 'db/roles.sql'), 'utf8'), institution);
        assert.equal(git(f.target, 'branch', '--show-current'), 'main');
      } else {
        await entregarLocais(f.args);
        assert.equal(git(f.target, 'status', '--porcelain'), '');
        await entregarLocais({ ...f.args, aplicar: true });
        const result = await readFile(resolve(f.target, 'db/roles.sql'), 'utf8');
        assert.ok(result.startsWith(institution));
        assert.equal(result.split(release).length - 1, 1);
        assert.equal(result, institution + '\r\n' + addition.replace(/\n/g, '\r\n'));
      }
    } finally {
      await rm(f.dir, { recursive: true, force: true });
    }
  }
});

test('entrega Locais: mantém binários sem conversão de texto', async () => {
  const f = await fixture('web');
  try {
    const path = 'apps/web/src/assets/teste.png';
    const bytes = Buffer.from([137, 80, 78, 71, 0, 255, 13, 10, 128]);
    await mkdir(dirname(resolve(f.source, path)), { recursive: true });
    await writeFile(resolve(f.source, path), bytes);
    git(f.source, 'add', path);
    git(f.source, 'commit', '-m', 'imagem fictícia');
    f.manifest.fonte = git(f.source, 'rev-parse', 'HEAD');
    const { createHash } = await import('node:crypto');
    (f.manifest.componentes.web.arquivos as any) = [
      {
        origem: path,
        destino: path,
        base: null,
        binario: true,
        fonte: createHash('sha256').update(bytes).digest('hex'),
      },
    ];
    await f.save();
    await entregarLocais({ ...f.args, aplicar: true });
    assert.deepEqual(await readFile(resolve(f.target, path)), bytes);
  } finally {
    await rm(f.dir, { recursive: true, force: true });
  }
});

test('entrega Locais: acrescenta dependências mantendo nome e comandos próprios da API', async () => {
  const f = await fixture('api');
  try {
    const path = 'package.json';
    const base = {
      name: 'prgd-api',
      private: true,
      scripts: { build: 'comando institucional' },
      dependencies: { fastify: '5.12.7' },
      devDependencies: { typescript: '5.9.3' },
    };
    await writeFile(resolve(f.source, path), '{}\n');
    await writeFile(resolve(f.target, path), JSON.stringify(base, null, 4) + '\r\n');
    git(f.source, 'add', path);
    git(f.source, 'commit', '-m', 'manifesto fonte');
    git(f.target, 'add', path);
    git(f.target, 'commit', '-m', 'manifesto institucional');
    git(f.target, 'update-ref', 'refs/remotes/origin/main', git(f.target, 'rev-parse', 'HEAD'));
    const m = f.manifest as any;
    m.apiPackageBase = base;
    m.fonte = git(f.source, 'rev-parse', 'HEAD');
    m.componentes.api.baseInstitucional = git(f.target, 'rev-parse', 'HEAD');
    m.componentes.api.arquivos = [
      { origem: path, destino: path, base: null, fonte: hashLf(Buffer.from('{}\n')) },
    ];
    await f.save();
    await entregarLocais({ ...f.args, aplicar: true });
    const pkg = JSON.parse(await readFile(resolve(f.target, path), 'utf8'));
    assert.deepEqual(pkg.scripts, base.scripts);
    assert.equal(pkg.name, base.name);
    assert.equal(pkg.dependencies.fastify, base.dependencies.fastify);
    assert.equal(pkg.dependencies.pdfkit, '0.20.2');
    assert.equal(pkg.dependencies.exceljs, '4.4.0');
    assert.equal(pkg.devDependencies['pdfjs-dist'], '6.5.438');
    assert.deepEqual(pkg.overrides, { exceljs: { uuid: '11.1.1' } });
  } finally {
    await rm(f.dir, { recursive: true, force: true });
  }
});
