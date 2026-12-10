import assert from 'node:assert/strict';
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
const base = 'http://127.0.0.1:3972';
const pools = await createTestPools();
await migrate(pools.owner);
await seedDevelopment(pools.owner);
await pools.owner.query('CREATE ROLE prgd_app NOLOGIN');
await pools.owner.query(await readFile(root + '/db/roles.sql', 'utf8'));
const config = readConfig({
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: '3972',
  APP_ORIGIN: base,
  AUTH_MODE: 'development',
  DATABASE_URL: 'postgresql://unused@localhost/prgd_browser_test',
});
const app = await buildApp(config, pools.runtime);
await app.register(require('@fastify/static'), { root: root + '/apps/web/dist', prefix: '/' });
await app.listen({ host: '127.0.0.1', port: 3972 });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PRGD_BROWSER_EXECUTABLE
    ? { executablePath: process.env.PRGD_BROWSER_EXECUTABLE }
    : {}),
});
// Os campos datetime-local do roteiro recebem datas ISO em UTC.
const page = await browser.newPage({ timezoneId: 'UTC', viewport: { width: 1440, height: 1000 } });
const jsErrors: string[] = [];
page.on('pageerror', (e: Error) => jsErrors.push(e.message));
async function enter(p: any, label: string) {
  await p.goto(base);
  await p.getByLabel('Conta de desenvolvimento').selectOption({ label });
  await p.getByRole('button', { name: 'Entrar no ambiente de testes' }).click();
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

try {
  for (const [suffix, days, status] of [
    ['B', 2, 'open'],
    ['A', 4, 'open'],
    ['C', 3, 'closed'],
  ] as const) {
    await pools.owner.query(
      "INSERT INTO events(id,title,description,starts_at,registration_opens_at,registration_closes_at,location,capacity,status,audience,responsible_id,created_by) VALUES($1,$2,'Agenda fictícia',now()+$3*interval '1 day',now()-interval '1 day',now()+interval '1 day','Sala fictícia',10,$4,'all',$5,$5)",
      [randomUUID(), 'Agenda navegador ' + suffix, days, status, ids.admin],
    );
  }
  for (const [label, staff, common] of [
    ['Administração PRGD', true, false],
    ['Marina — equipe GRGD', true, false],
    ['Rafael — gestor Aurora', false, false],
    ['Pessoa sem vínculo aprovado', false, true],
  ] as const) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p = await context.newPage();
    p.on('pageerror', (e: Error) => jsErrors.push(e.message));
    await enter(p, label);
    if (common) await p.getByRole('heading', { name: 'Eventos públicos', exact: true }).waitFor();
    else await navigateEvents(p);
    assert.equal(
      await p
        .locator('.development-banner, .breadcrumb, .context-line, .section-heading p')
        .count(),
      0,
    );
    await p.getByLabel('Buscar evento', { exact: true }).fill('Agenda navegador');
    await p.waitForFunction(() => document.querySelectorAll('.event-card').length === 3);
    assert.equal(await p.locator('.event-audience-label').count(), staff ? 3 : 0);
    assert.equal(await p.getByText('Agendado', { exact: true }).count(), staff ? 3 : 0);
    if (staff) await p.locator('.organizer-agenda-filters summary').click();
    const response = p.waitForResponse(
      (r: any) =>
        r.url().includes(common ? '/api/area-eventos?' : '/api/eventos?') &&
        r.url().includes('registration=open'),
    );
    await p.getByLabel('Inscrições', { exact: true }).selectOption('open');
    await response;
    await p.waitForFunction(() => document.querySelectorAll('.event-card').length === 2);
    await p.getByLabel('Período', { exact: true }).selectOption('upcoming');
    await p.getByLabel('Ordenar por', { exact: true }).selectOption('title');
    await p.waitForFunction(
      () => document.querySelector('.event-card h2')?.textContent === 'Agenda navegador A',
    );
    await p.getByLabel('Ordenar por', { exact: true }).selectOption('soonest');
    await p.waitForFunction(
      () => document.querySelector('.event-card h2')?.textContent === 'Agenda navegador B',
    );
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await p.screenshot({
      path:
        output +
        '/' +
        (common
          ? 'participante'
          : staff
            ? label.startsWith('Marina')
              ? 'grgd'
              : 'admin'
            : 'gestor') +
        '-agenda-mobile.png',
      fullPage: true,
    });
    const firstCard = p.locator('.event-card').first();
    if (staff) {
      await p.locator('.organizer-agenda-filters summary').click();
      // A capa também abre a gestão, tal como o título e a seta do cartão.
      await p.mouse.click(...await firstCard.locator('.event-cover').evaluate((cover: HTMLElement) => {
        cover.scrollIntoView({ block: 'center' });
        const rect = cover.getBoundingClientRect();
        return [rect.x + rect.width / 2, rect.y + rect.height / 2] as const;
      }));
    } else {
      await firstCard.getByRole('button', { name: 'Ver evento', exact: true }).click();
    }
    if (staff) {
      await p.getByRole('heading', { name: 'Visão geral', exact: true }).waitFor();
      await p.getByText('Link público ainda indisponível', { exact: true }).waitFor();
      const eventMenuToggle = p.getByRole('button', { name: 'Menu do evento', exact: true });
      await eventMenuToggle.click();
      assert.equal(await p.getByRole('button', { name: 'Configuração', exact: true }).isVisible(), false);
      await eventMenuToggle.click();
      await p.getByRole('button', { name: 'Configuração', exact: true }).waitFor();
      await p.getByRole('button', { name: 'Planejamento', exact: true }).click();
      await p.getByRole('heading', { name: 'Data e horário', exact: true }).waitFor();
      await p.getByRole('button', { name: 'Acompanhamento', exact: true }).click();
      await p.getByText('Inscrições confirmadas', { exact: true }).waitFor();
      if (label === 'Administração PRGD') {
        await p.setViewportSize({ width: 1440, height: 1000 });
        await p.screenshot({ path: output + '/painel-evento-desktop.png', fullPage: true });
      }
      await p.getByRole('button', { name: 'Voltar à Agenda', exact: true }).click();
    } else {
      await p.getByRole('dialog').waitFor();
      assert.equal(
        await p
          .getByRole('dialog')
          .getByText(/Público:|Órgãos:|Perfis elegíveis:|Responsável GRGD/)
          .count(),
        0,
      );
      await p.getByRole('button', { name: 'Fechar', exact: true }).click();
    }
    await p.setViewportSize({ width: 1440, height: 1000 });
    if (staff) {
      const toolbar = p.getByRole('region', { name: 'Agenda de eventos' });
      await toolbar.getByLabel('Buscar evento', { exact: true }).waitFor();
      await toolbar.getByRole('button', { name: 'Encerrados', exact: true }).waitFor();
      await p.locator('.organizer-agenda-filters summary').click();
      for (const name of ['Período', 'Inscrições', 'Ordenar por']) {
        assert.equal(await toolbar.getByLabel(name, { exact: true }).count(), 1);
      }
      await p.locator('.organizer-agenda-filters summary').click();
    } else {
    const filters = p.getByLabel('Filtros da página', { exact: true });
    for (const name of ['Buscar evento', 'Período', 'Inscrições', 'Ordenar por']) {
      assert.equal(await filters.getByLabel(name, { exact: true }).count(), 1);
    }
    const placement = await p.evaluate(() => {
      const rail = document.querySelector('.page-filter-rail')!.getBoundingClientRect();
      const cards = document.querySelector('.event-grid')!.getBoundingClientRect();
      const inputs = Array.from(
        document.querySelectorAll('.page-filter-rail input, .page-filter-rail select'),
      ).map((el) => el.getBoundingClientRect());
      return {
        left: rail.right <= cards.left,
        vertical: inputs.every((rect, i) => i === 0 || rect.top >= inputs[i - 1].bottom),
      };
    });
    assert.ok(placement.left && placement.vertical, JSON.stringify(placement));
    }
    await p.screenshot({
      path:
        output +
        '/' +
        (common
          ? 'participante'
          : staff
            ? label.startsWith('Marina')
              ? 'grgd'
              : 'admin'
            : 'gestor') +
        '-agenda-desktop.png',
      fullPage: true,
    });

    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    console.log('PASSOU agenda:', label);

    if (label === 'Rafael — gestor Aurora') {
      await p.goto(base + '#eventos/' + ids.restrictedEvent + '/configuracao');
      await p.getByText('A gestão do evento é restrita à Administração e à GRGD.').waitFor();
      assert.equal(await p.locator('.event-editor-page').count(), 0);
      assert.equal((await p.request.get(base + '/api/eventos/' + ids.restrictedEvent + '/edicao')).status(), 403);
      await p.getByRole('button', { name: 'Voltar à Agenda', exact: true }).click();
      const membership = randomUUID();
      await pools.owner.query(
        "INSERT INTO memberships(id,person_id,organization_id,role,status,approved_by) VALUES($1,$2,$3,'manager','active',$4)",
        [membership, ids.managerA, ids.horizonte, ids.admin],
      );
      await p.reload();
      await p.getByLabel('Alterar acesso', { exact: true }).click();
      await p.getByLabel('Alterar vínculo institucional', { exact: true }).selectOption(membership);
      await p.waitForFunction(
        async (id: string) =>
          (await (await fetch('/api/session')).json()).activeMembershipId === id,
        membership,
      );
      await p.getByRole('heading', { name: 'Bem-vindo à PRGD', exact: true }).waitFor();
      assert.equal(
        await p
          .locator('.development-banner, .breadcrumb, .context-line, .section-heading p')
          .count(),
        0,
      );
    }
    await context.close();
  }
  assert.deepEqual(jsErrors, []);
  console.log('Imagens:', output);
} finally {
  await browser.close();
  await app.close();
  await pools.close();
}
