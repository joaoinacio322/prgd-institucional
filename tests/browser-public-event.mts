import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../apps/api/src/app.ts';
import { readConfig } from '../apps/api/src/config.ts';
import { migrate } from '../apps/api/src/db/migrate.ts';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.ts';
import { createTestPools } from './pglite-pool.ts';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PRGD_BROWSER_PACKAGE || 'playwright');
const output = await mkdtemp(resolve(tmpdir(), 'prgd-browser-l2-'));
const base = 'http://127.0.0.1:3973';
const pools = await createTestPools();
await migrate(pools.owner);
await seedDevelopment(pools.owner);
await pools.owner.query('CREATE ROLE prgd_app NOLOGIN');
await pools.owner.query(await readFile('db/roles.sql', 'utf8'));
const app = await buildApp(
  readConfig({
    NODE_ENV: 'development',
    AUTH_MODE: 'development',
    APP_ORIGIN: base,
    DATABASE_URL: 'postgresql://unused@localhost/prgd_browser_test',
  }),
  pools.runtime,
);
// Usa os arquivos construídos e o fallback SPA reais de buildApp.
app.log.level = 'silent';
await app.listen({ host: '127.0.0.1', port: 3973 });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PRGD_BROWSER_EXECUTABLE
    ? { executablePath: process.env.PRGD_BROWSER_EXECUTABLE }
    : {}),
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  permissions: ['clipboard-read', 'clipboard-write'],
});
const page = await context.newPage();
const errors: string[] = [];
page.on('pageerror', (e: Error) => errors.push(e.message));
async function event(status = 'open', audience = 'all') {
  const id = randomUUID();
  await pools.owner.query(
    `INSERT INTO events(id,title,description,starts_at,ends_at,registration_opens_at,registration_closes_at,location,capacity,status,audience,responsible_id,created_by)
    VALUES($1,'Encontro público fictício','Descrição autorizada para divulgação',now()+interval '2 days',now()+interval '2 days 2 hours',now()-interval '1 hour',now()+interval '1 day','Sala fictícia',10,$2,$3,$4,$4)`,
    [id, status, audience, ids.admin],
  );
  return id;
}
try {
  const id = await event();
  const path = '/eventos/' + id;
  await page.goto(base + path);
  await page.getByRole('heading', { name: 'Encontro público fictício' }).waitFor();
  assert.equal(await page.getByText('Conta de desenvolvimento', { exact: true }).count(), 0);
  assert.ok((await page.locator('main').innerText()).includes('America/Recife'));
  await page.reload();
  await page.getByRole('heading', { name: 'Encontro público fictício' }).waitFor();
  await page.getByRole('button', { name: 'Copiar link', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByText('Link copiado.', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), base + path);
  await page.getByRole('button', { name: 'Inscrever-se', exact: true }).click();
  await page.getByLabel('Conta de desenvolvimento').waitFor();
  await page.screenshot({ path: output + '/anonimo.png', fullPage: true });
  // O callback real de identidade retorna à raiz; somente o ID interno é restaurado.
  await page.goto(base + '/');
  await page.waitForURL(base + path);
  assert.equal(new URL(page.url()).pathname, path);
  await page.getByRole('button', { name: 'Inscrever-se', exact: true }).click();
  await page
    .getByLabel('Conta de desenvolvimento')
    .selectOption({ label: 'Pessoa sem vínculo aprovado' });
  await page.getByRole('button', { name: 'Entrar no ambiente de testes' }).click();
  await page.getByLabel('Conta de desenvolvimento').waitFor({ state: 'detached' });
  assert.equal(
    (await pools.owner.query('SELECT 1 FROM registrations WHERE event_id=$1', [id])).rows.length,
    0,
  );
  await page.getByRole('button', { name: 'Inscrever-se', exact: true }).click();
  await page.getByRole('heading', { name: 'Meu cadastro', exact: true }).waitFor();
  // Dados fictícios salvos pela mesma API usada pelo formulário de cadastro.
  const saved = await page.evaluate(
    async ({ organizationId, sectorId }) => {
      const s = await (await fetch('/api/session')).json();
      const r = await fetch('/api/meu-cadastro/salvar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': s.csrfToken },
        body: JSON.stringify({
          name: 'Participante fictício L2',
          phone: '81999991234',
          workEmail: 'participante-l2@teste.example',
          registrationNumber: '',
          organizationId,
          sectorId,
        }),
      });
      return r.status;
    },
    { organizationId: ids.aurora, sectorId: ids.sectorA },
  );
  assert.equal(saved, 200);
  await page.getByRole('button', { name: 'Tentar inscrição após salvar cadastro' }).click();
  await page.getByText('Sua inscrição foi confirmada.', { exact: true }).waitFor();
  assert.equal(
    (await pools.owner.query('SELECT 1 FROM registrations WHERE event_id=$1', [id])).rows.length,
    1,
  );
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: output + '/evento-' + width + '.png', fullPage: true });
  }
  await page.getByRole('button', { name: 'Copiar link', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Inscrever-se', exact: true }).isDisabled(), true);
  await page.evaluate((id: string) => sessionStorage.setItem('prgd-public-event-login', id), id);
  await page.goto(base);
  await page.waitForURL(base + path);
  await page.getByRole('heading', { name: 'Encontro público fictício' }).waitFor();
  assert.equal((await pools.owner.query('SELECT 1 FROM registrations WHERE event_id=$1', [id])).rows.length, 1);
  // Não interpreta destinos arbitrários guardados no navegador como URL de retorno.
  await page.evaluate(() =>
    sessionStorage.setItem('prgd-public-event-login', 'https://example.com/'),
  );
  await page.goto(base);
  assert.equal(new URL(page.url()).pathname, '/');
  for (const target of [
    await event('open', 'restricted'),
    await event('draft'),
    await event('cancelled'),
    'invalido',
    randomUUID(),
  ]) {
    await page.goto(base + '/eventos/' + target);
    await page.getByText('Evento indisponível.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Encontro público fictício' }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Inscrever-se', exact: true }).count(), 0);
  }
  await pools.owner.query(
    "UPDATE events SET registration_opens_at=now()-interval '4 days',registration_closes_at=now()-interval '3 days',starts_at=now()-interval '2 days',ends_at=now()-interval '1 day' WHERE id=$1",
    [id],
  );
  await page.goto(base + path);
  await page.getByText('Evento indisponível.', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASSOU L2: acesso direto/atualização, cópia, login e retorno interno sem inscrição automática, cadastro obrigatório, inscrição autenticada, IDs ocultos/alterados, evento encerrado, desktop/celular sem transbordamento, zero erros JavaScript. Capturas:',
    output,
  );
} catch (error) {
  await page.screenshot({ path: output + '/erro.png', fullPage: true });
  console.error('Captura L2:', output);
  throw error;
} finally {
  await browser.close();
  await app.close();
  await pools.close();
}
