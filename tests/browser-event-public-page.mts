import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { buildApp } from '../apps/api/src/app.ts';
import { readConfig } from '../apps/api/src/config.ts';
import { migrate } from '../apps/api/src/db/migrate.ts';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.ts';
import { createTestPools } from './pglite-pool.ts';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PRGD_BROWSER_PACKAGE || 'playwright');
const base = 'http://127.0.0.1:3985';
const pools = await createTestPools();
await migrate(pools.owner);
await seedDevelopment(pools.owner);
await pools.owner.query(
  'INSERT INTO professional_profiles(person_id,full_name,phone,work_email,organization_id,sector_id) VALUES($1,$2,$3,$4,$5,$6)',
  [ids.pending, 'Pessoa de Exemplo', '81999990000', 'pessoa@example.org', ids.aurora, ids.sectorA],
);
await pools.owner.query('CREATE ROLE prgd_app NOLOGIN');
await pools.owner.query(await readFile('db/roles.sql', 'utf8'));
const app = await buildApp(
  readConfig({
    NODE_ENV: 'development',
    AUTH_MODE: 'development',
    APP_ORIGIN: base,
    HOST: '127.0.0.1',
    PORT: '3985',
    DATABASE_URL: 'postgresql://unused@localhost/prgd_browser_test',
  }),
  pools.runtime,
);
await app.listen({ host: '127.0.0.1', port: 3985 });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PRGD_BROWSER_EXECUTABLE
    ? { executablePath: process.env.PRGD_BROWSER_EXECUTABLE }
    : {}),
});
const desktop = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
const errors: string[] = [];
for (const page of [desktop, mobile])
  page.on('pageerror', (error: Error) => errors.push(error.message));
async function enter(page: typeof desktop, personId: string) {
  await page.getByLabel('Conta de desenvolvimento').selectOption(personId);
  await page.getByRole('button', { name: 'Entrar no ambiente de testes' }).click();
}
try {
  await desktop.goto(base);
  await enter(desktop, ids.admin);
  const nav = desktop.locator('.workspace-navigation');
  await nav.getByRole('button', { name: 'Eventos', exact: true }).click();
  await nav.getByRole('button', { name: 'Agenda de eventos', exact: true }).click();
  const card = desktop.locator('article.event-card').filter({
    has: desktop.getByRole('heading', { name: 'Encontro de Governo Digital', exact: true }),
  });
  await card.getByRole('button', { name: 'Gerenciar evento' }).click();
  const manager = desktop.getByRole('dialog', { name: 'Gerenciar evento' });
  await manager.getByText('0 inscrições confirmadas', { exact: false }).waitFor();
  await manager.getByRole('button', { name: 'Página do evento' }).click();
  await manager
    .getByLabel('Descrição para divulgação')
    .fill('Programação fictícia para gestores de TIC.');
  await manager
    .getByLabel('Local e endereço para divulgação')
    .fill('Auditório de Exemplo · Recife');
  await manager.getByLabel('E-mail institucional público').fill('eventos@example.org');
  await manager.getByLabel('Cor de destaque').fill('#b34765');
  const example = {
    name: 'capa.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      await desktop.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 800;
        canvas.height = 520;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#245575';
        ctx.fillRect(0, 0, 800, 520);
        ctx.fillStyle = '#b34765';
        ctx.fillRect(440, 90, 280, 330);
        return canvas.toDataURL('image/png').split(',')[1];
      }),
      'base64',
    ),
  };
  await manager.getByLabel('Capa da página').setInputFiles(example);
  await manager.getByRole('button', { name: 'Remover capa' }).waitFor();
  await manager.getByLabel('Logomarca do evento').setInputFiles(example);
  await manager.getByRole('button', { name: 'Remover logomarca' }).waitFor();
  await manager.getByRole('button', { name: 'Prévia', exact: true }).click();
  await manager.getByRole('button', { name: 'Celular', exact: true }).click();
  await manager
    .locator('.event-preview-mobile')
    .getByRole('heading', { name: 'Sobre o evento' })
    .waitFor();
  await manager.getByRole('button', { name: 'Página do evento' }).click();
  await manager.getByLabel('Disponibilizar pelo link público').check();
  await manager.getByRole('button', { name: 'Salvar página' }).click();
  const published = manager.getByRole('link', { name: 'Abrir página pública' });
  const path = (await published.getAttribute('href'))!;
  assert.match(path, /^\/eventos\/encontro-de-governo-digital-/);
  const direct = await mobile.goto(base + path);
  assert.equal(direct?.status(), 200);
  await mobile.getByRole('heading', { name: 'Encontro de Governo Digital', exact: true }).waitFor();
  await mobile.getByText('Programação fictícia para gestores de TIC.').waitFor();
  await mobile.getByRole('img', { name: 'Marca do evento' }).waitFor();
  assert.equal(
    await mobile
      .locator('.event-public-hero')
      .evaluate((node: Element) => getComputedStyle(node).borderTopColor),
    'rgb(179, 71, 101)',
  );
  assert.equal(
    await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );
  assert.equal(await mobile.getByText('Responsável GRGD').count(), 0);
  await mobile.reload();
  await mobile.getByRole('link', { name: 'Inscrever-se' }).click();
  await enter(mobile, ids.pending);
  await mobile
    .getByRole('dialog', { name: 'Encontro de Governo Digital' })
    .getByRole('button', { name: 'Confirmar minha inscrição' })
    .click();
  await mobile.getByText('Sua inscrição foi confirmada.', { exact: false }).waitFor();
  await mobile.goto(base + path);
  await mobile.getByRole('link', { name: 'Ver minha inscrição' }).waitFor();
  await manager.getByLabel('Disponibilizar pelo link público').uncheck();
  await manager.getByRole('button', { name: 'Salvar página' }).click();
  await manager.getByText('Configuração salva.').waitFor();
  await mobile.goto(base + path);
  await mobile.getByRole('heading', { name: 'Página do evento indisponível' }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'Navegador: gestão, prévia responsiva, imagem, publicação, acesso anônimo, retorno após login e retirada da página aprovados.',
  );
} finally {
  await browser.close();
  await app.close();
  await pools.runtime.end();
  await pools.owner.end();
}
