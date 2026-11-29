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
  await p.route('**/api/locais/cep/50030015', (route: any) =>
    route.fulfill({
      json: {
        address: 'Rua fictícia',
        neighborhood: 'Bairro fictício',
        municipality: 'Recife',
        state: 'PE',
      },
    }),
  );
  await p.route('**/api/locais/cep/00000000', (route: any) =>
    route.fulfill({
      status: 404,
      json: { error: 'CEP não encontrado. Preencha o endereço manualmente.' },
    }),
  );
  await editor.getByLabel('Nome do local', { exact: true }).fill('LOCAL DE DEMONSTRAÇÃO');
  await editor.getByLabel('Capacidade', { exact: true }).fill('120');
  const category = editor.getByLabel('Tipo de local', { exact: true });
  assert.deepEqual(await category.locator('option:not([disabled])').allTextContents(), [
    'Estadual',
    'Municipal',
    'Privado',
    'Outro',
  ]);
  await category.selectOption('privado');
  assert.equal(await editor.getByLabel('Instituição administradora', { exact: true }).count(), 0);
  assert.equal(await editor.getByLabel('Ambiente / espaço', { exact: true }).count(), 0);
  assert.ok(
    await editor
      .getByRole('checkbox')
      .evaluateAll(
        (boxes: HTMLInputElement[]) =>
          boxes.length > 0 && boxes.every((box) => !box.checked && !box.indeterminate),
      ),
  );
  assert.equal(await editor.getByLabel('Quantidade de cadeiras', { exact: true }).count(), 0);
  await editor.getByLabel('CEP', { exact: true }).fill('00000000');
  await editor.getByLabel('Logradouro', { exact: true }).waitFor();
  await editor.getByLabel('CEP', { exact: true }).fill('50030015');
  await editor
    .getByRole('status')
    .filter({ hasText: 'Rua fictícia, Bairro fictício, Recife - PE' })
    .waitFor();
  assert.equal(await editor.getByLabel('Logradouro', { exact: true }).count(), 0);
  await editor.getByLabel('Número', { exact: true }).fill('120A');
  await editor.getByLabel('Ponto de referência (opcional)', { exact: true }).fill('Marco fictício');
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
  const contacts = editor.getByText('Contatos (opcional)', { exact: true });
  await contacts.click();
  const phone1 = editor.getByRole('textbox', { name: 'Telefone 1', exact: true });
  const phone2 = editor.getByRole('textbox', { name: 'Telefone 2', exact: true });
  await phone1.fill('819');
  await contacts.click();
  await editor.getByRole('button', { name: 'Salvar local', exact: true }).click();
  assert.equal(await phone1.isVisible(), true);
  assert.equal(await phone1.evaluate((el: HTMLInputElement) => el.validity.patternMismatch), true);
  await phone1.fill('');
  await phone1.pressSequentially('8199123456');
  assert.equal(await phone1.inputValue(), '(81) 9912-3456');
  await phone1.pressSequentially('7');
  await phone2.fill('(81) 3234-5678');
  assert.equal(await phone1.inputValue(), '(81) 99123-4567');
  assert.equal(await phone2.inputValue(), '(81) 3234-5678');
  await editor.getByLabel('Nome do contato 1', { exact: true }).fill('Contato fictício A');
  await editor.getByLabel('E-mail', { exact: true }).fill('local@example.invalid');
  await p.screenshot({ path: output + '/cadastro-desktop.png', fullPage: true });
  await editor.getByRole('button', { name: 'Salvar local', exact: true }).click();
  await editor.waitFor({ state: 'hidden' });
  await p.locator('.venue-row').waitFor();
  assert.equal(await p.locator('.venue-row').count(), 1);
  await p.locator('.venue-open').click();
  let detail = p.getByRole('dialog', { name: 'Local para eventos', exact: true });
  await detail.getByText('Recursos do espaço', { exact: true }).waitFor();
  const detailText = await detail.innerText();
  for (const part of [
    'Rua fictícia, 120A',
    '50030-015',
    'Marco fictício',
    'Recife - PE',
    'Não disponível',
    '(81) 99123-4567 · Contato fictício A',
    '(81) 3234-5678',
    'local@example.invalid',
  ])
    assert.ok(detailText.includes(part), part);
  await detail.getByRole('button', { name: 'Editar local', exact: true }).click();
  editor = p.getByRole('dialog', { name: 'Editar local', exact: true });
  await editor.getByText('Contatos (opcional)', { exact: true }).click();
  assert.equal(
    await editor.getByRole('textbox', { name: 'Telefone 2', exact: true }).inputValue(),
    '(81) 3234-5678',
  );
  await editor.getByLabel('Nome do contato 2', { exact: true }).fill('Contato fictício B');
  await editor.getByRole('checkbox', { name: 'Internet / Wi-Fi', exact: true }).uncheck();
  await editor.getByRole('button', { name: 'Salvar local', exact: true }).click();
  await editor.waitFor({ state: 'hidden' });
  await detail.getByText('(81) 3234-5678 · Contato fictício B', { exact: true }).waitFor();
  await detail.getByRole('button', { name: 'Editar local', exact: true }).click();
  editor = p.getByRole('dialog', { name: 'Editar local', exact: true });
  const archive = editor.getByRole('button', { name: 'Arquivar local', exact: true });
  assert.equal(await archive.isVisible(), false);
  await editor.locator('summary').filter({ hasText: 'Situação do cadastro' }).click();
  await archive.click();
  await editor.getByRole('button', { name: 'Confirmar arquivamento', exact: true }).click();
  await p.getByText('Local arquivado.', { exact: true }).waitFor();
  await detail.waitFor({ state: 'hidden' });
  await p.getByText('Nenhum local encontrado com estes filtros.', { exact: true }).waitFor();
  const rail = p.getByLabel('Filtros da página', { exact: true });
  await rail.getByLabel('Situação do local', { exact: true }).selectOption('inativo');
  await p.locator('.venue-open').click();
  await detail.getByRole('button', { name: 'Editar local', exact: true }).click();
  await editor.locator('summary').filter({ hasText: 'Situação do cadastro' }).click();
  await editor.getByRole('button', { name: 'Restaurar local', exact: true }).click();
  await editor.getByRole('button', { name: 'Confirmar restauração', exact: true }).click();
  await p.getByText('Local restaurado.', { exact: true }).waitFor();
  await rail.getByLabel('Situação do local', { exact: true }).selectOption('ativo');
  await p.locator('.venue-row').waitFor();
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
  assert.equal(await p.getByRole('button', { name: 'Importar CSV', exact: true }).count(), 0);
  for (let i = 0; i < 24; i++) {
    const r = await post(p, '/api/locais', {
      name: 'PAGINAÇÃO FICTÍCIA ' + String(i).padStart(2, '0'),
      space: 'Sala fictícia',
      capacity: 50 + i,
      ...(i === 0
        ? {
            contact_phone_1: '8132345678',
            contact_name_1: 'Portaria fictícia',
            email: 'local@example.invalid',
          }
        : {}),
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
  assert.ok(pdfText.includes('(81) 3234-5678'));
  assert.ok(pdfText.includes('NÃO INFORMADO'));
  downloadPromise = p.waitForEvent('download');
  await p.getByRole('button', { name: 'Exportar planilha', exact: true }).click();
  download = await downloadPromise;
  const xlsxPath = output + '/comparativo-locais.xlsx';
  await download.saveAs(xlsxPath);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(xlsxPath);
  assert.equal(wb.getWorksheet('Comparativo')!.rowCount, 8);
  assert.equal(
    wb.getWorksheet('Comparativo')!.getCell('I7').value,
    '(81) 3234-5678 · Portaria fictícia\nlocal@example.invalid',
  );
  assert.equal(wb.getWorksheet('Comparativo')!.getCell('I8').value, 'NÃO INFORMADO');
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
    'PASSOU locais no navegador: cadastro compacto com CEP e fallback manual, quadradinhos e quantidades, edição, arquivamento e restauração, filtros, paginação, seleção e downloads PDF/XLSX, teclado/foco, celular e tema escuro; Admin/GRGD permitidos, demais perfis recusados; zero erros JavaScript. Capturas:',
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
