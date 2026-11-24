import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildApp } from '../apps/api/src/app.ts';
import { GOOGLE_ISSUER, googleAccount } from '../apps/api/src/auth/google.ts';
import { readConfig } from '../apps/api/src/config.ts';
import { migrate } from '../apps/api/src/db/migrate.ts';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.ts';
import { createTestPools } from './pglite-pool.ts';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PRGD_BROWSER_PACKAGE || 'playwright');
const pools = await createTestPools();
await migrate(pools.owner);
await seedDevelopment(pools.owner);
await pools.owner.query('CREATE ROLE prgd_app NOLOGIN');
await pools.owner.query(await readFile('db/roles.sql', 'utf8'));
const base = 'http://127.0.0.1:3978';
const sent = new Map<string, string>();
const app = await buildApp(
  readConfig({
    NODE_ENV: 'test',
    AUTH_MODE: 'development',
    APP_ORIGIN: base,
    DATABASE_URL: 'postgresql://unused@localhost/prgd_test',
    PASSWORD_LOGIN: 'true',
    PASSWORD_PEPPER: 'a'.repeat(64),
    SMTP_HOST: 'unused.example',
    SMTP_FROM: 'prgd@example.test',
  }),
  pools.runtime,
  async (email, code) => {
    sent.set(email, code);
  },
);
await app.register(require('@fastify/static'), { root: resolve('apps/web/dist') });
await app.listen({ host: '127.0.0.1', port: 3978 });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PRGD_BROWSER_EXECUTABLE
    ? { executablePath: process.env.PRGD_BROWSER_EXECUTABLE }
    : {}),
});
try {
  const preview = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await preview.route('**/api/session', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), authMode: 'google', passwordLogin: false },
    });
  });
  await preview.goto(base);
  const ldap = preview.getByRole('tab', { name: 'LDAP', exact: true });
  const standard = preview.getByRole('tab', { name: 'Padrão', exact: true });
  await ldap.waitFor();
  assert.equal(await preview.getByRole('tab').count(), 2);
  const [ldapBox, standardBox] = await Promise.all([ldap.boundingBox(), standard.boundingBox()]);
  assert.ok(ldapBox && standardBox && ldapBox.y === standardBox.y && ldapBox.x < standardBox.x);
  assert.equal(await ldap.getAttribute('aria-selected'), 'true');
  await preview.getByRole('link', { name: 'Entrar com Google', exact: true }).waitFor();
  await ldap.focus();
  await ldap.press('ArrowRight');
  assert.equal(await standard.getAttribute('aria-selected'), 'true');
  assert.equal(
    await preview.getByRole('link', { name: 'Entrar com Google', exact: true }).count(),
    0,
  );
  assert.ok(await preview.getByRole('textbox', { name: 'E-mail', exact: true }).isDisabled());
  assert.ok(await preview.getByRole('button', { name: 'Entrar', exact: true }).isDisabled());
  await ldap.click();
  await preview.getByRole('link', { name: 'Entrar com Google', exact: true }).waitFor();
  assert.ok(
    await preview.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  );
  await preview.close();

  const staff = await browser.newPage();
  await staff.goto(base);
  await staff
    .getByLabel('Conta de desenvolvimento')
    .selectOption({ label: 'Marina — equipe GRGD' });
  await staff.getByRole('button', { name: 'Entrar no ambiente de testes' }).click();
  await staff.getByRole('button', { name: 'Acessos e segurança', exact: true }).click();
  await staff.getByRole('button', { name: 'Contas de acesso', exact: true }).click();
  await staff.getByRole('button', { name: 'Criar usuário padrão', exact: true }).click();
  const dialog = staff.getByRole('dialog', { name: 'Criar usuário padrão' });
  const email = 'prgd.convite.ficticio@gmail.com';
  await dialog.getByLabel('Nome completo').fill('Pessoa convidada fictícia');
  await dialog.getByLabel('E-mail').fill(email);
  await dialog.getByRole('button', { name: 'Enviar convite' }).click();
  await staff.getByText('Convite enviado por e-mail.', { exact: true }).waitFor();
  await staff.getByLabel('Tipo de login', { exact: true }).selectOption('password');
  const row = staff.getByRole('row').filter({ hasText: 'Pessoa convidada fictícia' });
  await row.getByText('Conta PRGD · ' + email, { exact: true }).waitFor();
  await googleAccount(pools.runtime, {
    iss: GOOGLE_ISSUER,
    sub: 'google-ficticio-teste-de-vinculo',
    email,
    email_verified: true,
  });
  await row.getByRole('button', { name: 'Detalhes', exact: true }).click();
  const details = staff.getByRole('dialog', { name: 'Detalhes da conta de acesso' });
  await details.getByRole('heading', { name: 'Formas de acesso' }).waitFor();
  await details.getByText('Institucional · Google em homologação', { exact: true }).waitFor();
  await details.getByText('Padrão · E-mail e senha', { exact: true }).waitFor();
  assert.equal(await row.count(), 1);
  await details.getByRole('button', { name: 'Fechar', exact: true }).click();
  await row.getByRole('button', { name: 'Monitorar como stakeholder' }).click();
  const monitor = staff.getByRole('dialog', { name: 'Monitorar como stakeholder' });
  await monitor.getByLabel('Buscar por nome').fill('Aurora');
  await monitor.getByLabel('Selecionar órgão', { exact: true }).selectOption(ids.aurora);
  await monitor.getByRole('button', { name: 'Incluir no monitoramento' }).click();
  await staff.getByText('Pessoa incluída em Stakeholders.', { exact: true }).waitFor();
  await staff.getByRole('button', { name: 'Órgãos', exact: true }).click();
  await staff.getByRole('button', { name: 'Stakeholders', exact: true }).click();
  const stakeholder = staff.getByRole('row').filter({ hasText: 'Pessoa convidada fictícia' });
  await stakeholder.getByRole('button', { name: 'Conceder Gestor de TIC' }).waitFor();
  await stakeholder.getByRole('button', { name: 'Solicitar alteração de perfil' }).waitFor();

  const guest = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await guest.goto(base);
  await guest.getByRole('tab', { name: 'Padrão', exact: true }).click();
  await guest.getByRole('button', { name: 'Primeiro acesso com código provisório' }).click();
  const form = guest.getByRole('region', { name: 'Conta PRGD' });
  await form.getByLabel('E-mail', { exact: true }).fill(email);
  await form.getByLabel('Código provisório').fill(sent.get(email)!);
  await form.getByLabel('Nova senha', { exact: false }).fill('Senha fictícia para a demonstração');
  await form.getByLabel('Telefone').fill('81999990000');
  await form.getByLabel('Empresa ou órgão').fill('Órgão Aurora');
  await form.getByRole('button', { name: 'Ativar minha conta' }).click();
  await guest.getByRole('heading', { name: 'Eventos públicos', exact: true }).waitFor();
  assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await stakeholder.getByRole('button', { name: 'Conceder Gestor de TIC' }).click();
  await staff.getByRole('button', { name: 'Confirmar concessão', exact: true }).click();
  await stakeholder.getByText('Gestor de TIC', { exact: true }).waitFor();
  const admin = await browser.newPage();
  await admin.goto(base);
  await admin.getByLabel('Conta de desenvolvimento').selectOption({ label: 'Administração PRGD' });
  await admin.getByRole('button', { name: 'Entrar no ambiente de testes' }).click();
  await admin.getByRole('button', { name: 'Acessos e segurança', exact: true }).click();
  await admin.getByRole('button', { name: 'Contas de acesso', exact: true }).click();
  const original = 'duplicata-original@example.test';
  const sameEmail = 'prgd.duplicata.ficticia@gmail.com';
  await admin.getByRole('button', { name: 'Criar usuário padrão', exact: true }).click();
  const createDuplicate = admin.getByRole('dialog', { name: 'Criar usuário padrão' });
  await createDuplicate.getByLabel('Nome completo').fill('Conta por senha duplicada');
  await createDuplicate.getByLabel('E-mail').fill(original);
  await createDuplicate.getByRole('button', { name: 'Enviar convite' }).click();
  await admin.getByText('Convite enviado por e-mail.', { exact: true }).waitFor();
  await googleAccount(pools.runtime, {
    iss: GOOGLE_ISSUER,
    sub: 'google-ficticio-duplicidade-anterior',
    email: sameEmail,
    email_verified: true,
    name: 'Conta institucional preservada',
  });
  await pools.owner.query('UPDATE password_accounts SET email=$1 WHERE email=$2', [
    sameEmail,
    original,
  ]);
  await pools.owner.query(
    `INSERT INTO participants(id,person_id,organization_id,sector_id,work_email)
      SELECT $1,person_id,$2,$3,email FROM password_accounts WHERE email=$4`,
    [randomUUID(), ids.aurora, ids.sectorA, sameEmail],
  );
  await admin.getByLabel('Buscar conta por nome ou e-mail').fill(sameEmail);
  const kept = admin.getByRole('row').filter({ hasText: 'Conta por senha duplicada' });
  const duplicate = admin.getByRole('row').filter({ hasText: 'Conta institucional preservada' });
  await duplicate.getByRole('button', { name: 'Detalhes', exact: true }).click();
  const review = admin.getByRole('dialog', { name: 'Detalhes da conta de acesso' });
  await review.getByText('Unificar contas com o mesmo e-mail', { exact: true }).click();
  await review.getByText('cadastro de participante', { exact: true }).waitFor();
  await review.getByLabel('Confirmei que as contas são da mesma pessoa').check();
  await review.getByLabel('Motivo da unificação').fill('Titularidade fictícia conferida');
  await review.getByRole('button', { name: 'Confirmar unificação' }).click();
  await admin.getByText('Contas unificadas.', { exact: false }).waitFor();
  await duplicate.waitFor({ state: 'detached' });
  await kept
    .getByText('Institucional (homologação) · Google · ' + sameEmail, { exact: true })
    .waitFor();
  console.log('PASSOU: convite, primeiro acesso, stakeholder e unificação de contas no navegador.');
} finally {
  await browser.close();
  await app.close();
  await pools.close();
}
