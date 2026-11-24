import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import nodemailer, { type SendMailOptions } from 'nodemailer';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';

void test('convite por senha, primeiro acesso e coexistência com a identidade existente', async (t) => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  const url = process.env.DATABASE_URL ?? 'postgresql://unused@localhost/prgd_test';
  if (!embedded) assert.match(new URL(url).pathname, /_test$/);
  const owner = embedded?.owner ?? new Pool({ connectionString: url });
  await migrate(owner);
  await seedDevelopment(owner);
  await owner.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$",
  );
  await owner.query(await readFile('db/roles.sql', 'utf8'));
  const db = embedded?.runtime ?? new Pool({ connectionString: url, options: '-c role=prgd_app' });
  const origin = 'http://localhost:5173';
  const sent = new Map<string, string>();
  const messages = new Map<string, SendMailOptions>();
  t.mock.method(nodemailer, 'createTransport', () => ({
    async sendMail(message: SendMailOptions) {
      const to = String(message.to);
      if (to.startsWith('falha')) throw Error('Transporte simulado indisponível');
      const code = String(message.text).match(/^Seu código provisório: (\d{8})$/m)?.[1];
      assert.ok(code);
      sent.set(to, code);
      messages.set(to, message);
      return { accepted: [to] };
    },
  }));
  const app = await buildApp(
    readConfig({
      NODE_ENV: 'test',
      AUTH_MODE: 'development',
      APP_ORIGIN: origin,
      DATABASE_URL: url,
      PASSWORD_LOGIN: 'true',
      PASSWORD_PEPPER: 'b'.repeat(64),
      SMTP_HOST: 'unused.example',
      SMTP_FROM: 'prgd@example.test',
    }),
    db,
  );
  function cookie(r: { headers: { 'set-cookie'?: string | string[] } }) {
    const value = r.headers['set-cookie'];
    return (Array.isArray(value) ? value[0] : value)!.split(';')[0];
  }
  async function session(cookie: string) {
    return (await app.inject({ url: '/api/session', headers: { cookie } })).json();
  }
  async function existing(personId: string) {
    const r = await post('/auth/development', { personId });
    assert.equal(r.statusCode, 200, r.body);
    const key = cookie(r);
    return { cookie: key, 'x-csrf-token': (await session(key)).csrfToken as string };
  }
  const post = (url: string, payload: object, headers = {}) =>
    app.inject({ method: 'POST', url, payload, headers: { origin, ...headers } });
  try {
    const staff = await existing(ids.staff);
    const manager = await existing(ids.managerA);
    const email = randomUUID() + '@example.test';
    const invite = { mode: 'new', name: 'Pessoa fictícia com convite', email };
    const path = '/api/contas/convites';
    assert.equal((await post(path, invite)).statusCode, 401);
    assert.equal((await post(path, invite, manager)).statusCode, 403);
    assert.equal((await post(path, invite, { cookie: staff.cookie })).statusCode, 403);
    const delivery = await post(path, invite, staff);
    assert.equal(delivery.statusCode, 201, delivery.body);
    const personId = delivery.json().personId;
    assert.deepEqual(Object.keys(delivery.json()), ['personId']);
    const code = sent.get(email)!;
    assert.match(code, /^\d{8}$/);
    const message = messages.get(email)!;
    assert.equal(message.subject, 'Convite para o primeiro acesso ao PRGD');
    assert.equal(message.from, 'prgd@example.test');
    assert.match(String(message.text), /Na aba Padrão, escolha Primeiro acesso/);
    assert.ok(String(message.text).split('\n').includes(origin));
    assert.match(
      String(message.text),
      /GERÊNCIA DE RELACIONAMENTO DO GOVERNO DIGITAL \/ ATI - PE$/,
    );

    assert.equal(
      (await post(path, { ...invite, email: email.toUpperCase() }, staff)).statusCode,
      409,
    );
    assert.equal((await post('/auth/senha', { email, password: code })).statusCode, 401);
    const monitored = await post(
      '/api/stakeholders',
      {
        personMode: 'existing',
        personId,
        organizationId: ids.aurora,
      },
      staff,
    );
    assert.equal(monitored.statusCode, 201, monitored.body);
    const activation = {
      email,
      code,
      password: 'Senha definitiva fictícia',
      phone: '(81) 99999-0000',
      affiliation: 'Órgão fictício',
    };
    assert.equal(
      (await post('/auth/primeiro-acesso', activation, { origin: 'https://fora.example' }))
        .statusCode,
      403,
    );
    const attempts = await Promise.all([
      post('/auth/primeiro-acesso', activation),
      post('/auth/primeiro-acesso', activation),
    ]);
    assert.deepEqual(
      attempts.map((r) => r.statusCode).sort(),
      [200, 401],
      attempts.map((r) => r.body).join('\n'),
    );
    const key = cookie(attempts.find((r) => r.statusCode === 200)!);
    const user = await session(key);
    assert.equal(user.person.id, personId);
    assert.deepEqual(user.memberships, []);
    assert.equal(user.mfaVerified, false);
    assert.equal(
      (await app.inject({ url: '/api/meu-cadastro', headers: { cookie: key } })).json().firstAccess
        .affiliation,
      activation.affiliation,
    );
    assert.equal((await post(path, { mode: 'resend', personId }, staff)).statusCode, 409);
    const regular = await post('/auth/senha', { email, password: activation.password });
    assert.equal(regular.statusCode, 200, regular.body);
    assert.equal(
      (await app.inject({ url: '/auth/login?reauth=1', headers: { cookie: key } })).headers
        .location,
      '/?reconfirmar=1',
    );
    assert.equal(
      (
        await post(
          '/auth/senha',
          { email, password: activation.password, reauth: true },
          { cookie: key },
        )
      ).statusCode,
      200,
    );
    const pendingEmail = randomUUID() + '@example.test';
    const pending = await post(path, { ...invite, email: pendingEmail }, staff);
    assert.equal(pending.statusCode, 201, pending.body);
    const badCode = sent.get(pendingEmail) === '00000000' ? '00000001' : '00000000';
    for (let attempt = 0; attempt < 5; attempt++) {
      assert.equal(
        (
          await post('/auth/primeiro-acesso', {
            ...activation,
            email: pendingEmail,
            code: badCode,
          })
        ).statusCode,
        401,
      );
    }
    assert.equal(
      (
        await post('/auth/primeiro-acesso', {
          ...activation,
          email: pendingEmail,
          code: sent.get(pendingEmail),
        })
      ).statusCode,
      401,
    );
    const renewed = await post(path, { mode: 'resend', personId: pending.json().personId }, staff);
    assert.equal(renewed.statusCode, 201, renewed.body);
    assert.equal(
      (
        await post('/auth/primeiro-acesso', {
          ...activation,
          email: pendingEmail,
          code: sent.get(pendingEmail),
        })
      ).statusCode,
      200,
    );
    const failedEmail = 'falha-' + randomUUID() + '@example.test';
    assert.equal((await post(path, { ...invite, email: failedEmail }, staff)).statusCode, 502);
    assert.equal(
      (await owner.query('SELECT 1 FROM password_accounts WHERE email=$1', [failedEmail])).rows
        .length,
      0,
    );
  } finally {
    await app.close();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});
