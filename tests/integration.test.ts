import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { buildApp } from '../apps/api/src/app.js';
import type { FastifyInstance } from 'fastify';
import { createTestPools } from './pglite-pool.js';
const origin = 'http://localhost:5173';
void test('API institucional com PostgreSQL e papel limitado', async (t) => {
  const wasm = process.env.PRGD_WASM_TEST === '1';
  if (!wasm) {
    assert.ok(
      process.env.DATABASE_URL,
      'Configure um banco PostgreSQL exclusivo de testes (nome terminado em _test).',
    );
    for (const value of [process.env.DATABASE_URL, process.env.MIGRATION_DATABASE_URL].filter(
      Boolean,
    ))
      assert.match(
        new URL(value!).pathname,
        /_test$/,
        'A suíte só pode executar contra bancos cujo nome termina em _test.',
      );
  }
  const embedded = wasm ? await createTestPools() : null;
  const owner =
    embedded?.owner ??
    new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL });
  await migrate(owner);
  await seedDevelopment(owner, { legacySectorFixture: true });
  await owner.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app')THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$;",
  );
  await owner.query(await readFile('db/roles.sql', 'utf8'));
  const db =
    embedded?.runtime ??
    new Pool({ connectionString: process.env.DATABASE_URL, options: '-c role=prgd_app', max: 12 });
  const config = readConfig({
    ...process.env,
    DATABASE_URL: process.env.DATABASE_URL || 'postgresql://unused@localhost/prgd_test',
    AUTH_MODE: 'development',
    NODE_ENV: 'test',
    APP_ORIGIN: origin,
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
  async function call(s: Login, path: string, body?: unknown) {
    return app.inject({
      method: body ? 'POST' : 'GET',
      url: path,
      headers: { cookie: s.cookie, origin, 'x-csrf-token': s.csrf },
      ...(body ? { payload: body } : {}),
    });
  }
  const admin = await login(ids.admin),
    a = await login(ids.managerA),
    b = await login(ids.managerB);
  try {
    await t.test('health consulta PostgreSQL e migrações são repetíveis', async () => {
      assert.equal((await app.inject({ url: '/api/health' })).json().database, 'postgresql');
      await migrate(owner);
      assert.equal((await db.query('SELECT current_user')).rows[0].current_user, 'prgd_app');
    });
    await t.test('acesso anônimo e CSRF são recusados', async () => {
      assert.equal((await app.inject({ url: '/api/eventos' })).statusCode, 401);
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/colaboradores',
            headers: { origin, cookie: a.cookie },
            payload: {},
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/context',
            headers: { origin: 'https://outro.example', cookie: a.cookie, 'x-csrf-token': a.csrf },
            payload: {},
          })
        ).statusCode,
        403,
      );
    });
    await t.test('escopo de órgão e público restrito são aplicados na API', async () => {
      const rows = (await call(a, '/api/colaboradores')).json().items;
      assert.ok(rows.length);
      assert.ok(rows.every((x: { organization_id: string }) => x.organization_id === ids.aurora));
      assert.ok(
        !(await call(b, '/api/eventos'))
          .json()
          .items.some((x: { id: string }) => x.id === ids.restrictedEvent),
      );
      assert.equal(
        (
          await call(a, '/api/eventos/' + ids.event + '/inscricoes', {
            participantId: ids.participantB,
            requestKey: randomUUID(),
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await call(admin, '/api/eventos/' + ids.restrictedEvent + '/inscricoes', {
            participantId: ids.participantB,
            requestKey: randomUUID(),
          })
        ).statusCode,
        403,
      );
    });
    await t.test('gestor não pode alterar seu contexto para vínculo alheio', async () => {
      assert.equal(
        (await call(a, '/api/context', { membershipId: ids.membershipB })).statusCode,
        403,
      );
      assert.equal((await call(a, '/api/vinculos')).statusCode, 403);
      assert.equal((await call(a, '/api/auditoria')).statusCode, 403);
    });
    await t.test('setor delegado limita os colaboradores', async () => {
      const s = await login(ids.sectorManager);
      const rows = (await call(s, '/api/colaboradores')).json().items;
      assert.ok(rows.every((x: { sector_id: string }) => x.sector_id === ids.sectorA));
      assert.equal(
        (
          await call(s, '/api/eventos/' + ids.event + '/inscricoes', {
            participantId: ids.participantA2,
            requestKey: randomUUID(),
          })
        ).statusCode,
        403,
      );
    });
    await t.test(
      'cadastro não cria identidade e rejeita promoção e setor incompatível',
      async () => {
        const before = Number((await owner.query('SELECT count(*) FROM identities')).rows[0].count);
        const payload = {
          name: 'Pessoa fictícia',
          email: 'nova@aurora.example',
          organizationId: ids.aurora,
          sectorId: ids.sectorA,
        };
        assert.equal((await call(a, '/api/colaboradores', payload)).statusCode, 200);
        assert.equal(
          Number((await owner.query('SELECT count(*) FROM identities')).rows[0].count),
          before,
        );
        assert.equal((await call(a, '/api/colaboradores', payload)).statusCode, 409);
        assert.equal(
          (await call(a, '/api/colaboradores', { ...payload, role: 'admin' })).statusCode,
          400,
        );
        assert.equal(
          (
            await call(a, '/api/colaboradores', {
              ...payload,
              email: 'outra@aurora.example',
              sectorId: ids.sectorB,
            })
          ).statusCode,
          400,
        );
      },
    );
    await t.test(
      'vínculos têm busca, filtros combinados e paginação estável no servidor',
      async () => {
        const filtered = await call(
          admin,
          '/api/vinculos?q=Rafael&role=manager&organizationId=' +
            ids.aurora +
            '&effectiveStatus=active',
        );
        assert.equal(filtered.statusCode, 200, filtered.body);
        assert.equal(filtered.json().items.length, 1);
        assert.equal(filtered.json().items[0].person_id, ids.managerA);
        assert.equal(filtered.json().items[0].approver_name, 'Administração PRGD');
        const sector = await call(admin, '/api/vinculos?sectorId=' + ids.sectorA);
        assert.equal(sector.json().items[0].person_id, ids.sectorManager);
        const first = (await call(admin, '/api/vinculos?limit=2')).json();
        const second = (
          await call(admin, '/api/vinculos?limit=2&offset=' + first.nextOffset)
        ).json();
        assert.equal(
          new Set([...first.items, ...second.items].map((x: { id: string }) => x.id)).size,
          4,
        );
        assert.equal(
          (await call(admin, '/api/vinculos?effectiveStatus=inventado')).statusCode,
          400,
        );
        assert.equal((await call(a, '/api/pessoas-acesso?q=Administração')).statusCode, 403);
        assert.ok(
          (await call(a, '/api/setores?organizationId=' + ids.horizonte)).json().items.length === 0,
        );
      },
    );
    await t.test(
      'situação efetiva distingue validade, revogação e cadastros inativos',
      async () => {
        const id = randomUUID();
        await owner.query(
          "INSERT INTO memberships(id,person_id,organization_id,sector_id,role,status,approved_by)VALUES($1,$2,$3,$4,'manager','active',$5)",
          [id, ids.pending, ids.aurora, ids.sectorA, ids.admin],
        );
        async function expectStatus(status: string) {
          const r = await call(admin, '/api/vinculos?q=Pessoa%20sem&effectiveStatus=' + status);
          assert.equal(r.statusCode, 200, r.body);
          assert.equal(
            r.json().items.find((x: { id: string }) => x.id === id)?.effective_status,
            status,
          );
          if (status !== 'active')
            assert.ok(
              !(await call(admin, '/api/vinculos?effectiveStatus=active'))
                .json()
                .items.some((x: { id: string }) => x.id === id),
            );
        }
        try {
          await expectStatus('active');
          await owner.query("UPDATE memberships SET status='pending' WHERE id=$1", [id]);
          await expectStatus('pending');
          await owner.query("UPDATE memberships SET status='revoked' WHERE id=$1", [id]);
          await expectStatus('revoked');
          await owner.query(
            "UPDATE memberships SET status='active',valid_from=now()+interval '1 day' WHERE id=$1",
            [id],
          );
          await expectStatus('scheduled');
          await owner.query(
            "UPDATE memberships SET valid_from=now()-interval '2 days',valid_until=now()-interval '1 day' WHERE id=$1",
            [id],
          );
          await expectStatus('expired');
          await owner.query('UPDATE memberships SET valid_until=NULL WHERE id=$1', [id]);
          for (const [table, entity, expected] of [
            ['people', ids.pending, 'person_inactive'],
            ['identities', '30000000-0000-4000-8000-000000000005', 'identity_inactive'],
            ['organizations', ids.aurora, 'organization_inactive'],
            ['sectors', ids.sectorA, 'sector_inactive'],
          ]) {
            await owner.query(`UPDATE ${table} SET active=false WHERE id=$1`, [entity]);
            try {
              await expectStatus(expected);
            } finally {
              await owner.query(`UPDATE ${table} SET active=true WHERE id=$1`, [entity]);
            }
          }
        } finally {
          await owner.query('DELETE FROM memberships WHERE id=$1', [id]);
        }
      },
    );
    await t.test(
      'busca e paginação alcançam identidades depois das primeiras cem opções',
      async () => {
        const created = (
          await owner.query(
            "INSERT INTO people(id,full_name) SELECT gen_random_uuid(),'Pessoa paginada '||lpad(n::text,3,'0') FROM generate_series(1,105) AS n RETURNING id",
          )
        ).rows.map((x) => x.id);
        try {
          await owner.query(
            "INSERT INTO identities(id,person_id,issuer,subject) SELECT gen_random_uuid(),id,'urn:prgd:development','lookup-'||id FROM people WHERE id=ANY($1::uuid[])",
            [created],
          );
          await owner.query('INSERT INTO access_accounts(person_id)SELECT unnest($1::uuid[])', [
            created,
          ]);
          const tail = await call(
            admin,
            '/api/pessoas-acesso?q=Pessoa%20paginada&limit=20&offset=100',
          );
          assert.equal(tail.json().items.length, 5);
          assert.equal(tail.json().nextOffset, null);
          const search = await call(
            admin,
            '/api/pessoas-acesso?q=Pessoa%20paginada%20105&excludeSelf=true',
          );
          assert.equal(search.json().items[0].full_name, 'Pessoa paginada 105');
          assert.equal(
            (await call(admin, '/api/pessoas-acesso?q=Administra&excludeSelf=true')).json().items
              .length,
            0,
          );
        } finally {
          await owner.query('DELETE FROM identities WHERE person_id=ANY($1::uuid[])', [created]);
          await owner.query('DELETE FROM access_accounts WHERE person_id=ANY($1::uuid[])', [
            created,
          ]);
          await owner.query('DELETE FROM people WHERE id=ANY($1::uuid[])', [created]);
        }
      },
    );
    await t.test(
      'concessão recusa autoaprovação, gestor e perfil GRGD sem administração',
      async () => {
        const grant = { personId: ids.admin, organizationId: ids.aurora, role: 'manager' };
        const self = await call(admin, '/api/vinculos', grant);
        assert.equal(self.statusCode, 409);
        assert.equal(self.json().code, 'SELF_APPROVAL_DENIED');
        assert.equal((await call(a, '/api/vinculos', grant)).statusCode, 403);
        const staff = await login(ids.staff);
        assert.equal((await call(staff, '/api/vinculos', grant)).statusCode, 403);
      },
    );
    await t.test(
      'concessões simultâneas não duplicam vínculo e revogação é auditada uma vez',
      async () => {
        const grant = {
          personId: ids.pending,
          organizationId: ids.aurora,
          sectorId: null,
          role: 'manager',
          validUntil: new Date(Date.now() + 86400000).toISOString(),
        };
        const responses = await Promise.all([
          call(admin, '/api/vinculos', grant),
          call(admin, '/api/vinculos', grant),
        ]);
        assert.deepEqual(responses.map((r) => r.statusCode).sort(), [200, 409]);
        assert.equal(
          responses.find((r) => r.statusCode === 409)!.json().code,
          'MEMBERSHIP_DUPLICATE',
        );
        const id = responses.find((r) => r.statusCode === 200)!.json().id;
        const auditRows = (
          await owner.query(
            "SELECT details FROM audit_events WHERE resource_id=$1 AND action='membership.approved'",
            [id],
          )
        ).rows;
        assert.equal(auditRows.length, 1);
        assert.equal(auditRows[0].details.validUntil, grant.validUntil);
        assert.equal((await call(admin, '/api/vinculos/' + id + '/revogar', {})).statusCode, 200);
        assert.equal((await call(admin, '/api/vinculos/' + id + '/revogar', {})).statusCode, 200);
        assert.equal(
          Number(
            (
              await owner.query(
                "SELECT count(*) FROM audit_events WHERE resource_id=$1 AND action='membership.revoked'",
                [id],
              )
            ).rows[0].count,
          ),
          1,
        );
      },
    );
    await t.test('perfis globais não se duplicam por trocar o órgão de referência', async () => {
      const r = await call(admin, '/api/vinculos', {
        personId: ids.staff,
        organizationId: ids.aurora,
        role: 'grgd',
      });
      assert.equal(r.statusCode, 409);
      assert.equal(r.json().code, 'MEMBERSHIP_DUPLICATE');
    });
    await t.test(
      'concessão valida identidade, setor, validade e continuidade administrativa',
      async () => {
        const grant = { personId: ids.pending, organizationId: ids.aurora, role: 'manager' };
        assert.equal(
          (await call(admin, '/api/vinculos', { ...grant, personId: randomUUID() })).statusCode,
          400,
        );
        assert.equal(
          (await call(admin, '/api/vinculos', { ...grant, sectorId: ids.sectorB })).statusCode,
          400,
        );
        assert.equal(
          (
            await call(admin, '/api/vinculos', {
              ...grant,
              validUntil: new Date(Date.now() - 1000).toISOString(),
            })
          ).statusCode,
          400,
        );
        assert.equal(
          (await call(admin, '/api/vinculos', { ...grant, role: 'grgd', sectorId: ids.sectorA }))
            .statusCode,
          400,
        );
        const adminExpiry = await call(admin, '/api/vinculos', {
          ...grant,
          role: 'admin',
          validUntil: new Date(Date.now() + 86400000).toISOString(),
        });
        assert.equal(adminExpiry.json().code, 'ADMIN_EXPIRATION_DENIED');
        const own = (
          await owner.query(
            "SELECT id FROM memberships WHERE person_id=$1 AND role='admin' AND status='active'",
            [ids.admin],
          )
        ).rows[0].id;
        const revoke = await call(admin, '/api/vinculos/' + own + '/revogar', {});
        assert.equal(revoke.statusCode, 409);
        assert.equal(revoke.json().code, 'SELF_REVOCATION_DENIED');
      },
    );
    await t.test('mudanças de permissão exigem autenticação recente no servidor', async () => {
      await owner.query(
        "UPDATE sessions SET authenticated_at=now()-interval '6 minutes' WHERE person_id=$1",
        [ids.admin],
      );
      try {
        const r = await call(admin, '/api/vinculos', {
          personId: ids.pending,
          organizationId: ids.aurora,
          role: 'manager',
        });
        assert.equal(r.statusCode, 428);
        assert.equal(r.json().code, 'REAUTHENTICATION_REQUIRED');
      } finally {
        await owner.query('UPDATE sessions SET authenticated_at=now() WHERE person_id=$1', [
          ids.admin,
        ]);
      }
    });
    await t.test(
      'revogações cruzadas preservam um administrador e revalidam quem esperou',
      async () => {
        const own = (
          await owner.query(
            "SELECT id FROM memberships WHERE person_id=$1 AND role='admin' AND status='active'",
            [ids.admin],
          )
        ).rows[0].id;
        const granted = await call(admin, '/api/vinculos', {
          personId: ids.staff,
          organizationId: ids.ati,
          role: 'admin',
        });
        assert.equal(granted.statusCode, 200, granted.body);
        const otherId = granted.json().id;
        const other = await login(ids.staff);
        assert.equal(
          (await call(other, '/api/context', { membershipId: otherId })).statusCode,
          200,
        );
        try {
          const r = await Promise.all([
            call(admin, '/api/vinculos/' + otherId + '/revogar', {}),
            call(other, '/api/vinculos/' + own + '/revogar', {}),
          ]);
          assert.deepEqual(r.map((x) => x.statusCode).sort(), [200, 403]);
          assert.equal(
            Number(
              (
                await owner.query(
                  "SELECT count(*) FROM memberships WHERE id IN($1,$2) AND status='active'",
                  [own, otherId],
                )
              ).rows[0].count,
            ),
            1,
          );
        } finally {
          await owner.query("UPDATE memberships SET status='active' WHERE id=$1", [own]);
          await owner.query("UPDATE memberships SET status='revoked' WHERE id=$1", [otherId]);
        }
      },
    );
    let eventId: string,
      registrationId: string,
      winner: Login,
      winningParticipant: string,
      requestKey: string;
    await t.test('duas solicitações disputam uma vaga sem ultrapassar a capacidade', async () => {
      const startsAt = new Date(Date.now() + 86400000).toISOString(),
        registrationClosesAt = new Date(Date.now() + 80000000).toISOString(),
        registrationOpensAt = new Date(Date.now() - 10000).toISOString();
      const event = await call(admin, '/api/eventos/publicar', {
        title: 'Concorrência de inscrição',
        description: 'Teste isolado da disputa pela última vaga no banco real.',
        startsAt,
        registrationClosesAt,
        registrationOpensAt,
        capacity: 1,
        location: 'Ambiente de teste',
        audience: 'all',
        responsibleId: ids.staff,
      });
      assert.equal(event.statusCode, 200, event.body);
      eventId = event.json().id;
      const keys = [randomUUID(), randomUUID()];
      const race = await Promise.all([
        call(a, `/api/eventos/${eventId}/inscricoes`, {
          participantId: ids.participantA,
          requestKey: keys[0],
        }),
        call(b, `/api/eventos/${eventId}/inscricoes`, {
          participantId: ids.participantB,
          requestKey: keys[1],
        }),
      ]);
      assert.deepEqual(
        race.map((r) => r.statusCode).sort(),
        [200, 409],
        race.map((r) => r.body).join('\n'),
      );
      const index = race.findIndex((r) => r.statusCode === 200);
      registrationId = race[index].json().id;
      winner = index === 0 ? a : b;
      winningParticipant = index === 0 ? ids.participantA : ids.participantB;
      requestKey = keys[index];
      assert.equal(
        Number(
          (
            await owner.query(
              "SELECT count(*)FROM registrations WHERE event_id=$1 AND status='confirmed'",
              [eventId],
            )
          ).rows[0].count,
        ),
        1,
      );
    });
    await t.test('repetição é idempotente e nova chave não duplica inscrição', async () => {
      const repeated = await call(winner, `/api/eventos/${eventId}/inscricoes`, {
        participantId: winningParticipant,
        requestKey,
      });
      assert.equal(repeated.statusCode, 200);
      assert.equal(repeated.json().id, registrationId);
      assert.equal(repeated.json().replayed, true);
      assert.equal(
        (
          await call(winner, `/api/eventos/${eventId}/inscricoes`, {
            participantId: winningParticipant,
            requestKey: randomUUID(),
          })
        ).statusCode,
        409,
      );
    });
    await t.test('cancelamento preserva histórico e libera vaga', async () => {
      const other = winner === a ? b : a;
      assert.equal(
        (await call(other, `/api/inscricoes/${registrationId}/cancelar`, {})).statusCode,
        403,
      );
      assert.equal(
        (await call(winner, `/api/inscricoes/${registrationId}/cancelar`, {})).statusCode,
        200,
      );
      assert.equal(
        (await owner.query('SELECT status FROM registrations WHERE id=$1', [registrationId]))
          .rows[0].status,
        'cancelled',
      );
      assert.equal(
        (
          await call(winner, `/api/eventos/${eventId}/inscricoes`, {
            participantId: winningParticipant,
            requestKey: randomUUID(),
          })
        ).statusCode,
        200,
      );
    });
    await t.test('exportação respeita escopo e registra ação', async () => {
      const r = await call(a, '/api/inscricoes/exportar', {});
      assert.equal(r.statusCode, 200);
      assert.ok(!r.body.includes('Horizonte'));
      assert.ok(
        Number(
          (
            await owner.query(
              "SELECT count(*) FROM audit_events WHERE action='registrations.exported'",
            )
          ).rows[0].count,
        ) > 0,
      );
    });
    await t.test('falha de auditoria desfaz o cadastro inteiro', async () => {
      await owner.query(
        "CREATE FUNCTION test_reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='participant.created' THEN RAISE EXCEPTION 'Falha proposital do teste'; END IF; RETURN NEW; END; $$; CREATE TRIGGER test_audit_failure BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION test_reject_audit();",
      );
      const count = Number((await owner.query('SELECT count(*) FROM people')).rows[0].count);
      try {
        assert.equal(
          (
            await call(a, '/api/colaboradores', {
              name: 'Cadastro que falhará',
              email: 'falha@aurora.example',
              organizationId: ids.aurora,
              sectorId: ids.sectorA,
            })
          ).statusCode,
          500,
        );
        assert.equal(
          Number((await owner.query('SELECT count(*) FROM people')).rows[0].count),
          count,
        );
      } finally {
        await owner.query(
          'DROP TRIGGER test_audit_failure ON audit_events;DROP FUNCTION test_reject_audit();',
        );
      }
    });
    await t.test('papel da aplicação não altera auditoria nem cria tabelas', async () => {
      await assert.rejects(db.query("UPDATE audit_events SET action='changed'"));
      await assert.rejects(db.query('CREATE TABLE should_not_exist(id integer)'));
    });
    await t.test('conta sem vínculo autentica mas não recebe acesso de negócio', async () => {
      const pending = await login(ids.pending);
      assert.equal((await call(pending, '/api/session')).json().memberships.length, 0);
      assert.equal((await call(pending, '/api/eventos')).statusCode, 403);
    });
    await t.test('revogação de vínculo bloqueia sessão já aberta', async () => {
      await owner.query("UPDATE memberships SET status='revoked' WHERE id=$1", [ids.membershipA]);
      try {
        assert.equal((await call(a, '/api/eventos')).statusCode, 403);
      } finally {
        await owner.query("UPDATE memberships SET status='active' WHERE id=$1", [ids.membershipA]);
      }
    });
    await t.test('sessão expirada ou encerrada é recusada', async () => {
      const exp = await login(ids.staff);
      await owner.query(
        "UPDATE sessions SET expires_at=now()-interval '1 minute' WHERE person_id=$1",
        [ids.staff],
      );
      assert.equal((await call(exp, '/api/eventos')).statusCode, 401);
      const out = await login(ids.managerA);
      assert.equal((await call(out, '/auth/logout', {})).statusCode, 200);
      assert.equal((await call(out, '/api/eventos')).statusCode, 401);
    });
    await t.test('modo fechado recusa login demonstrativo e sessões preexistentes', async () => {
      const locked: FastifyInstance = await buildApp({ ...config, AUTH_MODE: 'disabled' }, db);
      try {
        assert.equal(
          (
            await locked.inject({
              method: 'POST',
              url: '/auth/development',
              headers: { origin },
              payload: { personId: ids.admin },
            })
          ).statusCode,
          404,
        );
        assert.equal(
          (await locked.inject({ url: '/api/eventos', headers: { cookie: admin.cookie } }))
            .statusCode,
          503,
        );
      } finally {
        await locked.close();
      }
    });
    await t.test('produção recusa banco contendo identidades fictícias', async () => {
      await assert.rejects(
        buildApp(
          {
            ...config,
            NODE_ENV: 'production',
            AUTH_MODE: 'oidc',
            APP_ORIGIN: 'https://prgd.example',
          },
          db,
        ),
        /identidades fictícias/,
      );
    });
  } finally {
    await app.close();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});
