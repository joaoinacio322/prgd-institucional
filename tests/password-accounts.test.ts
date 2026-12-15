import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import nodemailer, { type SendMailOptions } from 'nodemailer';
import { buildApp } from '../apps/api/src/app.js';
import { GOOGLE_ISSUER, googleAccount } from '../apps/api/src/auth/google.js';
import { institutionalAccount } from '../apps/api/src/auth/institutional-account.js';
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
      const code = String(message.text).match(/^Seu código provisório: (PRGD-[A-Z0-9]{4}-[A-Z]{2})$/m)?.[1];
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
    assert.match(code, /^PRGD-[A-Z0-9]{4}-[A-Z]{2}$/);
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
    const ldapIssuer = 'https://ldap.example.test';
    const get = (url: string, headers = {}) => app.inject({ url, headers });
    const gmail = () => randomUUID() + '@gmail.com';
    const googleClaims = (address: string) => ({
      iss: GOOGLE_ISSUER,
      sub: randomUUID(),
      email: address,
      email_verified: true,
    });
    const ldapClaims = (address: string) => ({
      iss: ldapIssuer,
      sub: randomUUID(),
      email: address,
      email_verified: true,
    });
    await t.test('primeiro login institucional bloqueia convite duplicado', async () => {
      for (const [address, provision] of [
        [gmail(), (address: string) => googleAccount(db, googleClaims(address))],
        [
          randomUUID() + '@example.test',
          (address: string) => institutionalAccount(db, ldapIssuer, ldapClaims(address), true),
        ],
      ] as const) {
        const institutional = await provision(address);
        const response = await post(path, { ...invite, email: address.toUpperCase() }, staff);
        assert.equal(response.statusCode, 409, response.body);
        assert.match(response.body, /Já existe uma conta com login institucional/);
        assert.equal(sent.has(address), false);
        const search = (await get('/api/contas?q=' + encodeURIComponent(address), staff)).json();
        assert.deepEqual(
          search.items.map((a: { person_id: string }) => a.person_id),
          [institutional.person_id],
        );
      }
    });
    await t.test(
      'conta padrão recebe a identidade Google sem mudar de pessoa ou de perfil',
      async () => {
        const address = gmail();
        const provisioned = await post(path, { ...invite, email: address }, staff);
        assert.equal(provisioned.statusCode, 201, provisioned.body);
        const id = provisioned.json().personId;
        const claims = googleClaims(address.toUpperCase());
        const logins = await Promise.all([googleAccount(db, claims), googleAccount(db, claims)]);
        assert.ok(logins.every((identity) => identity.person_id === id));
        assert.equal(logins[0].id, logins[1].id);
        const admin = await existing(ids.admin);
        const profile = '/api/contas/' + id;
        const current = (await get(profile + '/permissoes', admin)).json();
        const updated = await post(
          profile + '/perfil',
          {
            expectedVersion: current.version,
            reason: 'Autorização fictícia',
            proposal: { profile: 'grgd', organizationId: ids.aurora },
          },
          admin,
        );
        assert.equal(updated.statusCode, 200, updated.body);
        assert.equal((await googleAccount(db, claims)).person_id, id);
        const detail = (await get(profile, staff)).json();
        assert.equal(detail.person_id, id);
        assert.deepEqual(detail.login_methods, ['google', 'password']);
        assert.deepEqual(detail.access_profiles, ['grgd']);
        assert.equal(detail.google_email, address);
        assert.equal(detail.password_email, address);
        assert.equal(detail.duplicate_login_email, false);
        assert.equal(detail.identities, undefined);
        assert.equal((await get(profile, manager)).statusCode, 403);
        assert.equal(
          (
            await owner.query(
              "SELECT 1 FROM audit_events WHERE action='account.google_linked' AND resource_id=$1",
              [id],
            )
          ).rows.length,
          1,
        );
        await assert.rejects(googleAccount(db, googleClaims(address)), {
          code: 'ACCOUNT_LINK_REVIEW',
        });
      },
    );
    await t.test('LDAP exige e-mail verificado e preserva bloqueio da conta padrão', async () => {
      const address = randomUUID() + '@example.test';
      const provisioned = await post(path, { ...invite, email: address }, staff);
      assert.equal(provisioned.statusCode, 201, provisioned.body);
      const id = provisioned.json().personId;
      const claims = ldapClaims(address);
      await assert.rejects(
        institutionalAccount(db, ldapIssuer, { ...claims, email_verified: false }, true),
        { code: 'ACCOUNT_LINK_REVIEW' },
      );
      await assert.rejects(googleAccount(db, googleClaims(address)), {
        code: 'ACCOUNT_LINK_REVIEW',
      });
      const admin = await existing(ids.admin);
      const account = '/api/contas/' + id;
      assert.equal(
        (await post(account + '/bloquear', { reason: 'Bloqueio fictício' }, admin)).statusCode,
        200,
      );
      await assert.rejects(institutionalAccount(db, ldapIssuer, claims, true), {
        code: 'ACCOUNT_BLOCKED',
      });
      assert.equal(
        (await post(account + '/reativar', { reason: 'Retorno fictício' }, admin)).statusCode,
        200,
      );
      assert.equal((await institutionalAccount(db, ldapIssuer, claims, true)).person_id, id);
      const detail = (await get('/api/contas/' + id, staff)).json();
      assert.deepEqual(detail.login_methods, ['institutional', 'password']);
      assert.equal(detail.institutional_email, address);
    });
    await t.test(
      'corrida entre primeiro login Google e convite deixa apenas uma pessoa',
      async () => {
        const address = gmail();
        const [institutional, provisioned] = await Promise.all([
          googleAccount(db, googleClaims(address)),
          post(path, { ...invite, email: address }, staff),
        ]);
        assert.ok([201, 409].includes(provisioned.statusCode), provisioned.body);
        if (provisioned.statusCode === 201) {
          assert.equal(provisioned.json().personId, institutional.person_id);
        }
        const result = (await get('/api/contas?q=' + encodeURIComponent(address), staff)).json();
        assert.deepEqual(
          result.items.map((a: { person_id: string }) => a.person_id),
          [institutional.person_id],
        );
      },
    );
    await t.test(
      'admin pode unificar uma duplicata legada após conferência explícita',
      async () => {
        const address = gmail();
        const claims = googleClaims(address);
        const institutional = await googleAccount(db, claims);
        const legacyAddress = gmail();
        const other = await post(path, { ...invite, email: legacyAddress }, staff);
        assert.equal(other.statusCode, 201, other.body);
        const id = other.json().personId;
        const activated = await post('/auth/primeiro-acesso', {
          ...activation,
          email: legacyAddress,
          code: sent.get(legacyAddress),
        });
        assert.equal(activated.statusCode, 200, activated.body);
        await owner.query('UPDATE password_accounts SET email=$1 WHERE person_id=$2', [
          address,
          id,
        ]);
        assert.notEqual(id, institutional.person_id);
        assert.equal((await googleAccount(db, claims)).person_id, institutional.person_id);
        for (const person of [id, institutional.person_id]) {
          const detail = (await get('/api/contas/' + person, staff)).json();
          assert.equal(detail.duplicate_login_email, true);
          assert.equal(detail.consolidation, undefined);
        }
        const admin = await existing(ids.admin);
        const detail = (await get('/api/contas/' + id, admin)).json();
        assert.equal(detail.consolidation.targetId, institutional.person_id);
        const operation = '/api/contas/' + id + '/unificar';
        const payload = {
          targetId: institutional.person_id,
          keepId: institutional.person_id,
          reason: 'Titularidade conferida em homologação',
          confirmed: true,
        };
        assert.equal((await post(operation, payload, staff)).statusCode, 403);
        assert.equal((await post(operation, payload, { cookie: admin.cookie })).statusCode, 403);
        assert.equal(
          (await post(operation, { ...payload, confirmed: false }, admin)).statusCode,
          400,
        );
        const another = await googleAccount(db, googleClaims(gmail()));
        assert.equal(
          (await post(operation, { ...payload, targetId: another.person_id }, admin)).statusCode,
          409,
        );
        const participant = randomUUID();
        await owner.query(
          'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email) VALUES($1,$2,$3,$4,$5)',
          [participant, id, ids.aurora, ids.sectorA, address],
        );
        assert.equal((await post(operation, payload, admin)).statusCode, 409);
        await owner.query('DELETE FROM participants WHERE id=$1', [participant]);
        const responses = await Promise.all([
          post(operation, payload, admin),
          post(operation, payload, admin),
        ]);
        assert.deepEqual(
          responses.map((r) => r.statusCode).sort(),
          [200, 409],
          responses.map((r) => r.body).join('\n'),
        );
        const updated = (await get('/api/contas/' + institutional.person_id, staff)).json();
        assert.deepEqual(updated.login_methods, ['google', 'password']);
        assert.equal(updated.duplicate_login_email, false);
        const listed = (await get('/api/contas?q=' + encodeURIComponent(address), staff)).json();
        assert.deepEqual(
          listed.items.map((a: { person_id: string }) => a.person_id),
          [institutional.person_id],
        );
        assert.equal((await session(cookie(activated))).authenticated, false);
        const login = await post('/auth/senha', { email: address, password: activation.password });
        assert.equal(login.statusCode, 200, login.body);
        assert.equal((await session(cookie(login))).person.id, institutional.person_id);
        const archive = (
          await owner.query(
            'SELECT consolidated_into,status FROM access_accounts WHERE person_id=$1',
            [id],
          )
        ).rows[0];
        assert.deepEqual(archive, {
          consolidated_into: institutional.person_id,
          status: 'blocked',
        });
        const audit = await owner.query(
          "SELECT details FROM audit_events WHERE action='account.consolidated' AND resource_id=$1",
          [institutional.person_id],
        );
        assert.equal(audit.rows.length, 1);
        assert.equal(audit.rows[0].details.sourceId, id);
      },
    );
    await t.test('unificação preserva a conta por senha quando ela já tem dados', async () => {
      const address = gmail();
      const claims = googleClaims(address);
      const institutional = await googleAccount(db, claims);
      const legacyAddress = gmail();
      const other = await post(path, { ...invite, email: legacyAddress }, staff);
      assert.equal(other.statusCode, 201, other.body);
      const id = other.json().personId;
      await owner.query('UPDATE password_accounts SET email=$1 WHERE person_id=$2', [address, id]);
      const registrationData = randomUUID();
      await owner.query(
        'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email) VALUES($1,$2,$3,$4,$5)',
        [registrationData, id, ids.aurora, ids.sectorA, address],
      );
      const admin = await existing(ids.admin);
      const operation = '/api/contas/' + id + '/unificar';
      const payload = {
        targetId: institutional.person_id,
        keepId: id,
        reason: 'Cadastro do participante preservado',
        confirmed: true,
      };
      const details = (await get('/api/contas/' + institutional.person_id, admin)).json();
      assert.equal(details.consolidation.keepId, id);
      assert.deepEqual(details.consolidation.sourceData, ['cadastro de participante']);
      const mismatch = await post(
        operation,
        { ...payload, keepId: institutional.person_id },
        admin,
      );
      assert.equal(mismatch.statusCode, 409, mismatch.body);
      assert.match(mismatch.body, /conta a preservar mudou/);
      const secondParticipant = randomUUID();
      await owner.query(
        'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email) VALUES($1,$2,$3,$4,$5)',
        [secondParticipant, institutional.person_id, ids.aurora, ids.sectorA, gmail()],
      );
      const refused = await post(operation, payload, admin);
      assert.equal(refused.statusCode, 409, refused.body);
      assert.match(refused.body, /As duas contas têm dados próprios/);
      await owner.query('DELETE FROM participants WHERE id=$1', [secondParticipant]);
      const merged = await post(operation, payload, admin);
      assert.equal(merged.statusCode, 200, merged.body);
      assert.equal(merged.json().personId, id);
      assert.equal((await googleAccount(db, claims)).person_id, id);
      assert.deepEqual((await get('/api/contas/' + id, admin)).json().login_methods, [
        'google',
        'password',
      ]);
      assert.equal(
        (await owner.query('SELECT person_id FROM participants WHERE id=$1', [registrationData]))
          .rows[0].person_id,
        id,
      );
    });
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
