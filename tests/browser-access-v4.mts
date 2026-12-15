import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildApp } from '../apps/api/src/app.ts';
import { readConfig } from '../apps/api/src/config.ts';
import { migrate } from '../apps/api/src/db/migrate.ts';
import { seedDevelopment } from '../apps/api/src/db/seed.ts';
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
}), pools.runtime);
await app.register(require('@fastify/static'), { root: resolve('apps/web/dist') });
await app.listen({ host: '127.0.0.1', port: 3981 });
const browser = await chromium.launch({
  headless: true, executablePath: process.env.PRGD_BROWSER_EXECUTABLE,
  args: ['--no-sandbox'],
});

try {
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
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
  console.log('PASSOU: criação Padrão, perfil compatível, ativação, login por senha, acesso restrito e edição confirmada.');
} finally {
  await browser.close();
  await app.close();
  await pools.close();
}
