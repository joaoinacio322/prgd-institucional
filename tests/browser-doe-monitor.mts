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
import { monitorExamples, monitorEvent } from './doe-monitor-fixture.ts';
import { manualReview } from './doe-monitor-review-fixture.ts';
import { doeDelivery } from './doe-fixture.ts';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PRGD_BROWSER_PACKAGE || 'playwright');
const output = await mkdtemp(resolve(tmpdir(), 'prgd-browser-monitor-'));
const base = 'http://127.0.0.1:3979',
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
    DATABASE_URL: 'postgresql://unused@localhost/prgd_monitor_browser_test',
    DOE_INTEGRACAO_TOKEN: token,
  }),
  pools.runtime,
);
await app.register(require('@fastify/static'), { root: resolve('apps/web/dist'), prefix: '/' });
await app.listen({ host: '127.0.0.1', port: 3979 });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PRGD_BROWSER_EXECUTABLE
    ? { executablePath: process.env.PRGD_BROWSER_EXECUTABLE }
    : {}),
});
const errors: string[] = [];
async function send(e: any, path = '/api/integracao/doe/monitoramento/eventos', expected = 201) {
  const r = await fetch(base + path, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
      'idempotency-key': e.id || e.ocorrencia.id,
    },
    body: JSON.stringify(e),
  });
  assert.equal(r.status, expected, await r.text());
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
  await p.getByRole('tab', { name: 'Histórico do DOE', exact: true }).click();
  const technical = p.getByRole('button', { name: 'Detalhes da execução', exact: true });
  if ((await technical.getAttribute('aria-expanded')) === 'false') await technical.click();
  await p.getByRole('heading', { name: 'Monitoramento do Diário Oficial', exact: true }).waitFor();
  assert.deepEqual(await nav.locator('nav > button, nav > .nav-group > button').allTextContents(), [
    'Visão geral',
    'Eventos',
    'Órgãos',
    'Monitoramento DOE',
    'Acessos e segurança',
  ]);
  const group = nav.getByRole('button', {
    name: 'Monitoramento DOE',
    exact: true,
    includeHidden: true,
  });
  assert.match(await group.getAttribute('class'), /group-active/);
  assert.equal(
    await nav
      .getByRole('button', { name: 'Alertas DOE', exact: true, includeHidden: true })
      .getAttribute('aria-current'),
    'page',
  );
}
async function checkLeftFilters(p: any, label: string) {
  const rail = p.getByRole('complementary', { name: 'Filtros da página' });
  await rail.getByLabel(label, { exact: true }).waitFor();
  const a = await rail.boundingBox(),
    b = await p.locator('.page-workspace-content').boundingBox();
  assert.ok(
    a && b && a.x + a.width <= b.x,
    'Filtros devem ficar à esquerda do conteúdo no desktop',
  );
}
try {
  const ctx = await browser.newContext({
    locale: 'pt-BR',
    viewport: { width: 1440, height: 1000 },
  });
  const p = await ctx.newPage();
  try {
    await enter(p, 'Administração PRGD');
    await open(p);
    await p.getByText(/Nenhuma informação do monitor recebida/).waitFor();
    await checkLeftFilters(p, 'Situação do acompanhamento');
    assert.equal(
      await p
        .locator('.section-heading')
        .getByRole('button', { name: 'Alertas DOE', exact: true })
        .count(),
      0,
    );
    assert.equal(
      await p
        .locator('.section-heading')
        .getByRole('button', { name: 'Atualizar acompanhamento', exact: true })
        .count(),
      0,
    );
    const nav = p.locator('.workspace-navigation');
    const toggle = nav.getByRole('button', { name: 'Monitoramento DOE', exact: true });
    await toggle.click();
    assert.deepEqual(await nav.locator('.nav-submenu:not([hidden]) button').allTextContents(), [
      'Alertas DOE',
    ]);
    await p.keyboard.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await toggle.evaluate((e: HTMLElement) => document.activeElement === e), true);
    await p.keyboard.press('Enter');
    await nav.getByRole('button', { name: 'Órgãos', exact: true }).click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await p.keyboard.press('Escape');
    await toggle.click();
    await nav.getByRole('button', { name: 'Alertas DOE', exact: true }).click();
    await p.getByRole('tab', { name: 'Lista de alertas', exact: true }).click();
    await p.getByRole('heading', { name: 'Alertas DOE', exact: true }).waitFor();
    assert.match(await toggle.getAttribute('class'), /group-active/);
    assert.equal(
      await nav
        .getByRole('button', { name: 'Alertas DOE', exact: true, includeHidden: true })
        .getAttribute('aria-current'),
      'page',
    );
    await checkLeftFilters(p, 'Buscar ocorrência');
    assert.equal(
      await p
        .locator('.section-heading')
        .getByRole('button', { name: 'Monitoramento do Diário Oficial', exact: true })
        .count(),
      0,
    );
    assert.equal(
      await p
        .locator('.section-heading')
        .getByRole('button', { name: 'Atualizar histórico', exact: true })
        .count(),
      0,
    );
    await p.getByRole('tab', { name: 'Histórico do DOE', exact: true }).click();
    await p.getByText(/Nenhuma informação do monitor recebida/).waitFor();
    await p.screenshot({ path: output + '/menu-desktop.png' });

    for (const e of monitorExamples) await send(e);
    await send(doeDelivery(), '/api/integracao/doe/ocorrencias');
    // A ocorrência recebida pode já ter sido conferida: o vínculo não deve escondê-la.
    await pools.owner.query(
      "INSERT INTO doe_occurrence_reviews (occurrence_id,status,version) SELECT id,'validado',1 FROM doe_occurrences",
    );
    await p.reload();
    await p.getByRole('button', { name: 'Monitoramento DOE', exact: true }).waitFor();
    await open(p);
    const list = p.getByRole('region', { name: 'Histórico do acompanhamento', exact: true });
    await p.waitForFunction(() => document.querySelectorAll('.doe-monitor-run').length === 3);
    const overview = p.getByRole('region', { name: 'Visão geral do acompanhamento' });
    assert.ok((await overview.innerText()).includes('Publicação ainda não localizada'));
    assert.ok((await overview.innerText()).includes('fila do destino inteiro'));
    for (const name of ['Buscar novas edições agora', 'Continuar leitura', 'Refazer verificação'])
      assert.equal(await p.getByRole('button', { name, exact: true }).isDisabled(), true);
    await p.getByLabel('Situação do acompanhamento').selectOption('interrompida');
    await p.waitForFunction(() => document.querySelectorAll('.doe-monitor-run').length === 1);
    assert.ok((await list.innerText()).includes('Resultados ainda não apurados'));
    await list.getByRole('button', { name: 'Ver execução', exact: true }).click();
    const modal = p.getByRole('dialog', { name: 'Detalhes da execução do monitor', exact: true });
    await modal.getByRole('heading', { name: 'Sequência dos acontecimentos' }).waitFor();
    await modal.locator('.doe-monitor-timeline li').last().waitFor();
    const text = await modal.innerText();
    for (const content of [
      'progresso preservado',
      'Ainda não apurada',
      '13/11/2026',
      '12/11/2026',
      'não comprova leitura completa',
      'pessoa não foi identificada',
      'fuso de Recife',
      'Demonstração — dados fictícios',
    ])
      assert.ok(text.includes(content), content);
    assert.ok(!text.includes('TEMPO_DA_ETAPA'));
    assert.equal(
      await modal.getByRole('link', { name: 'Abrir diário original', exact: true }).count(),
      1,
    );
    assert.equal(await modal.locator('.doe-monitor-timeline li').count(), 6);
    // Recife: início às 15 UTC aparece às 12 horas, sem conversão do navegador.
    assert.match(text, /12:00/);
    await modal.getByText('Informações para o suporte da publicação', { exact: true }).click();
    assert.ok((await modal.innerText()).includes('TEMPO_DA_ETAPA'));
    await p.screenshot({ path: output + '/desktop-detalhe.png', fullPage: true });
    await modal
      .getByRole('button', { name: 'Consultar ocorrências recebidas', exact: true })
      .click();
    await p.getByRole('heading', { name: 'Alertas DOE', exact: true }).waitFor();
    await p.waitForFunction(() => document.querySelectorAll('.doe-inbox-row').length === 1);
    assert.equal(
      await p.getByRole('button', { name: /^Todos \(/ }).getAttribute('aria-pressed'),
      'true',
    );
    assert.ok((await p.locator('.doe-inbox-row').innerText()).includes('Validado'));
    await open(p);
    await p.getByLabel('Resultados do acompanhamento').selectOption('sem');
    await p.waitForFunction(() => document.querySelectorAll('.doe-monitor-run').length === 1);
    assert.ok((await list.innerText()).includes('Nenhuma correspondência encontrada'));
    await list.getByRole('button', { name: 'Ver execução', exact: true }).click();
    await modal.getByRole('heading', { name: 'Sequência dos acontecimentos' }).waitFor();
    assert.ok((await modal.innerText()).includes('Nenhuma correspondência encontrada'));
    await p.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
    assert.equal(
      await p.evaluate(() => document.activeElement?.textContent?.trim()),
      'Ver execução',
    );
    await p.getByLabel('De', { exact: true }).fill('2026-11-12');
    await p.getByLabel('Até', { exact: true }).fill('2026-11-12');
    await p.getByLabel('Data do período', { exact: true }).selectOption('alvo');
    await p.getByText('Nenhuma execução encontrada para estes filtros.', { exact: true }).waitFor();
    await p.getByRole('button', { name: 'Limpar filtros do acompanhamento', exact: true }).click();
    await p.waitForFunction(() => document.querySelectorAll('.doe-monitor-run').length === 3);
    for (let n = 0; n < 21; n++)
      await send(
        monitorEvent({
          execucaoId: `doe-exec-00000000-0000-0000-0000-${String(n + 100).padStart(12, '0')}`,
          registradoEm: '2026-11-01T12:00:00.000Z',
        }),
      );
    await p.reload();
    await p.getByRole('button', { name: 'Monitoramento DOE', exact: true }).waitFor();
    await open(p);
    await p.waitForFunction(() => document.querySelectorAll('.doe-monitor-run').length === 20);
    await p.getByRole('button', { name: 'Carregar mais execuções', exact: true }).click();
    await p.waitForFunction(() => document.querySelectorAll('.doe-monitor-run').length === 24);
    for (const width of [390, 1440]) {
      await p.setViewportSize({ width, height: 900 });
      await open(p);
      assert.equal(
        await p.getByRole('button', { name: 'Abrir menu', exact: true }).isVisible(),
        width === 390,
      );
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      );
      await p.getByRole('button', { name: 'Detalhar execução mais recente' }).click();
      await modal.getByRole('heading', { name: 'Sequência dos acontecimentos' }).waitFor();
      assert.equal(await modal.evaluate((e: HTMLElement) => e.scrollWidth <= e.clientWidth), true);
      await p.screenshot({ path: output + '/monitor-' + width + '.png', fullPage: true });
      await p.keyboard.press('Escape');
    }
    const execucaoId = 'doe-exec-00000000-0000-4000-8000-000000000131';
    const hash = 'c'.repeat(64);
    const sample = manualReview(execucaoId, hash);
    await send(sample, '/api/integracao/doe/monitoramento/revisoes');
    const draft = {
      execucaoId,
      dataPublicacao: '2026-11-23',
      registradoEm: '2026-11-24T14:00:00Z',
    };
    await send(monitorEvent(draft));
    await send(
      monitorEvent(
        { ...draft, tipo: 'analise_concluida', sequencia: 2, cobertura: 'parcial' },
        sample.documento,
        { ocorrencias: 1, revisoes: 1 },
      ),
    );
    await send(
      doeDelivery({ tipo: 'designação' }, { sha256: hash, dataPublicacao: draft.dataPublicacao }),
      '/api/integracao/doe/ocorrencias',
    );
    await p.reload();
    await open(p);
    await p.getByLabel('Situação do acompanhamento').selectOption('concluida_parcial');
    await list
      .getByText(/Análise concluída com cobertura parcial/)
      .first()
      .waitFor();
    await list.getByRole('button', { name: 'Ver execução', exact: true }).click();
    await modal.getByText('1 recebidos · 1 pendentes · 0 concluídos').waitFor();
    const pdf = modal.getByRole('link', { name: 'Abrir PDF oficial na página 5', exact: true });
    assert.equal(await pdf.getAttribute('href'), sample.documento.fonte + '#page=5');
    await modal.getByText(sample.segmentos[1].trechoLiteral, { exact: true }).waitFor();
    await p.keyboard.press('Escape');
    await p.getByRole('button', { name: 'Detalhes da execução', exact: true }).click();

    // Mesmo PDF em outra execução, dois atos da mesma pessoa, um segundo PDF
    // e uma entrega idempotente. O contrato não classifica nenhum PDF como extra.
    const act = doeDelivery(
      { tipo: 'dispensa', trecho: 'ATO FICTÍCIO DE DISPENSA' },
      { sha256: hash, dataPublicacao: draft.dataPublicacao },
    );
    await send(act, '/api/integracao/doe/ocorrencias');
    await send(act, '/api/integracao/doe/ocorrencias', 200);
    const secondPdf = {
      sha256: 'd'.repeat(64),
      fonte: 'https://diariooficial.cepe.com.br/demonstracao/segunda-edicao.pdf',
      dataPublicacao: draft.dataPublicacao,
    };
    const other = doeDelivery({ pessoa: 'Outra Pessoa Fictícia' }, secondPdf);
    await send(other, '/api/integracao/doe/ocorrencias');
    const repeat = { ...draft, execucaoId: 'doe-exec-00000000-0000-4000-8000-000000000132' };
    await send(monitorEvent(repeat));
    await send(
      monitorEvent(
        { ...repeat, sequencia: 2, tipo: 'analise_concluida', cobertura: 'parcial' },
        sample.documento,
        { ocorrencias: 2, revisoes: 1 },
      ),
    );
    const completeDay = '2026-11-25';
    const complete = {
      ...draft,
      execucaoId: 'doe-exec-00000000-0000-4000-8000-000000000133',
      dataPublicacao: completeDay,
      registradoEm: '2026-11-26T14:00:00Z',
      demonstracao: false,
    };
    await send(monitorEvent(complete));
    await send(
      monitorEvent(
        { ...complete, sequencia: 2, tipo: 'analise_concluida' },
        { ...sample.documento, sha256: 'e'.repeat(64) },
        { ocorrencias: 0, revisoes: 0 },
      ),
    );
    await p.reload();
    await p.getByRole('button', { name: 'Monitoramento DOE', exact: true }).click();
    await p
      .locator('.workspace-navigation')
      .getByRole('button', { name: 'Alertas DOE', exact: true })
      .click();
    await p.getByRole('tab', { name: 'Lista de alertas' }).press('ArrowRight');
    assert.equal(
      await p.getByRole('tab', { name: 'Histórico do DOE' }).getAttribute('aria-selected'),
      'true',
    );
    const table = p.getByRole('table', { name: 'Publicações do DOE por dia' });
    const dayRow = table
      .getByRole('row')
      .filter({ has: p.getByRole('button', { name: '23/11/2026' }) });
    await dayRow.getByText('3 ocorrências', { exact: true }).waitFor();
    await dayRow.getByText('Análise parcial', { exact: true }).waitFor();
    await dayRow.getByText('Não verificada', { exact: true }).waitFor();
    assert.equal(
      (await dayRow.locator('td').last().innerText()).split(act.ocorrencia.pessoa).length,
      2,
    );
    await table
      .getByRole('row')
      .filter({ hasText: '25/11/2026' })
      .getByText('0 ocorrências')
      .waitFor();
    await table.getByText('Análise interrompida', { exact: true }).waitFor();
    await table.getByText('Edição não localizada', { exact: true }).waitFor();
    await p.getByRole('heading', { name: 'Alertas DOE', exact: true }).click();
    await p.screenshot({ path: output + '/historico-doe.png', fullPage: true });
    await p.setViewportSize({ width: 390, height: 900 });
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await p.screenshot({ path: output + '/historico-doe-mobile.png', fullPage: true });
    await p.setViewportSize({ width: 1440, height: 1000 });
    await dayRow.getByRole('button', { name: '23/11/2026' }).click();
    const daily = p.getByRole('region', { name: 'Publicações de 23/11/2026' });
    await daily.getByRole('link', { name: 'Abrir PDF oficial', exact: true }).nth(1).waitFor();
    assert.equal(
      await daily.getByRole('link', { name: 'Abrir PDF oficial', exact: true }).count(),
      2,
    );
    await daily.getByRole('button', { name: '1 caso para conferência' }).click();
    await daily.getByText(sample.segmentos[1].trechoLiteral, { exact: true }).waitFor();
    await p.screenshot({ path: output + '/historico-doe-dia.png', fullPage: true });
    await daily.getByRole('button', { name: 'Registrar conclusão', exact: true }).click();
    await daily.getByLabel('Observação (opcional)').fill('Conferência fictícia registrada.');
    await daily.getByRole('button', { name: 'Confirmar conclusão', exact: true }).click();
    await daily.getByText('1 recebidos · 0 pendentes · 1 concluídos').waitFor();
    await daily.getByText('Conferência fictícia registrada.', { exact: true }).waitFor();
    await daily.getByRole('button', { name: act.ocorrencia.pessoa, exact: true }).click();
    await p.locator('.doe-inbox-row').nth(1).waitFor();
    assert.equal(await p.locator('.doe-inbox-row').count(), 2);
    assert.ok(
      !(await p.locator('.doe-inbox-row').allTextContents())
        .join('')
        .includes(other.ocorrencia.pessoa),
    );
    await p.getByRole('tab', { name: 'Histórico do DOE' }).click();
    await p.getByLabel('Data da publicação, de', { exact: true }).fill('2026-11-28');
    await p.getByLabel('Até (opcional)', { exact: true }).fill('2026-11-29');
    await p.getByRole('button', { name: 'Consultar', exact: true }).click();
    await table
      .getByRole('row')
      .filter({ hasText: '28/11/2026' })
      .getByText('Resultado ainda não informado')
      .waitFor();
    await table
      .getByRole('row')
      .filter({ hasText: '29/11/2026' })
      .getByText('Resultado ainda não informado')
      .waitFor();
    assert.ok(!(await p.locator('body').innerText()).includes(token));
    assert.ok(!(await (await p.request.get(base + '/api/session')).text()).includes(token));
  } catch (e) {
    await p.screenshot({ path: output + '/erro.png', fullPage: true });
    console.error(output);
    throw e;
  } finally {
    await ctx.close();
  }
  for (const label of [
    'Marina — equipe GRGD',
    'Rafael — gestor Aurora',
    'Pessoa sem vínculo aprovado',
  ]) {
    const c = await browser.newContext(),
      p = await c.newPage();
    try {
      await enter(p, label);
      if (label.startsWith('Marina')) {
        await open(p);
        await p.getByRole('button', { name: 'Detalhar execução mais recente' }).waitFor();
      } else {
        assert.equal(
          await p
            .getByRole('button', { name: 'Monitoramento DOE', exact: true, includeHidden: true })
            .count(),
          0,
        );
        assert.equal(
          await p
            .getByRole('button', {
              name: 'Monitoramento do Diário Oficial',
              exact: true,
              includeHidden: true,
            })
            .count(),
          0,
        );
        assert.equal((await p.request.get(base + '/api/monitoramento-doe/resumo')).status(), 403);
        assert.equal((await p.request.get(base + '/api/monitoramento-doe/dias')).status(), 403);
        assert.equal(
          (await p.request.get(base + '/api/monitoramento-doe/dias/2026-11-23/revisoes')).status(),
          403,
        );
      }
    } finally {
      await c.close();
    }
  }
  const c = await browser.newContext();
  assert.equal((await c.request.get(base + '/api/monitoramento-doe/resumo')).status(), 401);
  assert.equal((await c.request.get(base + '/api/monitoramento-doe/dias')).status(), 401);
  await c.close();
  assert.deepEqual(errors, []);
  console.log(
    'PASSOU menu DOE na quarta posição após Órgãos, submenus/estado ativo, Escape/foco, filtros à esquerda nas duas telas e navegação móvel; monitor no navegador: vazio, Admin/GRGD, demais perfis recusados, filtros/data alvo e trabalhada, paginação, sequência, interrupção distinta de conclusão, valores desconhecidos/zero, fila global, demonstração, fonte, suporte, ocorrência validada preservada, teclado, Recife, desktop/celular e comandos desabilitados; zero erros JavaScript. Capturas:',
    output,
  );
} finally {
  await browser.close();
  await app.close();
  await pools.close();
}
