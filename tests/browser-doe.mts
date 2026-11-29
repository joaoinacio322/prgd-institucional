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
async function send(data = doeDelivery(), expectedStatus = 201) {
  const r = await fetch(base + doeReceivePath, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
      'idempotency-key': data.ocorrencia.id,
    },
    body: JSON.stringify(data),
  });
  assert.equal(r.status, expectedStatus, await r.text());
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
  await nav.getByRole('button', { name: 'Monitoramento DOE', exact: true }).click();
  await nav.getByRole('button', { name: 'Alertas DOE', exact: true }).click();
  await p.getByRole('heading', { name: 'Alertas DOE', exact: true }).waitFor();
}
try {
  const sample = doeDelivery();
  await send(sample);
  for (let n = 0; n < 24; n++)
    await send(
      doeDelivery(
        {
          pessoa: 'Pessoa fictícia de paginação ' + n,
          orgao:
            n === 23 ? 'Secretaria fictícia com nome extenso '.repeat(12) : 'Órgão Fictício DOE',
          pagina: 100 + n,
          tipo: n % 2 ? 'retificação' : 'designação',
          pendencias: n % 2 ? [] : ['Conferir amostra fictícia'],
        },
        n === 0 ? { dataPublicacao: null } : {},
      ),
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
      await p.waitForFunction(() => document.querySelectorAll('.doe-inbox-row').length === 20);
      assert.equal(await p.locator('.doe-inbox-row.is-unread .doe-unread-tag').count(), 20);
      assert.equal(await p.locator('.doe-inbox-row dl, .doe-inbox-row blockquote').count(), 0);
      assert.ok(
        await p
          .locator('.doe-inbox-row')
          .first()
          .evaluate((el: HTMLElement) => el.getBoundingClientRect().height < 110),
      );
      await p.locator('.doe-inbox-row').first().focus();
      await p.keyboard.press('Enter');
      await p
        .getByRole('dialog', { name: 'Ocorrência DOE', exact: true })
        .locator('blockquote')
        .waitFor();
      await p.keyboard.press('Escape');
      assert.equal(
        await p.evaluate(() => document.activeElement?.classList.contains('doe-inbox-row')),
        true,
      );
      await p.getByRole('button', { name: 'Carregar mais alertas', exact: true }).click();
      await p.waitForFunction(
        (n: number) => document.querySelectorAll('.doe-inbox-row').length === n,
        total,
      );
      assert.equal(await p.getByLabel('Data do DOE: Não informada', { exact: true }).count(), 1);

      await p.getByLabel('Buscar ocorrência', { exact: true }).fill(sample.ocorrencia.pessoa);
      await p.waitForFunction(() => document.querySelectorAll('.doe-inbox-row').length === 1);
      await p.getByRole('button', { name: /^Ver ocorrência:/ }).click();
      const modal = p.getByRole('dialog', { name: 'Ocorrência DOE' });
      await modal.locator('blockquote').waitFor();
      assert.equal(await modal.locator('blockquote').textContent(), sample.ocorrencia.trecho);
      assert.ok((await modal.innerText()).includes('conferência humana'));
      assert.ok((await modal.innerText()).includes(sample.ocorrencia.pendencias[0]));
      await modal.getByText('Informações para o suporte', { exact: true }).click();
      assert.ok((await modal.innerText()).includes(sample.ocorrencia.id));
      await modal.getByText('Informações para o suporte', { exact: true }).click();
      assert.equal(
        await modal
          .getByRole('link', { name: 'Abrir publicação', exact: true })
          .getAttribute('href'),
        sample.documento.fonte,
      );
      assert.equal(await modal.getByRole('button', { name: /Aplicar|Associar/ }).count(), 0);
      await p.screenshot({
        path: output + '/' + (label.startsWith('Marina') ? 'grgd' : 'admin') + '-detalhe.png',
        fullPage: true,
      });
      await p.keyboard.press('Escape');
      await modal.waitFor({ state: 'hidden' });
      assert.equal(
        await p.evaluate(() => document.activeElement?.classList.contains('doe-inbox-row')),
        true,
      );
      await p.getByLabel('Buscar ocorrência', { exact: true }).fill('Teste literal');
      await p.waitForFunction(
        () =>
          document.querySelectorAll('.doe-inbox-row').length === 1 &&
          document.querySelector('.doe-inbox-person')?.textContent?.startsWith('Teste literal'),
      );
      await p.getByRole('button', { name: /^Ver ocorrência:/ }).click();
      await modal.locator('blockquote').waitFor();
      assert.equal(await modal.locator('blockquote').textContent(), literal.ocorrencia.trecho);
      assert.equal(await modal.locator('img, script').count(), 0);
      assert.equal(await p.evaluate(() => Boolean((globalThis as any).doeExecutou)), false);
      await modal.getByRole('button', { name: 'Fechar', exact: true }).click();
      const publicationFrom = p.getByLabel('Publicação de', { exact: true });
      await publicationFrom.fill('12/11');
      await p.getByRole('button', { name: 'Limpar filtros', exact: true }).click();
      assert.equal(await publicationFrom.inputValue(), '');
      await p.getByLabel('Tipo', { exact: true }).selectOption('retificação');
      await p.getByLabel('Pendências', { exact: true }).selectOption('sem');
      await p.getByLabel('Publicação de', { exact: true }).fill('2026-11-12');
      await p.getByLabel('Publicação até', { exact: true }).fill('2026-11-12');
      await p.waitForFunction(() => document.querySelectorAll('.doe-inbox-row').length === 12);
      await p
        .getByLabel('Buscar ocorrência', { exact: true })
        .fill('nenhuma ocorrência deste texto');
      await p.getByText('Nenhuma ocorrência encontrada.', { exact: true }).waitFor();
      await p.getByRole('button', { name: 'Limpar filtros', exact: true }).click();
      await p.waitForFunction(() => document.querySelectorAll('.doe-inbox-row').length === 20);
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
      await p.getByRole('button', { name: 'Alternar tema', exact: true }).click();
      await p.waitForFunction(
        () =>
          document.documentElement.dataset.theme === 'dark' &&
          getComputedStyle(document.querySelector('.doe-inbox-row.is-unread')!).backgroundColor ===
            'rgb(21, 43, 67)',
      );
      await p.screenshot({
        path: output + '/' + (label.startsWith('Marina') ? 'grgd' : 'admin') + '-noturno.png',
        fullPage: true,
      });
      await p.getByRole('button', { name: 'Alternar tema', exact: true }).click();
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
  // Dois usuários abrem a mesma versão; decisões e leitura seguem controles distintos.
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const staffContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const adminPage = await adminContext.newPage(),
    staffPage = await staffContext.newPage();
  try {
    for (const [p, label] of [
      [adminPage, 'Administração PRGD'],
      [staffPage, 'Marina — equipe GRGD'],
    ] as const) {
      await enter(p, label);
      await open(p);
      await p.getByLabel('Buscar ocorrência', { exact: true }).fill(sample.ocorrencia.pessoa);
      await p.waitForFunction(() => document.querySelectorAll('.doe-inbox-row').length === 1);
      await p.getByRole('button', { name: /^Ver ocorrência:/ }).click();
      await p
        .getByRole('dialog', { name: 'Ocorrência DOE', exact: true })
        .locator('blockquote')
        .waitFor();
    }
    const adminModal = adminPage.getByRole('dialog', { name: 'Ocorrência DOE', exact: true });
    const staffModal = staffPage.getByRole('dialog', { name: 'Ocorrência DOE', exact: true });
    await adminModal.getByRole('button', { name: 'Marcar como lido', exact: true }).click();
    await adminModal.getByRole('button', { name: 'Marcar como não lido', exact: true }).waitFor();
    await staffModal.getByRole('button', { name: 'Marcar como lido', exact: true }).waitFor();
    await adminModal.locator('.doe-team-reads summary').click();
    await adminModal
      .locator('.doe-team-reads li')
      .filter({ hasText: 'Administração PRGD' })
      .waitFor();

    assert.equal(
      await adminModal
        .getByRole('link', { name: 'Abrir PDF na página ' + sample.ocorrencia.pagina, exact: true })
        .getAttribute('href'),
      sample.documento.fonte + '#page=' + sample.ocorrencia.pagina,
    );
    await adminModal.getByRole('button', { name: 'Fechar', exact: true }).click();
    await adminPage.waitForFunction(() =>
      Boolean(
        document
          .querySelector('.doe-inbox-row .doe-inbox-readers')
          ?.textContent?.includes('Administração PRGD'),
      ),
    );
    assert.equal(await adminPage.locator('.doe-unread-tag').count(), 0);
    await adminPage.screenshot({ path: output + '/inbox-lido.png', fullPage: true });
    await staffModal.getByRole('button', { name: 'Fechar', exact: true }).click();
    await staffPage.getByRole('button', { name: /^Ver ocorrência:/ }).click();
    await staffModal.getByRole('button', { name: 'Marcar como lido', exact: true }).waitFor();
    await staffModal.locator('.doe-team-reads summary').click();
    await staffModal
      .locator('.doe-team-reads li')
      .filter({ hasText: 'Administração PRGD' })
      .waitFor();
    await adminPage.getByLabel('Leitura individual', { exact: true }).selectOption('lidos');
    await adminPage.waitForFunction(() => document.querySelectorAll('.doe-inbox-row').length === 1);
    await adminPage.getByRole('button', { name: /^Ver ocorrência:/ }).click();
    await adminModal.getByRole('button', { name: 'Validar ocorrência', exact: true }).click();
    let confirm = adminPage.getByRole('alertdialog', { name: 'Validar ocorrência?', exact: true });
    assert.equal(
      await confirm.getByRole('button', { name: 'Confirmar validação', exact: true }).isDisabled(),
      true,
    );
    await adminPage.keyboard.press('Tab');
    assert.equal(
      await adminPage.evaluate(() =>
        Boolean(document.activeElement?.closest('dialog[role="alertdialog"]')),
      ),
      true,
    );
    await adminPage.keyboard.press('Escape');
    await confirm.waitFor({ state: 'hidden' });
    assert.equal(await adminModal.isVisible(), true);
    assert.equal(
      await adminPage.evaluate(() => document.activeElement?.textContent?.trim()),
      'Validar ocorrência',
    );
    await adminModal.getByRole('button', { name: 'Validar ocorrência', exact: true }).click();
    confirm = adminPage.getByRole('alertdialog', { name: 'Validar ocorrência?', exact: true });
    await confirm
      .getByLabel('Observação (opcional)', { exact: true })
      .fill('Conferência fictícia no navegador.');
    await confirm.getByRole('checkbox').check();
    await confirm.getByRole('button', { name: 'Confirmar validação', exact: true }).click();
    await adminModal.getByRole('button', { name: 'Reabrir ocorrência', exact: true }).waitFor();
    await adminPage.waitForFunction(() =>
      Boolean(document.activeElement?.closest('dialog[aria-label="Ocorrência DOE"]')),
    );
    assert.ok((await adminModal.innerText()).includes(sample.ocorrencia.pendencias[0]));
    await adminModal
      .getByText('Conferência fictícia no navegador.', { exact: true })
      .first()
      .waitFor();
    await adminPage.screenshot({ path: output + '/validado-desktop.png', fullPage: true });
    await adminModal.getByRole('button', { name: 'Fechar', exact: true }).click();
    await adminPage.getByText('Nenhuma ocorrência encontrada.', { exact: true }).waitFor();
    await adminPage.waitForFunction(() =>
      document.activeElement?.textContent?.startsWith('Pendentes'),
    );
    // A outra pessoa mantém a versão antiga: recebe conflito e precisa atualizar explicitamente.
    await staffModal.getByRole('button', { name: 'Descartar ocorrência', exact: true }).click();
    const stale = staffPage.getByRole('alertdialog', {
      name: 'Descartar ocorrência?',
      exact: true,
    });
    await stale.getByRole('checkbox').check();
    assert.equal(
      await stale.getByRole('button', { name: 'Confirmar descarte', exact: true }).isDisabled(),
      true,
    );
    await stale
      .getByLabel('Justificativa (obrigatória)', { exact: true })
      .fill('Decisão da versão antiga.');
    await stale.getByRole('button', { name: 'Confirmar descarte', exact: true }).click();
    await stale.getByRole('alert').filter({ hasText: 'Outra pessoa alterou' }).waitFor();
    await staffPage.screenshot({ path: output + '/conflito-celular.png', fullPage: true });
    await stale.getByRole('button', { name: 'Voltar à ocorrência', exact: true }).click();
    await staffModal.getByRole('button', { name: 'Reabrir ocorrência', exact: true }).waitFor();
    await staffModal.locator('.doe-decision').first().waitFor();
    assert.equal(await staffModal.locator('.doe-decision').count(), 1);
    async function decisionUi(p: any, modal: any, action: string, note: string) {
      await modal.getByRole('button', { name: action + ' ocorrência', exact: true }).click();
      const dialog = p.getByRole('alertdialog', { name: action + ' ocorrência?', exact: true });
      await dialog.getByLabel('Justificativa (obrigatória)', { exact: true }).fill(note);
      await dialog.getByRole('checkbox').check();
      await dialog
        .getByRole('button', {
          name: action === 'Reabrir' ? 'Confirmar reabertura' : 'Confirmar descarte',
          exact: true,
        })
        .click();
      await dialog.waitFor({ state: 'hidden' });
    }
    await decisionUi(staffPage, staffModal, 'Reabrir', 'Nova conferência fictícia.');
    await staffModal.getByRole('button', { name: 'Descartar ocorrência', exact: true }).waitFor();
    await decisionUi(staffPage, staffModal, 'Descartar', 'Justificativa fictícia de descarte.');
    await staffModal.getByRole('button', { name: 'Reabrir ocorrência', exact: true }).waitFor();
    await staffModal.getByRole('button', { name: 'Fechar', exact: true }).click();
    await staffPage.getByText('Nenhuma ocorrência encontrada.', { exact: true }).waitFor();
    await staffPage.getByRole('button', { name: /^Descartados \(/ }).click();
    await staffPage.waitForFunction(() => document.querySelectorAll('.doe-inbox-row').length === 1);
    await staffPage.getByRole('button', { name: /^Ver ocorrência:/ }).click();
    await staffModal.getByRole('button', { name: 'Reabrir ocorrência', exact: true }).waitFor();
    await staffModal.locator('.doe-decision').nth(2).waitFor();
    assert.ok((await staffModal.innerText()).includes('Justificativa fictícia de descarte.'));
    await decisionUi(staffPage, staffModal, 'Reabrir', 'Reabrir descarte fictício.');
    await staffModal.getByRole('button', { name: 'Descartar ocorrência', exact: true }).waitFor();
    await staffModal.locator('.doe-decision').nth(3).waitFor();
    const receipt = (
      await pools.owner.query('SELECT id FROM doe_occurrences WHERE external_id=$1', [
        sample.ocorrencia.id,
      ])
    ).rows[0].id;
    const before = await (await staffPage.request.get(base + '/api/alertas-doe/' + receipt)).json();
    await send(sample, 200);
    const after = await (await staffPage.request.get(base + '/api/alertas-doe/' + receipt)).json();
    assert.deepEqual(after, before);
    assert.equal(after.version, 4);
    assert.equal(after.status, 'pendente');
    assert.equal(after.read_at, null);
    for (const width of [390, 1440]) {
      await staffPage.setViewportSize({ width, height: 900 });
      assert.equal(
        await staffPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      );
      assert.equal(
        await staffModal.evaluate((d: HTMLElement) => d.scrollWidth <= d.clientWidth),
        true,
      );
      await staffPage.screenshot({ path: output + '/decisoes-' + width + '.png', fullPage: true });
    }
    await staffModal.getByRole('button', { name: 'Fechar', exact: true }).click();
    await staffPage.getByRole('button', { name: /^Pendentes \(/ }).click();
    await staffPage.getByLabel('Leitura individual', { exact: true }).selectOption('lidos');
    await staffPage.getByText('Nenhuma ocorrência encontrada.', { exact: true }).waitFor();
    await staffPage.getByLabel('Leitura individual', { exact: true }).selectOption('nao_lidos');
    await staffPage.waitForFunction(() => document.querySelectorAll('.doe-inbox-row').length === 1);
    await staffPage.getByLabel('Data utilizada', { exact: true }).selectOption('conferencia');
    await staffPage.getByLabel('Conferência de', { exact: true }).fill('2001-01-01');
    await staffPage.getByLabel('Conferência até', { exact: true }).fill('2001-01-01');
    await staffPage.getByText('Nenhuma ocorrência encontrada.', { exact: true }).waitFor();
    await staffPage.getByRole('button', { name: 'Limpar filtros', exact: true }).click();
    await staffPage.getByRole('button', { name: /^Todos \(/ }).click();
    await staffPage.waitForFunction(
      () => document.querySelectorAll('.doe-inbox-row').length === 20,
    );
    await staffPage.getByLabel('Data utilizada', { exact: true }).selectOption('recebimento');
    assert.equal(await staffPage.getByLabel('Recebimento de', { exact: true }).count(), 1);
  } catch (error) {
    await adminPage.screenshot({ path: output + '/erro-conferencia-admin.png', fullPage: true });
    await staffPage.screenshot({ path: output + '/erro-conferencia-grgd.png', fullPage: true });
    console.error('Capturas DOE-2:', output);
    throw error;
  } finally {
    await adminContext.close();
    await staffContext.close();
  }
  for (const label of [
    'Rafael — gestor Aurora',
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
    'PASSOU DOE no navegador: Admin/GRGD, histórico, paginação, filtros, evidência literal, fonte, pendências, teclado, desktop/celular, texto não executado, gestor/comum/anônimo recusados; leitura independente, validação, descarte, reabertura, conflito entre usuários, histórico e reentrega preservados; zero erros JavaScript. Capturas:',
    output,
  );
} finally {
  await browser.close();
  await app.close();
  await pools.close();
}
