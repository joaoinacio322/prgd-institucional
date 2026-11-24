import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import type { FastifyReply } from 'fastify';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.js';
import { createSession } from '../apps/api/src/auth/session.js';
import { hashToken, viewerFor } from '../apps/api/src/auth/access.js';
import { createTestPools } from './pglite-pool.js';

const origin = 'http://localhost:5173';
void test('Contas de acesso e preservação dos dados institucionais', async (t) => {
  const wasm = process.env.PRGD_WASM_TEST === '1';
  if (!wasm) {
    assert.ok(process.env.DATABASE_URL, 'Use banco descartável de testes.');
    for (const url of [process.env.DATABASE_URL, process.env.MIGRATION_DATABASE_URL].filter(
      Boolean,
    ))
      assert.match(
        new URL(url!).pathname,
        /_test$/,
        'A suíte exige banco com nome terminado em _test.',
      );
  }
  const embedded = wasm ? await createTestPools() : null;
  const owner =
    embedded?.owner ??
    new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL });
  const legacyDir = await mkdtemp(join(tmpdir(), 'prgd-migration-'));
  const legacyPerson = randomUUID(),
    legacyIdentity = randomUUID(),
    legacyToken = randomUUID();
  try {
    await writeFile(
      join(legacyDir, '001_initial.sql'),
      await readFile('db/migrations/001_initial.sql'),
    );
    await migrate(owner, legacyDir);
    await owner.query('INSERT INTO people(id,full_name)VALUES($1,$2)', [
      legacyPerson,
      'Pessoa legada de teste',
    ]);
    await owner.query(
      "INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,'urn:prgd:development',$3)",
      [legacyIdentity, legacyPerson, legacyIdentity],
    );
    await owner.query(
      "INSERT INTO sessions(token_hash,person_id,identity_id,csrf_token,expires_at)VALUES($1,$2,$3,'teste',now()+interval '5 minutes')",
      [hashToken(legacyToken), legacyPerson, legacyIdentity],
    );
    await owner.query(
      "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app')THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$;",
    );
    await migrate(owner);
    await seedDevelopment(owner);
    await owner.query(await readFile('db/roles.sql', 'utf8'));
  } finally {
    await rm(legacyDir, { recursive: true, force: true });
  }
  const db =
    embedded?.runtime ??
    new Pool({ connectionString: process.env.DATABASE_URL, options: '-c role=prgd_app', max: 12 });
  const config = readConfig({
    ...process.env,
    NODE_ENV: 'test',
    AUTH_MODE: 'development',
    APP_ORIGIN: origin,
    DATABASE_URL: process.env.DATABASE_URL || 'postgresql://unused@localhost/prgd_test',
  });
  const app = await buildApp(config, db);
  await app.ready();
  type Login = { cookie: string; csrf: string };
  async function login(personId: string): Promise<Login> {
    const r = await app.inject({
      method: 'POST',
      url: '/auth/development',
      headers: { origin },
      payload: { personId },
    });
    assert.equal(r.statusCode, 200, r.body);
    const raw = r.headers['set-cookie'];
    const cookie = (Array.isArray(raw) ? raw[0] : raw)!.split(';')[0];
    const session = await app.inject({ url: '/api/session', headers: { cookie } });
    return { cookie, csrf: session.json().csrfToken };
  }
  async function call(s: Login, path: string, body?: Record<string, unknown>) {
    return app.inject({
      method: body === undefined ? 'GET' : 'POST',
      url: path,
      headers: { cookie: s.cookie, origin, 'x-csrf-token': s.csrf },
      ...(body === undefined ? {} : { payload: body }),
    });
  }
  let admin = await login(ids.admin);
  const createdPeople: string[] = [];
  const associatedPeople: string[] = [];
  async function create(name: string) {
    const r = await call(admin, '/api/contas', { personMode: 'new', name });
    assert.equal(r.statusCode, 200, r.body);
    createdPeople.push(r.json().personId);
    return r.json().personId as string;
  }
  try {
    await t.test('migração preserva conta legada e sessão e pode ser repetida', async () => {
      assert.equal((await viewerFor(db, legacyToken))?.personId, legacyPerson);
      assert.equal(
        (await db.query('SELECT status FROM access_accounts WHERE person_id=$1', [legacyPerson]))
          .rows[0].status,
        'active',
      );
      await migrate(owner);
      const migrationFiles = (await readdir('db/migrations')).filter((name) =>
        /^\d+.*\.sql$/.test(name),
      );
      assert.equal(
        Number((await owner.query('SELECT count(*) FROM schema_migrations')).rows[0].count),
        migrationFiles.length,
      );
    });
    await t.test(
      'GRGD consulta contas; configurações e alterações diretas continuam administrativas',
      async () => {
        const manager = await login(ids.managerA),
          staff = await login(ids.staff);
        for (const path of ['/api/contas/configuracao', '/api/pessoas-sem-conta']) {
          assert.equal((await call(manager, path)).statusCode, 403);
          assert.equal((await call(staff, path)).statusCode, 403);
        }
        const detailPath = '/api/contas/' + ids.admin;
        const staffDetails = await call(staff, detailPath);
        assert.equal(staffDetails.statusCode, 200);
        assert.ok(staffDetails.json().login_methods.includes('development'));
        assert.equal(staffDetails.json().identities, undefined);
        assert.equal((await call(manager, detailPath)).statusCode, 403);
        assert.equal((await call(manager, '/api/contas')).statusCode, 403);
        assert.equal((await call(staff, '/api/contas')).statusCode, 200);
        assert.equal(
          (await call(manager, '/api/contas', { personMode: 'new', name: 'Negado' })).statusCode,
          403,
        );
        assert.equal(
          (await call(staff, '/api/contas/' + ids.managerA + '/bloquear', { reason: 'Tentativa' }))
            .statusCode,
          403,
        );
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: '/api/contas',
              headers: { origin, cookie: admin.cookie },
              payload: { personMode: 'new', name: 'Sem CSRF' },
            })
          ).statusCode,
          403,
        );
        await owner.query(
          "UPDATE sessions SET authenticated_at=now()-interval '6 minutes' WHERE person_id=$1",
          [ids.admin],
        );
        try {
          assert.equal(
            (await call(admin, '/api/contas', { personMode: 'new', name: 'Sem reconfirmação' }))
              .statusCode,
            428,
          );
        } finally {
          await owner.query('UPDATE sessions SET authenticated_at=now() WHERE person_id=$1', [
            ids.admin,
          ]);
        }
      },
    );
    await t.test(
      'nova conta local não cria permissões e aparece somente como conta fictícia',
      async () => {
        const id = await create('Operador novo sem vínculos');
        const r = await call(
          admin,
          '/api/contas?q=Operador%20novo&hasMembership=false&status=active',
        );
        assert.equal(r.json().items[0].person_id, id);
        assert.equal(r.json().items[0].valid_memberships, 0);
        const s = await login(id);
        assert.equal((await call(s, '/api/eventos')).statusCode, 403);
        const details = (await call(admin, '/api/contas/' + id)).json();
        assert.equal(details.identities[0].issuer, 'urn:prgd:development');
        assert.ok(details.identities[0].subject.startsWith('local-'));
        assert.equal(
          (
            await call(admin, '/api/contas', {
              personMode: 'new',
              name: 'Com promoção',
              role: 'admin',
            })
          ).statusCode,
          400,
        );
        assert.equal(
          (
            await call(admin, '/api/contas', {
              personMode: 'new',
              name: 'Sub indevido',
              subject: 'imposto',
            })
          ).statusCode,
          400,
        );
        assert.equal((await call(admin, '/api/contas/' + randomUUID())).statusCode, 404);
      },
    );
    await t.test(
      'associação explícita reaproveita colaborador e recusa conta já existente',
      async () => {
        const person = '60000000-0000-4000-8000-000000000001';
        const before = Number((await owner.query('SELECT count(*) FROM people')).rows[0].count);
        const options = (await call(admin, '/api/pessoas-sem-conta?q=Ana')).json().items;
        assert.equal(options[0].id, person);
        const r = await call(admin, '/api/contas', { personMode: 'existing', personId: person });
        assert.equal(r.statusCode, 200, r.body);
        associatedPeople.push(person);
        assert.equal(
          Number((await owner.query('SELECT count(*) FROM people')).rows[0].count),
          before,
        );
        assert.equal(
          (await owner.query('SELECT person_id FROM participants WHERE id=$1', [ids.participantA]))
            .rows[0].person_id,
          person,
        );
        assert.equal((await call(admin, '/api/pessoas-sem-conta?q=Ana')).json().items.length, 0);
        assert.equal(
          (await call(admin, '/api/contas', { personMode: 'existing', personId: person })).json()
            .code,
          'PERSON_ALREADY_REGISTERED',
        );
        assert.equal(
          (await call(admin, '/api/contas', { personMode: 'existing', personId: ids.admin })).json()
            .code,
          'SELF_ACCOUNT_CHANGE_DENIED',
        );
      },
    );
    await t.test(
      'duas associações simultâneas criam apenas uma conta para o colaborador',
      async () => {
        const person = '60000000-0000-4000-8000-000000000002';
        const body = { personMode: 'existing', personId: person };
        const responses = await Promise.all([
          call(admin, '/api/contas', body),
          call(admin, '/api/contas', body),
        ]);
        assert.deepEqual(responses.map((r) => r.statusCode).sort(), [200, 409]);
        associatedPeople.push(person);
        assert.equal(
          Number(
            (await owner.query('SELECT count(*) FROM identities WHERE person_id=$1', [person]))
              .rows[0].count,
          ),
          1,
        );
      },
    );
    await t.test(
      'bloqueio encerra todas as sessões e reativação não ressuscita sessão ou vínculo revogado',
      async () => {
        const id = await create('Operador bloqueado em teste');
        const memberships = [];
        for (const organizationId of [ids.aurora, ids.horizonte]) {
          const r = await call(admin, '/api/vinculos', {
            personId: id,
            organizationId,
            role: 'manager',
          });
          assert.equal(r.statusCode, 200, r.body);
          memberships.push(r.json().id);
        }
        const first = await login(id),
          second = await login(id);
        await call(first, '/api/context', { membershipId: memberships[0] });
        const participantsBefore = Number(
          (await owner.query('SELECT count(*) FROM participants')).rows[0].count,
        );
        const blocked = await call(admin, '/api/contas/' + id + '/bloquear', {
          reason: 'Afastamento temporário no teste',
        });
        assert.equal(blocked.statusCode, 200, blocked.body);
        assert.equal((await call(first, '/api/eventos')).statusCode, 401);
        assert.equal((await call(second, '/api/eventos')).statusCode, 401);
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: '/auth/development',
              headers: { origin },
              payload: { personId: id },
            })
          ).statusCode,
          403,
        );
        assert.ok(
          !(await app.inject({ url: '/api/session' }))
            .json()
            .developmentUsers.some((u: { id: string }) => u.id === id),
        );
        assert.equal(
          (await call(admin, '/api/contas?status=blocked&q=Operador%20bloqueado')).json().items[0]
            .active_sessions,
          0,
        );
        assert.equal(
          (
            await call(
              admin,
              '/api/vinculos?q=Operador%20bloqueado&effectiveStatus=account_blocked',
            )
          ).json().items.length,
          2,
        );
        assert.equal(
          (await call(admin, '/api/pessoas-acesso?q=Operador%20bloqueado')).json().items.length,
          0,
        );
        assert.equal(
          (
            await call(admin, '/api/vinculos', {
              personId: id,
              organizationId: ids.ati,
              role: 'manager',
            })
          ).statusCode,
          400,
        );
        assert.equal(
          (await call(admin, '/api/contas/' + id + '/bloquear', { reason: 'Repetição' })).json()
            .unchanged,
          true,
        );
        assert.equal(
          Number(
            (
              await owner.query(
                "SELECT count(*) FROM audit_events WHERE resource_id=$1 AND action='account.blocked'",
                [id],
              )
            ).rows[0].count,
          ),
          1,
        );
        await call(admin, '/api/vinculos/' + memberships[0] + '/revogar', {});
        assert.equal(
          (await call(admin, '/api/contas/' + id + '/reativar', { reason: 'Retorno validado' }))
            .statusCode,
          200,
        );
        assert.equal((await call(first, '/api/eventos')).statusCode, 401);
        const fresh = await login(id);
        assert.equal((await call(fresh, '/api/session')).json().memberships.length, 1);
        assert.equal((await call(fresh, '/api/eventos')).statusCode, 200);
        assert.equal(
          (
            await call(admin, '/api/contas/' + id + '/reativar', { reason: 'Repetição de retorno' })
          ).json().unchanged,
          true,
        );
        assert.equal((await call(fresh, '/api/eventos')).statusCode, 200);
        assert.equal(
          Number((await owner.query('SELECT count(*) FROM participants')).rows[0].count),
          participantsBefore,
        );
        assert.equal(
          (await owner.query('SELECT active FROM people WHERE id=$1', [id])).rows[0].active,
          true,
        );
      },
    );
    await t.test('bloquear login do colaborador preserva sua participação em evento', async () => {
      const person = '60000000-0000-4000-8000-000000000001';
      assert.equal(
        (
          await call(admin, '/api/contas/' + person + '/bloquear', {
            reason: 'Login suspenso no teste',
          })
        ).statusCode,
        200,
      );
      const manager = await login(ids.managerA);
      const registration = await call(manager, '/api/eventos/' + ids.event + '/inscricoes', {
        participantId: ids.participantA,
        requestKey: randomUUID(),
      });
      assert.equal(registration.statusCode, 200, registration.body);
      assert.equal(
        (await owner.query('SELECT active FROM people WHERE id=$1', [person])).rows[0].active,
        true,
      );
      assert.equal(
        (await call(manager, '/api/inscricoes/' + registration.json().id + '/cancelar', {}))
          .statusCode,
        200,
      );
    });
    await t.test(
      'retorno de login iniciado antes do bloqueio não cria sessão após reativação',
      async () => {
        const id = await create('Login em trânsito');
        const identity = (await owner.query('SELECT id FROM identities WHERE person_id=$1', [id]))
          .rows[0].id;
        const started = new Date(Date.now() - 60000);
        await call(admin, '/api/contas/' + id + '/bloquear', { reason: 'Interrupção do acesso' });
        await call(admin, '/api/contas/' + id + '/reativar', { reason: 'Novo acesso exigido' });
        let cookieWritten = false;
        const reply = {
          setCookie() {
            cookieWritten = true;
          },
        } as unknown as FastifyReply;
        await assert.rejects(
          createSession(db, reply, config, id, identity, new Date(), undefined, started),
          (e: unknown) => (e as { code: string }).code === 'LOGIN_RESTART_REQUIRED',
        );
        assert.equal(cookieWritten, false);
        assert.equal(
          Number(
            (await owner.query('SELECT count(*) FROM sessions WHERE person_id=$1', [id])).rows[0]
              .count,
          ),
          0,
        );
        assert.ok((await login(id)).cookie);
      },
    );
    await t.test('entrada concorrente com bloqueio não deixa sessão utilizável', async () => {
      const id = await create('Entrada concorrente');
      const [block, entry] = await Promise.all([
        call(admin, '/api/contas/' + id + '/bloquear', { reason: 'Bloqueio concorrente' }),
        app.inject({
          method: 'POST',
          url: '/auth/development',
          headers: { origin },
          payload: { personId: id },
        }),
      ]);
      assert.equal(block.statusCode, 200, block.body);
      assert.ok([200, 403].includes(entry.statusCode), entry.body);
      assert.equal(
        Number(
          (await owner.query('SELECT count(*) FROM sessions WHERE person_id=$1', [id])).rows[0]
            .count,
        ),
        0,
      );
      if (entry.statusCode === 200) {
        const raw = entry.headers['set-cookie'];
        const cookie = (Array.isArray(raw) ? raw[0] : raw)!.split(';')[0];
        assert.equal(
          (await app.inject({ url: '/api/eventos', headers: { cookie } })).statusCode,
          401,
        );
      }
    });
    await t.test('bloqueio próprio é recusado e motivos precisam ser válidos', async () => {
      assert.equal(
        (
          await call(admin, '/api/contas/' + ids.admin + '/bloquear', { reason: 'Própria conta' })
        ).json().code,
        'SELF_ACCOUNT_CHANGE_DENIED',
      );
      const id = await create('Motivos do bloqueio');
      assert.equal(
        (await call(admin, '/api/contas/' + id + '/bloquear', { reason: ' ' })).statusCode,
        400,
      );
      assert.equal(
        (await call(admin, '/api/contas/' + id + '/bloquear', { reason: 'Motivo', role: 'admin' }))
          .statusCode,
        400,
      );
      assert.equal(
        (await call(admin, '/api/contas/' + randomUUID() + '/bloquear', { reason: 'Inexistente' }))
          .statusCode,
        404,
      );
      assert.equal(
        (await owner.query('SELECT status FROM access_accounts WHERE person_id=$1', [id])).rows[0]
          .status,
        'active',
      );
    });
    await t.test('falha de auditoria desfaz pessoa, conta e identidade', async () => {
      await owner.query(
        "CREATE FUNCTION test_account_audit_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='account.created' THEN RAISE EXCEPTION 'Falha de teste'; END IF; RETURN NEW; END; $$; CREATE TRIGGER test_account_audit_failure BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION test_account_audit_fail();",
      );
      const before = Number((await owner.query('SELECT count(*) FROM people')).rows[0].count);
      try {
        assert.equal(
          (await call(admin, '/api/contas', { personMode: 'new', name: 'Cadastro revertido' }))
            .statusCode,
          500,
        );
        assert.equal(
          Number((await owner.query('SELECT count(*) FROM people')).rows[0].count),
          before,
        );
        assert.equal(
          Number(
            (await owner.query("SELECT count(*) FROM people WHERE full_name='Cadastro revertido'"))
              .rows[0].count,
          ),
          0,
        );
      } finally {
        await owner.query(
          'DROP TRIGGER test_account_audit_failure ON audit_events; DROP FUNCTION test_account_audit_fail();',
        );
      }
    });
    await t.test(
      'cadastro OIDC fixa emissor no servidor e não reassocia identidade existente',
      async () => {
        const oidcApp = await buildApp(
          {
            ...config,
            AUTH_MODE: 'oidc',
            OIDC_ISSUER: 'https://identity.ati.example',
            OIDC_CLIENT_ID: 'prgd-test',
            OIDC_CLIENT_SECRET: 'somente-teste',
          },
          db,
        );
        await oidcApp.ready();
        const oidcIdentity = randomUUID();
        await owner.query(
          'INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,$3,$4)',
          [oidcIdentity, ids.admin, 'https://identity.ati.example', oidcIdentity],
        );
        let oidcCookie = '';
        // Fixture de autorização; o protocolo de login é exercitado na suíte OIDC.
        await createSession(
          db,
          {
            setCookie: (name: string, value: string) => {
              oidcCookie = name + '=' + value;
            },
          } as unknown as FastifyReply,
          { ...config, AUTH_MODE: 'oidc' },
          ids.admin,
          oidcIdentity,
          new Date(),
          undefined,
          new Date(),
          'pwd_otp',
        );
        const oidcCsrf = (
          await oidcApp.inject({ url: '/api/session', headers: { cookie: oidcCookie } })
        ).json().csrfToken;
        async function oidcCall(body: Record<string, unknown>) {
          return oidcApp.inject({
            method: 'POST',
            url: '/api/contas',
            headers: { origin, cookie: oidcCookie, 'x-csrf-token': oidcCsrf },
            payload: body,
          });
        }
        try {
          assert.equal(
            (await oidcCall({ personMode: 'new', name: 'Falta identidade' })).json().code,
            'SUBJECT_REQUIRED',
          );
          assert.equal(
            (
              await oidcCall({
                personMode: 'new',
                name: 'Emissor imposto',
                subject: 'algum-id',
                issuer: 'https://outro.example',
              })
            ).statusCode,
            400,
          );
          const subject = 'sub-' + randomUUID();
          const r = await oidcCall({
            personMode: 'new',
            name: 'Identidade institucional de teste',
            subject,
          });
          assert.equal(r.statusCode, 200, r.body);
          createdPeople.push(r.json().personId);
          const identity = (
            await owner.query('SELECT issuer,subject FROM identities WHERE id=$1', [
              r.json().identityId,
            ])
          ).rows[0];
          assert.equal(identity.issuer, 'https://identity.ati.example');
          assert.equal(identity.subject, subject);
          assert.equal(
            (await oidcCall({ personMode: 'new', name: 'Outro nome', subject })).json().code,
            'IDENTITY_ALREADY_REGISTERED',
          );
          assert.equal(
            (
              await owner.query('SELECT person_id FROM identities WHERE issuer=$1 AND subject=$2', [
                identity.issuer,
                subject,
              ])
            ).rows[0].person_id,
            r.json().personId,
          );
        } finally {
          await owner.query('DELETE FROM sessions WHERE identity_id=$1', [oidcIdentity]);
          await owner.query('DELETE FROM identities WHERE id=$1', [oidcIdentity]);
          await oidcApp.close();
        }
      },
    );
    await t.test(
      'bloqueios cruzados de administradores preservam uma administração utilizável',
      async () => {
        const granted = await call(admin, '/api/vinculos', {
          personId: ids.staff,
          organizationId: ids.ati,
          role: 'admin',
        });
        assert.equal(granted.statusCode, 200, granted.body);
        const membership = granted.json().id;
        const other = await login(ids.staff);
        await call(other, '/api/context', { membershipId: membership });
        try {
          const results = await Promise.all([
            call(admin, '/api/contas/' + ids.staff + '/bloquear', {
              reason: 'Revisão pelo administrador A',
            }),
            call(other, '/api/contas/' + ids.admin + '/bloquear', {
              reason: 'Revisão pelo administrador B',
            }),
          ]);
          assert.equal(
            results.filter((r) => r.statusCode === 200).length,
            1,
            results.map((r) => r.body).join('\n'),
          );
          assert.ok(results.some((r) => [401, 403].includes(r.statusCode)));
          assert.equal(
            Number(
              (
                await owner.query(
                  "SELECT count(*) FROM access_accounts WHERE person_id IN($1,$2) AND status='active'",
                  [ids.admin, ids.staff],
                )
              ).rows[0].count,
            ),
            1,
          );
        } finally {
          await owner.query(
            "UPDATE access_accounts SET status='active' WHERE person_id IN($1,$2)",
            [ids.admin, ids.staff],
          );
          await owner.query("UPDATE memberships SET status='revoked' WHERE id=$1", [membership]);
          admin = await login(ids.admin);
        }
      },
    );
    await t.test(
      'papel da aplicação não apaga contas ou altera identidades e auditoria',
      async () => {
        await assert.rejects(
          db.query('DELETE FROM access_accounts WHERE person_id=$1', [ids.pending]),
        );
        await assert.rejects(
          db.query("UPDATE identities SET subject='outro' WHERE person_id=$1", [ids.pending]),
        );
        await assert.rejects(db.query("UPDATE audit_events SET action='falso'"));
      },
    );
  } finally {
    for (const id of [...createdPeople, ...associatedPeople, legacyPerson]) {
      await owner.query('DELETE FROM sessions WHERE person_id=$1', [id]);
      await owner.query('DELETE FROM login_flows WHERE target_person_id=$1', [id]);
      await owner.query('DELETE FROM stakeholders WHERE person_id=$1', [id]);
      await owner.query('DELETE FROM memberships WHERE person_id=$1', [id]);
      await owner.query('DELETE FROM identities WHERE person_id=$1', [id]);
      await owner.query('DELETE FROM access_accounts WHERE person_id=$1', [id]);
      if (!associatedPeople.includes(id)) await owner.query('DELETE FROM people WHERE id=$1', [id]);
    }
    await app.close();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});
