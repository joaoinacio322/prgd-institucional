import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import ExcelJS from 'exceljs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildApp } from '../apps/api/src/app.ts';
import { readConfig } from '../apps/api/src/config.ts';
import { migrate } from '../apps/api/src/db/migrate.ts';
import { seedDevelopment } from '../apps/api/src/db/seed.ts';
import { createTestPools } from './pglite-pool.ts';
const require = createRequire(import.meta.url),
  { chromium } = require(process.env.PRGD_BROWSER_PACKAGE || 'playwright');
const output = await mkdtemp(resolve(tmpdir(), 'prgd-browser-venues-')),
  base = 'http://127.0.0.1:3977';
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
    DATABASE_URL: 'postgresql://unused@localhost/prgd_venues_browser_test',
  }),
  pools.runtime,
);
await app.register(require('@fastify/static'), { root: resolve('apps/web/dist'), prefix: '/' });
await app.listen({ host: '127.0.0.1', port: 3977 });
const browser = await chromium.launch({
    headless: true,
    ...(process.env.PRGD_BROWSER_EXECUTABLE
      ? { executablePath: process.env.PRGD_BROWSER_EXECUTABLE }
      : {}),
  }),
  errors: string[] = [];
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
    !(await nav.getAttribute('class')).includes('open') &&
    (await p.getByRole('button', { name: 'Abrir menu', exact: true }).isVisible())
  )
    await p.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  await nav.getByRole('button', { name: 'Eventos', exact: true }).click();
  await nav.getByRole('button', { name: 'Locais', exact: true }).click();
  await p.getByRole('heading', { name: 'Locais para eventos', exact: true }).waitFor();
}
async function post(p: any, url: string, data: any) {
  const s = await (await p.request.get(base + '/api/session')).json();
  return p.request.post(base + url, {
    headers: { origin: base, 'x-csrf-token': s.csrfToken },
    data,
  });
}
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }),
  p = await context.newPage();
try {
  await enter(p, 'Administração PRGD');
  await open(p);
  await p.getByText('Nenhum local encontrado com estes filtros.', { exact: true }).waitFor();
  await p.getByRole('button', { name: 'Novo local', exact: true }).click();
  let editor = p.getByRole('dialog', { name: 'Novo local', exact: true });
  await editor.getByLabel('Nome do local *', { exact: true }).fill('LOCAL DE DEMONSTRAÇÃO');
  await editor.getByLabel('Ambiente / espaço *', { exact: true }).fill('Auditório fictício');
  await editor.getByLabel('Bairro', { exact: true }).fill('Bairro fictício');
  await editor.getByLabel('Município', { exact: true }).fill('Município fictício');
  await editor.getByLabel('Capacidade de pessoas', { exact: true }).fill('120');
  await editor.getByLabel('Natureza do espaço', { exact: true }).selectOption('privado');
  await editor
    .getByLabel('Instituição administradora', { exact: true })
    .fill('Administração fictícia');
  assert.equal(
    await editor
      .getByRole('checkbox', { name: 'Acessibilidade', exact: true })
      .evaluate((el: HTMLInputElement) => el.indeterminate),
    true,
  );
  await editor.getByRole('checkbox', { name: 'Acessibilidade', exact: true }).check();
  await editor.getByRole('checkbox', { name: 'Acessibilidade', exact: true }).uncheck();
  await editor
    .getByRole('button', { name: 'Limpar informação: Acessibilidade', exact: true })
    .click();
  assert.equal(
    await editor
      .getByRole('checkbox', { name: 'Acessibilidade', exact: true })
      .evaluate((el: HTMLInputElement) => el.indeterminate),
    true,
  );
  for (const name of [
    'Cadeiras',
    'Iluminação',
    'Sonorização',
    'Projetor',
    'Microfone',
    'Internet / Wi-Fi',
    'Ar-condicionado',
  ])
    await editor.getByRole('checkbox', { name, exact: true }).check();
  await editor.getByLabel('Quantidade de cadeiras', { exact: true }).fill('90');
  await editor.getByLabel('Quantidade de microfones', { exact: true }).fill('2');
  await editor
    .getByLabel('Observações / condições de uso', { exact: true })
    .fill('DEMONSTRAÇÃO: confirmar a data com a administração. <img src=x onerror=alert(1)>');
  await p.screenshot({ path: output + '/cadastro-desktop.png', fullPage: true });
  await editor.getByRole('button', { name: 'Salvar local', exact: true }).click();
  await editor.waitFor({ state: 'hidden' });
  await p.locator('.venue-row').waitFor();
  assert.equal(await p.locator('.venue-row').count(), 1);
  await p.locator('.venue-open').click();
  let detail = p.getByRole('dialog', { name: 'Local para eventos', exact: true });
  await detail.getByText('Recursos do espaço', { exact: true }).waitFor();
  assert.ok((await detail.innerText()).includes('Não informado'));
  assert.equal(await detail.locator('script,img').count(), 0);
  assert.ok((await detail.innerText()).includes('<img src=x'));
  await detail.getByRole('button', { name: 'Editar local', exact: true }).click();
  editor = p.getByRole('dialog', { name: 'Editar local', exact: true });
  await editor.getByRole('checkbox', { name: 'Internet / Wi-Fi', exact: true }).uncheck();
  await editor.getByRole('button', { name: 'Salvar local', exact: true }).click();
  await editor.waitFor({ state: 'hidden' });
  await detail.getByRole('button', { name: 'Fechar', exact: true }).click();
  await p.locator('.venue-row').waitFor();
  const rail = p.getByLabel('Filtros da página', { exact: true });
  await rail.locator('.venue-filter-resources summary').click();
  await rail.getByRole('checkbox', { name: 'Internet / Wi-Fi', exact: true }).check();
  await p.getByText('Nenhum local encontrado com estes filtros.', { exact: true }).waitFor();
  await rail.getByRole('checkbox', { name: 'Internet / Wi-Fi', exact: true }).uncheck();
  await p.locator('.venue-row').waitFor();
  await rail.getByLabel('Capacidade mínima', { exact: true }).fill('130');
  await p.getByText('Nenhum local encontrado com estes filtros.', { exact: true }).waitFor();
  await rail.getByLabel('Capacidade mínima', { exact: true }).fill('100');
  await p.locator('.venue-row').waitFor();
  await rail.getByLabel('Quantidade mínima de cadeiras', { exact: true }).fill('100');
  await p.getByText('Nenhum local encontrado com estes filtros.', { exact: true }).waitFor();
  await rail.getByRole('button', { name: 'Limpar filtros', exact: true }).click();
  await p.locator('.venue-row').waitFor();
  // CSV original somente em formato; todos os registros desta amostra são fictícios.
  await p.getByRole('button', { name: 'Importar CSV', exact: true }).click();
  const importer = p.getByRole('dialog', { name: 'Importar espaços', exact: true });
  await importer
    .getByLabel('Arquivo CSV', { exact: true })
    .setInputFiles('tests/fixtures/locais-ficticios.csv');
  await importer.getByRole('button', { name: 'Gerar prévia', exact: true }).click();
  await importer.getByRole('status').filter({ hasText: '2 novos espaços' }).waitFor();
  await importer.locator('.venue-preview > li').first().locator('summary').first().click();
  assert.ok((await importer.innerText()).includes('250'));
  assert.ok((await importer.innerText()).includes('Contato fictício'));
  await p.screenshot({ path: output + '/previa-importacao.png', fullPage: true });
  await importer
    .getByRole('checkbox', {
      name: 'Conferi a prévia e autorizo cadastrar os novos espaços.',
      exact: true,
    })
    .check();
  await importer.getByRole('button', { name: 'Confirmar importação', exact: true }).click();
  await importer.waitFor({ state: 'hidden' });
  await p
    .getByText('2 espaços cadastrados; 0 registros repetidos preservados.', { exact: true })
    .waitFor();
  await p.getByRole('button', { name: 'Importar CSV', exact: true }).click();
  await importer
    .getByLabel('Arquivo CSV', { exact: true })
    .setInputFiles('tests/fixtures/locais-ficticios.csv');
  await importer.getByRole('button', { name: 'Gerar prévia', exact: true }).click();
  await importer.getByRole('status').filter({ hasText: '0 novos espaços' }).waitFor();
  assert.equal(
    await importer.getByRole('button', { name: 'Confirmar importação', exact: true }).count(),
    0,
  );
  await importer.getByLabel('Arquivo CSV', { exact: true }).setInputFiles({
    name: 'erro.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Nome,Capacidade\nFictício,100'),
  });
  assert.equal(await importer.locator('.venue-preview').count(), 0);
  await importer.getByRole('button', { name: 'Gerar prévia', exact: true }).click();
  await importer.getByRole('alert').filter({ hasText: '23 colunas' }).waitFor();
  await importer.getByRole('button', { name: 'Fechar', exact: true }).click();
  for (let i = 0; i < 24; i++) {
    const r = await post(p, '/api/locais', {
      name: 'PAGINAÇÃO FICTÍCIA ' + String(i).padStart(2, '0'),
      space: 'Sala fictícia',
      capacity: 50 + i,
    });
    assert.equal(r.status(), 201, await r.text());
  }
  await rail.getByLabel('Buscar local', { exact: true }).fill('PAGINAÇÃO FICTÍCIA');
  await p.waitForFunction(() => document.querySelectorAll('.venue-row').length === 20);
  await p.getByRole('button', { name: 'Carregar mais locais', exact: true }).click();
  await p.waitForFunction(() => document.querySelectorAll('.venue-row').length === 24);
  await p.locator('.venue-row > input').nth(0).check();
  await p.locator('.venue-row > input').nth(1).check();
  await p.getByText('2 espaços selecionados', { exact: true }).waitFor();
  let downloadPromise = p.waitForEvent('download');
  await p.getByRole('button', { name: 'Exportar PDF', exact: true }).click();
  let download = await downloadPromise;
  const pdfPath = output + '/comparativo-locais.pdf';
  await download.saveAs(pdfPath);
  const task = getDocument({ data: new Uint8Array(await readFile(pdfPath)) }),
    pdf = await task.promise;
  let pdfText = '';
  for (let n = 1; n <= pdf.numPages; n++)
    pdfText += (await (await pdf.getPage(n)).getTextContent()).items
      .map((i) => ('str' in i ? i.str : ''))
      .join(' ');
  await task.destroy();
  assert.ok(pdfText.includes('PAGINAÇÃO FICTÍCIA 00'));
  assert.ok(pdfText.includes('PAGINAÇÃO FICTÍCIA 01'));
  assert.ok(!pdfText.includes('PAGINAÇÃO FICTÍCIA 02'));
  downloadPromise = p.waitForEvent('download');
  await p.getByRole('button', { name: 'Exportar planilha', exact: true }).click();
  download = await downloadPromise;
  const xlsxPath = output + '/comparativo-locais.xlsx';
  await download.saveAs(xlsxPath);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(xlsxPath);
  assert.equal(wb.getWorksheet('Comparativo')!.rowCount, 8);
  await rail.getByRole('button', { name: 'Limpar filtros', exact: true }).click();
  await p.waitForFunction(() => document.querySelectorAll('.venue-row').length === 20);
  assert.equal(
    await p.getByText('Exportar os resultados dos filtros', { exact: true }).isVisible(),
    true,
  );
  for (const width of [1440, 390]) {
    await p.setViewportSize({ width, height: 900 });
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await p.screenshot({ path: output + '/locais-' + width + '.png', fullPage: true });
  }
  await p.setViewportSize({ width: 1440, height: 1000 });
  await p.getByRole('button', { name: 'Alternar tema', exact: true }).click();
  await p.getByRole('button', { name: 'Novo local', exact: true }).click();
  editor = p.getByRole('dialog', { name: 'Novo local', exact: true });
  for (const width of [1440, 390]) {
    await p.setViewportSize({ width, height: 900 });
    assert.equal(
      await editor.evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth),
      true,
    );
    await p.screenshot({ path: output + '/cadastro-noturno-' + width + '.png', fullPage: true });
  }
  await p.keyboard.press('Escape');
  await editor.waitFor({ state: 'hidden' });
  await p.setViewportSize({ width: 1440, height: 1000 });
  await p.locator('.venue-open').first().focus();
  await p.keyboard.press('Enter');
  detail = p.getByRole('dialog', { name: 'Local para eventos', exact: true });
  await detail.waitFor();
  await p.keyboard.press('Escape');
  await detail.waitFor({ state: 'hidden' });
  await p.waitForFunction(() => document.activeElement?.classList.contains('venue-open'));
  assert.equal(
    await p.evaluate(() => document.activeElement?.classList.contains('venue-open')),
    true,
  );
  const staffContext = await browser.newContext({ viewport: { width: 390, height: 844 } }),
    staff = await staffContext.newPage();
  await enter(staff, 'Marina — equipe GRGD');
  await open(staff);
  await staff.locator('.venue-row').first().waitFor();
  assert.equal(
    await staff.getByRole('button', { name: 'Novo local', exact: true }).isVisible(),
    true,
  );
  await staffContext.close();
  for (const label of [
    'Rafael — gestor Aurora',
    'Gestor do setor TI Aurora',
    'Pessoa sem vínculo aprovado',
  ]) {
    const c = await browser.newContext(),
      page = await c.newPage();
    await enter(page, label);
    if (label === 'Pessoa sem vínculo aprovado')
      await page.getByRole('heading', { name: 'Eventos públicos', exact: true }).waitFor();
    else await page.locator('.workspace-navigation').waitFor({ state: 'attached' });
    assert.equal(
      await page.getByRole('button', { name: 'Locais', exact: true, includeHidden: true }).count(),
      0,
    );
    assert.equal((await page.request.get(base + '/api/locais')).status(), 403);
    await c.close();
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASSOU locais no navegador: cadastro com quadradinhos/quantidades/estado desconhecido, edição, filtros, importação conferida e repetida, paginação, seleção e downloads PDF/XLSX, teclado/foco, celular e tema escuro; Admin/GRGD permitidos, demais perfis recusados; zero erros JavaScript. Capturas:',
    output,
  );
} catch (e) {
  await p.screenshot({ path: output + '/erro.png', fullPage: true });
  console.error('Capturas de locais:', output);
  throw e;
} finally {
  await context.close();
  await browser.close();
  await app.close();
  await pools.close();
}
