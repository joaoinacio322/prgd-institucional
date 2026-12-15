import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildApp } from '../apps/api/src/app.ts';
import { readConfig } from '../apps/api/src/config.ts';
import { migrate } from '../apps/api/src/db/migrate.ts';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.ts';
import { createTestPools } from './pglite-pool.ts';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PRGD_BROWSER_PACKAGE || 'playwright');
const pools = await createTestPools();
await migrate(pools.owner);
await seedDevelopment(pools.owner);
await pools.owner.query('CREATE ROLE prgd_app NOLOGIN');
await pools.owner.query(await readFile('db/roles.sql', 'utf8'));
const base = 'http://127.0.0.1:3981';
const app = await buildApp(readConfig({
  NODE_ENV: 'test', AUTH_MODE: 'development', APP_ORIGIN: base,
  DATABASE_URL: 'postgresql://unused@localhost/prgd_browser_test',
  PASSWORD_LOGIN: 'true', PASSWORD_PEPPER: 'a'.repeat(64),
  SMTP_HOST: 'unused.example', SMTP_FROM: 'prgd@example.test',
  LDAP_ENABLED: 'true', LDAP_URL: 'ldaps://ldap.example.test', LDAP_BASE_DN: 'dc=example,dc=test',
}), pools.runtime, undefined, {
  ldapAuth: async (username, password) =>
    username === 'ldap.browser@example.test' && password === 'Senha LDAP de teste!'
      ? { uid: 'ldap-browser', email: username, name: 'Servidora LDAP de Teste' }
      : null,
});
await app.register(require('@fastify/static'), { root: resolve('apps/web/dist') });
await app.listen({ host: '127.0.0.1', port: 3981 });
const browser = await chromium.launch({
  headless: true, executablePath: process.env.PRGD_BROWSER_EXECUTABLE,
  args: ['--no-sandbox'],
});

try {
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mobile.route('**/api/session', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), ldapEnabled: false } });
  });
  await mobile.goto(base);
  const ldapTab = mobile.getByRole('tab', { name: 'LDAP', exact: true });
  await ldapTab.waitFor();
  assert.ok(await mobile.getByRole('button', { name: 'Entrar com LDAP', exact: true }).isDisabled());
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await mobile.close();

  const admin = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await admin.goto(base);
  await admin.getByLabel('Conta de desenvolvimento').selectOption({ label: 'Administração PRGD' });
  await admin.getByRole('button', { name: 'Entrar no ambiente de testes' }).click();
  await admin.getByRole('button', { name: 'Acessos e segurança', exact: true }).click();
  await admin.getByRole('button', { name: 'Contas e permissões', exact: true }).click();
  await admin.getByRole('button', { name: 'Nova conta', exact: true }).click();
  await admin.getByRole('heading', { name: 'Nova conta e concessão de permissões' }).waitFor();
  await admin.getByRole('radio', { name: /Criar Conta Padrão/ }).check();
  assert.equal(await admin.getByText('PRGD-0000-PE', { exact: true }).isVisible(), true);
  assert.equal(await admin.getByRole('radio', { name: /Acesso Inicial LDAP/ }).count(), 0);
  assert.equal(await admin.getByRole('radio', { name: /Usuário Padrão \(Sem LDAP\)/ }).isChecked(), true);
  await admin.locator('#u-nome').fill('Pessoa Padrão de Teste');
  await admin.locator('#u-email').fill('padrao.browser@example.test');
  await admin.locator('#u-send-email').uncheck();
  await admin.getByRole('button', { name: 'Conceder acesso' }).click();
  const codeElement = admin.locator('.v4-ap-success-code span');
  await codeElement.waitFor();
  const code = (await codeElement.textContent())?.trim() ?? '';
  assert.match(code, /^PRGD-[A-Z0-9]{4}-[A-Z]{2}$/);

  const person = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await person.goto(base);
  await person.getByRole('tab', { name: 'Padrão' }).click();
  await person.getByRole('button', { name: 'Primeiro acesso com código provisório' }).click();
  await person.locator('#prov-email').fill('padrao.browser@example.test');
  await person.getByPlaceholder('PRGD-0000-PE').fill(code);
  await person.locator('#prov-password').fill('Senha Padrão de Teste 2026!');
  await person.locator('#prov-phone').fill('(81) 99999-0000');
  await person.locator('#prov-affiliation').fill('ATI fictícia');
  await person.getByRole('button', { name: /Validar código e definir senha/ }).click();
  const participantHeading = person.getByRole('heading', { name: 'Eventos públicos e inscrições' });
  await participantHeading.waitFor();
  assert.equal(await person.getByRole('button', { name: 'Contas e permissões' }).count(), 0);
  await person.getByRole('button', { name: 'Sair do sistema' }).click();
  await person.getByRole('tab', { name: 'Padrão' }).click();
  await person.locator('#login-email').fill('padrao.browser@example.test');
  await person.locator('#login-password').fill('Senha Padrão de Teste 2026!');
  await person.getByRole('button', { name: 'Entrar', exact: true }).click();
  await participantHeading.waitFor();

  await admin.getByRole('link', { name: 'Voltar para Acessos e segurança' }).click();
  await admin.getByRole('region', { name: 'Contas e permissões' }).getByRole('button', { name: /Pessoa Padrão de Teste/ }).click();
  await admin.getByRole('button', { name: 'Editar conta' }).click();
  await admin.getByRole('dialog').getByRole('textbox', { name: 'Nome completo' }).fill('Pessoa Editada de Teste');
  await admin.getByRole('button', { name: 'Salvar alterações' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Confirmar', exact: true }).click();
  await admin.getByRole('region', { name: 'Contas e permissões' }).getByRole('button', { name: /Pessoa Editada de Teste/ }).waitFor();
  const ldap = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await ldap.goto(base);
  await ldap.getByLabel('E-mail ou login LDAP', { exact: true }).fill('ldap.browser@example.test');
  await ldap.locator('#ldap-password').fill('Senha LDAP de teste!');
  await ldap.getByRole('button', { name: 'Entrar com LDAP' }).click();
  await ldap.getByRole('heading', { name: 'Bem-vindo ao PRGD! Complete seu cadastro' }).waitFor();
  await ldap.locator('#fa-phone').fill('81999990000');
  await ldap.locator('#fa-job').fill('Analista de TIC');
  await ldap.locator('#fa-org-search').fill('Aurora');
  await ldap.locator('#fa-org').selectOption(ids.aurora);
  await ldap.locator('#fa-sector').selectOption(ids.sectorA);
  await ldap.getByRole('button', { name: 'Concluir cadastro e entrar' }).click();
  await ldap.getByRole('heading', { name: 'Eventos públicos e inscrições' }).waitFor();
  await ldap.reload();
  await ldap.getByRole('heading', { name: 'Eventos públicos e inscrições' }).waitFor();

  await admin.goto(base + '/#setores');
  await admin.getByRole('heading', { name: 'Setores cadastrados' }).waitFor();
  await admin.reload();
  await admin.getByRole('heading', { name: 'Setores cadastrados' }).waitFor();

  await admin.goto(base + '/');
  await admin.getByRole('searchbox', { name: 'Buscar evento, órgão, participante ou alerta DOE' }).fill('Ana Martins');
  await admin.getByRole('region', { name: 'Resultados da busca' })
    .getByRole('button', { name: /Ana Martins/ }).click();
  await admin.getByRole('heading', { name: 'Ana Martins', exact: true }).waitFor();
  assert.match(new URL(admin.url()).hash, /^#participantes\/[0-9a-f-]{36}$/);

  console.log('PASSOU: criação Padrão, perfil compatível, ativação, login por senha, acesso restrito, edição confirmada, primeiro acesso LDAP e links de setores e participantes.');
} finally {
  await browser.close();
  await app.close();
  await pools.close();
}
