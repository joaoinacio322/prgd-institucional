import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import type { FastifyReply } from 'fastify';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.js';
import { hashToken } from '../apps/api/src/auth/access.js';
import { createSession } from '../apps/api/src/auth/session.js';
import { createTestPools } from './pglite-pool.js';
const origin = 'http://localhost:5173';
void test('Renovação, sessões e histórico administrativo', async (t) => {
  const wasm = process.env.PRGD_WASM_TEST === '1';
  if (!wasm) {
    assert.ok(process.env.DATABASE_URL);
    for (const url of [process.env.DATABASE_URL, process.env.MIGRATION_DATABASE_URL].filter(
      Boolean,
    ))
      assert.match(new URL(url!).pathname, /_test$/);
  }
  const embedded = wasm ? await createTestPools() : null;
  const owner =
    embedded?.owner ??
    new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL });
  await migrate(owner);
  await seedDevelopment(owner);
  await owner.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$;",
  );
  await owner.query(await readFile('db/roles.sql', 'utf8'));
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
  type Login = { cookie: string; csrf: string; personId: string; token: string };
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
    const s = await app.inject({ url: '/api/session', headers: { cookie } });
    return { personId, cookie, csrf: s.json().csrfToken, token: cookie.split('=')[1] };
  }
  function call(s: Login, url: string, body?: Record<string, unknown>) {
    return app.inject({
      method: body === undefined ? 'GET' : 'POST',
      url,
      headers: { origin, cookie: s.cookie, 'x-csrf-token': s.csrf },
      ...(body === undefined ? {} : { payload: body }),
    });
  }
  const admin = await login(ids.admin),
    manager = await login(ids.managerA),
    staff = await login(ids.staff);
  const people: string[] = [];
  const future = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
  async function target() {
    const r = await call(admin, '/api/contas', {
      personMode: 'new',
      name: 'Pessoa de teste ' + randomUUID(),
    });
    assert.equal(r.statusCode, 200, r.body);
    people.push(r.json().personId);
    return r.json().personId as string;
  }
  async function grant(personId: string, end: string | null = future(3)) {
    const r = await call(admin, '/api/vinculos', {
      personId,
      organizationId: ids.aurora,
      role: 'manager',
      validUntil: end,
    });
    assert.equal(r.statusCode, 200, r.body);
    return r.json().id as string;
  }
  async function row(id: string) {
    return (await owner.query('SELECT * FROM memberships WHERE id=$1', [id])).rows[0];
  }
  async function renew(id: string, old: string, end = future(9), extra = {}) {
    return call(admin, '/api/vinculos/' + id + '/renovar', {
      expectedValidUntil: old,
      validUntil: end,
      reason: 'Designação renovada para o piloto',
      ...extra,
    });
  }
  const ownId = async (s: Login) =>
    (await call(s, '/api/sessoes?limit=100'))
      .json()
      .items.find((x: { is_current: boolean }) => x.is_current).id as string;
  try {
    await t.test(
      'migração cria identificadores públicos inclusive para sessões anteriores',
      async () => {
        const records = (await owner.query('SELECT id FROM sessions')).rows;
        assert.ok(records.length);
        assert.ok(records.every((r) => /^[0-9a-f-]{36}$/.test(r.id)));
        assert.equal(new Set(records.map((r) => r.id)).size, records.length);
        await migrate(owner);
        assert.equal((await call(admin, '/api/me')).json().tokenHash, undefined);
      },
    );
    await t.test(
      'renovação exige administração, CSRF, autenticação recente e não aceita promoção',
      async () => {
        const person = await target(),
          until = future(3),
          id = await grant(person, until),
          payload = { expectedValidUntil: until, validUntil: future(9), reason: 'Nova designação' };
        for (const s of [manager, staff])
          assert.equal(
            (await call(s, '/api/vinculos/' + id + '/renovar', payload)).statusCode,
            403,
          );
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: '/api/vinculos/' + id + '/renovar',
              headers: { origin, cookie: admin.cookie },
              payload,
            })
          ).statusCode,
          403,
        );
        assert.equal((await renew(id, until, future(9), { role: 'admin' })).statusCode, 400);
        await owner.query(
          "UPDATE sessions SET authenticated_at=now()-interval '6 minutes' WHERE token_hash=$1",
          [hashToken(admin.token)],
        );
        try {
          assert.equal((await renew(id, until)).statusCode, 428);
        } finally {
          await owner.query('UPDATE sessions SET authenticated_at=now() WHERE token_hash=$1', [
            hashToken(admin.token),
          ]);
        }
        const own = (
          await owner.query(
            "SELECT id FROM memberships WHERE person_id=$1 AND role='admin' AND status='active' LIMIT 1",
            [ids.admin],
          )
        ).rows[0].id;
        assert.equal((await renew(own, until)).json().code, 'SELF_APPROVAL_DENIED');
      },
    );
    await t.test(
      'renovação preserva vínculo anterior e obriga reseleção sem ampliar o escopo',
      async () => {
        const person = await target(),
          until = future(3),
          id = await grant(person, until),
          s = await login(person),
          before = await row(id);
        assert.equal((await call(s, '/api/eventos')).statusCode, 200);
        const response = await renew(id, until);
        assert.equal(response.statusCode, 200, response.body);
        const next = await row(response.json().id),
          old = await row(id);
        assert.equal(old.status, 'revoked');
        assert.equal(new Date(old.valid_until).toISOString(), until);
        assert.equal(old.approved_by, before.approved_by);
        for (const k of ['person_id', 'organization_id', 'sector_id', 'role'])
          assert.equal(next[k], old[k]);
        assert.equal(next.approved_by, ids.admin);
        assert.equal((await call(s, '/api/eventos')).json().code, 'MEMBERSHIP_INACTIVE');
        assert.equal((await call(s, '/api/session')).json().memberships[0].id, next.id);
        assert.equal((await call(s, '/api/context', { membershipId: next.id })).statusCode, 200);
        assert.equal((await call(s, '/api/colaboradores')).statusCode, 200);
        assert.equal((await call(s, '/api/orgaos')).json().items[0].id, ids.aurora);
        const audit = (
          await owner.query(
            "SELECT details FROM audit_events WHERE action='membership.renewed' AND resource_id=$1",
            [next.id],
          )
        ).rows[0].details;
        assert.equal(audit.previousMembershipId, id);
        assert.equal(audit.previousValidUntil, until);
        assert.equal(audit.reason, 'Designação renovada para o piloto');
      },
    );
    await t.test(
      'vínculo vencido pode ser renovado; revogado, futuro e sem vencimento são recusados',
      async () => {
        const p = await target(),
          id = await grant(p);
        await owner.query(
          "UPDATE memberships SET valid_from=now()-interval '3 days',valid_until=now()-interval '1 day' WHERE id=$1",
          [id],
        );
        const old = await row(id),
          r = await renew(id, new Date(old.valid_until).toISOString());
        assert.equal(r.statusCode, 200, r.body);
        assert.equal(
          (await renew(id, new Date(old.valid_until).toISOString())).json().code,
          'RENEWAL_NOT_ALLOWED',
        );
        const q = await target(),
          unbounded = await grant(q, null);
        assert.equal((await renew(unbounded, future(1))).json().code, 'RENEWAL_NOT_ALLOWED');
        const started = await grant(await target(), future(6));
        await owner.query("UPDATE memberships SET valid_from=now()+interval '1 day' WHERE id=$1", [
          started,
        ]);
        assert.equal(
          (await renew(started, new Date((await row(started)).valid_until).toISOString()))
            .statusCode,
          409,
        );
      },
    );
    await t.test(
      'validade anterior divergente, redução e conta bloqueada não são renovadas',
      async () => {
        const p = await target(),
          until = future(3),
          id = await grant(p, until);
        assert.equal((await renew(id, future(4))).json().code, 'STALE_MEMBERSHIP');
        assert.equal((await renew(id, until, future(2))).statusCode, 400);
        await call(admin, '/api/contas/' + p + '/bloquear', { reason: 'Revisão da designação' });
        assert.equal((await renew(id, until)).statusCode, 409);
        assert.equal((await row(id)).status, 'active');
      },
    );
    await t.test(
      'sobreposição com concessão futura impede renovação e conserva ambos os registros',
      async () => {
        const p = await target(),
          until = future(3),
          id = await grant(p, until),
          other = randomUUID();
        await owner.query(
          "INSERT INTO memberships(id,person_id,organization_id,role,status,approved_by,valid_from,valid_until)VALUES($1,$2,$3,'manager','active',$4,$5,$6)",
          [other, p, ids.aurora, ids.admin, future(4), future(12)],
        );
        assert.equal((await renew(id, until)).json().code, 'MEMBERSHIP_DUPLICATE');
        assert.equal((await row(id)).status, 'active');
        assert.equal((await row(other)).status, 'active');
      },
    );
    await t.test(
      'renovações simultâneas produzem somente um sucessor e uma auditoria',
      async () => {
        const p = await target(),
          until = future(3),
          id = await grant(p, until);
        const rs = await Promise.all([renew(id, until), renew(id, until)]);
        assert.deepEqual(rs.map((r) => r.statusCode).sort(), [200, 409]);
        assert.equal(
          Number(
            (
              await owner.query(
                "SELECT count(*) FROM memberships WHERE person_id=$1 AND status='active'",
                [p],
              )
            ).rows[0].count,
          ),
          1,
        );
        assert.equal(
          Number(
            (
              await owner.query(
                "SELECT count(*) FROM audit_events WHERE action='membership.renewed' AND details->>'previousMembershipId'=$1",
                [id],
              )
            ).rows[0].count,
          ),
          1,
        );
      },
    );
    await t.test(
      'somente a pessoa lista suas sessões; administrador usa o caminho administrativo',
      async () => {
        const other = await login(ids.managerB),
          otherId = await ownId(other);
        const r = await call(manager, '/api/sessoes?limit=100');
        assert.equal(r.statusCode, 200, r.body);
        assert.ok(r.json().items.some((s: { is_current: boolean }) => s.is_current));
        assert.equal(r.body.includes(hashToken(manager.token)), false);
        assert.equal(r.body.includes(manager.csrf), false);
        assert.equal(r.body.includes('token_hash'), false);
        assert.equal(
          (await call(manager, '/api/sessoes/' + otherId + '/encerrar', {})).statusCode,
          404,
        );
        assert.equal(
          (await call(manager, '/api/contas/' + ids.managerB + '/sessoes')).statusCode,
          403,
        );
        const a = await call(admin, '/api/contas/' + ids.managerB + '/sessoes');
        assert.equal(a.statusCode, 200, a.body);
        assert.ok(a.json().items.some((s: { id: string }) => s.id === otherId));
        assert.equal(a.body.includes(hashToken(other.token)), false);
        assert.equal(
          (await call(admin, '/api/contas/' + randomUUID() + '/sessoes')).statusCode,
          404,
        );
      },
    );
    await t.test('sessão própria pode ser encerrada; as demais continuam válidas', async () => {
      const first = await login(ids.managerB),
        second = await login(ids.managerB),
        id = await ownId(first);
      const r = await call(first, '/api/sessoes/' + id + '/encerrar', {});
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.json().currentSession, true);
      assert.equal((await call(first, '/api/eventos')).statusCode, 401);
      assert.equal((await call(second, '/api/eventos')).statusCode, 200);
      const a = (
        await owner.query(
          "SELECT details FROM audit_events WHERE action='session.ended' AND resource_id=$1",
          [id],
        )
      ).rows[0].details;
      assert.equal(a.currentSession, true);
      assert.equal(JSON.stringify(a).includes(first.token), false);
    });
    await t.test(
      'encerrar outras sessões preserva a atual e exige autenticação recente',
      async () => {
        const first = await login(ids.managerA),
          second = await login(ids.managerA);
        await owner.query(
          "UPDATE sessions SET authenticated_at=now()-interval '6 minutes' WHERE token_hash=$1",
          [hashToken(first.token)],
        );
        assert.equal((await call(first, '/api/sessoes/outras/encerrar', {})).statusCode, 428);
        await owner.query('UPDATE sessions SET authenticated_at=now() WHERE token_hash=$1', [
          hashToken(first.token),
        ]);
        const r = await call(first, '/api/sessoes/outras/encerrar', {});
        assert.equal(r.statusCode, 200, r.body);
        assert.ok(r.json().closedSessions >= 1);
        assert.equal((await call(second, '/api/eventos')).statusCode, 401);
        assert.equal((await call(first, '/api/eventos')).statusCode, 200);
        assert.equal(
          Number(
            (await owner.query('SELECT count(*) FROM sessions WHERE person_id=$1', [ids.managerA]))
              .rows[0].count,
          ),
          1,
        );
      },
    );
    await t.test(
      'pessoa sem vínculo selecionado gerencia sessões sem obter dados de negócio',
      async () => {
        const first = await login(ids.pending),
          second = await login(ids.pending);
        await owner.query('UPDATE sessions SET active_membership_id=NULL WHERE token_hash=$1', [
          hashToken(first.token),
        ]);
        assert.equal((await call(first, '/api/eventos')).statusCode, 403);
        assert.equal((await call(first, '/api/sessoes')).statusCode, 200);
        const r = await call(first, '/api/sessoes/outras/encerrar', {});
        assert.equal(r.statusCode, 200, r.body);
        assert.equal((await call(second, '/api/sessoes')).statusCode, 401);
        const a = (
          await owner.query(
            "SELECT membership_id,organization_id FROM audit_events WHERE action='sessions.others_ended' AND actor_id=$1 ORDER BY created_at DESC LIMIT 1",
            [ids.pending],
          )
        ).rows[0];
        assert.equal(a.membership_id, null);
        assert.equal(a.organization_id, null);
      },
    );
    await t.test(
      'administração encerra todas as sessões sem bloquear conta e impede fluxo anterior',
      async () => {
        const first = await login(ids.managerB),
          second = await login(ids.managerB),
          started = new Date(Date.now() - 1000);
        const grants = Number(
          (
            await owner.query(
              "SELECT count(*) FROM memberships WHERE person_id=$1 AND status='active'",
              [ids.managerB],
            )
          ).rows[0].count,
        );
        const r = await call(admin, '/api/contas/' + ids.managerB + '/sessoes/encerrar', {
          reason: 'Revisão das entradas do piloto',
        });
        assert.equal(r.statusCode, 200, r.body);
        assert.ok(r.json().closedSessions >= 2);
        for (const s of [first, second])
          assert.equal((await call(s, '/api/sessoes')).statusCode, 401);
        assert.equal(
          (
            await owner.query('SELECT status FROM access_accounts WHERE person_id=$1', [
              ids.managerB,
            ])
          ).rows[0].status,
          'active',
        );
        assert.equal(
          Number(
            (
              await owner.query(
                "SELECT count(*) FROM memberships WHERE person_id=$1 AND status='active'",
                [ids.managerB],
              )
            ).rows[0].count,
          ),
          grants,
        );
        const identity = (
          await owner.query('SELECT id FROM identities WHERE person_id=$1', [ids.managerB])
        ).rows[0].id;
        const reply = {
          setCookie() {
            throw Error('Não deveria emitir cookie');
          },
        } as unknown as FastifyReply;
        await assert.rejects(
          createSession(db, reply, config, ids.managerB, identity, new Date(), undefined, started),
          /Inicie uma nova entrada/,
        );
        await new Promise((r) => setTimeout(r, 5));
        const fresh = await login(ids.managerB);
        assert.equal((await call(fresh, '/api/eventos')).statusCode, 200);
        assert.equal(
          (
            await call(admin, '/api/contas/' + ids.admin + '/sessoes/encerrar', {
              reason: 'Tentativa própria',
            })
          ).statusCode,
          409,
        );
        assert.equal(
          (
            await call(fresh, '/api/contas/' + ids.managerA + '/sessoes/encerrar', {
              reason: 'Tentativa indevida',
            })
          ).statusCode,
          403,
        );
        assert.equal(
          (await call(admin, '/api/contas/' + ids.managerB + '/sessoes/encerrar', { reason: 'x' }))
            .statusCode,
          400,
        );
      },
    );
    await t.test(
      'login concorrente com encerramento administrativo não deixa sessão anterior utilizável',
      async () => {
        const responses = await Promise.all([
          app.inject({
            method: 'POST',
            url: '/auth/development',
            headers: { origin },
            payload: { personId: ids.managerB },
          }),
          call(admin, '/api/contas/' + ids.managerB + '/sessoes/encerrar', {
            reason: 'Teste de concorrência do encerramento',
          }),
        ]);
        assert.equal(responses[1].statusCode, 200, responses[1].body);
        if (responses[0].statusCode === 200) {
          const raw = responses[0].headers['set-cookie'];
          const cookie = (Array.isArray(raw) ? raw[0] : raw)!.split(';')[0];
          assert.equal(
            (await app.inject({ url: '/api/session', headers: { cookie } })).json().authenticated,
            false,
          );
        } else assert.equal(responses[0].statusCode, 403, responses[0].body);
        assert.equal(
          Number(
            (await owner.query('SELECT count(*) FROM sessions WHERE person_id=$1', [ids.managerB]))
              .rows[0].count,
          ),
          0,
        );
      },
    );
    await t.test('falha de auditoria desfaz renovação e encerramento de sessões', async () => {
      const p = await target(),
        until = future(3),
        id = await grant(p, until),
        s = await login(ids.pending),
        sessionId = await ownId(s);
      await owner.query(
        "CREATE FUNCTION test_operations_audit_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action IN ('membership.renewed','session.ended','account.sessions_ended') THEN RAISE EXCEPTION 'Falha proposital'; END IF; RETURN NEW; END $$; CREATE TRIGGER test_operations_audit_fail BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION test_operations_audit_fail();",
      );
      try {
        assert.equal((await renew(id, until)).statusCode, 500);
        assert.equal((await row(id)).status, 'active');
        assert.equal(
          Number(
            (await owner.query('SELECT count(*) FROM memberships WHERE person_id=$1', [p])).rows[0]
              .count,
          ),
          1,
        );
        assert.equal(
          (await call(s, '/api/sessoes/' + sessionId + '/encerrar', {})).statusCode,
          500,
        );
        assert.equal((await call(s, '/api/sessoes')).statusCode, 200);
        const before = (
          await owner.query('SELECT login_not_before FROM access_accounts WHERE person_id=$1', [
            ids.pending,
          ])
        ).rows[0].login_not_before;
        assert.equal(
          (
            await call(admin, '/api/contas/' + ids.pending + '/sessoes/encerrar', {
              reason: 'Falha no registro de auditoria',
            })
          ).statusCode,
          500,
        );
        assert.equal((await call(s, '/api/sessoes')).statusCode, 200);
        assert.deepEqual(
          (
            await owner.query('SELECT login_not_before FROM access_accounts WHERE person_id=$1', [
              ids.pending,
            ])
          ).rows[0].login_not_before,
          before,
        );
      } finally {
        await owner.query(
          'DROP TRIGGER test_operations_audit_fail ON audit_events; DROP FUNCTION test_operations_audit_fail();',
        );
      }
    });
    await t.test(
      'histórico filtra antes de paginar e mostra pessoa, motivo e órgão da alteração',
      async () => {
        const p = await target(),
          auditIds = [randomUUID(), randomUUID(), randomUUID()];
        for (const [index, action, actorId, personId, organizationId] of [
          [0, 'membership.renewed', ids.admin, p, ids.aurora],
          [1, 'account.sessions_ended', ids.managerA, ids.managerB, null],
          [2, 'session.ended', ids.managerB, ids.managerB, null],
        ] as const) {
          await owner.query(
            'INSERT INTO audit_events(id,actor_id,organization_id,action,resource_type,resource_id,details,created_at)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
            [
              auditIds[index],
              actorId,
              index === 2 ? ids.horizonte : ids.aurora,
              action,
              'account',
              personId,
              JSON.stringify({
                personId,
                reason: 'Motivo de conferência',
                ...(organizationId ? { organizationId } : {}),
              }),
              `2001-01-01T${10 + index}:00:00Z`,
            ],
          );
        }
        const range = 'from=2001-01-01T00%3A00%3A00.000Z&to=2001-01-02T00%3A00%3A00.000Z';
        const first = (await call(admin, '/api/auditoria?' + range + '&limit=1')).json();
        assert.equal(first.items.length, 1);
        assert.equal(first.items[0].id, auditIds[2]);
        assert.equal(first.nextOffset, 1);
        const second = (await call(admin, '/api/auditoria?' + range + '&limit=1&offset=1')).json();
        assert.equal(second.items[0].id, auditIds[1]);
        const org = (
          await call(admin, '/api/auditoria?' + range + '&organizationId=' + ids.aurora)
        ).json().items;
        assert.equal(org.length, 2);
        const selected = (
          await call(admin, '/api/auditoria?' + range + '&action=membership.renewed')
        ).json().items;
        assert.equal(selected.length, 1);
        assert.equal(selected[0].id, auditIds[0]);
        assert.equal(selected[0].organization_name, 'Órgão Aurora — fictício');
        assert.ok(selected[0].person_name.startsWith('Pessoa de teste'));
        assert.equal(
          (await call(admin, '/api/auditoria?' + range + '&q=Carolina')).json().items.length,
          2,
        );
        assert.equal(
          (await call(admin, '/api/auditoria?' + range + '&q=' + auditIds[0])).json().items.length,
          1,
        );
        const detail = (await call(admin, '/api/auditoria/' + auditIds[0])).json();
        assert.equal(detail.details.reason, 'Motivo de conferência');
        assert.equal((await call(manager, '/api/auditoria?' + range)).statusCode, 401); // sua sessão foi encerrada no cenário próprio
        const fresh = await login(ids.managerA);
        assert.equal((await call(fresh, '/api/auditoria?' + range)).statusCode, 403);
        assert.equal((await call(fresh, '/api/auditoria/' + auditIds[0])).statusCode, 403);
        assert.equal((await call(admin, '/api/auditoria/' + randomUUID())).statusCode, 404);
        assert.equal(
          (
            await call(
              admin,
              '/api/auditoria?from=2001-01-02T00%3A00%3A00.000Z&to=2001-01-01T00%3A00%3A00.000Z',
            )
          ).statusCode,
          400,
        );
        assert.equal((await call(admin, '/api/auditoria?from=invalido')).statusCode, 400);
        assert.equal(
          (await call(admin, '/api/auditoria?q=' + encodeURIComponent("' OR 1=1 --"))).statusCode,
          200,
        );
      },
    );
  } finally {
    for (const p of people) {
      await owner.query('DELETE FROM sessions WHERE person_id=$1', [p]);
      await owner.query('DELETE FROM stakeholders WHERE person_id=$1', [p]);
      await owner.query('DELETE FROM memberships WHERE person_id=$1', [p]);
      await owner.query('DELETE FROM identities WHERE person_id=$1', [p]);
      await owner.query('DELETE FROM access_accounts WHERE person_id=$1', [p]);
      await owner.query('DELETE FROM people WHERE id=$1', [p]);
    }
    await app.close();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});
