/** QA descartável: dois hostnames HTTPS, Nginx institucional reproduzido e provedor OIDC fictício. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:https';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, writeFile, chmod, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { tmpdir, networkInterfaces } from 'node:os';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { buildApp } from '../apps/api/src/app.ts';
import { readConfig } from '../apps/api/src/config.ts';
import { migrate } from '../apps/api/src/db/migrate.ts';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.ts';
import { createTestPools } from './pglite-pool.ts';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PRGD_BROWSER_PACKAGE || 'playwright');
const root = resolve('.');
const output = await mkdtemp(resolve(tmpdir(), 'prgd-institutional-'));
const name = 'prgd-qa-' + randomUUID().slice(0, 8);
const env = { ...process.env };
for (const key of [
  'DOCKER_HOST',
  'DOCKER_CONTEXT',
  'DOCKER_TLS',
  'DOCKER_TLS_VERIFY',
  'DOCKER_CERT_PATH',
])
  delete env[key];
const docker = (...args: string[]) =>
  execFileSync('docker', ['--host=unix:///var/run/docker.sock', ...args], {
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
const webOrigin = 'https://web.prgd.localhost',
  apiOrigin = 'https://api.prgd.localhost';
const pools = await createTestPools();
let app: Awaited<ReturnType<typeof buildApp>> | undefined;
let browser: any;
let provider: ReturnType<typeof createServer> | undefined;
try {
  for (const invalid of [
    '',
    'http://api.prgd.localhost',
    'https://api.prgd.localhost/path',
    'https://user:secret@api.prgd.localhost',
    'https://api.prgd.localhost\nalert(1)',
  ]) {
    assert.throws(() =>
      docker(
        'run',
        '--rm',
        '-e',
        'API_BASE_URL=' + invalid,
        '-v',
        root +
          '/docs/gitlab/prgd-web/docker-entrypoint.d/40-prgd-config.sh:/docker-entrypoint.d/40-prgd-config.sh:ro',
        'nginx:1.27.4',
      ),
    );
  }
  console.log(
    'Aprovado: imagem WEB recusa configuração ausente, HTTP, caminho, credenciais e injeção por quebra de linha.',
  );
  await mkdir(output + '/certs');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-keyout',
      output + '/certs/prgd_tls.key',
      '-out',
      output + '/certs/prgd_tls.crt',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost,IP:127.0.0.1,DNS:web.prgd.localhost,DNS:api.prgd.localhost',
    ],
    { stdio: 'ignore' },
  );
  const cert = await readFile(output + '/certs/prgd_tls.crt', 'utf8');
  setDefaultCACertificates([...getCACertificates('default'), cert]);
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...keys.publicKey.export({ format: 'jwk' }), kid: 'qa', use: 'sig', alg: 'RS256' };
  let issuer = '';
  const flows = new Map<string, { nonce: string; redirect: string; challenge: string }>();
  provider = createServer(
    { cert, key: await readFile(output + '/certs/prgd_tls.key') },
    async (req, res) => {
      const url = new URL(req.url!, issuer);
      res.setHeader('Content-Type', 'application/json');
      if (url.pathname === '/.well-known/openid-configuration')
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
      if (url.pathname === '/jwks') return res.end(JSON.stringify({ keys: [jwk] }));
      if (url.pathname === '/authorize') {
        const redirect = url.searchParams.get('redirect_uri')!;
        assert.equal(redirect, apiOrigin + '/auth/callback');
        const code = randomUUID();
        flows.set(code, {
          redirect,
          nonce: url.searchParams.get('nonce')!,
          challenge: url.searchParams.get('code_challenge')!,
        });
        const target = new URL(redirect);
        target.searchParams.set('code', code);
        target.searchParams.set('state', url.searchParams.get('state')!);
        res.writeHead(302, { Location: target.href });
        return res.end();
      }
      if (url.pathname === '/token') {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const body = new URLSearchParams(raw),
          flow = flows.get(body.get('code')!);
        assert.ok(flow);
        flows.delete(body.get('code')!);
        assert.equal(body.get('redirect_uri'), flow.redirect);
        const { createHash } = await import('node:crypto');
        assert.equal(
          createHash('sha256').update(body.get('code_verifier')!).digest('base64url'),
          flow.challenge,
        );
        const now = Math.floor(Date.now() / 1000);
        const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'qa' })).toString(
          'base64url',
        );
        const payload = Buffer.from(
          JSON.stringify({
            iss: issuer,
            sub: 'qa-admin',
            aud: 'prgd-qa',
            iat: now,
            exp: now + 120,
            nonce: flow.nonce,
            auth_time: now,
            amr: ['pwd', 'otp'],
          }),
        ).toString('base64url');
        const unsigned = header + '.' + payload;
        return res.end(
          JSON.stringify({
            access_token: 'qa-only',
            token_type: 'Bearer',
            expires_in: 120,
            id_token:
              unsigned +
              '.' +
              sign('RSA-SHA256', Buffer.from(unsigned), keys.privateKey).toString('base64url'),
          }),
        );
      }
      res.statusCode = 404;
      res.end('{}');
    },
  );
  await new Promise<void>((resolve) => provider!.listen(0, '127.0.0.1', resolve));
  const address = provider.address();
  assert.ok(address && typeof address === 'object');
  issuer = 'https://127.0.0.1:' + address.port;
  await migrate(pools.owner);
  await seedDevelopment(pools.owner);
  await pools.owner.query('CREATE ROLE prgd_app NOLOGIN');
  await pools.owner.query(await readFile('db/roles.sql', 'utf8'));
  await pools.owner.query(
    'INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,$3,$4)',
    [randomUUID(), ids.admin, issuer, 'qa-admin'],
  );
  app = await buildApp(
    readConfig({
      NODE_ENV: 'test',
      HOST: '0.0.0.0',
      APP_ORIGIN: webOrigin,
      PRGD_API_SITE_MAIN_PUBLIC_HOST: 'api.prgd.localhost',
      AUTH_MODE: 'oidc',
      OIDC_ISSUER: issuer,
      OIDC_CLIENT_ID: 'prgd-qa',
      OIDC_CLIENT_SECRET: 'qa-only',
      DATABASE_URL: 'postgresql://unused@localhost/prgd_proxy_test',
    }),
    pools.runtime,
  );
  await app.listen({ host: '0.0.0.0', port: 0 });
  const apiAddress = app.server.address();
  assert.ok(apiAddress && typeof apiAddress === 'object');
  await cp(root + '/apps/web/dist', output + '/html', { recursive: true });
  // O ambiente Cloud usa umask restritiva; apenas os arquivos públicos precisam ser legíveis pelo worker Nginx.
  async function publicFiles(path: string) {
    await chmod(path, 0o755);
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const target = path + '/' + entry.name;
      if (entry.isDirectory()) await publicFiles(target);
      else await chmod(target, 0o644);
    }
  }
  await publicFiles(output + '/html');
  await cp(root + '/tests/fixtures/institutional-nginx', output + '/include', { recursive: true });
  await mkdir(output + '/templates');
  await cp(output + '/include/default.conf.template', output + '/templates/default.conf.template');
  await writeFile(
    output + '/include/upstream_prgd.conf',
    `upstream prgd_web { hash $upstream_hash_ref consistent; keepalive 16; server ${name}-web:3000; }\nupstream prgd_api { hash $upstream_hash_ref consistent; keepalive 16; server ${
      process.env.PRGD_QA_API_HOST ||
      Object.values(networkInterfaces())
        .flat()
        .find((address) => address?.family === 'IPv4' && !address.internal)?.address ||
      'host.docker.internal'
    }:${apiAddress.port}; }\n`,
  );
  docker('network', 'create', name);
  docker(
    'run',
    '-d',
    '--name',
    name + '-web',
    '--network',
    name,
    '-e',
    'API_BASE_URL=' + apiOrigin,
    '-v',
    output + '/html:/usr/share/nginx/html',
    '-v',
    root + '/docs/gitlab/prgd-web/nginx/default.conf:/etc/nginx/conf.d/default.conf:ro',
    '-v',
    root +
      '/docs/gitlab/prgd-web/docker-entrypoint.d/40-prgd-config.sh:/docker-entrypoint.d/40-prgd-config.sh:ro',
    'nginx:1.27.4',
  );
  docker(
    'run',
    '-d',
    '--name',
    name + '-proxy',
    '--network',
    name,
    '--add-host',
    'host.docker.internal:host-gateway',
    '-p',
    '127.0.0.1:443:443',
    '-e',
    'PRGD_WEB_SITE_MAIN_PUBLIC_HOST=web.prgd.localhost',
    '-e',
    'PRGD_API_SITE_MAIN_PUBLIC_HOST=api.prgd.localhost',
    '-v',
    output + '/templates:/etc/nginx/templates:ro',
    '-v',
    output + '/include:/etc/nginx/conf_include:ro',
    '-v',
    output + '/certs:/etc/nginx/certs:ro',
    'nginx:1.27.4',
  );
  // Conexões somente a nomes locais mapeados para loopback; certificado descartável de QA.
  browser = await chromium.launch({
    headless: true,
    args: [
      '--host-resolver-rules=MAP web.prgd.localhost 127.0.0.1, MAP api.prgd.localhost 127.0.0.1',
    ],
    ...(process.env.PRGD_BROWSER_EXECUTABLE
      ? { executablePath: process.env.PRGD_BROWSER_EXECUTABLE }
      : {}),
  });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await page.goto(webOrigin, { waitUntil: 'networkidle' });
  const post = () =>
    page.evaluate(async (api) => {
      try {
        return (
          await fetch(api + '/auth/logout', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'qa-invalid' },
            body: '{}',
          })
        ).status;
      } catch {
        return 'cors-blocked';
      }
    }, apiOrigin);
  assert.equal(await post(), 'cors-blocked');
  console.log('Confirmado no Chromium: preflight original com curingas bloqueia POST autenticado.');
  await cp(
    root + '/docs/gitlab/prgd-nginx/revisao-arquitetura/location_cors_common.conf',
    output + '/include/location_cors_common.conf',
  );
  docker('exec', name + '-proxy', 'nginx', '-t');
  docker('exec', name + '-proxy', 'nginx', '-s', 'reload');
  // Espera o recarregamento do worker, limitada e sem acessar serviços externos.
  await page.waitForTimeout(1000);
  assert.equal(await post(), 401);
  const jsErrors: string[] = [];
  page.on('pageerror', (error: Error) => jsErrors.push(error.message));
  await page.reload();
  const login = page.getByRole('link', {
    name: 'Entrar com identidade institucional',
    exact: true,
  });
  const diagnostic = await context.request.get('https://127.0.0.1/api/session', {
    headers: { Host: 'api.prgd.localhost', Origin: webOrigin, Cookie: '' },
  });
  console.log(
    'QA primeira leitura API:',
    diagnostic.status(),
    'CORS:',
    diagnostic.headers()['access-control-allow-origin'] || 'ausente',
  );
  try {
    await login.waitFor();
  } catch (error) {
    console.log('Tela QA:', (await page.locator('body').innerText()).slice(0, 450));
    await page.screenshot({ path: output + '/failure.png' });
    throw error;
  }
  assert.equal(await login.getAttribute('href'), apiOrigin + '/auth/login');
  await login.click();
  await page.waitForURL(webOrigin + '/');
  await page.getByRole('button', { name: 'Sair do sistema' }).waitFor();
  const session = await page.evaluate(
    async (api) => (await fetch(api + '/api/session', { credentials: 'include' })).json(),
    apiOrigin,
  );
  assert.equal(session.authenticated, true);
  assert.equal(session.person.id, ids.admin);
  const cookies = await context.cookies(apiOrigin);
  const sessionCookie = cookies.find((cookie: any) => cookie.name === 'prgd_session');
  assert.ok(sessionCookie);
  assert.equal(sessionCookie.domain, 'api.prgd.localhost');
  assert.equal(sessionCookie.httpOnly, true);
  // NODE_ENV=test não usa Secure no cookie; não representa autenticação de produção homologada.
  assert.equal(await post(), 403); // Sessão válida continua exigindo CSRF correto.
  const blocked = await app.inject({
    method: 'POST',
    url: '/auth/logout',
    headers: {
      origin: 'https://other.prgd.test',
      cookie: 'prgd_session=' + sessionCookie.value,
      'x-csrf-token': session.csrfToken,
    },
    payload: {},
  });
  assert.equal(blocked.statusCode, 403);
  assert.equal(blocked.json().code, 'ORIGIN_DENIED');
  const forbiddenCors = await context.request.fetch('https://127.0.0.1/auth/logout', {
    method: 'OPTIONS',
    headers: {
      Host: 'api.prgd.localhost',
      Origin: 'https://other.prgd.test',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,x-csrf-token',
    },
  });
  assert.equal(forbiddenCors.status(), 200);
  assert.equal(forbiddenCors.headers()['access-control-allow-origin'], undefined);
  await page.screenshot({ path: output + '/two-hosts.png', fullPage: true });
  await page.getByRole('button', { name: 'Sair do sistema' }).click();
  await page
    .getByRole('link', { name: 'Entrar com identidade institucional', exact: true })
    .waitFor();
  assert.equal(
    (
      await page.evaluate(
        async (api) => (await fetch(api + '/api/session', { credentials: 'include' })).json(),
        apiOrigin,
      )
    ).authenticated,
    false,
  );
  assert.deepEqual(jsErrors, []);
  // Fallback SPA é do servidor WEB, e os caminhos da API não são servidos como HTML.
  const direct = await context.request.get('https://127.0.0.1/pagina-de-teste', {
    headers: { Host: 'web.prgd.localhost' },
  });
  assert.equal(direct.status(), 200);
  assert.match(await direct.text(), /<div id="root">/);
  assert.equal(
    (
      await context.request.get('https://127.0.0.1/api/session', {
        headers: { Host: 'web.prgd.localhost' },
      })
    ).status(),
    404,
  );
  const runtime = await context.request.get('https://127.0.0.1/prgd-config.js', {
    headers: { Host: 'web.prgd.localhost' },
  });
  assert.equal(runtime.headers()['cache-control'], 'no-store');
  console.log(
    'Aprovado: dois hosts, configuração em execução, OIDC assinado fictício com PKCE, cookies, CSRF, origem indevida, logout e acesso direto SPA.',
  );
  console.log('Evidência local: ' + output + '/two-hosts.png');
} finally {
  await browser?.close();
  for (const suffix of ['-proxy', '-web']) {
    try {
      docker('rm', '-fv', name + suffix);
    } catch {}
  }
  try {
    docker('network', 'rm', name);
  } catch {}
  await app?.close();
  await new Promise<void>((resolve) => (provider ? provider.close(() => resolve()) : resolve()));
  await pools.close();
  await rm(output + '/certs', { recursive: true, force: true });
}
