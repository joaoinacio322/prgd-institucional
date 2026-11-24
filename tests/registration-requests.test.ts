import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.js';
import { hashToken } from '../apps/api/src/auth/access.js';
import { createTestPools } from './pglite-pool.js';

const origin = 'http://localhost:5173';
void test('Cadastro profissional: solicitação, revisão e associação sem herdar acesso', async (t) => {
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
  const app = await buildApp(
    readConfig({
      NODE_ENV: 'test',
      AUTH_MODE: 'development',
      APP_ORIGIN: origin,
      DATABASE_URL: 'postgresql://unused@localhost/prgd_test',
    }),
    db,
  );
  type Login = { personId: string; cookie: string; csrf: string };
  async function login(personId: string): Promise<Login> {
    const r = await app.inject({
      method: 'POST',
      url: '/auth/development',
      headers: { origin },
      payload: { personId },
    });
    assert.equal(r.statusCode, 200, r.body);
    const cookie = (
      Array.isArray(r.headers['set-cookie']) ? r.headers['set-cookie'][0] : r.headers['set-cookie']
    )!.split(';')[0];
    const s = (await app.inject({ url: '/api/session', headers: { cookie } })).json();
    return { personId, cookie, csrf: s.csrfToken };
  }
  async function user() {
    const id = randomUUID();
    await owner.query("INSERT INTO people(id,full_name)VALUES($1,'Pessoa solicitante fictícia')", [
      id,
    ]);
    await owner.query(
      "INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,'urn:prgd:development',$3)",
      [randomUUID(), id, id],
    );
    await owner.query('INSERT INTO access_accounts(person_id)VALUES($1)', [id]);
    return login(id);
  }
  const call = (s: Login, url: string, body?: Record<string, unknown>) =>
    app.inject({
      method: body === undefined ? 'GET' : 'POST',
      url,
      headers: { cookie: s.cookie, origin, 'x-csrf-token': s.csrf },
      ...(body === undefined ? {} : { payload: body }),
    });
  const data = (patch: Record<string, unknown> = {}) => ({
    name: 'Pessoa de teste',
    phone: '(81) 99999-1234',
    workEmail: randomUUID() + '@teste.example',
    registrationNumber: '12345',
    organizationId: ids.aurora,
    sectorId: ids.sectorA,
    requestedKind: 'participant',
    justification: 'Participação institucional nos eventos',
    ...patch,
  });
  const approval = (patch: Record<string, unknown> = {}) => ({
    kind: 'participant',
    scope: 'participant',
    validUntil: null,
    reason: 'Dados e indicação conferidos',
    participantMode: 'new',
    ...patch,
  });
  const admin = await login(ids.admin),
    manager = await login(ids.managerA),
    staff = await login(ids.staff);
  async function submit(u: Login, body = data()) {
    const r = await call(u, '/api/meu-cadastro/solicitacoes', body);
    assert.equal(r.statusCode, 200, r.body);
    return r.json().id as string;
  }
  async function decide(id: string, body = approval()) {
    return call(admin, '/api/solicitacoes-cadastro/' + id + '/aprovar', body);
  }
  async function getRequest(id: string) {
    return (await call(admin, '/api/solicitacoes-cadastro/' + id)).json();
  }
  async function legacy(
    email = randomUUID() + '@teste.example',
    sectorId = ids.sectorA,
    organizationId = ids.aurora,
  ) {
    const personId = randomUUID(),
      id = randomUUID();
    await owner.query("INSERT INTO people(id,full_name)VALUES($1,'Colaborador legado fictício')", [
      personId,
    ]);
    await owner.query(
      'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email,phone,registration_number)VALUES($1,$2,$3,$4,$5,$6,$7)',
      [id, personId, organizationId, sectorId, email, '81999990000', 'LEGADO'],
    );
    return { id, personId, email };
  }
  try {
    await t.test(
      'anônimo não consulta perfil nem diretórios; autenticação sem vínculo vê somente catálogos mínimos',
      async () => {
        for (const url of [
          '/api/meu-cadastro',
          '/api/meu-cadastro/orgaos',
          '/api/meu-cadastro/setores?organizationId=' + ids.aurora,
          '/api/meu-cadastro/solicitacoes',
        ])
          assert.equal((await app.inject({ url })).statusCode, 401);
        const u = await user();
        const orgs = (await call(u, '/api/meu-cadastro/orgaos')).json();
        assert.ok(orgs.items.length >= 3);
        assert.deepEqual(Object.keys(orgs.items[0]).sort(), ['code', 'id', 'name']);
        const sectors = (
          await call(u, '/api/meu-cadastro/setores?organizationId=' + ids.aurora)
        ).json();
        assert.ok(sectors.items.every((s: any) => s.organization_id === ids.aurora));
        assert.equal((await call(u, '/api/colaboradores')).statusCode, 403);
      },
    );
    await t.test(
      'pedido guarda perfil e cópia dos dados sem criar participante ou permissão',
      async () => {
        const u = await user(),
          b = data(),
          id = await submit(u, b);
        const profile = (await call(u, '/api/meu-cadastro')).json().profile;
        assert.equal(profile.registration_number, '12345');
        assert.equal(profile.work_email, b.workEmail);
        const list = (await call(u, '/api/meu-cadastro/solicitacoes')).json();
        assert.equal(list.items[0].id, id);
        assert.equal(list.items[0].status, 'pending');
        assert.equal(
          (await owner.query('SELECT 1 FROM participants WHERE person_id=$1', [u.personId])).rows
            .length,
          0,
        );
        assert.equal(
          (await owner.query('SELECT 1 FROM memberships WHERE person_id=$1', [u.personId])).rows
            .length,
          0,
        );
        assert.equal((await call(u, '/api/session')).json().registrationStatus.status, 'pending');
      },
    );
    await t.test(
      'campos de privilégio, setor de outro órgão e telefone inválido são recusados',
      async () => {
        const u = await user();
        for (const patch of [
          { role: 'admin' },
          { personId: ids.admin },
          { status: 'approved' },
          { requestedKind: 'admin' },
          { sectorId: ids.sectorB },
          { phone: 'telefone' },
        ])
          assert.equal(
            (await call(u, '/api/meu-cadastro/solicitacoes', data(patch))).statusCode,
            400,
          );
        const r = await app.inject({
          method: 'POST',
          url: '/api/meu-cadastro/solicitacoes',
          headers: { cookie: u.cookie, origin },
          payload: data(),
        });
        assert.equal(r.statusCode, 403);
      },
    );
    await t.test('envios simultâneos e repetidos mantêm apenas um pedido pendente', async () => {
      const u = await user(),
        b = data();
      const rs = await Promise.all([
        call(u, '/api/meu-cadastro/solicitacoes', b),
        call(u, '/api/meu-cadastro/solicitacoes', b),
      ]);
      assert.deepEqual(rs.map((r) => r.statusCode).sort(), [200, 409]);
      assert.equal(
        (
          await owner.query(
            "SELECT 1 FROM registration_requests WHERE person_id=$1 AND status='pending'",
            [u.personId],
          )
        ).rows.length,
        1,
      );
      assert.equal((await call(u, '/api/meu-cadastro/solicitacoes', data())).statusCode, 409);
    });
    await t.test('cancelamento pertence à pessoa e novo pedido preserva o anterior', async () => {
      const u = await user(),
        other = await user(),
        b = data(),
        id = await submit(u, b);
      assert.equal(
        (await call(other, '/api/meu-cadastro/solicitacoes/' + id + '/cancelar', {})).statusCode,
        404,
      );
      assert.equal(
        (await call(u, '/api/meu-cadastro/solicitacoes/' + id + '/cancelar', {})).statusCode,
        200,
      );
      await submit(u, data({ name: 'Nome corrigido' }));
      assert.equal((await getRequest(id)).full_name, b.name);
      assert.equal((await getRequest(id)).status, 'cancelled');
      assert.equal((await call(other, '/api/meu-cadastro/solicitacoes')).json().items.length, 0);
    });
    await t.test(
      'somente administrador revisa; autoaprovação, CSRF e sessão antiga são recusados',
      async () => {
        const u = await user(),
          id = await submit(u);
        for (const s of [u, manager, staff]) {
          assert.equal((await call(s, '/api/solicitacoes-cadastro')).statusCode, 403);
          assert.equal((await call(s, '/api/solicitacoes-cadastro/' + id)).statusCode, 403);
          assert.equal(
            (await call(s, '/api/solicitacoes-cadastro/' + id + '/colaboradores')).statusCode,
            403,
          );
          assert.equal(
            (await call(s, '/api/solicitacoes-cadastro/' + id + '/aprovar', approval())).statusCode,
            403,
          );
          assert.equal(
            (
              await call(s, '/api/solicitacoes-cadastro/' + id + '/rejeitar', {
                reason: 'Sem autoridade',
              })
            ).statusCode,
            403,
          );
        }
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: '/api/solicitacoes-cadastro/' + id + '/aprovar',
              headers: { cookie: admin.cookie, origin },
              payload: approval(),
            })
          ).statusCode,
          403,
        );
        await owner.query(
          "UPDATE sessions SET authenticated_at=now()-interval '6 minutes' WHERE token_hash=$1",
          [hashToken(admin.cookie.split('=')[1])],
        );
        assert.equal((await decide(id)).statusCode, 428);
        await owner.query('UPDATE sessions SET authenticated_at=now() WHERE token_hash=$1', [
          hashToken(admin.cookie.split('=')[1]),
        ]);
        const selfId = await submit(admin);
        assert.equal((await decide(selfId)).statusCode, 409);
        assert.equal(
          (
            await call(admin, '/api/solicitacoes-cadastro/' + selfId + '/rejeitar', {
              reason: 'Autoanálise',
            })
          ).statusCode,
          409,
        );
        await call(admin, '/api/meu-cadastro/solicitacoes/' + selfId + '/cancelar', {});
      },
    );
    await t.test(
      'participante aprovado não recebe login de gestor nem inscrição em evento',
      async () => {
        const u = await user(),
          b = data(),
          id = await submit(u, b);
        const r = await decide(id);
        assert.equal(r.statusCode, 200, r.body);
        assert.equal(r.json().membershipId, null);
        const p = (
          await owner.query('SELECT * FROM participants WHERE id=$1', [r.json().participantId])
        ).rows[0];
        assert.equal(p.person_id, u.personId);
        assert.equal(p.phone, b.phone);
        assert.equal(p.registration_number, b.registrationNumber);
        assert.equal((await call(u, '/api/session')).json().memberships.length, 0);
        assert.equal(
          (await call(u, '/api/session')).json().registrationStatus.approved_kind,
          'participant',
        );
        assert.equal((await call(u, '/api/eventos')).statusCode, 403);
        assert.equal(
          (await owner.query('SELECT 1 FROM registrations WHERE participant_id=$1', [p.id])).rows
            .length,
          0,
        );
        assert.equal((await getRequest(id)).approved_scope, 'participant');
      },
    );
    await t.test('gestor de TIC recebe somente o órgão e a validade revisados', async () => {
      const u = await user(),
        id = await submit(u, data({ requestedKind: 'manager' }));
      const until = new Date(Date.now() + 86400000).toISOString();
      const oldScope = await decide(
        id,
        approval({ kind: 'manager', scope: 'sector', validUntil: until }),
      );
      assert.equal(oldScope.statusCode, 400, oldScope.body);
      const r = await decide(
        id,
        approval({ kind: 'manager', scope: 'organization', validUntil: until }),
      );
      assert.equal(r.statusCode, 200, r.body);
      const loginAgain = await login(u.personId);
      const session = (await call(loginAgain, '/api/session')).json();
      assert.equal(session.memberships.length, 1);
      assert.equal(session.memberships[0].sector_id, null);
      assert.equal(session.memberships[0].role, 'manager');
      const cols = (await call(loginAgain, '/api/colaboradores')).json();
      assert.ok(cols.items.every((p: any) => p.organization_id === ids.aurora));
      const out = await call(loginAgain, '/api/colaboradores', {
        name: 'Fora do escopo',
        email: randomUUID() + '@teste.example',
        organizationId: ids.horizonte,
        sectorId: ids.sectorB,
      });
      assert.equal(out.statusCode, 403);
      assert.equal((await getRequest(id)).valid_until, new Date(until).toISOString());
    });
    await t.test('papel, abrangência e prazo inválidos não alteram o pedido', async () => {
      const u = await user(),
        id = await submit(u);
      for (const patch of [
        { kind: 'admin' },
        {
          kind: 'manager',
          scope: 'global',
          validUntil: new Date(Date.now() + 86400000).toISOString(),
        },
        {
          kind: 'grgd',
          scope: 'sector',
          validUntil: new Date(Date.now() + 86400000).toISOString(),
        },
        { kind: 'manager', scope: 'organization' },
        { kind: 'manager', scope: 'sector', validUntil: '2000-01-01T00:00:00.000Z' },
      ])
        assert.equal((await decide(id, approval(patch))).statusCode, 400);
      assert.equal((await getRequest(id)).status, 'pending');
      assert.equal(
        (await owner.query('SELECT 1 FROM participants WHERE person_id=$1', [u.personId])).rows
          .length,
        0,
      );
    });
    await t.test('GRGD exige aprovação explícita global e validade', async () => {
      const u = await user(),
        id = await submit(u, data({ requestedKind: 'grgd' }));
      const r = await decide(
        id,
        approval({
          kind: 'grgd',
          scope: 'global',
          validUntil: new Date(Date.now() + 86400000).toISOString(),
        }),
      );
      assert.equal(r.statusCode, 200, r.body);
      const m = (
        await owner.query('SELECT * FROM memberships WHERE id=$1', [r.json().membershipId])
      ).rows[0];
      assert.equal(m.role, 'grgd');
      assert.equal(m.sector_id, null);
    });
    await t.test(
      'associação explícita preserva identificador, inscrições e dados do colaborador',
      async () => {
        const l = await legacy(),
          u = await user(),
          id = await submit(u, data({ workEmail: l.email }));
        const registrationId = randomUUID();
        await owner.query(
          'INSERT INTO registrations(id,event_id,participant_id,organization_id,sector_id,created_by,membership_id,request_key)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            registrationId,
            ids.event,
            l.id,
            ids.aurora,
            ids.sectorA,
            ids.managerA,
            ids.membershipA,
            randomUUID(),
          ],
        );
        assert.equal((await decide(id)).statusCode, 409);
        const r = await decide(id, approval({ participantMode: 'existing', participantId: l.id }));
        assert.equal(r.statusCode, 200, r.body);
        assert.equal(r.json().participantId, l.id);
        const linked = (await owner.query('SELECT * FROM participants WHERE id=$1', [l.id]))
          .rows[0];
        assert.equal(linked.person_id, u.personId);
        assert.equal(linked.work_email, l.email);
        assert.equal(linked.registration_number, 'LEGADO');
        assert.equal(
          (
            await owner.query('SELECT participant_id FROM registrations WHERE id=$1', [
              registrationId,
            ])
          ).rows[0].participant_id,
          l.id,
        );
        assert.equal(
          (await owner.query('SELECT 1 FROM identities WHERE person_id=$1', [l.personId])).rows
            .length,
          0,
        );
        assert.equal(
          (await owner.query('SELECT 1 FROM people WHERE id=$1', [l.personId])).rows.length,
          1,
        );
      },
    );
    await t.test(
      'colaborador com outra conta ou órgão/setor divergente não pode ser associado',
      async () => {
        const u = await user(),
          id = await submit(u),
          l = await legacy();
        await owner.query('INSERT INTO access_accounts(person_id)VALUES($1)', [l.personId]);
        assert.equal(
          (await decide(id, approval({ participantMode: 'existing', participantId: l.id })))
            .statusCode,
          409,
        );
        assert.equal(
          (
            await decide(
              id,
              approval({ participantMode: 'existing', participantId: ids.participantB }),
            )
          ).statusCode,
          409,
        );
        const candidates = (
          await call(
            admin,
            '/api/solicitacoes-cadastro/' + id + '/colaboradores?q=' + encodeURIComponent(l.email),
          )
        ).json();
        assert.equal(candidates.items.length, 0);
      },
    );
    await t.test(
      'duas pessoas não tomam o mesmo colaborador em aprovações concorrentes',
      async () => {
        const l = await legacy(),
          a = await user(),
          b = await user(),
          ra = await submit(a),
          rb = await submit(b);
        const body = approval({ participantMode: 'existing', participantId: l.id });
        const rs = await Promise.all([decide(ra, body), decide(rb, body)]);
        assert.deepEqual(rs.map((r) => r.statusCode).sort(), [200, 409]);
      },
    );
    await t.test(
      'aprovações simultâneas registram uma única decisão e um colaborador',
      async () => {
        const u = await user(),
          id = await submit(u);
        const rs = await Promise.all([decide(id), decide(id)]);
        assert.deepEqual(rs.map((r) => r.statusCode).sort(), [200, 409]);
        assert.equal(
          (await owner.query('SELECT 1 FROM participants WHERE person_id=$1', [u.personId])).rows
            .length,
          1,
        );
        assert.equal(
          (
            await owner.query(
              "SELECT 1 FROM audit_events WHERE action='registration_request.approved' AND resource_id=$1",
              [id],
            )
          ).rows.length,
          1,
        );
      },
    );
    await t.test(
      'não aprovação preserva motivo e admite novo pedido, sem conceder acesso',
      async () => {
        const u = await user(),
          id = await submit(u);
        assert.equal(
          (
            await call(admin, '/api/solicitacoes-cadastro/' + id + '/rejeitar', {
              reason: 'Solicitar comprovação da indicação',
            })
          ).statusCode,
          200,
        );
        const row = (await call(u, '/api/meu-cadastro/solicitacoes')).json().items[0];
        assert.equal(row.status, 'rejected');
        assert.equal(row.review_reason, 'Solicitar comprovação da indicação');
        assert.ok(row.reviewer_name);
        await submit(u);
        assert.equal((await decide(id)).statusCode, 409);
      },
    );
    await t.test('conta bloqueada, órgão e setor inativos impedem aprovação', async () => {
      const u = await user(),
        id = await submit(u);
      await owner.query(
        "UPDATE access_accounts SET status='blocked',status_changed_by=$2 WHERE person_id=$1",
        [u.personId, ids.admin],
      );
      assert.equal((await decide(id)).statusCode, 409);
      assert.equal((await call(u, '/api/meu-cadastro')).statusCode, 401);
      await owner.query("UPDATE access_accounts SET status='active' WHERE person_id=$1", [
        u.personId,
      ]);
      await owner.query('UPDATE sectors SET active=false WHERE id=$1', [ids.sectorA]);
      try {
        assert.equal((await decide(id)).statusCode, 400);
      } finally {
        await owner.query('UPDATE sectors SET active=true WHERE id=$1', [ids.sectorA]);
      }
      await owner.query('UPDATE organizations SET active=false WHERE id=$1', [ids.aurora]);
      try {
        assert.equal((await decide(id)).statusCode, 400);
      } finally {
        await owner.query('UPDATE organizations SET active=true WHERE id=$1', [ids.aurora]);
      }
    });
    await t.test('falha de auditoria desfaz associação, aprovação e vínculo juntos', async () => {
      const l = await legacy(),
        u = await user(),
        id = await submit(u, data({ requestedKind: 'manager' }));
      await owner.query(
        "CREATE FUNCTION request_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='registration_request.approved' THEN RAISE EXCEPTION 'test rollback'; END IF; RETURN NEW; END $$; CREATE TRIGGER request_test_fail BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION request_test_fail();",
      );
      try {
        const r = await decide(
          id,
          approval({
            kind: 'manager',
            scope: 'organization',
            validUntil: new Date(Date.now() + 86400000).toISOString(),
            participantMode: 'existing',
            participantId: l.id,
          }),
        );
        assert.equal(r.statusCode, 500);
        assert.equal((await getRequest(id)).status, 'pending');
        assert.equal(
          (await owner.query('SELECT person_id FROM participants WHERE id=$1', [l.id])).rows[0]
            .person_id,
          l.personId,
        );
        assert.equal(
          (await owner.query('SELECT 1 FROM memberships WHERE person_id=$1', [u.personId])).rows
            .length,
          0,
        );
      } finally {
        await owner.query(
          'DROP TRIGGER request_test_fail ON audit_events; DROP FUNCTION request_test_fail();',
        );
      }
    });
    await t.test('busca, filtros e paginação são aplicados no servidor', async () => {
      const u = await user(),
        b = data({ name: 'Filtro exclusivo ' + randomUUID(), requestedKind: 'manager' }),
        id = await submit(u, b);
      const list = (
        await call(
          admin,
          '/api/solicitacoes-cadastro?status=pending&q=' + encodeURIComponent(b.workEmail),
        )
      ).json();
      assert.equal(list.items[0].id, id);
      assert.equal(list.items.length, 1);
      const no = (
        await call(
          admin,
          '/api/solicitacoes-cadastro?status=approved&q=' + encodeURIComponent(b.workEmail),
        )
      ).json();
      assert.equal(no.items.length, 0);
      const pg = (await call(admin, '/api/solicitacoes-cadastro?status=all&limit=1')).json();
      assert.equal(pg.items.length, 1);
      assert.equal(pg.nextOffset, 1);
    });
  } finally {
    await app.close();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});
