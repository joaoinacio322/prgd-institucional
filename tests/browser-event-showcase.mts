import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { buildApp } from '../apps/api/src/app.ts';
import { readConfig } from '../apps/api/src/config.ts';
import { migrate } from '../apps/api/src/db/migrate.ts';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.ts';
import { createTestPools } from './pglite-pool.ts';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PRGD_BROWSER_PACKAGE || 'playwright');
const output = await mkdtemp(resolve(tmpdir(), 'prgd-browser-'));
const base = 'http://127.0.0.1:3978';
const pools = await createTestPools();
await migrate(pools.owner);
await seedDevelopment(pools.owner);
await pools.owner.query('CREATE ROLE prgd_app NOLOGIN');
await pools.owner.query(await readFile('db/roles.sql', 'utf8'));
await pools.owner.query(
  `INSERT INTO professional_profiles(person_id,full_name,phone,work_email,organization_id,sector_id)
   VALUES($1,'Pessoa de demonstração','81999991234','pessoa@aurora.example',$2,$3)`,
  [ids.pending, ids.aurora, ids.sectorA],
);
const app = await buildApp(
  readConfig({
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: '3978',
    APP_ORIGIN: base,
    AUTH_MODE: 'development',
    DATABASE_URL: 'postgresql://unused@localhost/prgd_browser_test',
  }),
  pools.runtime,
);
await app.listen({ host: '127.0.0.1', port: 3978 });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PRGD_BROWSER_EXECUTABLE
    ? { executablePath: process.env.PRGD_BROWSER_EXECUTABLE }
    : {}),
});
const admin = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const visitor = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
const jsErrors: string[] = [];
for (const page of [admin, visitor]) {
  page.on('pageerror', (error: Error) => jsErrors.push(error.message));
  page.on('console', (message: { text: () => string }) => {
    if (/refused.*content security policy|violates.*content security policy/i.test(message.text()))
      jsErrors.push(message.text());
  });
}
async function login(page: typeof admin, label: string) {
  await page.getByLabel('Conta de desenvolvimento').selectOption({ label });
  await page.getByRole('button', { name: 'Entrar no ambiente de testes' }).click();
}

try {
  await admin.goto(base);
  await login(admin, 'Administração PRGD');
  const menu = admin.locator('.workspace-navigation');
  const events = menu.getByRole('button', { name: 'Eventos', exact: true });
  if ((await events.getAttribute('aria-expanded')) === 'false') await events.click();
  await menu.getByRole('button', { name: 'Agenda de eventos', exact: true }).click();
  const title = 'Encontro de Governo Digital';
  await admin.locator('.event-card').filter({ hasText: title }).click();
  const publicationNav = admin.getByRole('button', { name: 'Página do evento', exact: true });
  await publicationNav.focus();
  await admin.keyboard.press('Enter');
  const description = 'Demonstração do PRGD: encontro fictício sobre serviços digitais.';
  await admin.getByLabel('Apresentação').fill(description);
  await admin.getByLabel('Local para divulgação').fill('Auditório fictício da Aurora, Recife');
  await admin.getByLabel('E-mail institucional').fill('eventos@aurora.example');
  await admin.getByText('Identidade visual', { exact: true }).click();
  const cover = await admin.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 700;
    canvas.height = 360;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#143f61';
    ctx.fillRect(0, 0, 700, 360);
    ctx.fillStyle = '#47cdb1';
    ctx.fillRect(45, 57, 94, 9);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 43px Segoe UI, sans-serif';
    ctx.fillText('Encontro de', 45, 158);
    ctx.fillText('Governo Digital', 45, 210);
    ctx.font = '24px Segoe UI, sans-serif';
    ctx.fillText('Demonstração · Recife', 47, 283);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await admin.getByLabel('Capa', { exact: true }).setInputFiles({
    name: 'capa-ficticia.png',
    mimeType: 'image/png',
    buffer: Buffer.from(cover, 'base64'),
  });
  await admin.getByRole('button', { name: 'Remover capa' }).waitFor();
  await admin.getByLabel('Cor de destaque').fill('#35a98d');
  await admin.getByRole('button', { name: 'Prévia desktop' }).click();
  await admin.getByText(description, { exact: true }).waitFor();
  await admin.screenshot({ path: output + '/divulgacao-previa-desktop.png', fullPage: true });
  await admin.getByRole('button', { name: 'Prévia celular' }).click();
  const preview = await admin.locator('.showcase-preview').boundingBox();
  assert.ok(preview && preview.width <= 400);
  await admin.getByRole('button', { name: 'Editar', exact: true }).click();
  await admin.getByRole('button', { name: 'Salvar rascunho' }).click();
  await admin.getByText('Rascunho salvo.').waitFor();
  assert.equal(await admin.getByRole('link', { name: 'Abrir página' }).count(), 0);
  await admin.getByRole('button', { name: 'Publicar página' }).click();
  const publicLink = admin.getByRole('link', { name: 'Abrir página' });
  await publicLink.waitFor();
  const href = (await publicLink.getAttribute('href'))!;
  const url = new URL(href);
  assert.equal(url.origin, base);
  assert.match(url.pathname, /^\/eventos\/encontro-de-governo-digital-/);
  await admin.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await admin.getByRole('button', { name: 'Copiar link' }).click();
  await admin.getByText('Link copiado.').waitFor();
  assert.equal(await admin.evaluate(() => navigator.clipboard.readText()), url.href);
  await visitor.goto(url.href);
  await visitor.reload();
  await visitor.getByRole('heading', { name: title }).waitFor();
  assert.equal(
    await visitor.locator('.showcase-cover').evaluate((img: HTMLImageElement) => img.naturalWidth),
    700,
  );
  assert.equal(
    await visitor
      .locator('.showcase-hero')
      .evaluate((hero: HTMLElement) => getComputedStyle(hero).borderBottomColor),
    'rgb(53, 169, 141)',
  );
  assert.ok(await visitor.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(
    await visitor.getByRole('link', { name: 'eventos@aurora.example' }).getAttribute('href'),
    'mailto:eventos@aurora.example',
  );
  await visitor.screenshot({ path: output + '/divulgacao-publica-celular.png', fullPage: true });

  await admin.getByLabel('Apresentação').fill('Novo rascunho de demonstração');
  await admin.getByRole('button', { name: 'Salvar rascunho' }).click();
  await admin.getByText('Rascunho salvo.').waitFor();
  await visitor.reload();
  await visitor.getByText(description, { exact: true }).waitFor();
  await visitor.evaluate((eventId: string) => {
    sessionStorage.setItem(
      'prgd-attendance-destination',
      JSON.stringify({ mode: 'participant', eventId }),
    );
  }, ids.restrictedEvent);
  await visitor.getByRole('link', { name: 'Fazer inscrição' }).click();
  await visitor.getByLabel('Conta de desenvolvimento').waitFor();
  // Simula o retorno do provedor à raiz sem a query original.
  await visitor.goto(base);
  await login(visitor, 'Pessoa sem vínculo aprovado');
  await visitor.getByRole('dialog').getByRole('heading', { name: title }).waitFor();
  await visitor.getByRole('button', { name: 'Confirmar minha inscrição' }).click();
  await visitor.getByText('Sua inscrição foi confirmada. Consulte Minhas inscrições.').waitFor();
  await visitor.goto(url.href);
  await visitor.getByRole('link', { name: 'Ver minha inscrição' }).waitFor();

  await admin.getByRole('button', { name: 'Retirar divulgação' }).click();
  await admin.getByRole('button', { name: 'Confirmar retirada' }).click();
  await admin.getByText('Divulgação retirada.').waitFor();
  await visitor.reload();
  await visitor.getByRole('heading', { name: 'Página do evento indisponível.' }).waitFor();
  assert.deepEqual(jsErrors, []);
  console.log(
    'Divulgação, prévias, link anônimo, retorno após login, inscrição e retirada verificados.',
  );
  console.log(output);
} finally {
  await browser.close();
  await app.close();
  await pools.close();
}
