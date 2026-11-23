import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.js';
import { googleAccount, GOOGLE_ISSUER } from '../apps/api/src/auth/google.js';
import { hashToken } from '../apps/api/src/auth/access.js';
import { createTestPools } from './pglite-pool.js';

void test('Google: cadastro, protocolo e permissões com provedor assinado simulado', async (t) => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  if (!embedded) assert.match(new URL(process.env.DATABASE_URL!).pathname, /_test$/);
  const owner =
    embedded?.owner ??
    new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL });
  await migrate(owner);
  await seedDevelopment(owner);
  await owner.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app')THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$;",
  );
  await owner.query(await readFile('db/roles.sql', 'utf8'));
  const db =
    embedded?.runtime ??
    new Pool({ connectionString: process.env.DATABASE_URL, options: '-c role=prgd_app' });
  const config = readConfig({
    NODE_ENV: 'test',
    AUTH_MODE: 'google',
    OIDC_CLIENT_ID: 'google-test',
    OIDC_CLIENT_SECRET: 'test-only',
    APP_ORIGIN: 'http://localhost:3002',
    DATABASE_URL: 'postgresql://unused@localhost/prgd_test',
  });
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const wrong = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = {
    ...keys.publicKey.export({ format: 'jwk' }),
    kid: 'google-test-key',
    use: 'sig',
    alg: 'RS256',
  };
  const subject = 'test-' + randomUUID();
  const email = 'teste-' + randomUUID() + '@gmail.com';
  let nonce = '',
    challenge = '',
    changes: Record<string, unknown> = {},
    badSignature = false;
  const json = (value: unknown) =>
    new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
  const fetchMock = t.mock.method(globalThis, 'fetch', async (input: any, options: any) => {
    const url = String(input);
    if (url === GOOGLE_ISSUER + '/.well-known/openid-configuration')
      return json({
        issuer: GOOGLE_ISSUER,
        authorization_endpoint: GOOGLE_ISSUER + '/authorize',
        token_endpoint: GOOGLE_ISSUER + '/token',
        jwks_uri: GOOGLE_ISSUER + '/jwks',
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
      });
    if (url === GOOGLE_ISSUER + '/jwks') return json({ keys: [jwk] });
    assert.equal(url, GOOGLE_ISSUER + '/token', 'Não realizar chamadas externas neste teste');
    const body = new URLSearchParams(options.body);
    assert.equal(
      createHash('sha256').update(body.get('code_verifier')!).digest('base64url'),
      challenge,
    );
    assert.equal(body.get('redirect_uri'), 'http://localhost:3002/auth/callback');
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: GOOGLE_ISSUER,
      sub: subject,
      aud: 'google-test',
      iat: now,
      exp: now + 120,
      nonce,
      email,
      email_verified: true,
      name: 'Pessoa Google de teste',
      ...changes,
    };
    const content =
      Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'google-test-key' })).toString('base64url') +
      '.' +
      Buffer.from(JSON.stringify(claims)).toString('base64url');
    const signature = sign(
      'RSA-SHA256',
      Buffer.from(content),
      badSignature ? wrong.privateKey : keys.privateKey,
    ).toString('base64url');
    return json({
      access_token: 'not-stored',
      token_type: 'Bearer',
      expires_in: 120,
      id_token: content + '.' + signature,
    });
  });
  const app = await buildApp(config, db);
  await app.ready();
  const cookieOf = (r: any, name: string) =>
    (Array.isArray(r.headers['set-cookie']) ? r.headers['set-cookie'] : [r.headers['set-cookie']])
      .filter(Boolean)
      .find((s: string) => s.startsWith(name + '='))
      ?.split(';')[0];
  async function begin(session?: string, reauth = false) {
    const r = await app.inject({
      url: '/auth/login' + (reauth ? '?reauth=1' : ''),
      headers: session ? { cookie: session } : {},
    });
    assert.equal(r.statusCode, 302, r.body);
    const u = new URL(r.headers.location!);
    assert.equal(u.searchParams.get('scope'), 'openid profile email');
    assert.equal(u.searchParams.get('prompt'), 'select_account');
    assert.equal(u.searchParams.has('max_age'), false);
    assert.equal(u.searchParams.has('claims'), false);
    nonce = u.searchParams.get('nonce')!;
    challenge = u.searchParams.get('code_challenge')!;
    return {
      cookie: cookieOf(r, 'prgd_login'),
      state: u.searchParams.get('state')!,
      nonce,
      challenge,
    };
  }
  async function finish(f: Awaited<ReturnType<typeof begin>>, session?: string, state = f.state) {
    nonce = f.nonce;
    challenge = f.challenge;
    return app.inject({
      url: '/auth/callback?code=test-code&state=' + state,
      headers: { cookie: [f.cookie, session].filter(Boolean).join('; ') },
    });
  }
  const sessionInfo = async (cookie: string) =>
    (await app.inject({ url: '/api/session', headers: { cookie } })).json();
  async function login() {
    changes = {};
    badSignature = false;
    const r = await finish(await begin());
    assert.equal(r.headers.location, '/', r.body);
    return cookieOf(r, 'prgd_session')!;
  }
  try {
    await t.test('primeiro login registra nome e e-mail sem conceder vínculos', async () => {
      const f = await begin();
      const r = await finish(f);
      assert.equal(r.headers.location, '/');
      const cookie = cookieOf(r, 'prgd_session');
      const s = await sessionInfo(cookie);
      assert.equal(s.authenticated, true);
      assert.equal(s.mfaVerified, false);
      assert.equal(s.person.name, 'Pessoa Google de teste');
      assert.deepEqual(s.memberships, []);
      const profile = (
        await owner.query(
          'SELECT * FROM google_profiles g JOIN identities i ON i.id=g.identity_id WHERE i.subject=$1',
          [subject],
        )
      ).rows[0];
      assert.equal(profile.verified_email, email);
      assert.equal(
        (
          await owner.query(
            "SELECT 1 FROM audit_events WHERE action='account.google_registered' AND resource_id=$1",
            [s.person.id],
          )
        ).rows.length,
        1,
      );
      assert.equal((await app.inject({ url: '/api/contas', headers: { cookie } })).statusCode, 403);
      assert.equal(
        (await app.inject({ url: '/api/eventos', headers: { cookie } })).statusCode,
        403,
      );
      assert.equal((await finish(f)).statusCode, 400);
    });
    await t.test('novo login e novo e-mail mantêm identidade e uma única criação', async () => {
      const id = (await sessionInfo(await login())).person.id;
      changes = { email: 'alterado-' + randomUUID() + '@gmail.com' };
      const r = await finish(await begin());
      assert.equal((await sessionInfo(cookieOf(r, 'prgd_session'))).person.id, id);
      assert.equal(
        (
          await owner.query('SELECT 1 FROM identities WHERE issuer=$1 AND subject=$2', [
            GOOGLE_ISSUER,
            subject,
          ])
        ).rows.length,
        1,
      );
      assert.equal(
        (
          await owner.query(
            "SELECT 1 FROM audit_events WHERE action='account.google_registered' AND resource_id=$1",
            [id],
          )
        ).rows.length,
        1,
      );
    });
    for (const [name, patch, bad] of [
      ['assinatura inválida', {}, true],
      ['emissor errado', { iss: 'https://other.example' }],
      ['destinatário errado', { aud: 'other' }],
      ['nonce errado', { nonce: 'other' }],
      ['token expirado', { exp: 1 }],
      ['e-mail não verificado', { email_verified: false }],
      ['verificação textual', { email_verified: 'true' }],
      ['sem e-mail', { email: null }],
    ] as [string, Record<string, unknown>, boolean?][])
      await t.test(name, async () => {
        changes = patch;
        badSignature = !!bad;
        const r = await finish(await begin());
        assert.equal(r.headers.location, '/?loginError=1');
        assert.equal(cookieOf(r, 'prgd_session'), undefined);
      });
    changes = {};
    badSignature = false;
    await t.test('state errado recusa e consome fluxo', async () => {
      const f = await begin();
      assert.equal((await finish(f, undefined, 'wrong')).headers.location, '/?loginError=1');
      assert.equal((await finish(f)).statusCode, 400);
    });
    await t.test('mesmo e-mail não herda outra identidade ou papel administrativo', async () => {
      changes = { sub: 'other-' + randomUUID(), email };
      const r = await finish(await begin());
      const other = await sessionInfo(cookieOf(r, 'prgd_session'));
      const original = (
        await owner.query('SELECT person_id FROM identities WHERE issuer=$1 AND subject=$2', [
          GOOGLE_ISSUER,
          subject,
        ])
      ).rows[0];
      assert.notEqual(other.person.id, original.person_id);
      assert.deepEqual(other.memberships, []);
    });
    await t.test('primeiros acessos simultâneos não duplicam cadastro', async () => {
      const claims = {
        iss: GOOGLE_ISSUER,
        sub: 'concurrent-' + randomUUID(),
        email,
        email_verified: true,
        name: 'Concorrente',
      };
      const a = await Promise.all([googleAccount(db, claims), googleAccount(db, claims)]);
      assert.equal(a[0].person_id, a[1].person_id);
    });
    await t.test('falha de auditoria desfaz o novo cadastro inteiro', async () => {
      const sub = 'rollback-' + randomUUID();
      const before = Number((await owner.query('SELECT count(*) FROM people')).rows[0].count);
      await owner.query(
        "CREATE FUNCTION google_test_reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='account.google_registered' THEN RAISE EXCEPTION 'test rollback'; END IF; RETURN NEW; END $$; CREATE TRIGGER google_test_reject_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION google_test_reject_audit();",
      );
      try {
        await assert.rejects(
          googleAccount(db, { iss: GOOGLE_ISSUER, sub, email, email_verified: true }),
        );
        assert.equal(
          (
            await owner.query('SELECT 1 FROM identities WHERE issuer=$1 AND subject=$2', [
              GOOGLE_ISSUER,
              sub,
            ])
          ).rows.length,
          0,
        );
        assert.equal(
          Number((await owner.query('SELECT count(*) FROM people')).rows[0].count),
          before,
        );
      } finally {
        await owner.query(
          'DROP TRIGGER google_test_reject_audit ON audit_events; DROP FUNCTION google_test_reject_audit();',
        );
      }
    });
    await t.test('bloqueio e inatividade não são revertidos por novo login', async () => {
      const s = await sessionInfo(await login());
      await owner.query(
        "UPDATE access_accounts SET status='blocked',status_changed_by=$2 WHERE person_id=$1",
        [s.person.id, ids.admin],
      );
      assert.equal((await finish(await begin())).headers.location, '/?loginError=1');
      await owner.query("UPDATE access_accounts SET status='active' WHERE person_id=$1", [
        s.person.id,
      ]);
      await owner.query('UPDATE identities SET active=false WHERE issuer=$1 AND subject=$2', [
        GOOGLE_ISSUER,
        subject,
      ]);
      assert.equal((await finish(await begin())).headers.location, '/?loginError=1');
      await owner.query('UPDATE identities SET active=true WHERE issuer=$1 AND subject=$2', [
        GOOGLE_ISSUER,
        subject,
      ]);
    });
    await t.test(
      'reconfirmação recusa outra conta sem cadastrar a conta desconhecida',
      async () => {
        const s = await login();
        const f = await begin(s, true);
        const alien = 'alien-' + randomUUID();
        changes = { sub: alien };
        assert.equal((await finish(f, s)).headers.location, '/?loginError=1');
        assert.equal(
          (
            await owner.query('SELECT 1 FROM identities WHERE issuer=$1 AND subject=$2', [
              GOOGLE_ISSUER,
              alien,
            ])
          ).rows.length,
          0,
        );
      },
    );
    await t.test('reconfirmação exige sessão original e substitui cookie', async () => {
      const s = await login();
      const f = await begin(s, true);
      const r = await finish(f, s);
      assert.equal(r.headers.location, '/');
      assert.equal((await sessionInfo(s)).authenticated, false);
      assert.equal((await sessionInfo(cookieOf(r, 'prgd_session'))).authenticated, true);
      const s2 = await login();
      const f2 = await begin(s2, true);
      await owner.query('DELETE FROM sessions WHERE token_hash=$1', [hashToken(s2.split('=')[1])]);
      assert.notEqual((await finish(f2, s2)).headers.location, '/');
    });
    await t.test('administrador local encontra cadastro por e-mail e detalhes', async () => {
      const dev = await buildApp(
        readConfig({
          NODE_ENV: 'test',
          AUTH_MODE: 'development',
          DATABASE_URL: 'postgresql://unused@localhost/prgd_test',
        }),
        db,
      );
      try {
        const r = await dev.inject({
          method: 'POST',
          url: '/auth/development',
          headers: { origin: 'http://localhost:5173' },
          payload: { personId: ids.admin },
        });
        const cookie = cookieOf(r, 'prgd_session');
        const list = (
          await dev.inject({
            url: '/api/contas?loginMethod=institutional&q=' + encodeURIComponent(email),
            headers: { cookie },
          })
        ).json();
        assert.ok(
          list.items.some(
            (a: any) => a.google_email === email && a.login_methods.includes('google'),
          ),
        );
        const options = (
          await dev.inject({
            url: '/api/pessoas-acesso?q=' + encodeURIComponent(email),
            headers: { cookie },
          })
        ).json();
        assert.ok(options.items.some((p: any) => p.google_email === email));
        const id = list.items[0].person_id;
        const details = (
          await dev.inject({ url: '/api/contas/' + id, headers: { cookie } })
        ).json();
        assert.equal(details.google_email, email);
        assert.ok(details.google_last_login_at);
        assert.equal((await sessionInfo(cookie)).authenticated, false);
      } finally {
        await dev.close();
      }
    });
  } finally {
    await app.close();
    fetchMock.mock.restore();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});

void test('Google exige credenciais e emissor oficial; produção exige HTTPS', () => {
  const base = {
    DATABASE_URL: 'postgresql://unused@localhost/prgd_test',
    AUTH_MODE: 'google',
    OIDC_CLIENT_ID: 'test',
    OIDC_CLIENT_SECRET: 'test',
  };
  assert.equal(readConfig(base).OIDC_ISSUER, GOOGLE_ISSUER);
  assert.throws(() => readConfig({ ...base, OIDC_ISSUER: 'https://other.example' }));
  assert.throws(() => readConfig({ ...base, OIDC_LOCAL_PILOT: 'true' }));
  assert.throws(() => readConfig({ ...base, OIDC_CLIENT_SECRET: '' }));
  assert.throws(() => readConfig({ ...base, NODE_ENV: 'production' }));
  assert.throws(() => readConfig({ ...base, HOST: '0.0.0.0', APP_ORIGIN: 'http://local.example' }));
  assert.equal(
    readConfig({ ...base, NODE_ENV: 'production', APP_ORIGIN: 'https://prgd.example' }).AUTH_MODE,
    'google',
  );
});
