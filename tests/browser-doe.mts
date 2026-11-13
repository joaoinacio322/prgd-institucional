import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { buildApp } from '../apps/api/src/app.ts';
import { readConfig } from '../apps/api/src/config.ts';
import { migrate } from '../apps/api/src/db/migrate.ts';
import { seedDevelopment } from '../apps/api/src/db/seed.ts';
import { createTestPools } from './pglite-pool.ts';
import { doeDelivery } from './doe-fixture.ts';
import { doeReceivePath } from '../apps/api/src/modules/doe-contract.ts';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PRGD_BROWSER_PACKAGE || 'playwright');
const output = await mkdtemp(resolve(tmpdir(), 'prgd-browser-doe-'));
const base = 'http://127.0.0.1:3974',
  token = randomBytes(32).toString('hex');
const pools = await createTestPools();
await migrate(pools.owner);
await seedDevelopment(pools.owner);
await pools.owner.query('CREATE ROLE prgd_app NOLOGIN');
await pools.owner.query(await readFile('db/roles.sql', 'utf8'));
const app = await buildApp(
  readConfig({
    NODE_ENV: 'test',
    AUTH_MODE: 'development',
    APP_ORIGIN: base,
    DATABASE_URL: 'postgresql://unused@localhost/prgd_doe_browser_test',
    DOE_INTEGRACAO_TOKEN: token,
  }),
  pools.runtime,
);
await app.register(require('@fastify/static'), { root: resolve('apps/web/dist'), prefix: '/' });
await app.listen({ host: '127.0.0.1', port: 3974 });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PRGD_BROWSER_EXECUTABLE
    ? { executablePath: process.env.PRGD_BROWSER_EXECUTABLE }
    : {}),
});
const errors: string[] = [];
async function send(data = doeDelivery()) {
  const r = await fetch(base + doeReceivePath, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
      'idempotency-key': data.ocorrencia.id,
    },
    body: JSON.stringify(data),
  });
  assert.equal(r.status, 201, await r.text());
}
async function enter(p: any, label: string) {
  p.on('pageerror', (e: Error) => errors.push(e.message));
  await p.goto(base);
  await p.getByLabel('Conta de desenvolvimento').selectOption({ label });
  await p.getByRole('button', { name: 'Entrar no ambiente de testes' }).click();
  await p.waitForFunction(async () => (await (await fetch('/api/session')).json()).authenticated);
}
async function open(p: any) {
  const nav = p.locator('.workspace-navigation');
  if (
    !(await nav.getAttribute('class'))!.includes('open') &&
    (await p.getByRole('button', { name: 'Abrir menu', exact: true }).isVisible())
  )
    await p.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  await nav.getByRole('button', { name: 'Alertas DOE', exact: true }).click();
  await p.getByRole('heading', { name: 'Alertas DOE', exact: true }).waitFor();
}
try {
  const sample = doeDelivery();
  await send(sample);
  for (let n = 0; n < 24; n++)
    await send(
      doeDelivery({
        pessoa: 'Pessoa fictícia de paginação ' + n,
        pagina: 100 + n,
        tipo: n % 2 ? 'retificação' : 'designação',
        pendencias: n % 2 ? [] : ['Conferir amostra fictícia'],
      }),
    );
  const literal = doeDelivery({
    pessoa: 'Teste literal <img src=x onerror=alert(1)>',
    pagina: 999,
    trecho: '<script>globalThis.doeExecutou=true</script>\nEvidência fictícia literal.',
    pendencias: ['<img src=x onerror=alert(2)>'],
  });
  await send(literal);
  const total = 26;
  for (const label of ['Administração PRGD', 'Marina — equipe GRGD']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const p = await context.newPage();
    try {
      await enter(p, label);
      await open(p);
      await p.waitForFunction(() => document.querySelectorAll('.doe-alert-card').length === 20);
      await p.getByRole('button', { name: 'Carregar mais alertas', exact: true }).click();
      await p.waitForFunction(
        (n: number) => document.querySelectorAll('.doe-alert-card').length === n,
        total,
      );
      await p.getByLabel('Buscar ocorrência', { exact: true }).fill(sample.ocorrencia.pessoa);
      await p.waitForFunction(() => document.querySelectorAll('.doe-alert-card').length === 1);
      await p.getByRole('button', { name: 'Ver ocorrência', exact: true }).click();
      const modal = p.getByRole('dialog', { name: 'Ocorrência DOE' });
      await modal.locator('blockquote').waitFor();
      assert.equal(await modal.locator('blockquote').textContent(), sample.ocorrencia.trecho);
      assert.ok((await modal.innerText()).includes('conferência humana'));
      assert.ok((await modal.innerText()).includes(sample.ocorrencia.pendencias[0]));
      assert.ok((await modal.innerText()).includes(sample.ocorrencia.id));
      assert.equal(
        await modal.getByRole('link', { name: 'Abrir publicação de origem' }).getAttribute('href'),
        sample.documento.fonte,
      );
      assert.equal(
        await modal.getByRole('button', { name: /Aplicar|Validar|Associar/ }).count(),
        0,
      );
      await p.screenshot({
        path: output + '/' + (label.startsWith('Marina') ? 'grgd' : 'admin') + '-detalhe.png',
        fullPage: true,
      });
      await p.keyboard.press('Escape');
      await modal.waitFor({ state: 'hidden' });
      assert.equal(
        await p.evaluate(() => document.activeElement?.textContent?.trim()),
        'Ver ocorrência',
      );
      await p.getByLabel('Buscar ocorrência', { exact: true }).fill('Teste literal');
      await p.waitForFunction(
        () =>
          document.querySelectorAll('.doe-alert-card').length === 1 &&
          document.querySelector('.doe-alert-card h2')?.textContent?.startsWith('Teste literal'),
      );
      await p.getByRole('button', { name: 'Ver ocorrência', exact: true }).click();
      await modal.locator('blockquote').waitFor();
      assert.equal(await modal.locator('blockquote').textContent(), literal.ocorrencia.trecho);
      assert.equal(await modal.locator('img, script').count(), 0);
      assert.equal(await p.evaluate(() => Boolean((globalThis as any).doeExecutou)), false);
      await modal.getByRole('button', { name: 'Fechar', exact: true }).click();
      await p.getByRole('button', { name: 'Limpar filtros', exact: true }).click();
      await p.getByLabel('Tipo', { exact: true }).selectOption('retificação');
      await p.getByLabel('Pendências', { exact: true }).selectOption('sem');
      await p.getByLabel('Publicação de', { exact: true }).fill('2026-11-12');
      await p.getByLabel('Publicação até', { exact: true }).fill('2026-11-12');
      await p.waitForFunction(() => document.querySelectorAll('.doe-alert-card').length === 12);
      await p
        .getByLabel('Buscar ocorrência', { exact: true })
        .fill('nenhuma ocorrência deste texto');
      await p.getByText('Nenhuma ocorrência encontrada.', { exact: true }).waitFor();
      await p.getByRole('button', { name: 'Limpar filtros', exact: true }).click();
      await p.waitForFunction(() => document.querySelectorAll('.doe-alert-card').length === 20);
      for (const width of [390, 1440]) {
        await p.setViewportSize({ width, height: 900 });
        assert.equal(
          await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
        );
        await p.evaluate(() => window.scrollTo(0, 0));
        await p.screenshot({
          path:
            output + '/' + (label.startsWith('Marina') ? 'grgd' : 'admin') + '-' + width + '.png',
          fullPage: true,
        });
      }
      assert.ok(!(await p.locator('body').innerText()).includes(token));
      assert.ok(!(await (await p.request.get(base + '/api/session')).text()).includes(token));
    } catch (error) {
      await p.screenshot({ path: output + '/erro.png', fullPage: true });
      console.error('Captura DOE:', output);
      throw error;
    } finally {
      await context.close();
    }
  }
  for (const label of [
    'Rafael — gestor Aurora',
    'Gestor do setor TI Aurora',
    'Pessoa sem vínculo aprovado',
  ]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p = await context.newPage();
    try {
      await enter(p, label);
      if (label === 'Pessoa sem vínculo aprovado')
        await p.getByRole('heading', { name: 'Eventos públicos', exact: true }).waitFor();
      else await p.locator('.workspace-navigation').waitFor({ state: 'attached' });
      assert.equal(
        await p
          .getByRole('button', { name: 'Alertas DOE', exact: true, includeHidden: true })
          .count(),
        0,
      );
      assert.equal((await p.request.get(base + '/api/alertas-doe')).status(), 403);
      const id = (
        await pools.owner.query('SELECT id FROM doe_occurrences WHERE external_id=$1', [
          sample.ocorrencia.id,
        ])
      ).rows[0].id;
      assert.equal((await p.request.get(base + '/api/alertas-doe/' + id)).status(), 403);
    } catch (error) {
      await p.screenshot({ path: output + '/erro.png', fullPage: true });
      console.error('Captura DOE:', output);
      throw error;
    } finally {
      await context.close();
    }
  }
  const anonymous = await browser.newContext();
  try {
    assert.equal((await anonymous.request.get(base + '/api/alertas-doe')).status(), 401);
  } finally {
    await anonymous.close();
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASSOU DOE no navegador: Admin/GRGD, histórico, paginação, filtros, evidência literal, fonte, pendências, teclado, desktop/celular, texto não executado, gestor/comum/anônimo recusados e zero erros JavaScript. Capturas:',
    output,
  );
} finally {
  await browser.close();
  await app.close();
  await pools.close();
}
