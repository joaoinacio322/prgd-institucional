import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateKeyPairSync, sign, randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.js';
import type { FastifyReply } from 'fastify';
import { createSession } from '../apps/api/src/auth/session.js';
import { hashToken } from '../apps/api/src/auth/access.js';
import { createTestPools } from './pglite-pool.js';

/** Emissor assinado simulado para adversários do protocolo. Não substitui o teste TOTP real. */
const oidcScenario = (separated: boolean) => async (t: TestContext) => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  if (!embedded) assert.match(new URL(process.env.DATABASE_URL!).pathname, /_test$/);
  const owner =
    embedded?.owner ??
    new Pool({
      connectionString: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL,
    });
  await migrate(owner);
  await seedDevelopment(owner);
  await owner.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app')THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$;",
  );
  await owner.query(await readFile('db/roles.sql', 'utf8'));
  const db =
    embedded?.runtime ??
    new Pool({ connectionString: process.env.DATABASE_URL, options: '-c role=prgd_app' });
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const wrongKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = {
    ...keys.publicKey.export({ format: 'jwk' }),
    kid: 'test-key',
    use: 'sig',
    alg: 'RS256',
  };
  let nonce = '',
    challenge = '',
    issuer = '',
    changes: Record<string, unknown> = {},
    badSignature = false;
  const server = createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/.well-known/openid-configuration')
      return res.end(
        JSON.stringify({
          issuer,
          authorization_endpoint: issuer + '/authorize',
          token_endpoint: issuer + '/token',
          jwks_uri: issuer + '/jwks',
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
          token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
        }),
      );
    if (req.url === '/jwks') return res.end(JSON.stringify({ keys: [jwk] }));
    if (req.url === '/token') {
      let raw = '';
      for await (const data of req) raw += data;
      const body = new URLSearchParams(raw);
      assert.equal(
        createHash('sha256').update(body.get('code_verifier')!).digest('base64url'),
        challenge,
      );
      assert.ok(req.headers.authorization || body.get('client_secret') === 'test-only-secret');
      assert.equal(
        body.get('redirect_uri'),
        separated ? 'https://localhost/auth/callback' : 'http://127.0.0.1:3001/auth/callback',
      );
      const now = Math.floor(Date.now() / 1000);
      const claims = {
        iss: issuer,
        sub: 'admin-sub',
        aud: 'prgd-test',
        iat: now,
        exp: now + 120,
        nonce,
        auth_time: now,
        amr: ['pwd', 'otp'],
        ...changes,
      };
      const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test-key' })).toString(
        'base64url',
      );
      const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
      const content = header + '.' + payload;
      const signature = sign(
        'RSA-SHA256',
        Buffer.from(content),
        badSignature ? wrongKeys.privateKey : keys.privateKey,
      ).toString('base64url');
      return res.end(
        JSON.stringify({
          access_token: 'opaque-test-only',
          token_type: 'Bearer',
          expires_in: 120,
          id_token: content + '.' + signature,
        }),
      );
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  issuer = 'http://127.0.0.1:' + address.port;
  const identity = randomUUID(),
    otherIdentity = randomUUID();
  await owner.query(
    'INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,$3,$4),($5,$6,$3,$7)',
    [identity, ids.admin, issuer, 'admin-sub', otherIdentity, ids.managerA, 'other-sub'],
  );
  const config = readConfig({
    NODE_ENV: 'test',
    AUTH_MODE: 'oidc',
    OIDC_LOCAL_PILOT: 'true',
    OIDC_ISSUER: issuer,
    OIDC_CLIENT_ID: 'prgd-test',
    OIDC_CLIENT_SECRET: 'test-only-secret',
    APP_ORIGIN: separated ? 'https://localhost:3001' : 'http://127.0.0.1:3001',
    ...(separated ? { PRGD_API_SITE_MAIN_PUBLIC_HOST: 'localhost' } : {}),
    DATABASE_URL: 'postgresql://unused@localhost/prgd_test',
  });
  const home = separated ? 'https://localhost:3001/' : '/';
  const app = await buildApp(config, db);
  await app.ready();
  const cookieOf = (r: any, name: string) =>
    (Array.isArray(r.headers['set-cookie']) ? r.headers['set-cookie'] : [r.headers['set-cookie']])
      .filter(Boolean)
      .find((x: string) => x.startsWith(name + '='))
      ?.split(';')[0];
  async function begin(session?: string, reauth = false) {
    const r = await app.inject({
      url: '/auth/login' + (reauth ? '?reauth=1' : ''),
      headers: session ? { cookie: session } : {},
    });
    assert.equal(r.statusCode, 302, r.body);
    const url = new URL(r.headers.location!);
    assert.equal(
      url.searchParams.get('redirect_uri'),
      separated ? 'https://localhost/auth/callback' : 'http://127.0.0.1:3001/auth/callback',
    );
    assert.equal(url.searchParams.get('prompt'), 'login');
    assert.equal(url.searchParams.get('max_age'), '0');
    nonce = url.searchParams.get('nonce')!;
    challenge = url.searchParams.get('code_challenge')!;
    return {
      cookie: cookieOf(r, 'prgd_login'),
      state: url.searchParams.get('state')!,
      nonce,
      challenge,
    };
  }
  async function finish(
    flow: { cookie: string; state: string; nonce: string; challenge: string },
    session?: string,
    state = flow.state,
  ) {
    nonce = flow.nonce;
    challenge = flow.challenge;
    return app.inject({
      url: '/auth/callback?code=test-code&state=' + state,
      headers: { cookie: [flow.cookie, session].filter(Boolean).join('; ') },
    });
  }
  async function login() {
    changes = {};
    badSignature = false;
    const r = await finish(await begin());
    assert.equal(r.headers.location, home, r.body);
    return cookieOf(r, 'prgd_session')!;
  }
  try {
    await t.test(
      'ID token assinado e dois fatores criam sessão; fluxo é de uso único',
      async () => {
        const flow = await begin();
        const r = await finish(flow);
        assert.equal(r.headers.location, home);
        const s = (
          await app.inject({
            url: '/api/session',
            headers: { cookie: cookieOf(r, 'prgd_session') },
          })
        ).json();
        assert.equal(s.mfaVerified, true);
        assert.equal(s.person.id, ids.admin);
        assert.equal((await finish(flow)).statusCode, 400);
      },
    );
    const rejects: [string, Record<string, unknown>, boolean?][] = [
      ['assinatura de outra chave', {}, true],
      ['emissor errado', { iss: 'https://outro.example' }],
      ['destinatário errado', { aud: 'other-client' }],
      ['nonce errado', { nonce: 'other-nonce' }],
      ['ID token expirado', { exp: 1 }],
      ['somente senha', { amr: ['pwd'] }],
      ['somente OTP', { amr: ['otp'] }],
      ['amr malformado', { amr: 'pwd otp' }],
      ['sem métodos', { amr: null }],
      ['autenticação antiga', { auth_time: 1 }],
      ['autenticação futura', { auth_time: Math.floor(Date.now() / 1000) + 600 }],
      ['identidade não cadastrada', { sub: 'unknown-sub' }],
    ];
    for (const [name, claims, bad] of rejects)
      await t.test(name, async () => {
        changes = claims;
        badSignature = !!bad;
        const r = await finish(await begin());
        assert.ok(r.headers.location!.startsWith(home + '?loginError='));
        assert.equal(cookieOf(r, 'prgd_session'), undefined);
      });
    changes = {};
    badSignature = false;
    await t.test('state errado recusa e consome fluxo', async () => {
      const f = await begin();
      assert.equal(
        (await finish(f, undefined, 'wrong-state')).headers.location,
        home + '?loginError=1',
      );
      assert.equal((await finish(f)).statusCode, 400);
    });
    await t.test('conta bloqueada não cria sessão mesmo com MFA', async () => {
      await owner.query(
        "UPDATE access_accounts SET status='blocked',status_changed_by=person_id WHERE person_id=$1",
        [ids.managerA],
      );
      try {
        changes = { sub: 'other-sub' };
        const r = await finish(await begin());
        assert.equal(r.headers.location, home + '?loginError=1');
      } finally {
        await owner.query("UPDATE access_accounts SET status='active' WHERE person_id=$1", [
          ids.managerA,
        ]);
        changes = {};
      }
    });
    await t.test('reconfirmação recusa troca de conta', async () => {
      const s = await login();
      const f = await begin(s, true);
      changes = { sub: 'other-sub' };
      assert.equal((await finish(f, s)).headers.location, home + '?loginError=1');
    });
    await t.test('reconfirmação recusa troca de sessão da mesma pessoa', async () => {
      const s = await login();
      const f = await begin(s, true);
      const s2 = await login();
      assert.equal((await finish(f, s2)).headers.location, home + '?loginError=1');
    });
    await t.test('reconfirmação correta renova sessão e invalida anterior', async () => {
      const s = await login();
      const f = await begin(s, true);
      const r = await finish(f, s);
      assert.equal(r.headers.location, home);
      assert.equal(
        (await app.inject({ url: '/api/session', headers: { cookie: s } })).json().authenticated,
        false,
      );
      assert.equal(
        (
          await app.inject({
            url: '/api/session',
            headers: { cookie: cookieOf(r, 'prgd_session') },
          })
        ).json().mfaVerified,
        true,
      );
    });
    await t.test(
      'sessão revogada entre conferência e gravação não ressuscita na reconfirmação',
      async () => {
        const session = await login();
        const token = session.split('=')[1];
        await owner.query('DELETE FROM sessions WHERE token_hash=$1', [hashToken(token)]);
        await assert.rejects(
          createSession(
            db,
            {
              setCookie: () => {
                throw Error('Não deve gravar cookie');
              },
            } as unknown as FastifyReply,
            config,
            ids.admin,
            identity,
            new Date(),
            token,
            new Date(),
            'pwd_otp',
            true,
          ),
          { code: 'REAUTH_SESSION_ENDED' },
        );
      },
    );
    await t.test('sessão legada ou demonstrativa não passa por login institucional', async () => {
      const s = await login();
      await owner.query("UPDATE sessions SET auth_assurance='legacy' WHERE token_hash=$1", [
        hashToken(s.split('=')[1]),
      ]);
      assert.equal(
        (await app.inject({ url: '/api/session', headers: { cookie: s } })).json().authenticated,
        false,
      );
    });
  } finally {
    await app.close();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    await owner.query('DELETE FROM login_flows WHERE target_identity_id IN($1,$2)', [
      identity,
      otherIdentity,
    ]);
    await owner.query('DELETE FROM sessions WHERE identity_id IN($1,$2)', [
      identity,
      otherIdentity,
    ]);
    await owner.query('DELETE FROM identities WHERE id IN($1,$2)', [identity, otherIdentity]);
    await db.end();
    await owner.end();
    await embedded?.close();
  }
};

for (const separated of [false, true])
  void test(
    `OIDC valida criptografia, fatores, conta e reconfirmação (${separated ? 'origens separadas' : 'mesma origem'})`,
    oidcScenario(separated),
  );
