import assert from 'node:assert/strict';
import { formatInputDate } from '../apps/web/src/components/LocalizedInputs.tsx';
import { createRequire } from 'node:module';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { buildApp } from '../apps/api/src/app.ts';
import { readConfig } from '../apps/api/src/config.ts';
import { migrate } from '../apps/api/src/db/migrate.ts';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.ts';
import { createTestPools } from './pglite-pool.ts';
import { googleAccount, GOOGLE_ISSUER } from '../apps/api/src/auth/google.ts';
import { createSession } from '../apps/api/src/auth/session.ts';
import type { FastifyReply } from 'fastify';
import { randomUUID } from 'node:crypto';
const require = createRequire(import.meta.url);
// O navegador é ferramenta de QA opcional; não integra as dependências da aplicação.
const { chromium } = require(process.env.PRGD_BROWSER_PACKAGE || 'playwright');
const root = resolve('.');
const output = await mkdtemp(resolve(tmpdir(), 'prgd-browser-'));
const base = 'http://127.0.0.1:3971';
const pools = await createTestPools();
await migrate(pools.owner);
await seedDevelopment(pools.owner, { legacySectorFixture: true });
await pools.owner.query('CREATE ROLE prgd_app NOLOGIN');
await pools.owner.query(await readFile(root + '/db/roles.sql', 'utf8'));
const config = readConfig({
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: '3971',
  APP_ORIGIN: base,
  AUTH_MODE: 'development',
  DATABASE_URL: 'postgresql://unused@localhost/prgd_browser_test',
});
const app = await buildApp(config, pools.runtime);
await app.register(require('@fastify/static'), { root: root + '/apps/web/dist', prefix: '/' });
await app.listen({ host: '127.0.0.1', port: 3971 });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PRGD_BROWSER_EXECUTABLE
    ? { executablePath: process.env.PRGD_BROWSER_EXECUTABLE }
    : {}),
});
// Os testes de horários locais usam UTC como fuso do navegador.
const page = await browser.newPage({ timezoneId: 'UTC', viewport: { width: 1440, height: 1000 } });
const jsErrors: string[] = [];
page.on('pageerror', (e: Error) => jsErrors.push(e.message));
async function rows(n: number) {
  await page.waitForFunction((n: number) => document.querySelectorAll('tbody tr').length === n, n);
}
async function enter(p: any, label: string) {
  await p.goto(base);
  await p.getByLabel('Conta de desenvolvimento').selectOption({ label });
  await p.getByRole('button', { name: 'Entrar no ambiente de testes' }).click();
}
// Abre o grupo apenas quando necessário, como no uso real do menu.
async function accessMenu(p: any) {
  const sidebar = p.locator('.workspace-navigation');
  if (
    !(await sidebar.getAttribute('class'))!.includes('open') &&
    (await p.getByRole('button', { name: 'Abrir menu', exact: true }).isVisible())
  )
    await p.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  const toggle = sidebar.getByRole('button', { name: 'Acessos e segurança', exact: true });
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  return sidebar;
}
async function navigateAccess(p: any, name: string) {
  if (
    (await p
      .getByRole('navigation', { name: 'Navegação principal', includeHidden: true })
      .count()) === 0
  ) {
    await p.locator('.common-settings summary').click();
    await p.getByRole('button', { name, exact: true }).click();
    return;
  }
  const sidebar = await accessMenu(p);
  await sidebar.getByRole('button', { name, exact: true }).click();
}
async function navigateOrganization(p: any, name: string) {
  const sidebar = p.locator('.workspace-navigation');
  if (
    !(await sidebar.getAttribute('class'))!.includes('open') &&
    (await p.getByRole('button', { name: 'Abrir menu', exact: true }).isVisible())
  )
    await p.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  const toggle = sidebar.getByRole('button', { name: 'Órgãos', exact: true });
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  if (name === 'Colaboradores') {
    const stakeholders = sidebar.getByRole('button', { name: 'Stakeholders', exact: true });
    if (await stakeholders.count()) {
      await stakeholders.click();
      await p.getByRole('button', { name: 'Pessoas cadastradas para eventos', exact: true }).click();
    } else {
      await sidebar.getByRole('button', { name: 'Pessoas do órgão', exact: true }).click();
    }
  } else {
    await sidebar.getByRole('button', { name, exact: true }).click();
  }
}
async function navigateEvents(p: any, name = 'Agenda de eventos') {
  const sidebar = p.locator('.workspace-navigation');
  if (
    !(await sidebar.getAttribute('class'))!.includes('open') &&
    (await p.getByRole('button', { name: 'Abrir menu', exact: true }).isVisible())
  )
    await p.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  const toggle = sidebar.getByRole('button', { name: 'Eventos', exact: true });
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  await sidebar.getByRole('button', { name, exact: true }).click();
}
async function navigateParticipant(p: any, name: string) {
  const menu = p.locator('.workspace-navigation');
  if (
    !(await menu.getAttribute('class'))!.includes('open') &&
    (await p.getByRole('button', { name: 'Abrir menu', exact: true }).isVisible())
  )
    await p.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  await menu.getByRole('button', { name, exact: true }).click();
}
async function alignedChrome(p: any) {
  const bounds = await p.evaluate(() => {
    const bar = document.querySelector('.government-bar')!.getBoundingClientRect();
    const header = document.querySelector('.workspace-header')!.getBoundingClientRect();
    return { barTop: bar.top, barBottom: bar.bottom, headerTop: header.top };
  });
  assert.ok(Math.abs(bounds.barTop) < 1, JSON.stringify(bounds));
  assert.ok(Math.abs(bounds.headerTop - bounds.barBottom) < 1, JSON.stringify(bounds));
}
try {
  await enter(page, 'Administração PRGD');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1366, height: 600 });
  const sidebar = page.locator('.workspace-navigation');
  const nav = sidebar.getByRole('navigation', { name: 'Navegação principal' });
  const accessToggle = nav.getByRole('button', { name: 'Acessos e segurança', exact: true });
  const organizationToggle = nav.getByRole('button', { name: 'Órgãos', exact: true });
  await page.locator('.adaptive-workspace.without-filters').waitFor();
  assert.equal(await page.getByLabel('Filtros da página', { exact: true }).isVisible(), false);
  assert.equal(await nav.getByRole('button').count(), 5);
  assert.equal(await nav.getByRole('button', {name:'Monitoramento DOE',exact:true}).isVisible(),true);
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll<HTMLImageElement>('.grgd-logo')).every(
      (img) => img.complete && img.naturalWidth === 2048,
    ),
  );
  const brandPalette = async () =>
    page.evaluate(() => ({
      body: getComputedStyle(document.body).backgroundColor,
      menu: getComputedStyle(document.querySelector('.workspace-navigation')!).backgroundColor,
      header: getComputedStyle(document.querySelector('.workspace-header')!).backgroundColor,
      card: getComputedStyle(document.querySelector('.metric')!).backgroundColor,
      logo: getComputedStyle(document.querySelector('.grgd-logo')!).backgroundColor,
      preference: localStorage.getItem('prgd-theme'),
    }));
  let palette = await brandPalette();
  assert.equal(palette.menu, 'rgb(8, 76, 148)');
  assert.equal(palette.menu, palette.header);
  await page.getByRole('button', { name: 'Alternar tema', exact: true }).click();
  assert.equal(
    await page
      .getByRole('button', { name: 'Alternar tema', exact: true })
      .getAttribute('aria-pressed'),
    'true',
  );
  palette = await brandPalette();
  assert.equal(palette.body, 'rgb(11, 11, 11)');
  assert.equal(palette.menu, 'rgb(22, 22, 22)');
  assert.equal(palette.header, palette.menu);
  assert.equal(palette.card, 'rgb(24, 24, 24)');
  assert.equal(palette.logo, 'rgb(255, 255, 255)');
  await page.screenshot({ path: output + '/marca-inicio-noturno.png' });
  await page.reload();
  await page.getByRole('heading', { name: 'Bem-vindo à PRGD', exact: true }).waitFor();
  palette = await brandPalette();
  assert.equal(palette.preference, 'dark');
  assert.equal(palette.body, 'rgb(11, 11, 11)');
  await page.getByRole('button', { name: 'Alternar tema', exact: true }).click();
  palette = await brandPalette();
  assert.equal(palette.preference, 'light');
  assert.equal(palette.menu, 'rgb(8, 76, 148)');
  assert.equal(await page.locator('.sidebar, .floating, .compact').count(), 0);
  assert.equal(
    await page.getByRole('button', { name: 'Abrir menu', exact: true }).isVisible(),
    false,
  );
  const topLayout = await page.evaluate(() => ({
    menuTop: document.querySelector('.workspace-navigation')!.getBoundingClientRect().top,
    headerTop: document.querySelector('.workspace-header')!.getBoundingClientRect().top,
    contentLeft: document.querySelector('.content-shell')!.getBoundingClientRect().left,
  }));
  assert.ok(Math.abs(topLayout.menuTop - topLayout.headerTop) < 1);
  assert.equal(topLayout.contentLeft, 0);
  await page.screenshot({ path: output + '/inicio-menu-apenas-superior.png' });
  await page.setViewportSize({ width: 1920, height: 1080 });
  const largeScreen = await page.evaluate(() => {
    const main = document.querySelector('.main-content')!.getBoundingClientRect();
    const label = document.querySelector('.metric-label')!;
    return {
      width: main.width,
      right: main.right,
      font: parseFloat(getComputedStyle(label).fontSize),
    };
  });
  assert.ok(largeScreen.width > 1750, JSON.stringify(largeScreen));
  assert.ok(largeScreen.right >= 1900, JSON.stringify(largeScreen));
  assert.ok(largeScreen.font >= 14, JSON.stringify(largeScreen));
  await page.screenshot({ path: output + '/inicio-tela-ampla.png' });
  await page.setViewportSize({ width: 1366, height: 600 });
  await organizationToggle.focus();
  await page.keyboard.press('Enter');
  assert.equal(await organizationToggle.getAttribute('aria-expanded'), 'true');
  await accessToggle.click();
  assert.equal(await organizationToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await accessToggle.getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('Escape');
  assert.equal(await accessToggle.getAttribute('aria-expanded'), 'false');
  await navigateOrganization(page, 'Cadastro de órgãos');
  await page.locator('.adaptive-workspace.with-filters').waitFor();
  await page.locator('tbody tr').first().waitFor();
  await page.getByRole('button', { name: 'Novo órgão', exact: true }).click();
  const organizationDialog = page.getByRole('dialog');
  await organizationDialog.getByLabel('Nome do órgão').fill('Órgão ainda não cadastrado');
  await page.mouse.click(4, 4);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog').count(), 1);
  await organizationDialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click();
  assert.equal(
    await organizationDialog.getByLabel('Nome do órgão').inputValue(),
    'Órgão ainda não cadastrado',
  );
  await organizationDialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sim, fechar' }).click();
  const rail = page.getByLabel('Filtros da página', { exact: true });
  await rail.getByLabel('Buscar cadastros').waitFor();
  const topColors = await page.evaluate(() => ({
    background: getComputedStyle(document.querySelector('.workspace-header')!).backgroundColor,
    text: getComputedStyle(document.querySelector('.horizontal .nav-group-toggle')!).color,
    homeText: getComputedStyle(document.querySelector('.horizontal nav > button')!).color,
    inputFont: parseFloat(
      getComputedStyle(document.querySelector('.page-filter-rail input')!).fontSize,
    ),
  }));
  assert.equal(topColors.background, 'rgb(8, 76, 148)');
  assert.equal(topColors.text, 'rgb(255, 255, 255)');
  assert.equal(topColors.homeText, 'rgb(255, 255, 255)');
  assert.ok(topColors.inputFont >= 15);
  await page.getByRole('button', { name: 'Alternar tema', exact: true }).click();
  const nightTop = await page.evaluate(() => ({
    header: getComputedStyle(document.querySelector('.workspace-header')!).backgroundColor,
    filters: getComputedStyle(document.querySelector('.page-filter-rail')!).backgroundColor,
    input: getComputedStyle(document.querySelector('.page-filter-rail input')!).backgroundColor,
  }));
  assert.equal(nightTop.header, 'rgb(22, 22, 22)');
  assert.equal(nightTop.filters, 'rgb(24, 24, 24)');
  assert.equal(nightTop.input, 'rgb(24, 24, 24)');
  await page.screenshot({ path: output + '/marca-menu-superior-noturno.png' });
  await page.getByRole('button', { name: 'Alternar tema', exact: true }).click();
  const positions = await page.evaluate(() => {
    const rail = document.querySelector('.page-filter-rail')!.getBoundingClientRect();
    const content = document.querySelector('.page-workspace-content')!.getBoundingClientRect();
    return { railRight: rail.right, contentLeft: content.left };
  });
  assert.ok(positions.railRight <= positions.contentLeft);
  await page.mouse.move(1000, 450);
  await page.mouse.wheel(0, 1000);
  await page.waitForFunction(() => window.scrollY > 100);
  await alignedChrome(page);
  await page.screenshot({ path: output + '/orgaos-menu-superior.png' });
  await page.evaluate(() => {
    document.documentElement.style.zoom = '1.25';
  });
  await alignedChrome(page);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.evaluate(() => {
    document.documentElement.style.zoom = '';
  });
  await accessToggle.click();
  await page.keyboard.press('Escape');
  assert.equal(await accessToggle.getAttribute('aria-expanded'), 'false');
  await page.setViewportSize({ width: 390, height: 580 });
  await alignedChrome(page);
  await navigateAccess(page, 'Minhas sessões');
  await page.getByRole('heading', { name: 'Minhas sessões', exact: true }).waitFor();
  await page.locator('.adaptive-workspace.without-filters').waitFor();
  assert.ok(!(await sidebar.getAttribute('class'))!.includes('open'));
  await page.screenshot({ path: output + '/sessoes-menu-mobile.png' });
  await page.getByRole('button', { name: 'Alternar tema', exact: true }).click();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: output + '/marca-noturno-mobile.png' });
  await page.getByRole('button', { name: 'Alternar tema', exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => window.scrollTo(0, 0));

  await navigateOrganization(page, 'Colaboradores');
  await page.getByRole('button', { name: 'Novo colaborador', exact: true }).click();
  let protectedDialog = page.getByRole('dialog');
  await protectedDialog.getByLabel('Nome completo', { exact: true }).fill('Cadastro interrompido');
  await page.mouse.click(4, 4);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog').count(), 1);
  await protectedDialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click();
  assert.equal(
    await protectedDialog.getByLabel('Nome completo', { exact: true }).inputValue(),
    'Cadastro interrompido',
  );
  await protectedDialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sim, fechar' }).click();
  assert.equal(await page.getByRole('dialog').count(), 0);

  let anaRow = page.locator('tbody tr').filter({ hasText: 'Ana Martins' });
  await anaRow.getByRole('button', { name: 'Definir cargo' }).click();
  let audienceDialog = page.getByRole('dialog');
  await audienceDialog.getByLabel('Cargo', { exact: true }).fill('Analista de TIC');
  await audienceDialog.getByRole('button', { name: 'Salvar', exact: true }).click();
  await anaRow.getByText('Analista de TIC', { exact: true }).waitFor();
  await navigateEvents(page);
  let draftRequests = 0;
  page.on('request', (request: any) => { if (request.url().includes('/api/eventos/rascunhos')) draftRequests++; });
  assert.equal(await page.getByRole('region', {name:'Rascunhos de eventos'}).count(),0);
  const qaVenueId = '50000000-0000-4000-8000-000000000071';
  await pools.owner.query(
    `INSERT INTO event_venues(id,name,space,address,address_number,municipality,state,capacity,nature,status,identity_key,resources,created_by,updated_by)
     SELECT $1,'Local fictício QA','Local fictício QA','Rua Fictícia','42','Recife','PE',90,'outro','ativo',repeat('b',64),'{}'::jsonb,id,id FROM people WHERE full_name='Administração PRGD' LIMIT 1`,
    [qaVenueId],
  );
  await page.getByRole('button', {name:'Criar evento',exact:true}).click();
  let eventDialog = page.locator('.event-editor-page');
  await eventDialog.getByRole('heading', { name: 'Qual é o tipo de evento?' }).waitFor();
  assert.equal(await eventDialog.getByLabel('Título', { exact: true }).isVisible(), false);
  await eventDialog.getByRole('button', { name: /^Público/ }).press('Enter');
  await eventDialog.getByRole('heading', { name: 'Evento público' }).waitFor();
  assert.deepEqual(await eventDialog.locator('details[open] > summary').allTextContents(), ['Dados do evento', 'Formato e local', 'Data e horário']);
  assert.equal(await eventDialog.getByLabel('Buscar órgãos do público').count(), 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: output + '/criar-evento-organizador.png' });
  assert.equal(await eventDialog.getByRole('spinbutton', { name: 'Vagas', exact: true }).inputValue(), '');
  assert.equal(await eventDialog.getByRole('button', {name:'Salvar rascunho'}).count(),0);
  await eventDialog.getByLabel('Título',{exact:true}).fill('L02');
  await eventDialog.getByRole('button', { name: 'Voltar à escolha' }).click();
  await eventDialog.getByRole('button', { name: /^Privado/ }).click();
  assert.deepEqual(await eventDialog.locator('details[open] > summary').allTextContents(), ['Dados do evento', 'Formato e local', 'Data e horário']);
  assert.equal(await eventDialog.getByLabel('Buscar órgãos do público').isVisible(), false);
  await eventDialog.getByText('Órgãos elegíveis', { exact: true }).click();
  await eventDialog.getByLabel('Buscar órgãos do público').waitFor();
  assert.equal(await eventDialog.getByLabel('Título', { exact: true }).inputValue(), 'L02');
  await eventDialog.getByRole('button', { name: 'Voltar à escolha' }).click();
  await eventDialog.getByRole('button', { name: /^Público/ }).click();
  // Sem os campos obrigatórios, Criar evento não grava um registro parcial.
  await eventDialog.getByText('Dados do evento', { exact: true }).click();
  assert.equal(await eventDialog.getByLabel('Título', { exact: true }).isVisible(), false);
  await eventDialog.getByRole('button',{name:'Criar evento',exact:true}).click();
  assert.equal(await eventDialog.isVisible(),true);
  assert.equal(await eventDialog.getByLabel('Título', { exact: true }).isVisible(), true);
  assert.equal(await eventDialog.getByLabel('Título', { exact: true }).inputValue(), 'L02');
  assert.equal((await pools.owner.query("SELECT 1 FROM events WHERE title='L02'")).rows.length,0);
  const eventDate = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0,16);
  async function fillEvent(dialog: any, title: string) {
    await dialog.getByLabel('Título',{exact:true}).fill(title);
    await dialog.getByLabel('Descrição',{exact:true}).fill('TESTE L02');
    await dialog.getByLabel('Data do evento', { exact: true }).fill(eventDate(10).slice(0, 10));
    await dialog.getByLabel('Hora inicial', { exact: true }).fill(eventDate(10).slice(11, 16));
    await dialog.getByText('Período de inscrições', { exact: true }).click();
    await dialog.getByLabel('Abertura das inscrições',{exact:true}).fill(eventDate(-1));
    await dialog.getByLabel('Encerramento das inscrições',{exact:true}).fill(eventDate(9));
    await dialog.getByLabel('Local ou modalidade',{exact:true}).fill('Auditório fictício');
  }
  await eventDialog.getByLabel('Título', { exact: true }).fill('L02');
  await eventDialog.getByLabel('Descrição', { exact: true }).fill('TESTE L02');
  const format = eventDialog.getByLabel('Formato do evento', { exact: true });
  await format.selectOption('online');
  assert.equal(await eventDialog.getByLabel('Local cadastrado', { exact: true }).isVisible(), false);
  await format.selectOption('hibrido');
  await eventDialog.getByLabel('Local cadastrado', { exact: true }).waitFor();
  await eventDialog.getByRole('button', { name: 'Data e horário', exact: true }).press('Enter');
  assert.equal(await eventDialog.getByLabel('Título', { exact: true }).inputValue(), 'L02');
  const eventDateField = eventDialog.getByLabel('Data do evento', { exact: true });
  await eventDateField.fill('');
  await eventDateField.pressSequentially('31022027');
  assert.equal(await eventDateField.inputValue(), '31/02/2027');
  assert.equal(
    await eventDateField.evaluate((input: HTMLInputElement) => input.validity.customError),
    true,
  );
  await eventDateField.fill(formatInputDate(eventDate(10).slice(0, 10)));
  assert.equal(await eventDateField.evaluate((input: HTMLInputElement) => input.validity.valid), true);
  await eventDialog.getByLabel('Hora inicial', { exact: true }).fill('09:15');
  await eventDialog.getByLabel('Hora final', { exact: true }).fill('11:45');
  await eventDialog.getByRole('button', { name: 'Adicionar dia', exact: true }).click();
  await eventDialog.getByLabel('Data do dia adicional 1', { exact: true }).fill(eventDate(12).slice(0, 10));
  await eventDialog.getByLabel('Hora inicial do dia adicional 1').fill('14:05');
  await eventDialog.getByLabel('Local cadastrado', { exact: true }).selectOption(qaVenueId);
  await eventDialog.getByLabel('Hora final do dia adicional 1').fill('13:00');
  await eventDialog.getByRole('button', { name: 'Criar evento', exact: true }).click();
  await eventDialog.getByText('A hora final precisa ser posterior à hora inicial de cada dia.').waitFor();
  await eventDialog.getByLabel('Hora final do dia adicional 1').fill('16:30');

  await eventDialog.getByText(/Rua Fictícia, 42.*Capacidade do local: 90/).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await eventDialog.evaluate((dialog: HTMLElement) => dialog.scrollWidth <= dialog.clientWidth), true);
  await eventDialog.screenshot({ path: output + '/evento-horarios-mobile.png' });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await eventDialog.locator('#event-form-organization > summary').click();
  const cover = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64; canvas.height = 32;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#275d78';
    context.fillRect(0, 0, 64, 32);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await eventDialog.getByLabel('Arquivo de imagem', { exact: true }).setInputFiles({
    name: 'capa.png', mimeType: 'image/png', buffer: Buffer.from(cover, 'base64'),
  });
  await eventDialog.getByAltText('Prévia do cartão').waitFor();
  await eventDialog.getByText('Período de inscrições', { exact: true }).click();
  await eventDialog.getByRole('button',{name:'Criar evento',exact:true}).click();
  await page.getByText('Evento criado, ainda não publicado.',{exact:true}).waitFor();
  await page.getByRole('button', { name: 'Voltar à Agenda', exact: true }).click();
  const shortEvent = page.locator('.event-card').filter({hasText:'L02'});
  await shortEvent.locator('.event-cover img').waitFor();
  assert.equal(await shortEvent.locator('.event-cover img').evaluate(async (img: HTMLImageElement) => { await img.decode(); return img.naturalWidth > 0; }), true);
  const storedSchedule = (await pools.owner.query(
    'SELECT starts_at,ends_at,additional_days,day_schedule,venue_id,venue_address,capacity FROM events WHERE title=$1',
    ['L02'],
  )).rows[0];
  assert.equal(storedSchedule.starts_at.toISOString().slice(11, 16), '12:15');
  assert.deepEqual(storedSchedule.additional_days, [eventDate(12).slice(0, 10)]);
  assert.equal(storedSchedule.ends_at.toISOString().slice(11, 16), '19:30');
  assert.deepEqual(storedSchedule.day_schedule.map((day: any) => [day.startsAt.slice(11, 16), day.endsAt.slice(11, 16)]), [
    ['12:15', '14:45'], ['17:05', '19:30'],
  ]);
  assert.equal(storedSchedule.venue_id, qaVenueId);
  assert.equal(storedSchedule.capacity, null);
  assert.match(storedSchedule.venue_address, /Rua Fictícia, 42/);
  await shortEvent.getByText('Não publicado',{exact:true}).waitFor();
  await page.reload();
  await page.locator('.workspace-navigation').waitFor();
  await navigateEvents(page);
  await shortEvent.getByRole('button', {name:'Gerenciar evento',exact:true}).press('Enter');
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  await page.reload();
  eventDialog = page.locator('.event-editor-page');
  await eventDialog.getByRole('heading', { name: 'Editar evento' }).waitFor();
  assert.match(page.url(), /\/configuracao$/);
  assert.equal(await eventDialog.locator('textarea[name="description"]').inputValue(),'TESTE L02');
  assert.equal(await eventDialog.getByLabel('Hora final', { exact: true }).inputValue(), '11:45');
  assert.equal(await eventDialog.getByLabel('Hora inicial do dia adicional 1').inputValue(), '14:05');
  assert.equal(await eventDialog.getByLabel('Hora final do dia adicional 1').inputValue(), '16:30');
  await eventDialog.getByText('Período de inscrições', { exact: true }).click();
  const eventCapacity = eventDialog.getByRole('spinbutton', { name: 'Vagas', exact: true });
  assert.equal(await eventCapacity.inputValue(), '');
  await eventCapacity.fill('95');
  await eventDialog.getByText('Dados do evento', { exact: true }).click();
  await eventDialog.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
  const capacityWarning = page.getByRole('alertdialog', { name: 'Vagas acima da capacidade do local' });
  await capacityWarning.getByText(/95 vagas.*90/).waitFor();
  await capacityWarning.getByRole('button', { name: 'Corrigir vagas' }).click();
  await eventCapacity.waitFor({ state: 'visible' });
  await eventCapacity.fill('90');
  await eventDialog.getByRole('button',{name:'Salvar alterações',exact:true}).click();
  await page.getByText('Evento atualizado, ainda não publicado.',{exact:true}).waitFor();
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  eventDialog = page.locator('.event-editor-page');
  await eventDialog.getByRole('spinbutton', { name: 'Vagas', exact: true }).fill('95');
  await eventDialog.getByRole('button',{name:'Publicar evento',exact:true}).click();
  await capacityWarning.getByRole('button', { name: 'Continuar assim' }).click();
  await page.getByText('Evento publicado para o público definido.',{exact:true}).waitFor();
  assert.equal((await pools.owner.query("SELECT capacity FROM events WHERE title='L02'")).rows[0].capacity, 95);
  await page.getByRole('button', { name: 'Planejamento', exact: true }).click();
  await page.getByRole('region', { name: 'Gerenciar evento' }).getByText(/14:05 até 16:30/).waitFor();
  await page.getByRole('button', { name: 'Voltar à Agenda', exact: true }).click();
  const shortCleanup = await pools.owner.query(
    "UPDATE events SET status='cancelled',registration_opens_at=now()-interval '5 hours',registration_closes_at=now()-interval '4 hours',starts_at=now()-interval '3 hours',ends_at=now()-interval '2 hours' WHERE title=$1 AND description=$2 RETURNING id", ['L02','TESTE L02']);
  assert.equal(shortCleanup.rowCount,1);

  await page.getByRole('button',{name:'Criar evento',exact:true}).click();
  eventDialog = page.locator('.event-editor-page');
  await eventDialog.getByRole('button', { name: /^Privado/ }).click();
  await fillEvent(eventDialog,'Cotas não publicadas para QA');
  const quotaSummary = eventDialog.getByText('Limitar vagas por órgão', { exact: true });
  const quotaToggle = eventDialog.getByRole('checkbox', { name: 'Ativar limite de vagas por órgão' });
  assert.equal(await quotaToggle.isVisible(), false);
  await quotaSummary.click();
  await quotaToggle.check();
  const organizationSummary = eventDialog.locator('summary').filter({ hasText: 'Órgãos elegíveis' });
  await organizationSummary.click();
  await eventDialog.getByLabel('Buscar órgãos do público').fill('AURORA');
  await eventDialog.getByRole('checkbox',{name:/AURORA.*Órgão Aurora/}).check();
  await eventDialog.getByLabel('Buscar órgãos do público').fill('HORIZONTE');
  await eventDialog.getByRole('checkbox',{name:/HORIZONTE.*Órgão Horizonte/}).check();
  await organizationSummary.click();
  await quotaSummary.click();
  await eventDialog.getByRole('button', { name: 'Criar evento', exact: true }).click();
  await eventDialog.getByLabel('Vagas para AURORA').waitFor({ state: 'visible' });
  await eventDialog.getByLabel('Vagas por órgão', { exact: true }).fill('3');
  await eventDialog.getByRole('button', { name: 'Aplicar aos selecionados' }).click();
  assert.equal(await eventDialog.getByLabel('Vagas para AURORA').inputValue(), '3');
  assert.equal(await eventDialog.getByLabel('Vagas para HORIZONTE').inputValue(), '3');
  await eventDialog.getByLabel('Vagas para AURORA').fill('2');
  await quotaSummary.click();
  assert.equal(await eventDialog.getByLabel('Vagas para AURORA').isVisible(), false);
  await eventDialog.getByRole('button',{name:'Criar evento',exact:true}).click();
  await page.getByText('Evento criado, ainda não publicado.',{exact:true}).waitFor();
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  eventDialog = page.locator('.event-editor-page');
  await eventDialog.getByText('Limitar vagas por órgão', { exact: true }).click();
  assert.equal(await eventDialog.getByLabel('Vagas para AURORA').inputValue(),'2');
  assert.equal(await eventDialog.getByLabel('Vagas para HORIZONTE').inputValue(),'3');
  await page.getByRole('button', { name: 'Voltar à Agenda', exact: true }).click();
  await pools.owner.query("UPDATE events SET status='cancelled',registration_opens_at=now()-interval '5 hours',registration_closes_at=now()-interval '4 hours',starts_at=now()-interval '3 hours',ends_at=now()-interval '2 hours' WHERE title='Cotas não publicadas para QA'");
  assert.equal(draftRequests,0);
  await page.getByRole('button', { name: 'Criar evento', exact: true }).click();
  const interruptedEvent = page.locator('.event-editor-page');
  await interruptedEvent.getByRole('button', { name: /^Público/ }).click();
  await interruptedEvent.getByLabel('Título', { exact: true }).fill('Evento interrompido');
  page.once('dialog', (confirm: any) => confirm.dismiss());
  await interruptedEvent.getByRole('button', { name: 'Voltar', exact: true }).click();
  assert.equal(await interruptedEvent.getByLabel('Título', { exact: true }).inputValue(), 'Evento interrompido');
  page.once('dialog', (confirm: any) => confirm.accept());
  await interruptedEvent.getByRole('button', { name: 'Voltar', exact: true }).click();
  await page.getByRole('button', { name: 'Criar evento', exact: true }).click();
  audienceDialog = page.locator('.event-editor-page');
  await audienceDialog.getByRole('button', { name: /^Privado/ }).click();
  await audienceDialog
    .getByLabel('Título', { exact: true })
    .fill('Oficina restrita por setor e cargo');
  await audienceDialog
    .getByLabel('Descrição', { exact: true })
    .fill('Oficina de teste para analistas do setor de TI.');
  function localDate(days: number) {
    const d = new Date(Date.now() + days * 86400000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  await audienceDialog.getByLabel('Data do evento', { exact: true }).fill(localDate(10).slice(0, 10));
  await audienceDialog.getByLabel('Hora inicial', { exact: true }).fill(localDate(10).slice(11, 16));
  await audienceDialog.getByText('Período de inscrições', { exact: true }).click();
  await audienceDialog.getByLabel('Abertura das inscrições', { exact: true }).fill(localDate(-1));
  await audienceDialog
    .getByLabel('Encerramento das inscrições', { exact: true })
    .fill(localDate(9));
  await audienceDialog
    .getByLabel('Local ou modalidade', { exact: true })
    .fill('Auditório de teste');
  await audienceDialog.getByText('Órgãos elegíveis', { exact: true }).click();
  await audienceDialog.getByLabel('Buscar órgãos do público').fill('AURORA');
  await audienceDialog.getByRole('checkbox', { name: /AURORA.*Órgão Aurora/ }).check();
  await audienceDialog.getByText('Setores, perfis e cargos (opcional)', { exact: true }).click();
  await audienceDialog
    .getByRole('checkbox', { name: /Tecnologia da Informação.*Órgão Aurora/ })
    .check();
  await audienceDialog
    .getByLabel('Cargos elegíveis (opcional)', { exact: true })
    .fill('Analista de TIC');
  await audienceDialog.screenshot({ path: output + '/publico-evento-restrito.png' });
  await audienceDialog.getByRole('button', { name: 'Publicar evento', exact: true }).click();
  await page.getByText('Evento publicado para o público definido.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Ver inscrições do evento', exact: true }).click();
  audienceDialog = page.getByRole('dialog');
  await audienceDialog
    .getByLabel('Colaborador', { exact: true })
    .locator('option')
    .filter({ hasText: 'Ana Martins' })
    .waitFor({ state: 'attached' });
  assert.equal(
    await audienceDialog
      .getByLabel('Colaborador', { exact: true })
      .locator('option')
      .filter({ hasText: 'Bruno Costa' })
      .count(),
    0,
  );
  await audienceDialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await navigateAccess(page, 'Contas de acesso');
  await page.getByRole('tab', { name: 'Contas', exact: true }).click();
  await rows(6);
  const own = page.locator('tbody tr').filter({ hasText: 'Administração PRGD' });
  assert.equal(await own.getByRole('button', { name: 'Bloquear', exact: true }).count(), 0);
  await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
  protectedDialog = page.getByRole('dialog');
  await protectedDialog.getByLabel('Nome completo', { exact: true }).fill('Conta interrompida');
  await page.mouse.click(4, 4);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog').count(), 1);
  await protectedDialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click();
  assert.equal(
    await protectedDialog.getByLabel('Nome completo', { exact: true }).inputValue(),
    'Conta interrompida',
  );
  await protectedDialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sim, fechar' }).click();
  await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nome completo').fill('Operador piloto fictício');
  await dialog.getByRole('button', { name: 'Revisar cadastro' }).click();
  assert.match(
    await dialog.innerText(),
    /Eventos públicos. Funções internas e gestão de órgãos dependem/,
  );
  await dialog.getByRole('button', { name: 'Voltar e ajustar' }).click();
  assert.equal(await dialog.getByLabel('Nome completo').inputValue(), 'Operador piloto fictício');
  await dialog.getByRole('button', { name: 'Revisar cadastro' }).click();
  await dialog.getByRole('button', { name: 'Confirmar cadastro', exact: true }).click();
  await page
    .getByText('Conta cadastrada com acesso aos eventos públicos.', { exact: false })
    .waitFor();
  await rows(7);
  let operator = page.locator('tbody tr').filter({ hasText: 'Operador piloto fictício' });
  await operator.getByRole('button', { name: 'Detalhes' }).click();
  assert.match(await page.getByRole('dialog').innerText(), /Área de eventos públicos/);
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  // Associação explícita de uma colaboradora, sem duplicar a pessoa.
  await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Origem da pessoa').selectOption('existing');
  const person = dialog.getByLabel('Selecionar pessoa sem conta de acesso', { exact: true });
  await person.locator('option').filter({ hasText: 'Ana Martins' }).waitFor({ state: 'attached' });
  await person.selectOption({
    label: await person.locator('option').filter({ hasText: 'Ana Martins' }).innerText(),
  });
  await dialog.getByRole('button', { name: 'Revisar cadastro' }).click();
  assert.match(await dialog.innerText(), /Ana Martins/);
  await dialog.getByRole('button', { name: 'Confirmar cadastro', exact: true }).click();
  await rows(8);
  assert.equal(
    Number(
      (await pools.owner.query("SELECT count(*) FROM people WHERE full_name='Ana Martins'")).rows[0]
        .count,
    ),
    1,
  );
  await page.getByLabel('Tipo de acesso').selectOption('common');
  await rows(3);
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await rows(8);
  await page.screenshot({ path: output + '/lista.png', fullPage: true });
  const operatorContext = await browser.newContext({ timezoneId: 'UTC' });
  const operatorPage = await operatorContext.newPage();
  operatorPage.on('pageerror', (e: Error) => jsErrors.push(e.message));
  await enter(operatorPage, 'Operador piloto fictício');
  await operatorPage.getByRole('heading', { name: 'Eventos públicos' }).waitFor();
  assert.equal(
    await operatorPage
      .getByRole('button', { name: 'Contas de acesso', exact: true, includeHidden: true })
      .count(),
    0,
  );
  await navigateAccess(operatorPage, 'Minhas sessões');
  await operatorPage.getByRole('heading', { name: 'Minhas sessões', exact: true }).waitFor();
  await operatorPage.getByText('Esta sessão', { exact: true }).waitFor();
  await navigateParticipant(operatorPage, 'Eventos públicos');
  await operatorPage.getByRole('button', { name: 'Sair do sistema', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Vínculos e permissões', exact: true }).count(), 0);
  await page.getByRole('tab', { name: 'Histórico de vínculos', exact: true }).click();
  await page.getByRole('heading', { name: 'Contas de acesso', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Histórico de vínculos', exact: true }).waitFor();
  assert.equal(await accessToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.getByLabel('Localização atual').count(), 0);
  await page.getByRole('button', { name: 'Aprovar vínculo', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Selecionar pessoa com identidade de login', { exact: true })
    .selectOption({ label: 'Operador piloto fictício' });
  await page.mouse.click(4, 4);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog').count(), 1);
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click();
  assert.ok(
    await dialog
      .getByLabel('Selecionar pessoa com identidade de login', { exact: true })
      .inputValue(),
  );
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sim, fechar' }).click();
  await page.getByRole('button', { name: 'Aprovar vínculo', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Selecionar pessoa com identidade de login', { exact: true })
    .selectOption({ label: 'Operador piloto fictício' });
  await dialog
    .getByRole('group', { name: 'Órgão autorizado', exact: true })
    .getByLabel('Buscar por nome')
    .fill('AURORA');
  const org = dialog.getByLabel('Selecionar órgão autorizado', { exact: true });
  await org.locator('option').filter({ hasText: 'AURORA' }).waitFor({ state: 'attached' });
  await org.selectOption(ids.aurora);
  const initialUntil = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 16);
  await dialog.getByLabel('Válido até (opcional)').fill(initialUntil);
  await dialog.getByRole('button', { name: 'Revisar permissão' }).click();
  await dialog.getByRole('button', { name: 'Confirmar aprovação' }).click();
  await page
    .getByText('Vínculo aprovado. As próximas operações já considerarão essa permissão.')
    .waitFor();
  await enter(operatorPage, 'Operador piloto fictício');
  await operatorPage.getByRole('heading', { name: 'Bem-vindo à PRGD' }).waitFor();
  const managerNav = await accessMenu(operatorPage);
  for (const label of [
    'Contas de acesso',
    'Vínculos e permissões',
    'Gestores de NSI',
    'Histórico de ações',
    'Solicitações de acesso',
  ])
    assert.equal(
      await managerNav
        .getByRole('button', { name: label, exact: true, includeHidden: true })
        .count(),
      0,
    );
  assert.equal(
    await managerNav.getByRole('button', { name: 'Meu cadastro', exact: true }).count(),
    1,
  );
  assert.equal(
    await managerNav.getByRole('button', { name: 'Minhas sessões', exact: true }).count(),
    1,
  );
  await operatorPage.screenshot({ path: output + '/menu-gestor.png' });
  const oldCookies = await operatorContext.cookies();
  assert.equal(
    await operatorPage
      .getByRole('button', { name: 'Contas de acesso', exact: true, includeHidden: true })
      .count(),
    0,
  );
  await navigateAccess(page, 'Contas de acesso');
  await page.getByRole('tab', { name: 'Contas', exact: true }).click();
  await rows(8);
  operator = page.locator('tbody tr').filter({ hasText: 'Operador piloto fictício' });
  await operator.getByRole('button', { name: 'Bloquear', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Motivo da alteração').fill('Teste local de bloqueio');
  await page.screenshot({ path: output + '/bloqueio.png', fullPage: true });
  await dialog.getByRole('button', { name: 'Confirmar bloqueio' }).click();
  await page.getByText('Conta bloqueada. As sessões foram encerradas;', { exact: false }).waitFor();
  // Ao recarregar, a sessão revogada é conferida novamente pelo servidor.
  await operatorPage.reload();
  await operatorPage.getByRole('button', { name: 'Entrar no ambiente de testes' }).waitFor();
  assert.equal(
    await operatorPage
      .getByLabel('Conta de desenvolvimento')
      .locator('option')
      .filter({ hasText: 'Operador piloto fictício' })
      .count(),
    0,
  );
  await page.getByLabel('Situação da conta').selectOption('blocked');
  await rows(1);
  operator = page.locator('tbody tr').filter({ hasText: 'Operador piloto fictício' });
  await operator.getByRole('button', { name: 'Reativar', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Motivo da alteração').fill('Fim do teste de bloqueio');
  await page.getByRole('button', { name: 'Confirmar reativação' }).click();
  await page
    .getByText('Conta reativada. A pessoa precisa entrar novamente;', { exact: false })
    .waitFor();
  await page.getByText('Nenhuma conta encontrada para estes filtros.').waitFor();
  const staleContext = await browser.newContext({ timezoneId: 'UTC' });
  await staleContext.addCookies(oldCookies);
  const stale = await staleContext.newPage();
  await stale.goto(base);
  await stale.getByRole('button', { name: 'Entrar no ambiente de testes' }).waitFor();
  await staleContext.close();
  await enter(operatorPage, 'Operador piloto fictício');
  await operatorPage.getByRole('heading', { name: 'Bem-vindo à PRGD' }).waitFor();

  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await rows(8);
  // Renovação cria sucessor e mantém o registro anterior visível.
  await page.getByRole('tab', { name: 'Histórico de vínculos', exact: true }).click();
  await rows(6);
  let grants = page.locator('tbody tr').filter({ hasText: 'Operador piloto fictício' });
  await grants.getByRole('button', { name: 'Renovar', exact: true }).click();
  dialog = page.getByRole('dialog');
  const newUntil = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 16);
  await dialog.getByLabel('Nova validade', { exact: true }).fill(newUntil);
  await dialog.getByLabel('Motivo da renovação').fill('Prorrogação validada no piloto fictício');
  await dialog.getByRole('button', { name: 'Revisar renovação' }).click();
  await dialog.getByRole('heading', { name: 'Confirmar renovação do vínculo' }).waitFor();
  await dialog.getByRole('button', { name: 'Voltar e ajustar' }).click();
  assert.equal(
    await dialog.getByLabel('Nova validade', { exact: true }).inputValue(),
    formatInputDate(newUntil),
  );
  await dialog.getByRole('button', { name: 'Revisar renovação' }).click();
  await page.screenshot({ path: output + '/renovacao.png', fullPage: true });
  await dialog.getByRole('button', { name: 'Confirmar renovação' }).click();
  await page
    .getByText('Vínculo renovado. O anterior permanece encerrado no histórico;', { exact: false })
    .waitFor();
  await rows(7);
  grants = page.locator('tbody tr').filter({ hasText: 'Operador piloto fictício' });
  assert.equal(await grants.getByText('Revogado', { exact: true }).count(), 1);
  assert.equal(await grants.getByText('Ativo', { exact: true }).count(), 1);
  await navigateOrganization(operatorPage, 'Colaboradores');
  await operatorPage.getByRole('heading', { name: 'Acessos institucionais aprovados' }).waitFor();
  await operatorPage.locator('.membership-option').click();
  await operatorPage.getByRole('heading', { name: 'Bem-vindo à PRGD' }).waitFor();
  // Encerrar outras entradas preserva a atual.
  const anotherContext = await browser.newContext({ timezoneId: 'UTC' });
  const anotherPage = await anotherContext.newPage();
  await enter(anotherPage, 'Operador piloto fictício');
  await anotherPage.getByRole('heading', { name: 'Bem-vindo à PRGD' }).waitFor();
  await navigateAccess(operatorPage, 'Minhas sessões');
  await operatorPage.getByRole('heading', { name: 'Minhas sessões', exact: true }).waitFor();
  await operatorPage.waitForFunction(() => document.querySelectorAll('tbody tr').length === 2);
  await operatorPage.screenshot({ path: output + '/sessoes.png', fullPage: true });
  await operatorPage.getByRole('button', { name: 'Encerrar outras sessões', exact: true }).click();
  await operatorPage.getByRole('button', { name: 'Confirmar encerramento' }).click();
  await operatorPage
    .getByText('sessão(ões) encerrada(s). A conta e os vínculos foram preservados.', {
      exact: false,
    })
    .waitFor();
  await operatorPage.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1);
  await navigateOrganization(anotherPage, 'Colaboradores');
  await anotherPage.getByRole('button', { name: 'Entrar no ambiente de testes' }).waitFor();
  await anotherContext.close();
  // A administração encerra a sessão restante sem bloquear a conta.
  await navigateAccess(page, 'Contas de acesso');
  await page.getByRole('tab', { name: 'Contas', exact: true }).click();
  await rows(8);
  operator = page.locator('tbody tr').filter({ hasText: 'Operador piloto fictício' });
  await operator.getByRole('button', { name: 'Sessões', exact: true }).click();
  await page.getByRole('button', { name: 'Encerrar todas as sessões' }).click();
  dialog = page.getByRole('dialog').last();
  await dialog.getByLabel('Motivo do encerramento').fill('Conferência administrativa das entradas');
  await dialog.getByRole('button', { name: 'Confirmar encerramento' }).click();
  await page
    .getByText('sessão(ões) encerrada(s). A conta e os vínculos foram preservados.', {
      exact: false,
    })
    .waitFor();
  await operatorPage.getByRole('button', { name: 'Atualizar sessões' }).click();
  await operatorPage.getByRole('button', { name: 'Entrar no ambiente de testes' }).waitFor();
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  assert.match(
    await page.locator('tbody tr').filter({ hasText: 'Operador piloto fictício' }).innerText(),
    /Liberada/,
  );
  // O prazo informado pelo servidor limpa a tela mesmo sem nova ação do usuário.
  await enter(operatorPage, 'Operador piloto fictício');
  await operatorPage.getByRole('heading', { name: 'Bem-vindo à PRGD' }).waitFor();
  await pools.owner.query(
    "UPDATE sessions SET expires_at=now()+interval '2 seconds' WHERE person_id=(SELECT id FROM people WHERE full_name='Operador piloto fictício')",
  );
  await operatorPage.reload();
  await operatorPage.getByRole('heading', { name: 'Bem-vindo à PRGD' }).waitFor();
  await operatorPage
    .getByRole('button', { name: 'Entrar no ambiente de testes' })
    .waitFor({ timeout: 10000 });
  await operatorContext.close();
  // Busca, filtro e detalhe de uma alteração preservam o motivo e as duas validades.
  await navigateAccess(page, 'Histórico de ações');
  await page.getByLabel('Buscar responsável, pessoa ou registro').fill('Operador piloto fictício');
  await page.getByLabel('Ação registrada').selectOption('membership.renewed');
  await rows(1);
  await page.locator('tbody').getByRole('button', { name: 'Detalhes' }).click();
  dialog = page.getByRole('dialog');
  assert.match(await dialog.innerText(), /Prorrogação validada no piloto fictício/);
  assert.match(await dialog.innerText(), /Validade anterior/);
  assert.match(await dialog.innerText(), /Validade concedida/);
  await page.screenshot({ path: output + '/auditoria-detalhes.png', fullPage: true });
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByLabel('Ação registrada').selectOption('account.sessions_ended');
  await rows(1);
  await page.locator('tbody').getByRole('button', { name: 'Detalhes' }).click();
  assert.match(
    await page.getByRole('dialog').innerText(),
    /Conferência administrativa das entradas/,
  );
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page
    .getByLabel('Buscar responsável, pessoa ou registro')
    .fill('Nome inexistente no piloto');
  await page.getByText('Nenhum registro encontrado para estes filtros.').waitFor();
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await page.getByLabel('Ação registrada').selectOption('membership.renewed');
  await rows(1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(
    () => !document.querySelector('.workspace-navigation')!.classList.contains('open'),
  );
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: output + '/mobile.png', fullPage: true });
  assert.equal(jsErrors.length, 0, JSON.stringify(jsErrors));
  // UI do modo Google, sem conta real nem contato com o provedor.
  // O protocolo e a assinatura são exercitados em google.test.ts.
  const googleConfig = readConfig({
    NODE_ENV: 'test',
    AUTH_MODE: 'google',
    APP_ORIGIN: 'http://127.0.0.1:3972',
    OIDC_CLIENT_ID: 'browser-test',
    OIDC_CLIENT_SECRET: 'test-only',
    DATABASE_URL: 'postgresql://unused@localhost/prgd_browser_test',
  });
  const googleApp = await buildApp(googleConfig, pools.runtime);
  await googleApp.register(require('@fastify/static'), {
    root: root + '/apps/web/dist',
    prefix: '/',
  });
  await googleApp.listen({ host: '127.0.0.1', port: 3972 });
  const googleContext = await browser.newContext({
    timezoneId: 'UTC',
    viewport: { width: 1440, height: 1000 },
  });
  const googlePage = await googleContext.newPage();
  googlePage.on('pageerror', (e: Error) => jsErrors.push(e.message));
  try {
    await googlePage.goto(googleConfig.APP_ORIGIN);
    await googlePage.getByRole('link', { name: 'Entrar com Google', exact: true }).waitFor();
    assert.equal(await googlePage.getByRole('link', { name: /Authenticator/ }).count(), 0);
    await googlePage.screenshot({ path: output + '/google-login.png', fullPage: true });
    await googlePage.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await googlePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    );
    await googlePage.screenshot({ path: output + '/google-login-mobile.png', fullPage: true });
    const account = await googleAccount(pools.runtime, {
      iss: GOOGLE_ISSUER,
      sub: randomUUID(),
      email: 'google-ui@example.com',
      email_verified: true,
      name: 'Pessoa Google fictícia',
    });
    let token = '';
    await createSession(
      pools.runtime,
      {
        setCookie: (_name: string, value: string) => {
          token = value;
        },
      } as unknown as FastifyReply,
      googleConfig,
      account.person_id,
      account.id,
      new Date(),
      undefined,
      new Date(),
      'google',
    );
    await googleContext.addCookies([
      {
        name: 'prgd_session',
        value: token,
        url: googleConfig.APP_ORIGIN,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await googlePage.goto(googleConfig.APP_ORIGIN);
    await googlePage.getByRole('heading', { name: 'Eventos públicos', exact: true }).waitFor();
    assert.equal(
      await googlePage.getByText('Oficina de jornadas — Órgão Aurora', { exact: true }).count(),
      0,
    );
    assert.equal(
      await googlePage.getByRole('button', { name: 'Atualizar acesso', exact: true }).count(),
      0,
    );
    await googlePage.locator('.common-settings summary').click();
    await googlePage
      .getByRole('navigation', { name: 'Configurações da minha conta', exact: true })
      .waitFor();
    await googlePage.keyboard.press('Escape');
    assert.equal(await googlePage.locator('.common-settings').getAttribute('open'), null);
    await navigateAccess(googlePage, 'Minhas sessões');
    await googlePage.getByText('Esta sessão', { exact: true }).waitFor();
    await navigateParticipant(googlePage, 'Eventos públicos');
    await navigateAccess(googlePage, 'Meu cadastro');
    await googlePage.getByLabel('Nome completo', { exact: true }).fill('Pessoa Google do cadastro');
    await googlePage.getByLabel('Telefone profissional', { exact: true }).fill('(81) 99999-1234');
    await googlePage
      .getByLabel('E-mail profissional', { exact: true })
      .fill('google-ui@example.com');
    await googlePage.getByLabel('Matrícula (se houver)', { exact: true }).fill('CAD-123');
    await googlePage
      .getByRole('group', { name: 'Órgão de atuação', exact: true })
      .getByLabel('Buscar por nome')
      .fill('AURORA');
    await googlePage
      .getByLabel('Selecionar órgão de atuação', { exact: true })
      .selectOption(ids.aurora);
    await googlePage
      .getByLabel('Selecionar setor de atuação', { exact: true })
      .selectOption(ids.sectorA);
    assert.equal(await googlePage.getByLabel('Participação solicitada').count(), 0);
    await googlePage.screenshot({ path: output + '/cadastro-direto-mobile.png', fullPage: true });
    await googlePage.getByRole('button', { name: 'Salvar cadastro', exact: true }).click();
    await googlePage.getByText('Cadastro salvo.', { exact: false }).waitFor();
    assert.equal(
      (
        await pools.owner.query('SELECT id FROM registration_requests WHERE person_id=$1', [
          account.person_id,
        ])
      ).rows.length,
      0,
    );
    await navigateParticipant(googlePage, 'Eventos públicos');
    await googlePage
      .locator('article')
      .filter({ hasText: 'Encontro de Governo Digital' })
      .getByRole('button', { name: 'Ver evento' })
      .click();
    assert.equal(
      await googlePage.getByRole('dialog').getByText('Responsável GRGD', { exact: true }).count(),
      0,
    );
    await googlePage
      .getByRole('dialog')
      .getByText('Período de inscrições', { exact: true })
      .waitFor();
    assert.ok(await googlePage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await googlePage.screenshot({ path: output + '/evento-detalhes-mobile.png', fullPage: true });
    await googlePage
      .getByRole('button', { name: 'Confirmar minha inscrição', exact: true })
      .click();
    await googlePage.getByText('Sua inscrição foi confirmada.', { exact: false }).waitFor();
    await navigateParticipant(googlePage, 'Minhas inscrições');
    await googlePage.getByText('Inscrição confirmada', { exact: true }).waitFor();
    await googlePage.screenshot({ path: output + '/minhas-inscricoes-mobile.png', fullPage: true });
    await googlePage.getByRole('button', { name: 'Cancelar minha inscrição', exact: true }).click();
    await googlePage.getByRole('button', { name: 'Confirmar cancelamento', exact: true }).click();
    await googlePage.getByText('Inscrição cancelada', { exact: true }).waitFor();
    const registrationsBeforeProfileChange = (
      await pools.owner.query(
        'SELECT r.id,r.status,r.event_id,r.participant_id FROM registrations r JOIN participants p ON p.id=r.participant_id WHERE p.person_id=$1 ORDER BY r.id',
        [account.person_id],
      )
    ).rows;
    assert.equal(registrationsBeforeProfileChange.length, 1);
    // Evento encerrado sai da agenda e permanece no histórico, inclusive inscrição cancelada.
    const beforeFinish = (
      await pools.owner.query(
        'SELECT starts_at,ends_at,registration_opens_at,registration_closes_at FROM events WHERE id=$1',
        [ids.event],
      )
    ).rows[0];
    await pools.owner.query(
      "UPDATE events SET registration_opens_at=now()-interval '5 hours',registration_closes_at=now()-interval '4 hours',starts_at=now()-interval '3 hours',ends_at=now()-interval '2 hours' WHERE id=$1",
      [ids.event],
    );
    await navigateParticipant(googlePage, 'Eventos públicos');
    await googlePage.getByText('Nenhum evento público disponível.', { exact: true }).waitFor();
    await navigateParticipant(googlePage, 'Minhas inscrições');
    await googlePage.getByLabel('Período dos eventos', { exact: true }).selectOption('past');
    await googlePage.getByText('Evento encerrado', { exact: true }).waitFor();
    await googlePage.getByRole('button', { name: 'Detalhes do evento', exact: true }).click();
    await googlePage
      .getByRole('dialog')
      .getByText('Sua inscrição anterior foi cancelada.', { exact: true })
      .waitFor();
    assert.equal(
      await googlePage
        .getByRole('dialog')
        .getByRole('button', { name: 'Confirmar minha inscrição', exact: true })
        .count(),
      0,
    );
    await googlePage.screenshot({ path: output + '/evento-historico-mobile.png', fullPage: true });
    await googlePage.getByRole('button', { name: 'Fechar', exact: true }).click();
    await googlePage.getByLabel('Período dos eventos', { exact: true }).selectOption('upcoming');
    await googlePage
      .getByText('Nenhuma inscrição encontrada com esses filtros.', { exact: true })
      .waitFor();
    await pools.owner.query(
      'UPDATE events SET starts_at=$2,ends_at=$3,registration_opens_at=$4,registration_closes_at=$5 WHERE id=$1',
      [
        ids.event,
        beforeFinish.starts_at,
        beforeFinish.ends_at,
        beforeFinish.registration_opens_at,
        beforeFinish.registration_closes_at,
      ],
    );
    // Mesmo existindo eventos privados, a ausência de públicos exibe uma lista vazia.
    await pools.owner.query("UPDATE events SET audience='restricted' WHERE id=$1", [ids.event]);
    await googlePage.reload();
    await googlePage.getByText('Nenhum evento público disponível.', { exact: true }).waitFor();
    assert.equal(
      await googlePage.getByText('Oficina de jornadas — Órgão Aurora', { exact: true }).count(),
      0,
    );
    await googlePage.screenshot({ path: output + '/sem-eventos-publicos.png', fullPage: true });
    await pools.owner.query("UPDATE events SET audience='all' WHERE id=$1", [ids.event]);
    // GRGD prepara a troca; admin confere, ajusta e aprova. Reprovação mantém o acesso.
    const staffContext = await browser.newContext({
      timezoneId: 'UTC',
      viewport: { width: 1440, height: 1000 },
      reducedMotion: 'reduce',
    });
    const staffPage = await staffContext.newPage();
    staffPage.on('pageerror', (e: Error) => jsErrors.push(e.message));
    try {
      await enter(staffPage, 'Marina — equipe GRGD');
      await staffPage.getByRole('heading', { name: 'Bem-vindo à PRGD', exact: true }).waitFor();
      const staffNav = await accessMenu(staffPage);
      assert.equal(
        await staffNav
          .getByRole('button', { name: 'Contas de acesso', exact: true, includeHidden: true })
          .count(),
        1,
      );
      for (const label of ['Vínculos e permissões', 'Histórico de ações', 'Solicitações de acesso'])
        assert.equal(
          await staffNav
            .getByRole('button', { name: label, exact: true, includeHidden: true })
            .count(),
          0,
        );
      await staffPage.screenshot({ path: output + '/menu-equipe-grgd.png' });
      assert.equal(await staffNav.getByRole('button', { name: 'Gestores de NSI', includeHidden: true }).count(), 0);
      await navigateAccess(staffPage, 'Contas de acesso');
      await staffPage.getByLabel('Buscar conta por nome ou e-mail').fill('google-ui@example.com');
      let target = staffPage.locator('tbody tr').filter({ hasText: 'Pessoa Google do cadastro' });
      assert.equal(await target.getByRole('button', { name: 'Bloquear', exact: true }).count(), 0);
      await target
        .getByRole('button', { name: 'Solicitar alteração de perfil', exact: true })
        .click();
      let review = staffPage.getByRole('dialog');
      await review
        .getByRole('heading', { name: 'Solicitar alteração de perfil', exact: true })
        .waitFor();
      await review.getByLabel('Novo perfil', { exact: true }).selectOption('nsi_manager');
      await review.getByLabel('Órgão autorizado', { exact: true }).selectOption(ids.aurora);
      await review.getByLabel('Indicação', { exact: true }).selectOption('titular');
      await review
        .getByLabel('Justificativa da solicitação', { exact: true })
        .fill('Indicação funcional para análise do administrador');
      await review.getByRole('button', { name: 'Enviar para aprovação', exact: true }).click();
      await staffPage.getByRole('alertdialog', { name: 'Enviar alteração para aprovação?' })
        .getByRole('button', { name: 'Confirmar', exact: true }).click();
      await review.waitFor({ state: 'hidden' });
      await staffPage.getByText('Alteração enviada para aprovação', { exact: false }).waitFor();
      assert.equal(
        (
          await pools.owner.query('SELECT id FROM memberships WHERE person_id=$1', [
            account.person_id,
          ])
        ).rows.length,
        0,
      );
      await staffPage.getByRole('tab', { name: 'Revisões de acesso', exact: true }).click();
      await staffPage
        .locator('tbody tr')
        .filter({ hasText: 'Pessoa Google do cadastro' })
        .getByRole('button', { name: 'Ver alteração de acesso' })
        .click();
      review = staffPage.getByRole('dialog');
      await review
        .getByText('Aguardando decisão do administrador PRGD.', { exact: true })
        .waitFor();
      assert.equal(
        await review.getByRole('button', { name: 'Aprovar alteração', exact: true }).count(),
        0,
      );
      await staffPage.screenshot({
        path: output + '/revisao-acesso-pendente-grgd.png',
        fullPage: true,
      });
      await review.getByRole('button', { name: 'Fechar', exact: true }).click();
      await page.setViewportSize({ width: 1440, height: 1000 });
      await navigateAccess(page, 'Contas de acesso');
      await page.getByRole('tab', { name: 'Revisões de acesso', exact: true }).click();
      await page
        .locator('tbody tr')
        .filter({ hasText: 'Pessoa Google do cadastro' })
        .getByRole('button', { name: 'Ver alteração de acesso' })
        .click();
      let decision = page.getByRole('dialog');
      await decision.getByRole('button', { name: 'Ajustar proposta', exact: true }).click();
      await decision.getByLabel('Indicação', { exact: true }).selectOption('substituto');
      await decision
        .getByLabel('Validade do acesso (opcional)', { exact: true })
        .fill(new Date(Date.now() + 86400000).toISOString().slice(0, 16));
      await decision
        .getByLabel('Motivo da decisão', { exact: true })
        .fill('Substituição confirmada com validade delimitada');
      await page.screenshot({ path: output + '/aprovacao-acesso-com-ajustes.png', fullPage: true });
      await decision.getByRole('button', { name: 'Aprovar com ajustes', exact: true }).click();
      await page.getByRole('alertdialog', { name: 'Confirmar aprovação do perfil?' })
        .getByRole('button', { name: 'Confirmar', exact: true }).click();
      await page.getByText('Solicitação aprovada com ajustes.', { exact: false }).waitFor();
      const storedReview = (
        await pools.owner.query(
          'SELECT proposed_data,applied_data FROM access_change_requests WHERE person_id=$1',
          [account.person_id],
        )
      ).rows[0];
      assert.equal(storedReview.proposed_data.designation, 'titular');
      assert.equal(storedReview.applied_data.designation, 'substituto');
      // Uma proposta de rebaixamento reprovada não remove a gestão já aprovada.
      await staffPage.getByRole('tab', { name: 'Contas', exact: true }).click();
      target = staffPage.locator('tbody tr').filter({ hasText: 'Pessoa Google do cadastro' });
      await target
        .getByRole('button', { name: 'Solicitar alteração de perfil', exact: true })
        .click();
      review = staffPage.getByRole('dialog');
      await review.getByLabel('Novo perfil', { exact: true }).selectOption('common');
      await review
        .getByLabel('Justificativa da solicitação', { exact: true })
        .fill('Pedido de retirada a conferir pelo administrador');
      await review.getByRole('button', { name: 'Enviar para aprovação', exact: true }).click();
      await staffPage.getByRole('alertdialog', { name: 'Enviar alteração para aprovação?' })
        .getByRole('button', { name: 'Confirmar', exact: true }).click();
      await review.waitFor({ state: 'hidden' });
      await staffPage.getByText('Alteração enviada para aprovação', { exact: false }).waitFor();
      await page.getByRole('tab', { name: 'Contas', exact: true }).click();
      await page.getByRole('tab', { name: 'Revisões de acesso', exact: true }).click();
      await page
        .locator('tbody tr')
        .filter({ hasText: 'Pessoa Google do cadastro' })
        .getByRole('button', { name: 'Ver alteração de acesso' })
        .click();
      decision = page.getByRole('dialog');
      await decision
        .getByLabel('Motivo da decisão', { exact: true })
        .fill('A indicação permanece válida; retirada não autorizada');
      await decision.getByRole('button', { name: 'Reprovar alteração', exact: true }).click();
      await page
        .getByText('Solicitação reprovada. As permissões foram preservadas.', { exact: true })
        .waitFor();
      assert.equal(
        (
          await pools.owner.query(
            "SELECT id FROM memberships WHERE person_id=$1 AND status='active'",
            [account.person_id],
          )
        ).rows.length,
        1,
      );
    } catch (error) {
      await staffPage.screenshot({ path: output + '/perfis-grgd-erro.png', fullPage: true });
      console.error('Tela GRGD:', await staffPage.locator('body').innerText());
      console.error('Erros JavaScript:', jsErrors);
      throw error;
    } finally {
      await staffContext.close();
    }
    await googlePage.reload();
    await googlePage.getByRole('button', { name: /Órgão Aurora.*Gestor de TIC/ }).click();
    await googlePage.getByRole('heading', { name: 'Bem-vindo à PRGD', exact: true }).waitFor();
    assert.equal(
      await googlePage
        .getByRole('button', { name: 'Gestores de NSI', exact: true, includeHidden: true })
        .count(),
      0,
    );
    assert.equal(
      (
        await pools.owner.query('SELECT id FROM participants WHERE person_id=$1', [
          account.person_id,
        ])
      ).rows.length,
      1,
    );
    await googlePage.screenshot({ path: output + '/painel-orgao-mobile.png', fullPage: true });
    // Filtros do diretório e retirada do perfil de Gestor de TIC.
    await navigateOrganization(page, 'Colaboradores');
    await page.getByLabel('Buscar cadastros', { exact: true }).fill('google-ui@example.com');
    await page
      .locator('tbody tr')
      .filter({ hasText: 'Pessoa Google do cadastro' })
      .getByRole('button', { name: 'Definir cargo', exact: true })
      .click();
    const cargoDialog = page.getByRole('dialog');
    await cargoDialog.getByLabel('Cargo', { exact: true }).fill('Analista de relacionamento');
    await cargoDialog.getByRole('button', { name: 'Salvar', exact: true }).click();
    await cargoDialog.waitFor({ state: 'hidden' });
    await page
      .getByLabel('Filtrar colaboradores por cargo', { exact: true })
      .fill('relacionamento');

    await page
      .getByLabel('Filtrar colaboradores por órgão', { exact: true })
      .selectOption(ids.aurora);
    await page
      .getByLabel('Filtrar colaboradores por setor', { exact: true })
      .selectOption(ids.sectorA);
    await page.getByLabel('Acesso ao sistema', { exact: true }).selectOption('enabled');
    await page.getByLabel('Tipo de acesso', { exact: true }).selectOption('nsi_manager');
    let collaborator = page.locator('tbody tr').filter({ hasText: 'Pessoa Google do cadastro' });
    await collaborator.getByText('Gestor de TIC', { exact: true }).waitFor();
    await page.screenshot({ path: output + '/colaboradores-filtros-acesso.png', fullPage: true });
    await collaborator.getByRole('button', { name: 'Alterar perfil', exact: true }).click();
    const permission = page.getByRole('dialog');
    assert.equal(await permission.getByLabel('Novo perfil').locator('option[value="sector_manager"]').count(), 0);
    await navigateOrganization(googlePage, 'Colaboradores');
    await googlePage.getByText('Bruno Costa', { exact: true }).waitFor();
    assert.equal(await googlePage.getByText('Ana Martins', { exact: true }).count(), 1);
    assert.equal(await googlePage.getByRole('button', { name: 'Alterar perfil', exact: true }).count(), 0);
    assert.ok(await googlePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await permission.getByLabel('Novo perfil', { exact: true }).selectOption('common');
    await permission
      .getByLabel('Motivo da troca de perfil', { exact: true })
      .fill('Encerramento da função de gestão; permanece usuário de eventos');
    const changeProfile = permission.getByRole('button', { name: 'Confirmar troca de perfil', exact: true });
    await changeProfile.click();
    const confirmProfile = page.getByRole('alertdialog', { name: 'Confirmar troca de perfil?' });
    await confirmProfile.getByText(/Pessoa Google do cadastro.*Usuário padrão/).waitFor();
    await confirmProfile.getByRole('button', { name: 'Voltar', exact: true }).click();
    assert.equal(await permission.getByLabel('Novo perfil', { exact: true }).inputValue(), 'common');
    assert.equal((await pools.owner.query(
      "SELECT count(*)::int AS n FROM memberships WHERE person_id=$1 AND role='manager' AND status='active'",
      [account.person_id],
    )).rows[0].n, 1);
    await changeProfile.click();
    await confirmProfile.getByRole('button', { name: 'Confirmar', exact: true }).click();
    await permission.waitFor({ state: 'hidden' });
    await page.getByText('Perfil atualizado.', { exact: false }).waitFor();
    // Recarregar a aplicação consulta o acesso novamente.
    await googlePage.reload();
    await googlePage.getByRole('heading', { name: 'Eventos públicos', exact: true }).waitFor();
    await googlePage.getByText('Encontro de Governo Digital', { exact: true }).waitFor();
    assert.equal(
      await googlePage.getByRole('navigation', { name: 'Navegação principal' }).count(),
      0,
    );
    assert.equal(
      await googlePage.getByText('Oficina de jornadas — Órgão Aurora', { exact: true }).count(),
      0,
    );
    assert.equal(
      (
        await pools.owner.query('SELECT id FROM participants WHERE person_id=$1', [
          account.person_id,
        ])
      ).rows.length,
      1,
    );
    assert.deepEqual(
      (
        await pools.owner.query(
          'SELECT r.id,r.status,r.event_id,r.participant_id FROM registrations r JOIN participants p ON p.id=r.participant_id WHERE p.person_id=$1 ORDER BY r.id',
          [account.person_id],
        )
      ).rows,
      registrationsBeforeProfileChange,
    );
    await googlePage.screenshot({
      path: output + '/usuario-comum-apos-troca-mobile.png',
      fullPage: true,
    });

    assert.equal(jsErrors.length, 0, JSON.stringify(jsErrors));
  } catch (error) {
    await googlePage.screenshot({ path: output + '/cadastro-google-erro.png', fullPage: true });
    console.error('Tela Google fictícia:', await googlePage.locator('body').innerText());
    throw error;
  } finally {
    await googleContext.close();
    await googleApp.close();
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await navigateOrganization(page, 'Setores');
  await page.getByRole('heading', { name: 'Setores', exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole('button', { name: 'Setores', exact: true, includeHidden: true })
      .getAttribute('aria-current'),
    'page',
  );
  assert.equal(await page.getByLabel('Localização atual').count(), 0);
  await page.getByLabel('Filtrar setores por órgão').selectOption(ids.aurora);
  await page.getByRole('button', { name: 'Novo setor', exact: true }).click();
  let sectorDialog = page.getByRole('dialog');
  await sectorDialog
    .getByLabel('Órgão de destino', { exact: true })
    .locator('option[value="' + ids.aurora + '"]')
    .waitFor({ state: 'attached' });
  assert.equal(
    await sectorDialog.getByLabel('Órgão de destino', { exact: true }).inputValue(),
    ids.aurora,
  );
  const sectorName = 'Relacionamento institucional de QA';
  await sectorDialog.getByLabel('Nome do setor', { exact: true }).fill(sectorName);
  await sectorDialog.getByRole('button', { name: 'Salvar setor', exact: true }).click();
  await page.getByText('Setor cadastrado no órgão selecionado.', { exact: true }).waitFor();
  const one = (
    await pools.owner.query('SELECT id,organization_id FROM sectors WHERE name=$1', [sectorName])
  ).rows;
  assert.equal(one.length, 1);
  assert.equal(one[0].organization_id, ids.aurora);
  await page.getByRole('button', { name: 'Novo setor', exact: true }).click();
  sectorDialog = page.getByRole('dialog');
  await sectorDialog.getByLabel('Órgão de destino', { exact: true }).selectOption('all');
  await sectorDialog.getByLabel('Nome do setor', { exact: true }).fill(sectorName);
  await sectorDialog
    .getByRole('button', { name: 'Revisar cadastro em todos', exact: true })
    .click();
  await page
    .getByRole('heading', { name: 'Confirmar cadastro em todos os órgãos', exact: true })
    .waitFor();
  assert.equal(
    (await pools.owner.query('SELECT id FROM sectors WHERE name=$1', [sectorName])).rows.length,
    1,
  );
  await sectorDialog.getByRole('button', { name: 'Voltar e ajustar', exact: true }).click();
  assert.equal(
    await sectorDialog.getByLabel('Nome do setor', { exact: true }).inputValue(),
    sectorName,
  );
  assert.equal(
    await sectorDialog.getByLabel('Órgão de destino', { exact: true }).inputValue(),
    'all',
  );
  await sectorDialog
    .getByRole('button', { name: 'Revisar cadastro em todos', exact: true })
    .click();
  await sectorDialog.screenshot({ path: output + '/revisao-setor-todos.png' });
  const totalOrganizations = Number(
    (await pools.owner.query('SELECT count(*) FROM organizations WHERE active')).rows[0].count,
  );
  await sectorDialog
    .getByRole('button', { name: 'Confirmar cadastro em todos', exact: true })
    .click();
  await page
    .getByText('Setores criados: ' + (totalOrganizations - 1) + '. Cadastros já existentes: 1.', {
      exact: true,
    })
    .waitFor();
  assert.equal(
    (await pools.owner.query('SELECT id FROM sectors WHERE name=$1', [sectorName])).rows.length,
    totalOrganizations,
  );
  assert.equal(
    (
      await pools.owner.query('SELECT id FROM sectors WHERE name=$1 AND organization_id=$2', [
        sectorName,
        ids.aurora,
      ])
    ).rows[0].id,
    one[0].id,
  );
  await page.getByLabel('Filtrar setores por órgão').selectOption(ids.horizonte);
  await page.getByLabel('Buscar cadastros').fill(sectorName);
  await page.waitForFunction(
    () =>
      document.querySelectorAll('tbody tr').length === 1 &&
      document.querySelector('tbody')!.textContent!.includes('Horizonte'),
  );
  await page.screenshot({ path: output + '/setores-por-orgao.png', fullPage: true });
  // O gestor continua vendo apenas os setores autorizados e não recebe ação de cadastro.
  const sectorContext = await browser.newContext({
    timezoneId: 'UTC',
    viewport: { width: 390, height: 844 },
  });
  const sectorPage = await sectorContext.newPage();
  sectorPage.on('pageerror', (e: Error) => jsErrors.push(e.message));
  try {
    await enter(sectorPage, 'Rafael — gestor Aurora');
    await sectorPage.getByRole('heading', { name: 'Bem-vindo à PRGD', exact: true }).waitFor();
    await navigateOrganization(sectorPage, 'Setores');
    await sectorPage.getByRole('heading', { name: 'Setores', exact: true }).waitFor();
    assert.equal(
      await sectorPage.getByRole('button', { name: 'Novo setor', exact: true }).count(),
      0,
    );
    await sectorPage.getByLabel('Buscar cadastros').fill(sectorName);
    await sectorPage.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1);
    assert.match(await sectorPage.locator('tbody').innerText(), /Órgão Aurora/);
    await sectorPage.waitForFunction(
      () => !document.querySelector('.workspace-navigation')!.classList.contains('open'),
    );
    assert.ok(
      await sectorPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    );
    await sectorPage.screenshot({ path: output + '/setores-gestor-mobile.png', fullPage: true });
  } finally {
    await sectorContext.close();
  }
  // Fichas completas e propostas da GRGD: nada muda antes da decisão do admin.
  await navigateOrganization(page, 'Cadastro de órgãos');
  await page.getByRole('button', { name: 'Novo órgão', exact: true }).click();
  let recordDialog = page.getByRole('dialog');
  const originalOrgName = 'Órgão de governança QA';
  const approvedOrgName = 'Órgão governança aprovado QA';
  await recordDialog.getByLabel('Nome do órgão', { exact: true }).fill(originalOrgName);
  await recordDialog.getByLabel('Sigla', { exact: true }).fill('ORG-QA-GOV');
  await recordDialog.getByLabel('CNPJ (opcional)', { exact: true }).fill('12.345.678/0001-95');
  await recordDialog.getByLabel('Telefone fixo (opcional)', { exact: true }).fill('(81) 3000-1234');
  await recordDialog
    .getByLabel('Endereço / referência (opcional)', { exact: true })
    .fill('Recife, Pernambuco');
  await recordDialog.getByLabel('Latitude (opcional)', { exact: true }).fill('-8.05');
  await recordDialog.getByLabel('Longitude (opcional)', { exact: true }).fill('-34.9');
  const maps = new URL(
    await recordDialog
      .getByRole('link', { name: 'Abrir no Google Maps', exact: true })
      .getAttribute('href'),
  );
  assert.equal(maps.hostname, 'www.google.com');
  assert.equal(maps.searchParams.get('query'), '-8.05,-34.9');
  await recordDialog.screenshot({ path: output + '/ficha-orgao-completa.png' });
  await recordDialog.getByRole('button', { name: 'Salvar cadastro', exact: true }).click();
  await page.getByText('Cadastro salvo.', { exact: true }).waitFor();
  await page.getByLabel('Buscar cadastros').fill(originalOrgName);
  let governedOrg = page.locator('tbody tr').filter({ hasText: originalOrgName });
  await governedOrg.getByRole('button', { name: 'Editar', exact: true }).click();
  recordDialog = page.getByRole('dialog');
  await recordDialog.getByLabel('Telefone fixo (opcional)', { exact: true }).fill('8130005678');
  await recordDialog
    .getByLabel('Motivo da alteração', { exact: true })
    .fill('Contato conferido para o cadastro de QA');
  await recordDialog.getByRole('button', { name: 'Salvar alteração', exact: true }).click();
  await page.getByText('Cadastro atualizado.', { exact: true }).waitFor();
  const governedOrgId = (
    await pools.owner.query("SELECT id FROM organizations WHERE code='ORG-QA-GOV'")
  ).rows[0].id;
  await navigateOrganization(page, 'Setores');
  await page.getByLabel('Filtrar setores por órgão').selectOption(governedOrgId);
  await page.getByRole('button', { name: 'Novo setor', exact: true }).click();
  recordDialog = page.getByRole('dialog');
  const governedSectorName = 'Gerência de relacionamento QA';
  await recordDialog.getByLabel('Nome do setor', { exact: true }).fill(governedSectorName);
  await recordDialog.getByLabel('Sigla (opcional)', { exact: true }).fill('GR-QA');
  await recordDialog.getByLabel('Tipo do setor', { exact: true }).selectOption('gerencia');
  await recordDialog.getByLabel('Telefone (opcional)', { exact: true }).fill('(81) 99999-1234');
  await recordDialog.getByLabel('E-mail (opcional)', { exact: true }).fill('nsi-qa@example.com');
  await recordDialog.screenshot({ path: output + '/ficha-setor-completa.png' });
  await recordDialog.getByRole('button', { name: 'Salvar setor', exact: true }).click();
  await page.getByText('Setor cadastrado no órgão selecionado.', { exact: true }).waitFor();
  const governedSectorId = (
    await pools.owner.query('SELECT id FROM sectors WHERE organization_id=$1 AND name=$2', [
      governedOrgId,
      governedSectorName,
    ])
  ).rows[0].id;
  const reviewContext = await browser.newContext({
    timezoneId: 'UTC',
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
  });
  const reviewPage = await reviewContext.newPage();
  reviewPage.on('pageerror', (e: Error) => jsErrors.push(e.message));
  try {
    await enter(reviewPage, 'Marina — equipe GRGD');
    await reviewPage.getByRole('heading', { name: 'Bem-vindo à PRGD', exact: true }).waitFor();
    await navigateOrganization(reviewPage, 'Cadastro de órgãos');
    await reviewPage.getByLabel('Buscar cadastros').fill(originalOrgName);
    let staffOrg = reviewPage.locator('tbody tr').filter({ hasText: originalOrgName });
    assert.equal(await staffOrg.getByRole('button', { name: 'Excluir', exact: true }).count(), 0);
    await staffOrg.getByRole('button', { name: 'Solicitar edição', exact: true }).click();
    let requestDialog = reviewPage.getByRole('dialog');
    await requestDialog.getByLabel('Nome do órgão', { exact: true }).fill(approvedOrgName);
    await requestDialog
      .getByLabel('Justificativa da solicitação', { exact: true })
      .fill('Nome atualizado solicitado pela equipe GRGD');
    await requestDialog.getByRole('button', { name: 'Enviar para aprovação', exact: true }).click();
    await reviewPage
      .getByText('Solicitação enviada para aprovação do administrador PRGD.', { exact: true })
      .waitFor();
    assert.equal(
      (await pools.owner.query('SELECT name FROM organizations WHERE id=$1', [governedOrgId]))
        .rows[0].name,
      originalOrgName,
    );
    await navigateOrganization(reviewPage, 'Revisões cadastrais');
    let staffRequest = reviewPage.locator('tbody tr').filter({ hasText: originalOrgName });
    await staffRequest.getByRole('button', { name: 'Ver revisão', exact: true }).click();
    await reviewPage
      .getByText('Aguardando decisão do administrador PRGD.', { exact: true })
      .waitFor();
    assert.equal(
      await reviewPage.getByRole('button', { name: 'Aprovar solicitação', exact: true }).count(),
      0,
    );
    await reviewPage.getByRole('button', { name: 'Fechar', exact: true }).click();
    await navigateOrganization(page, 'Revisões cadastrais');
    let adminRequest = page.locator('tbody tr').filter({ hasText: originalOrgName });
    await adminRequest.getByRole('button', { name: 'Ver revisão', exact: true }).click();
    let decisionDialog = page.getByRole('dialog');
    await decisionDialog
      .getByLabel('Motivo da decisão', { exact: true })
      .fill('Nome conferido e aprovado pela administração');
    assert.match(await decisionDialog.innerText(), new RegExp(approvedOrgName));
    await decisionDialog.screenshot({ path: output + '/comparacao-revisao-cadastral.png' });
    await decisionDialog.getByRole('button', { name: 'Aprovar solicitação', exact: true }).click();
    await page.getByText('Solicitação aprovada. Cadastro atualizado.', { exact: true }).waitFor();
    assert.equal(
      (await pools.owner.query('SELECT name FROM organizations WHERE id=$1', [governedOrgId]))
        .rows[0].name,
      approvedOrgName,
    );
    // Reprovação da exclusão de órgão mantém o cadastro ativo.
    await navigateOrganization(reviewPage, 'Cadastro de órgãos');
    await reviewPage.getByLabel('Buscar cadastros').fill(approvedOrgName);
    staffOrg = reviewPage.locator('tbody tr').filter({ hasText: approvedOrgName });
    await staffOrg.getByRole('button', { name: 'Solicitar exclusão', exact: true }).click();
    requestDialog = reviewPage.getByRole('dialog');
    await requestDialog
      .getByLabel('Justificativa da solicitação', { exact: true })
      .fill('Pedido de exclusão a ser reprovado no teste');
    await requestDialog
      .getByRole('button', { name: 'Enviar solicitação de exclusão', exact: true })
      .click();
    await reviewPage
      .getByText('Solicitação enviada para aprovação do administrador PRGD.', { exact: true })
      .waitFor();
    assert.equal(
      (await pools.owner.query('SELECT active FROM organizations WHERE id=$1', [governedOrgId]))
        .rows[0].active,
      true,
    );
    await page.reload();
    await page.getByRole('button', { name: 'Órgãos', exact: true }).waitFor();
    await navigateOrganization(page, 'Revisões cadastrais');
    await page
      .locator('tbody tr')
      .filter({ hasText: approvedOrgName })
      .getByRole('button', { name: 'Ver revisão', exact: true })
      .click();
    decisionDialog = page.getByRole('dialog');
    await decisionDialog
      .getByLabel('Motivo da decisão', { exact: true })
      .fill('Cadastro permanece necessário para a operação');
    await decisionDialog.getByRole('button', { name: 'Reprovar solicitação', exact: true }).click();
    await page
      .getByText('Solicitação reprovada. O cadastro foi preservado.', { exact: true })
      .waitFor();
    assert.equal(
      (await pools.owner.query('SELECT active FROM organizations WHERE id=$1', [governedOrgId]))
        .rows[0].active,
      true,
    );
    // Exclusão de setor aprovada pelo admin; o registro continua disponível para histórico.
    await navigateOrganization(reviewPage, 'Setores');
    await reviewPage.getByLabel('Filtrar setores por órgão').selectOption(governedOrgId);
    await reviewPage.getByLabel('Buscar cadastros').fill(governedSectorName);
    await reviewPage
      .locator('tbody tr')
      .filter({ hasText: governedSectorName })
      .getByRole('button', { name: 'Solicitar exclusão', exact: true })
      .click();
    requestDialog = reviewPage.getByRole('dialog');
    await requestDialog
      .getByLabel('Justificativa da solicitação', { exact: true })
      .fill('Setor formalmente encerrado para o teste');
    await requestDialog
      .getByRole('button', { name: 'Enviar solicitação de exclusão', exact: true })
      .click();
    await reviewPage
      .getByText('Solicitação enviada para aprovação do administrador PRGD.', { exact: true })
      .waitFor();
    assert.equal(
      (await pools.owner.query('SELECT active FROM sectors WHERE id=$1', [governedSectorId]))
        .rows[0].active,
      true,
    );
    await page.reload();
    await page.getByRole('button', { name: 'Órgãos', exact: true }).waitFor();
    await navigateOrganization(page, 'Revisões cadastrais');
    await page
      .locator('tbody tr')
      .filter({ hasText: governedSectorName })
      .getByRole('button', { name: 'Ver revisão', exact: true })
      .click();
    decisionDialog = page.getByRole('dialog');
    await decisionDialog
      .getByLabel('Motivo da decisão', { exact: true })
      .fill('Encerramento do setor aprovado');
    await decisionDialog.getByRole('button', { name: 'Aprovar solicitação', exact: true }).click();
    await page
      .getByText('Solicitação aprovada. Cadastro excluído dos ativos.', { exact: true })
      .waitFor();
    assert.equal(
      (await pools.owner.query('SELECT active FROM sectors WHERE id=$1', [governedSectorId]))
        .rows[0].active,
      false,
    );
  } finally {
    await reviewContext.close();
  }
  await navigateOrganization(page, 'Cadastro de órgãos');
  await page.getByLabel('Buscar cadastros').fill(approvedOrgName);
  await page
    .locator('tbody tr')
    .filter({ hasText: approvedOrgName })
    .getByRole('button', { name: 'Excluir', exact: true })
    .click();
  recordDialog = page.getByRole('dialog');
  await recordDialog
    .getByLabel('Motivo da exclusão', { exact: true })
    .fill('Encerramento do cadastro de QA autorizado pelo administrador');
  await recordDialog.screenshot({ path: output + '/exclusao-orgao-administrador.png' });
  await recordDialog.getByRole('button', { name: 'Confirmar exclusão', exact: true }).click();
  await page
    .getByText('Cadastro excluído dos ativos. Histórico preservado.', { exact: true })
    .waitFor();
  assert.equal(
    (await pools.owner.query('SELECT active FROM organizations WHERE id=$1', [governedOrgId]))
      .rows[0].active,
    false,
  );
  assert.equal(
    (await pools.owner.query('SELECT id FROM sectors WHERE id=$1', [governedSectorId])).rows.length,
    1,
  );
  const ficheContext = await browser.newContext({
    timezoneId: 'UTC',
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  const fichePage = await ficheContext.newPage();
  fichePage.on('pageerror', (e: Error) => jsErrors.push(e.message));
  try {
    await enter(fichePage, 'Rafael — gestor Aurora');
    await fichePage.getByRole('heading', { name: 'Bem-vindo à PRGD', exact: true }).waitFor();
    await navigateOrganization(fichePage, 'Cadastro de órgãos');
    assert.equal(
      await fichePage
        .getByRole('button', { name: 'Revisões cadastrais', exact: true, includeHidden: true })
        .count(),
      0,
    );
    await fichePage
      .locator('tbody tr')
      .first()
      .getByRole('button', { name: 'Ver ficha', exact: true })
      .click();
    await fichePage.getByLabel('Nome do órgão', { exact: true }).waitFor();
    assert.equal(await fichePage.getByLabel('Nome do órgão', { exact: true }).isEditable(), false);
    await fichePage.screenshot({
      path: output + '/ficha-consulta-gestor-mobile.png',
      fullPage: true,
    });
  } finally {
    await ficheContext.close();
  }
  // Evento editável: seleção em lote, setor comum com IDs por órgão e participação por perfil.
  await navigateEvents(page);
  await page.getByRole('heading', { name: 'Agenda de eventos', exact: true }).waitFor();
  const eventsNav = page.locator('.workspace-navigation');
  await eventsNav.getByRole('button', { name: 'Eventos', exact: true }).click();
  assert.equal(await eventsNav.getByRole('button', { name: 'Inscrições', exact: true }).count(), 1);
  assert.equal(
    await eventsNav.locator('nav > button').filter({ hasText: 'Inscrições' }).count(),
    0,
  );
  await page.getByRole('button', { name: 'Criar evento', exact: true }).click();
  let eventEditor = page.locator('.event-editor-page');
  await eventEditor.getByRole('button', { name: /^Privado/ }).click();
  const profileEventTitle = 'Encontro NSI com setores compartilhados QA';
  await eventEditor.getByLabel('Título', { exact: true }).fill(profileEventTitle);
  await eventEditor
    .getByLabel('Descrição', { exact: true })
    .fill('Encontro de QA com perfis de acesso aprovados.');
  await eventEditor.getByLabel('Data do evento', { exact: true }).fill(localDate(10).slice(0, 10));
  await eventEditor.getByLabel('Hora inicial', { exact: true }).fill(localDate(10).slice(11, 16));
  await eventEditor.getByText('Período de inscrições', { exact: true }).click();
  await eventEditor.getByLabel('Abertura das inscrições', { exact: true }).fill(localDate(-1));
  await eventEditor.getByLabel('Encerramento das inscrições', { exact: true }).fill(localDate(9));
  await eventEditor.getByLabel('Local ou modalidade', { exact: true }).fill('Auditório para QA');
  await eventEditor.getByText('Setores, perfis e cargos (opcional)', { exact: true }).click();
  await eventEditor.getByText('Órgãos elegíveis', { exact: true }).click();
  await eventEditor.getByLabel('Buscar órgãos do público', { exact: true }).fill('ATI');
  await eventEditor.getByRole('button', { name: 'Marcar todos os órgãos', exact: true }).click();
  const activeOrgCount = Number(
    (await pools.owner.query('SELECT count(*) FROM organizations WHERE active')).rows[0].count,
  );
  await eventEditor
    .getByText(activeOrgCount + ' órgão(s) selecionado(s). Selecione ao menos um.', { exact: true })
    .waitFor();
  assert.equal(
    await eventEditor.getByRole('checkbox', { name: sectorName, exact: true }).count(),
    1,
  );
  await eventEditor.getByRole('button', { name: 'Desmarcar todos os órgãos', exact: true }).click();
  await eventEditor
    .getByText('0 órgão(s) selecionado(s). Selecione ao menos um.', { exact: true })
    .waitFor();
  await eventEditor.getByLabel('Buscar órgãos do público', { exact: true }).fill('');
  await eventEditor.getByRole('checkbox', { name: /AURORA.*Órgão Aurora/ }).check();
  await eventEditor.getByRole('checkbox', { name: /HORIZONTE.*Órgão Horizonte/ }).check();
  await eventEditor.getByRole('checkbox', { name: sectorName, exact: true }).check();
  assert.equal(
    await eventEditor.getByRole('checkbox', { name: /Planejamento.*Órgão Aurora/ }).count(),
    1,
  );
  await eventEditor.getByRole('checkbox', { name: 'Gestor de TIC', exact: true }).check();
  await eventEditor.screenshot({ path: output + '/evento-orgaos-setores-perfis.png' });
  await eventEditor.getByRole('button', { name: 'Criar evento', exact: true }).click();
  await eventEditor.waitFor({ state: 'hidden' });
  const profileEvent = (
    await pools.owner.query('SELECT id,version,status FROM events WHERE title=$1', [
      profileEventTitle,
    ])
  ).rows[0];
  assert.equal(profileEvent.version, 1);
  assert.equal(profileEvent.status, 'draft');
  let profileSectors = (
    await pools.owner.query(
      'SELECT organization_id,sector_id FROM event_sectors WHERE event_id=$1',
      [profileEvent.id],
    )
  ).rows;
  assert.equal(profileSectors.length, 2);
  assert.ok(
    profileSectors.some((r: any) => r.organization_id === ids.aurora && r.sector_id === one[0].id),
  );
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  eventEditor = page.locator('.event-editor-page');
  await eventEditor.getByRole('button', { name: 'Publicar evento', exact: true }).click();
  await eventEditor.waitFor({ state: 'hidden' });
  assert.equal(
    (await pools.owner.query('SELECT status,version FROM events WHERE id=$1', [profileEvent.id]))
      .rows[0].status,
    'open',
  );
  assert.equal(
    (await pools.owner.query('SELECT version FROM events WHERE id=$1', [profileEvent.id])).rows[0]
      .version,
    2,
  );
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  eventEditor = page.locator('.event-editor-page');
  await eventEditor.getByLabel('Título', { exact: true }).fill('Encontro NSI revisado QA');
  await eventEditor.getByText('Setores, perfis e cargos (opcional)', { exact: true }).click();
  assert.equal(
    await eventEditor.getByRole('checkbox', { name: sectorName, exact: true }).isChecked(),
    true,
  );
  await eventEditor.getByText(/Órgãos elegíveis/).click();
  await eventEditor.getByRole('checkbox', { name: /HORIZONTE.*Órgão Horizonte/ }).uncheck();
  await eventEditor
    .getByLabel('Motivo da edição', { exact: true })
    .fill('Evento passa a atender somente os gestores do órgão Aurora');
  await eventEditor.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
  await eventEditor.waitFor({ state: 'hidden' });
  profileSectors = (
    await pools.owner.query(
      'SELECT organization_id,sector_id FROM event_sectors WHERE event_id=$1',
      [profileEvent.id],
    )
  ).rows;
  assert.deepEqual(profileSectors, [{ organization_id: ids.aurora, sector_id: one[0].id }]);
  assert.equal(
    (await pools.owner.query('SELECT version FROM events WHERE id=$1', [profileEvent.id])).rows[0]
      .version,
    3,
  );
  const attendeeId = randomUUID(),
    attendeeName = 'NSI participante do evento QA';
  await pools.owner.query('INSERT INTO people(id,full_name)VALUES($1,$2)', [
    attendeeId,
    attendeeName,
  ]);
  await pools.owner.query(
    "INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,'urn:prgd:development',$3)",
    [randomUUID(), attendeeId, randomUUID()],
  );
  await pools.owner.query('INSERT INTO access_accounts(person_id)VALUES($1)', [attendeeId]);
  await pools.owner.query(
    "INSERT INTO memberships(id,person_id,organization_id,role,status,approved_by)VALUES($1,$2,$3,'manager','active',$4)",
    [randomUUID(), attendeeId, ids.aurora, ids.admin],
  );
  await pools.owner.query(
    'INSERT INTO professional_profiles(person_id,full_name,phone,work_email,organization_id,sector_id)VALUES($1,$2,$3,$4,$5,$6)',
    [attendeeId, attendeeName, '81999991234', 'evento-qa@example.com', ids.aurora, one[0].id],
  );
  const eventContext = await browser.newContext({
    timezoneId: 'UTC',
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  const attendeePage = await eventContext.newPage();
  attendeePage.on('pageerror', (e: Error) => jsErrors.push(e.message));
  try {
    await enter(attendeePage, attendeeName);
    await attendeePage.getByRole('heading', { name: 'Bem-vindo à PRGD', exact: true }).waitFor();
    await navigateEvents(attendeePage);
    await attendeePage.locator('.event-card').first().waitFor();
    assert.equal(await attendeePage.locator('.event-audience-label').count(), 0);
    assert.equal(await attendeePage.getByText('Agendado', { exact: true }).count(), 0);
    await attendeePage.getByLabel('Inscrições', { exact: true }).selectOption('open');
    await attendeePage.getByLabel('Período', { exact: true }).selectOption('upcoming');
    await attendeePage.getByLabel('Ordenar por', { exact: true }).selectOption('title');

    await attendeePage
      .locator('.event-card')
      .filter({ hasText: 'Encontro NSI revisado QA' })
      .getByRole('button', { name: 'Ver evento', exact: true })
      .click();
    const participation = attendeePage.getByRole('dialog');
    await participation
      .getByRole('button', { name: 'Inscrever-me neste evento', exact: true })
      .click();
    await participation.waitFor({ state: 'hidden' });
    await attendeePage.getByText('Sua inscrição foi confirmada.', { exact: true }).waitFor();
    await navigateEvents(attendeePage, 'Inscrições');
    await attendeePage
      .getByLabel('Filtrar por evento', { exact: true })
      .selectOption(profileEvent.id);
    await attendeePage.locator('tbody tr').filter({ hasText: attendeeName }).waitFor();
    await attendeePage.screenshot({
      path: output + '/inscricao-nsi-autorizada-mobile.png',
      fullPage: true,
    });
    assert.ok(
      await attendeePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    );
    // O relógio do evento avança nos dados descartáveis; o código é criado pela tela administrativa.
    const absenteeId = randomUUID(),
      absenteeParticipant = randomUUID();
    await pools.owner.query('INSERT INTO people(id,full_name)VALUES($1,$2)', [
      absenteeId,
      'NSI ausente do encontro QA',
    ]);
    await pools.owner.query(
      "INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,'urn:prgd:development',$3)",
      [randomUUID(), absenteeId, randomUUID()],
    );
    await pools.owner.query('INSERT INTO access_accounts(person_id)VALUES($1)', [absenteeId]);
    await pools.owner.query(
      "INSERT INTO memberships(id,person_id,organization_id,role,status,approved_by)VALUES($1,$2,$3,'manager','active',$4)",
      [randomUUID(), absenteeId, ids.aurora, ids.admin],
    );
    await pools.owner.query(
      'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email)VALUES($1,$2,$3,$4,$5)',
      [absenteeParticipant, absenteeId, ids.aurora, one[0].id, 'ausente-qa@example.com'],
    );
    await pools.owner.query(
      `INSERT INTO registrations(id,event_id,participant_id,organization_id,sector_id,created_by,membership_id,request_key)
      SELECT $1,$2,$3,$4,$5,$6,m.id,$7 FROM memberships m WHERE m.person_id=$6 AND m.role='admin' AND m.status='active' LIMIT 1`,
      [
        randomUUID(),
        profileEvent.id,
        absenteeParticipant,
        ids.aurora,
        one[0].id,
        ids.admin,
        randomUUID(),
      ],
    );
    await pools.owner.query(
      "UPDATE events SET starts_at=now()-interval '1 hour',registration_closes_at=now()-interval '2 hours',registration_opens_at=now()-interval '3 hours',status='closed' WHERE id=$1",
      [profileEvent.id],
    );
    await navigateEvents(page);
    if (!await page.getByRole('region', { name: 'Gerenciar evento' }).count()) {
      await page.locator('.event-card').filter({ hasText: 'Encontro NSI revisado QA' }).getByRole('button', { name: 'Gerenciar evento', exact: true }).click();
    }
    await page.getByRole('button', { name: 'Gerenciar presença', exact: true }).click();
    const presenceManager = page.getByRole('dialog');
    await presenceManager
      .getByLabel('Abertura da presença', { exact: true })
      .fill(new Date(Date.now() + 1800000).toISOString().slice(0, 16));
    await presenceManager
      .getByLabel('Encerramento da presença', { exact: true })
      .fill(new Date(Date.now() + 7200000).toISOString().slice(0, 16));
    await presenceManager
      .getByLabel('Motivo da configuração', { exact: true })
      .fill('Credenciamento do encontro de gestores NSI');
    await presenceManager
      .getByRole('button', { name: 'Liberar presença agora', exact: true })
      .click();
    await presenceManager
      .getByRole('button', { name: 'Confirmar liberação imediata', exact: true })
      .click();
    await presenceManager.getByText('Código rotativo gerado.', { exact: false }).waitFor();
    const projectorPopup = page.waitForEvent('popup');
    await presenceManager
      .getByRole('link', { name: 'Abrir tela de projeção', exact: true })
      .click();
    const projector = await projectorPopup;
    projector.on('pageerror', (e: Error) => jsErrors.push(e.message));
    await projector.setViewportSize({ width: 1920, height: 1080 });
    await projector.waitForFunction(() =>
      /^\d{6}$/.test(document.querySelector('.projection-code')?.textContent ?? ''),
    );
    const projectedPin = (
      await projector.getByLabel('Código atual de presença', { exact: true }).innerText()
    ).trim();
    const firstWindow = await projector
      .getByLabel('Código atual de presença', { exact: true })
      .getAttribute('data-valid-from');
    const qrSource = await projector
      .getByAltText('QR Code para acessar a presença deste evento', { exact: true })
      .getAttribute('src');
    await projector.screenshot({ path: output + '/presenca-projecao-grgd.png', fullPage: true });
    assert.ok(
      await projector.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    );

    await presenceManager.getByRole('button', { name: 'Fechar', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sim, fechar' }).click();
    await attendeePage.getByRole('button', { name: 'Confirmar presença', exact: true }).click();
    await attendeePage
      .getByLabel('Código de presença', { exact: true })
      .fill(String((Number(projectedPin) + 1) % 1000000).padStart(6, '0'));
    await attendeePage
      .getByRole('button', { name: 'Validar código e confirmar presença', exact: true })
      .click();
    await attendeePage
      .getByText('Código de presença inválido ou expirado.', { exact: false })
      .waitFor();
    await attendeePage.getByLabel('Código de presença', { exact: true }).fill(projectedPin);
    await attendeePage
      .getByRole('button', { name: 'Validar código e confirmar presença', exact: true })
      .click();
    await attendeePage.getByText('Presença confirmada em', { exact: false }).waitFor();
    await attendeePage.screenshot({
      path: output + '/presenca-confirmada-mobile.png',
      fullPage: true,
    });
    assert.ok(
      await attendeePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    );
    assert.equal(
      await attendeePage
        .locator('tbody tr')
        .filter({ hasText: attendeeName })
        .getByRole('button', { name: 'Cancelar', exact: true })
        .count(),
      0,
    );
    await projector.waitForFunction(
      (first: string) => {
        const code = document.querySelector('.projection-code');
        return (
          code?.getAttribute('data-valid-from') !== first && /^\d{6}$/.test(code?.textContent ?? '')
        );
      },
      firstWindow,
      { timeout: 40000 },
    );
    assert.equal(
      await projector
        .getByAltText('QR Code para acessar a presença deste evento', { exact: true })
        .getAttribute('src'),
      qrSource,
    );
    assert.ok(
      await projector
        .getByLabel('Tempo restante do código', { exact: true })
        .evaluate((el: HTMLProgressElement) => el.value > 20000),
    );
    await projector.screenshot({
      path: output + '/presenca-projecao-minuto-renovado.png',
      fullPage: true,
    });
    await projector.close();
    if (!await page.getByRole('region', { name: 'Gerenciar evento' }).count()) {
      await page.locator('.event-card').filter({ hasText: 'Encontro NSI revisado QA' }).getByRole('button', { name: 'Gerenciar evento', exact: true }).click();
    }
    await page.getByRole('button', { name: 'Gerenciar presença', exact: true }).click();
    await presenceManager
      .getByRole('button', { name: 'Encerrar presença antecipadamente', exact: true })
      .click();
    await presenceManager
      .getByLabel('Motivo do encerramento', { exact: true })
      .fill('Encontro finalizado, consolidar presença');
    await presenceManager
      .getByRole('button', { name: 'Encerrar e consolidar relatório', exact: true })
      .click();
    await presenceManager.getByText('Período de presença encerrado.', { exact: false }).waitFor();
    await presenceManager.getByRole('button', { name: 'Fechar', exact: true }).click();
    if (await page.getByRole('alertdialog').count())
      await page.getByRole('alertdialog').getByRole('button', { name: 'Sim, fechar' }).click();
    await navigateEvents(page, 'Inscrições');
    await navigateEvents(page, 'Relatórios');
    await page.getByRole('region', { name: 'Participação por evento', exact: true }).waitFor();
    await page.getByLabel('Evento do relatório', { exact: true }).selectOption(profileEvent.id);
    await page.getByRole('region', { name: 'Participação por órgão', exact: true }).waitFor();
    await page.getByRole('region', { name: 'Participação por setor', exact: true }).waitFor();
    await page.screenshot({ path: output + '/relatorio-graficos-evento.png', fullPage: true });
    await page.getByLabel('Órgão do relatório', { exact: true }).selectOption(ids.aurora);
    await page.getByLabel('Setor do relatório', { exact: true }).selectOption(one[0].id);
    await page.getByLabel('Situação de presença', { exact: true }).selectOption('present');
    const presenceRow = page.locator('tbody tr').filter({ hasText: attendeeName });
    await presenceRow.getByText('Presente', { exact: true }).waitFor();
    await presenceRow.getByText('Consolidado', { exact: true }).waitFor();
    await page.screenshot({ path: output + '/relatorio-presenca-consolidado.png', fullPage: true });
    await page.getByLabel('Situação de presença', { exact: true }).selectOption('absent');
    await page
      .locator('tbody tr')
      .filter({ hasText: 'NSI ausente do encontro QA' })
      .getByText('Ausente', { exact: true })
      .waitFor();
    assert.equal(await page.locator('tbody tr').count(), 1);
    await page.screenshot({ path: output + '/relatorio-ausentes.png', fullPage: true });
    await page.getByLabel('Situação de presença', { exact: true }).selectOption('present');
    await presenceRow.waitFor();
    const printPopup = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Imprimir no navegador', exact: true }).click();
    const printablePage = await printPopup;
    await printablePage
      .getByRole('heading', { name: 'PRGD — Relatório de participação', exact: true })
      .waitFor();
    await printablePage.locator('tbody tr').filter({ hasText: attendeeName }).waitFor();
    await printablePage
      .getByRole('heading', { name: '3. Indicadores gráficos', exact: true })
      .waitFor();
    await printablePage
      .getByRole('heading', { name: '4. Distribuição institucional', exact: true })
      .waitFor();
    assert.ok((await printablePage.locator('svg').count()) >= 2);
    await printablePage.screenshot({ path: output + '/relatorio-impressao.png', fullPage: true });
    await printablePage.pdf({
      path: output + '/relatorio-participacao.pdf',
      format: 'A4',
      landscape: true,
    });
    await printablePage.close();
    const attendanceDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportar presenças CSV', exact: true }).click();
    assert.equal((await attendanceDownload).suggestedFilename(), 'prgd-presencas.csv');
    await navigateEvents(attendeePage, 'Relatórios');
    await attendeePage
      .getByLabel('Evento do relatório', { exact: true })
      .selectOption(profileEvent.id);
    await attendeePage.locator('tbody tr').filter({ hasText: attendeeName }).waitFor();
    await attendeePage
      .getByRole('region', { name: 'Participação por setor', exact: true })
      .waitFor();
    await attendeePage.screenshot({
      path: output + '/relatorio-presenca-mobile.png',
      fullPage: true,
    });
    assert.ok(
      await attendeePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    );
  } finally {
    await eventContext.close();
  }
  // Conta comum confirma uma inscrição pública feita pela equipe, sem vínculo de gestão.
  const publicPresenceId = randomUUID(),
    publicParticipant = randomUUID();
  await pools.owner.query(
    `INSERT INTO events(id,title,description,starts_at,registration_opens_at,registration_closes_at,location,capacity,status,audience,responsible_id,created_by)
    SELECT $1,$2,description,starts_at,registration_opens_at,registration_closes_at,location,capacity,'closed','all',responsible_id,created_by FROM events WHERE id=$3`,
    [publicPresenceId, 'Encontro público presença QA', profileEvent.id],
  );
  await pools.owner.query(
    'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email)VALUES($1,$2,$3,$4,$5)',
    [publicParticipant, ids.pending, ids.aurora, one[0].id, 'presenca-publico-qa@example.com'],
  );
  await pools.owner.query(
    `INSERT INTO registrations(id,event_id,participant_id,organization_id,sector_id,created_by,membership_id,request_key)
    SELECT $1,$2,$3,$4,$5,$6,m.id,$7 FROM memberships m WHERE m.person_id=$6 AND m.role='admin' AND m.status='active' LIMIT 1`,
    [
      randomUUID(),
      publicPresenceId,
      publicParticipant,
      ids.aurora,
      one[0].id,
      ids.admin,
      randomUUID(),
    ],
  );
  await navigateEvents(page);
  if (!await page.getByRole('region', { name: 'Gerenciar evento' }).count()) {
    await page.locator('.event-card').filter({ hasText: 'Encontro público presença QA' }).getByRole('button', { name: 'Gerenciar evento', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Gerenciar presença', exact: true }).click();
  const publicManager = page.getByRole('dialog');
  await publicManager
    .getByLabel('Abertura da presença', { exact: true })
    .fill(new Date(Date.now() - 1800000).toISOString().slice(0, 16));
  await publicManager
    .getByLabel('Encerramento da presença', { exact: true })
    .fill(new Date(Date.now() + 7200000).toISOString().slice(0, 16));
  await publicManager
    .getByLabel('Motivo da configuração', { exact: true })
    .fill('Presença do encontro público de QA');
  await publicManager.getByRole('button', { name: 'Gerar código do evento', exact: true }).click();
  await publicManager.getByText('Código rotativo gerado.', { exact: false }).waitFor();
  const publicPinResult = await page.evaluate(
    async (eventId: string) =>
      (await fetch('/api/eventos/' + eventId + '/presenca/projecao')).json(),
    publicPresenceId,
  );
  assert.match(publicPinResult.code, /^\d{6}$/);
  await publicManager.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sim, fechar' }).click();
  const publicPresenceContext = await browser.newContext({
    timezoneId: 'UTC',
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  const publicPresencePage = await publicPresenceContext.newPage();
  publicPresencePage.on('pageerror', (e: Error) => jsErrors.push(e.message));
  try {
    // O destino do QR é mantido mesmo após o retorno do login para a raiz.
    await publicPresencePage.goto(publicPinResult.attendanceUrl);
    await publicPresencePage
      .getByLabel('Conta de desenvolvimento')
      .selectOption({ label: 'Pessoa sem vínculo aprovado' });
    await publicPresencePage
      .getByRole('button', { name: 'Entrar no ambiente de testes', exact: true })
      .click();
    await publicPresencePage
      .getByRole('heading', { name: 'Confirme sua participação', exact: true })
      .waitFor();
    await publicPresencePage.goto(base);
    await publicPresencePage
      .getByRole('heading', { name: 'Confirme sua participação', exact: true })
      .waitFor();
    const ownPublicCard = publicPresencePage.locator('.attendance-landing');
    await ownPublicCard.getByRole('button', { name: 'Confirmar presença', exact: true }).click();
    const publicCodeInput = ownPublicCard.getByLabel('Código de presença', { exact: true });
    assert.equal(await publicCodeInput.getAttribute('inputmode'), 'numeric');
    assert.equal(await publicCodeInput.getAttribute('maxlength'), '6');
    await publicCodeInput.fill(publicPinResult.code);
    await ownPublicCard
      .getByRole('button', { name: 'Validar código e confirmar presença', exact: true })
      .click();
    await ownPublicCard.getByText('Presença confirmada em', { exact: false }).waitFor();
    await publicPresencePage.screenshot({
      path: output + '/presenca-usuario-comum-mobile.png',
      fullPage: true,
    });
    assert.ok(
      await publicPresencePage.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    assert.equal(
      await publicPresencePage
        .getByRole('button', { name: 'Gerenciar presença', exact: true })
        .count(),
      0,
    );
    assert.equal(
      await ownPublicCard
        .getByRole('button', { name: 'Cancelar minha inscrição', exact: true })
        .count(),
      0,
    );
    await publicPresencePage.reload();
    await ownPublicCard.getByText('Presença confirmada em', { exact: false }).waitFor();
  } finally {
    await publicPresenceContext.close();
  }
  const wrongEventContext = await browser.newContext({
    timezoneId: 'UTC',
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
  });
  const wrongEventPage = await wrongEventContext.newPage();
  wrongEventPage.on('pageerror', (e: Error) => jsErrors.push(e.message));
  try {
    await enter(wrongEventPage, 'Gestor do setor TI Aurora');
    await wrongEventPage.getByRole('heading', { name: 'Bem-vindo à PRGD', exact: true }).waitFor();
    await navigateEvents(wrongEventPage);
    await wrongEventPage.getByText('Encontro de Governo Digital', { exact: true }).waitFor();
    assert.equal(
      await wrongEventPage
        .locator('.event-card')
        .filter({ hasText: 'Encontro NSI revisado QA' })
        .count(),
      0,
    );
    const denied = await wrongEventPage.evaluate(async (eventId: string) => {
      const session = await (await fetch('/api/session')).json();
      return (
        await fetch('/api/eventos/' + eventId + '/inscricao-pessoal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
          body: JSON.stringify({ requestKey: crypto.randomUUID() }),
        })
      ).status;
    }, profileEvent.id);
    assert.equal(denied, 403);
  } finally {
    await wrongEventContext.close();
  }
  await navigateEvents(page);
  await page.getByLabel('Buscar evento', { exact: true }).fill('Evento inexistente QA');
  await page
    .getByText('Nenhum evento encontrado com esses filtros no seu escopo.', { exact: true })
    .waitFor();
  await page.locator('.organizer-agenda-filters summary').click();
  await page.getByRole('button', { name: 'Limpar filtros', exact: true }).click();
  await page.locator('.event-card').first().waitFor();
  assert.ok((await page.locator('.event-audience-label').count()) > 0);
  await page.getByLabel('Inscrições', { exact: true }).selectOption('open');
  await page.getByLabel('Período', { exact: true }).selectOption('upcoming');
  await page.getByLabel('Ordenar por', { exact: true }).selectOption('title');
  await page.locator('.event-card').first().waitFor();
  await page.screenshot({ path: output + '/agenda-filtros-admin.png', fullPage: true });
  const stakeholderPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  stakeholderPage.on('pageerror', (e: Error) => jsErrors.push(e.message));
  try {
    await enter(stakeholderPage, 'Administração PRGD');
    await navigateOrganization(stakeholderPage, 'Stakeholders');
    await stakeholderPage.getByRole('heading', { name: 'Stakeholders', exact: true }).waitFor();
    const existing = randomUUID(),
      archived = randomUUID();
    await pools.owner.query(
      "INSERT INTO people(id,full_name) VALUES($1,'Cadastro fictício unificado'),($2,'Cadastro fictício unificado')",
      [existing, archived],
    );
    await pools.owner.query('INSERT INTO access_accounts(person_id) VALUES($1)', [existing]);
    await pools.owner.query(
      "INSERT INTO access_accounts(person_id,status,status_changed_by,consolidated_into) VALUES($1,'blocked',$2,$3)",
      [archived, ids.admin, existing],
    );
    const start = stakeholderPage.getByRole('button', {
      name: 'Cadastrar stakeholder',
      exact: true,
    });
    await start.click();
    const form = stakeholderPage.getByRole('dialog', { name: 'Cadastrar stakeholder' });
    await form.getByRole('heading', { name: 'A pessoa já está cadastrada no PRGD?' }).waitFor();
    assert.equal(await form.getByRole('searchbox').count(), 0);
    await form.getByRole('button', { name: 'Pessoa existente', exact: true }).press('Enter');
    const personSearch = form.getByLabel('Buscar pessoa por nome ou e-mail');
    await personSearch.waitFor();
    assert.ok(
      await personSearch.evaluate((input: HTMLElement) => document.activeElement === input),
    );
    assert.equal(await form.getByRole('list', { name: 'Resultados da busca' }).count(), 0);
    await personSearch.fill('Cadastro fictício unificado');
    const result = form.getByRole('button', { name: 'Cadastro fictício unificado', exact: true });
    await result.waitFor();
    assert.equal(await result.count(), 1);
    await result.click();
    await form.getByRole('button', { name: 'Trocar pessoa' }).waitFor();
    await form.getByLabel('Buscar órgão', { exact: true }).fill('Aurora');
    await form.getByRole('button', { name: /^Órgão Aurora — fictício/ }).click();
    await form.getByRole('button', { name: 'Cadastrar', exact: true }).click();
    await stakeholderPage
      .getByRole('row')
      .filter({ hasText: 'Cadastro fictício unificado' })
      .waitFor();
    assert.equal(
      (await pools.owner.query('SELECT person_id FROM stakeholders WHERE person_id=$1', [existing]))
        .rows[0]?.person_id,
      existing,
    );
    await start.click();
    await form.getByRole('button', { name: 'Pessoa existente', exact: true }).click();
    await form.getByRole('button', { name: 'Voltar à escolha', exact: true }).click();
    await form.getByRole('button', { name: 'Nova pessoa', exact: true }).click();
    await form.getByLabel('Nome completo', { exact: true }).fill('Pessoa DOE fictícia');
    assert.equal(await form.getByLabel('Buscar pessoa por nome ou e-mail').count(), 0);
    await form.getByLabel('Buscar órgão', { exact: true }).fill('Aurora');
    await form.getByRole('button', { name: /^Órgão Aurora — fictício/ }).click();
    await form.getByRole('button', { name: 'Cadastrar', exact: true }).click();
    const stakeholder = stakeholderPage.getByRole('row').filter({ hasText: 'Pessoa DOE fictícia' });
    await stakeholder.getByText('Sem login', { exact: true }).waitFor();
    await stakeholder.getByRole('button', { name: 'Conceder Gestor de TIC' }).click();
    await stakeholderPage
      .getByRole('alertdialog', { name: 'Conceder Gestor de TIC' })
      .getByRole('button', { name: 'Confirmar concessão' })
      .click();
    await stakeholder.getByText('Gestor de TIC', { exact: true }).waitFor();
    assert.ok(
      await stakeholderPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    );
    const stakeholderList = stakeholderPage.getByRole('table', { name: 'Stakeholders' });
    assert.ok(
      await stakeholderList.evaluate((table: HTMLTableElement) => {
        const frame = table.parentElement!;
        return frame.scrollWidth <= frame.clientWidth + 1;
      }),
    );
    await stakeholderPage.evaluate(() => window.scrollTo(0, 0));
    await stakeholderPage.screenshot({ path: output + '/stakeholders-mobile.png', fullPage: true });
    await stakeholderPage.setViewportSize({ width: 1440, height: 1000 });
    assert.equal(
      await stakeholderPage.getByRole('button', { name: /exportar/i }).count(),
      0,
    );
    await stakeholderPage.screenshot({ path: output + '/stakeholders.png', fullPage: true });
  } finally {
    await stakeholderPage.close();
  }
  await pools.owner.query(
    await readFile(root + '/db/migrations/010_remove_demo_organizations.sql', 'utf8'),
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  // A sessão administrativa deve continuar válida após a transferência para a ATI.
  await page.goto(base);
  assert.equal(await page.locator('.context-line, .development-banner').count(), 0);
  await page.getByRole('heading', { name: 'Bem-vindo à PRGD', exact: true }).waitFor();
  await navigateOrganization(page, 'Cadastro de órgãos');
  await page.getByLabel('Buscar cadastros').fill('fictício');
  await page.getByText('Nenhum registro encontrado.', { exact: true }).waitFor();
  await page.getByLabel('Buscar cadastros').fill('ATI');
  await page
    .locator('tbody tr')
    .filter({ hasText: 'Agência Estadual de Tecnologia da Informação' })
    .waitFor();
  assert.equal(await page.locator('tbody tr').filter({ hasText: 'ATI-DEMO' }).count(), 0);
  await page.screenshot({ path: output + '/orgaos-reais.png', fullPage: true });
  await page
    .locator('tbody tr')
    .filter({ hasText: 'Agência Estadual de Tecnologia da Informação' })
    .getByRole('button', { name: 'Excluir', exact: true })
    .click();
  assert.equal(
    await page.getByRole('button', { name: 'Confirmar exclusão', exact: true }).isDisabled(),
    true,
  );
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  assert.equal(jsErrors.length, 0, JSON.stringify(jsErrors));
  console.log('Imagens de QA:', output);
  console.log(
    'PASSOU: criação e revisão; associação sem duplicação; filtros; ausência de permissão inicial; concessão; bloqueio na próxima operação; reativação exige login novo; sessão antiga inválida; acessos agrupados conforme perfil; barra e menu alinhados ao rolar com zoom de 125%; teclado e celular; desktop e celular sem transbordamento; renovação com histórico e reseleção; sessões próprias e administrativas; expiração automática; busca e detalhes da auditoria; zero erros JavaScript.',
  );
} catch (error) {
  console.error('Imagens de QA:', output);
  await page.screenshot({ path: output + '/erro.png', fullPage: true });
  throw error;
} finally {
  await browser.close();
  await app.close();
  await pools.close();
}
