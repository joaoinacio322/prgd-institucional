import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';
const origin = 'http://localhost:5173';
void test('Fichas institucionais e revisão exclusiva do administrador', async (t) => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  if (!embedded) {
    assert.ok(process.env.DATABASE_URL);
    for (const url of [process.env.DATABASE_URL, process.env.MIGRATION_DATABASE_URL].filter(
      Boolean,
    ))
      assert.match(new URL(url!).pathname, /_test$/);
  }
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
  async function login(personId: string) {
    const r = await app.inject({
      method: 'POST',
      url: '/auth/development',
      headers: { origin },
      payload: { personId },
    });
    assert.equal(r.statusCode, 200, r.body);
    const cookie = String(
      Array.isArray(r.headers['set-cookie']) ? r.headers['set-cookie'][0] : r.headers['set-cookie'],
    ).split(';')[0];
    const s = (await app.inject({ url: '/api/session', headers: { cookie } })).json();
    return { cookie, csrf: s.csrfToken as string };
  }
  type Login = Awaited<ReturnType<typeof login>>;
  const call = (u: Login, url: string, body?: Record<string, unknown>) =>
    app.inject({
      method: body === undefined ? 'GET' : 'POST',
      url,
      headers: { origin, cookie: u.cookie, 'x-csrf-token': u.csrf },
      ...(body === undefined ? {} : { payload: body }),
    });
  const admin = await login(ids.admin),
    staff = await login(ids.staff),
    manager = await login(ids.managerA),
    common = await login(ids.pending);
  const orgData = () => ({
    name: 'Órgão de teste ' + randomUUID(),
    code: 'ORG-' + randomUUID().slice(0, 8),
    cnpj: '12.345.678/0001-95',
    phone: '(81) 3000-1234',
    address: 'Recife, Pernambuco',
    latitude: -8.05,
    longitude: -34.9,
  });
  async function org(extra: Record<string, unknown> = {}) {
    const data = { ...orgData(), ...extra };
    const r = await call(admin, '/api/orgaos', data);
    assert.equal(r.statusCode, 200, r.body);
    return r.json().id as string;
  }
  async function sector(organizationId: string) {
    const r = await call(staff, '/api/setores', {
      organizationId,
      name: 'Gerência ' + randomUUID(),
      code: 'GER-' + randomUUID().slice(0, 6),
      phone: '81999991234',
      email: 'Equipe@org.example',
      type: 'gerencia',
    });
    assert.equal(r.statusCode, 200, r.body);
    return r.json().id as string;
  }
  async function detail(path: string, id: string) {
    const r = await call(admin, '/api/' + path + '/' + id);
    assert.equal(r.statusCode, 200, r.body);
    return r.json().record;
  }
  const dataFor = (path: string, r: any) =>
    Object.fromEntries(
      (path === 'orgaos'
        ? ['name', 'code', 'cnpj', 'phone', 'address', 'latitude', 'longitude']
        : ['name', 'code', 'phone', 'email', 'type']
      ).map((key) => [key, r[key]]),
    );
  async function edit(u: Login, path: string, id: string, patch: Record<string, unknown>) {
    const r = await detail(path, id);
    return call(u, '/api/' + path + '/' + id + '/editar', {
      expectedVersion: r.version,
      reason: 'Atualização institucional conferida',
      data: { ...dataFor(path, r), ...patch },
    });
  }
  async function remove(u: Login, path: string, id: string) {
    const r = await detail(path, id);
    return call(u, '/api/' + path + '/' + id + '/excluir', {
      expectedVersion: r.version,
      reason: 'Cadastro encerrado pelo órgão',
    });
  }
  const decide = (id: string, decision = 'approve', u = admin) =>
    call(u, '/api/revisoes-cadastrais/' + id + '/decisao', {
      decision,
      reason: 'Conferência administrativa registrada',
    });
  try {
    await t.test('migração preserva IDs e acrescenta fichas sem inventar dados', async () => {
      const r = await detail('orgaos', ids.aurora);
      assert.equal(r.cnpj, '');
      assert.equal(r.phone, '');
      assert.equal(r.latitude, null);
      assert.ok(r.version >= 1);
      assert.equal((await detail('setores', ids.sectorA)).type, null);
    });
    await t.test('CNPJ numérico e alfanumérico, telefone e coordenadas são validados', async () => {
      const id = await org();
      const r = await detail('orgaos', id);
      assert.equal(r.cnpj, '12345678000195');
      assert.equal(r.phone, '8130001234');
      assert.equal(r.latitude, -8.05);
      const alpha = await org({ cnpj: '12.ABC.345/01DE-35', phone: '+55 (81) 3000-1234' });
      assert.equal((await detail('orgaos', alpha)).cnpj, '12ABC34501DE35');
      for (const patch of [
        { cnpj: '12.345.678/0001-96' },
        { cnpj: '00.000.000/0000-00' },
        { phone: '81999991234' },
        { latitude: 91 },
        { latitude: null, longitude: -34.9 },
        { cnpj: 'javascript:12345678000195' },
      ])
        assert.equal(
          (await call(admin, '/api/orgaos', { ...orgData(), ...patch })).statusCode,
          400,
        );
    });
    await t.test('setor guarda sigla, tipo e contatos e mantém o órgão original', async () => {
      const id = await org(),
        s = await sector(id);
      const r = await detail('setores', s);
      assert.equal(r.type, 'gerencia');
      assert.equal(r.email, 'equipe@org.example');
      assert.equal(r.phone, '81999991234');
      assert.equal(r.organization_id, id);
      assert.equal(
        (
          await call(staff, '/api/setores', {
            organizationId: id,
            name: 'Tipo inválido',
            type: 'admin',
          })
        ).statusCode,
        400,
      );
    });
    await t.test(
      'administrador edita diretamente com versão e auditoria; dados extras são recusados',
      async () => {
        const id = await org(),
          s = await sector(id);
        const r = await edit(admin, 'orgaos', id, { name: 'Órgão atualizado' });
        assert.equal(r.json().status, 'applied');
        assert.equal((await detail('orgaos', id)).version, 2);
        assert.equal((await edit(admin, 'setores', s, { type: 'diretoria' })).statusCode, 200);
        assert.equal((await detail('setores', s)).type, 'diretoria');
        assert.ok(
          (
            await owner.query(
              "SELECT 1 FROM audit_events WHERE action='organization.updated' AND resource_id=$1",
              [id],
            )
          ).rows[0],
        );
        const before = await detail('orgaos', id);
        assert.equal(
          (
            await call(staff, '/api/orgaos/' + id + '/editar', {
              expectedVersion: before.version,
              reason: 'Tentativa de sobrepor aprovação',
              data: { ...dataFor('orgaos', before), active: false },
              status: 'approved',
            })
          ).statusCode,
          400,
        );
      },
    );
    await t.test(
      'GRGD propõe edição de órgão e setor sem efetivar; apenas admin aprova',
      async () => {
        const id = await org(),
          s = await sector(id);
        for (const [path, target, patch] of [
          ['orgaos', id, { phone: '8130005678' }],
          ['setores', s, { email: 'nova@org.example' }],
        ] as const) {
          const before = await detail(path, target);
          const r = await edit(staff, path, target, patch);
          assert.equal(r.json().status, 'pending');
          assert.deepEqual(dataFor(path, await detail(path, target)), dataFor(path, before));
          assert.equal((await decide(r.json().id, 'approve', staff)).statusCode, 403);
          assert.equal((await decide(r.json().id)).statusCode, 200);
          const after = await detail(path, target);
          for (const [key, value] of Object.entries(patch)) assert.equal(after[key], value);
          assert.equal(after.version, before.version + 1);
        }
      },
    );
    await t.test(
      'reprovação preserva edição e exclusão propostas e registra o motivo',
      async () => {
        const id = await org();
        for (const operation of ['edit', 'delete']) {
          const before = await detail('orgaos', id);
          const r =
            operation === 'edit'
              ? await edit(staff, 'orgaos', id, { name: 'Nome não aprovado' })
              : await remove(staff, 'orgaos', id);
          assert.equal((await decide(r.json().id, 'reject')).statusCode, 200);
          assert.deepEqual(await detail('orgaos', id), before);
          const q = (await call(admin, '/api/revisoes-cadastrais/' + r.json().id)).json().request;
          assert.equal(q.status, 'rejected');
          assert.equal(q.review_reason, 'Conferência administrativa registrada');
        }
      },
    );
    await t.test(
      'exclusão de setor depende de aprovação e preserva colaboradores e inscrições',
      async () => {
        const id = await org(),
          s = await sector(id),
          person = randomUUID(),
          participant = randomUUID(),
          registration = randomUUID();
        await owner.query("INSERT INTO people(id,full_name)VALUES($1,'Colaborador histórico')", [
          person,
        ]);
        await owner.query(
          'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email)VALUES($1,$2,$3,$4,$5)',
          [participant, person, id, s, person + '@org.example'],
        );
        await owner.query(
          'INSERT INTO registrations(id,event_id,participant_id,organization_id,sector_id,created_by,membership_id,request_key)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            registration,
            ids.event,
            participant,
            id,
            s,
            ids.admin,
            '50000000-0000-4000-8000-000000000001',
            randomUUID(),
          ],
        );
        const r = await remove(staff, 'setores', s);
        assert.equal((await detail('setores', s)).active, true);
        assert.equal((await decide(r.json().id)).statusCode, 200);
        assert.equal((await detail('setores', s)).active, false);
        assert.ok(
          (await owner.query('SELECT 1 FROM participants WHERE id=$1', [participant])).rows[0],
        );
        assert.ok(
          (await owner.query('SELECT 1 FROM registrations WHERE id=$1', [registration])).rows[0],
        );
        assert.equal(
          (await call(admin, '/api/setores?organizationId=' + id)).json().items.length,
          0,
        );
        assert.equal(
          (
            await call(admin, '/api/eventos/' + ids.event + '/inscricoes', {
              participantId: participant,
              requestKey: randomUUID(),
            })
          ).statusCode,
          404,
        );
      },
    );
    await t.test('exclusão de órgão preserva setores físicos e impede novos usos', async () => {
      const id = await org(),
        s = await sector(id);
      assert.equal((await remove(admin, 'orgaos', id)).json().status, 'applied');
      assert.equal((await detail('orgaos', id)).active, false);
      assert.ok((await owner.query('SELECT 1 FROM sectors WHERE id=$1', [s])).rows[0]);
      assert.equal((await call(admin, '/api/setores?organizationId=' + id)).json().items.length, 0);
      assert.equal(
        (await call(staff, '/api/setores', { organizationId: id, name: 'Setor vedado' }))
          .statusCode,
        400,
      );
      assert.equal((await edit(admin, 'setores', s, { name: 'Vedado' })).statusCode, 409);
    });
    await t.test('órgão do contexto administrativo atual é protegido contra exclusão', async () => {
      const r = await remove(admin, 'orgaos', ids.ati);
      assert.equal(r.statusCode, 409);
      assert.equal(r.json().code, 'CURRENT_ORGANIZATION');
      assert.equal((await detail('orgaos', ids.ati)).active, true);
    });
    await t.test(
      'gestor e conta comum não editam, excluem ou decidem; ficha respeita escopo',
      async () => {
        for (const u of [manager, common]) {
          assert.equal(
            (await edit(u, 'orgaos', ids.aurora, { name: 'Tentativa negada' })).statusCode,
            403,
          );
          assert.equal((await remove(u, 'setores', ids.sectorA)).statusCode, 403);
          assert.equal((await call(u, '/api/revisoes-cadastrais')).statusCode, 403);
        }
        assert.equal((await call(manager, '/api/orgaos/' + ids.aurora)).statusCode, 200);
        assert.equal((await call(manager, '/api/setores/' + ids.sectorB)).statusCode, 403);
        assert.equal((await call(manager, '/api/orgaos/' + ids.horizonte)).statusCode, 403);
        assert.equal((await call(manager, '/api/orgaos/' + ids.aurora)).json().impact, null);
      },
    );
    await t.test(
      'duplicidade de propostas e versões antigas são recusadas sem sobrescrever dados',
      async () => {
        const id = await org();
        const before = await detail('orgaos', id);
        const first = await edit(staff, 'orgaos', id, { name: 'Proposta antiga' });
        assert.equal((await remove(staff, 'orgaos', id)).statusCode, 409);
        await edit(admin, 'orgaos', id, { name: 'Atualização mais recente' });
        const decision = await decide(first.json().id);
        assert.equal(decision.statusCode, 409);
        assert.equal(decision.json().code, 'CATALOG_CHANGED');
        assert.equal(
          (await call(admin, '/api/revisoes-cadastrais/' + first.json().id)).json().stale,
          true,
        );
        assert.equal((await detail('orgaos', id)).name, 'Atualização mais recente');
        assert.equal(
          (
            await call(admin, '/api/orgaos/' + id + '/editar', {
              expectedVersion: before.version,
              reason: 'Versão antiga',
              data: { ...dataFor('orgaos', before), name: 'Não sobrescrever' },
            })
          ).statusCode,
          409,
        );
        assert.equal((await decide(first.json().id, 'reject')).statusCode, 200);
      },
    );
    await t.test(
      'GRGD cancela apenas sua proposta e pode reenviar; payload fica protegido no banco',
      async () => {
        const id = await org();
        const r = await edit(staff, 'orgaos', id, { name: 'Proposta cancelada' });
        assert.equal(
          (await call(admin, '/api/revisoes-cadastrais/' + r.json().id + '/cancelar', {}))
            .statusCode,
          403,
        );
        await assert.rejects(
          db.query("UPDATE catalog_change_requests SET proposed_data='{}' WHERE id=$1", [
            r.json().id,
          ]),
          /permission denied/i,
        );
        assert.equal(
          (await call(staff, '/api/revisoes-cadastrais/' + r.json().id + '/cancelar', {}))
            .statusCode,
          200,
        );
        assert.equal((await decide(r.json().id)).statusCode, 409);
        assert.equal(
          (await edit(staff, 'orgaos', id, { name: 'Novo envio' })).json().status,
          'pending',
        );
      },
    );
    await t.test('aprovações concorrentes aplicam uma vez e repetição é idempotente', async () => {
      const id = await org(),
        r = await edit(staff, 'orgaos', id, { name: 'Aprovação única' });
      const responses = await Promise.all([decide(r.json().id), decide(r.json().id)]);
      for (const x of responses) assert.equal(x.statusCode, 200, x.body);
      assert.equal(responses.filter((x) => x.json().replayed).length, 1);
      assert.equal((await detail('orgaos', id)).version, 2);
      assert.equal(
        (
          await owner.query(
            "SELECT count(*)::int AS n FROM audit_events WHERE resource_id=$1 AND action='organization.updated'",
            [id],
          )
        ).rows[0].n,
        1,
      );
    });
    await t.test(
      'conflito de sigla surgido após envio não aprova nem perde a proposta',
      async () => {
        const id = await org();
        const code = 'NOVO-' + randomUUID().slice(0, 6);
        const r = await edit(staff, 'orgaos', id, { code });
        await org({ code });
        assert.equal((await decide(r.json().id)).statusCode, 409);
        assert.equal(
          (await call(admin, '/api/revisoes-cadastrais/' + r.json().id)).json().request.status,
          'pending',
        );
      },
    );
    await t.test(
      'GRGD não usa o cadastro repetido para contornar uma revisão de setor',
      async () => {
        const id = await org(),
          s = await sector(id),
          before = await detail('setores', s);
        const r = await call(staff, '/api/setores', {
          organizationId: id,
          ...dataFor('setores', before),
          email: 'nao-sobrescrever@org.example',
          type: 'coordenacao',
        });
        assert.equal(r.json().createdCount, 0);
        assert.deepEqual(await detail('setores', s), before);
      },
    );
    await t.test('GRGD só consulta e cancela suas próprias propostas', async () => {
      const id = await org(),
        request = await edit(staff, 'orgaos', id, { name: 'Proposta privada da equipe' }),
        person = randomUUID();
      await owner.query("INSERT INTO people(id,full_name)VALUES($1,'Outra pessoa GRGD')", [person]);
      await owner.query(
        "INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,'urn:prgd:development',$3)",
        [randomUUID(), person, person],
      );
      await owner.query('INSERT INTO access_accounts(person_id)VALUES($1)', [person]);
      await owner.query(
        "INSERT INTO memberships(id,person_id,organization_id,role,status,approved_by)VALUES($1,$2,$3,'grgd','active',$4)",
        [randomUUID(), person, ids.ati, ids.admin],
      );
      const other = await login(person);
      assert.equal(
        (await call(other, '/api/revisoes-cadastrais/' + request.json().id)).statusCode,
        404,
      );
      assert.equal(
        (await call(other, '/api/revisoes-cadastrais/' + request.json().id + '/cancelar', {}))
          .statusCode,
        403,
      );
      assert.ok(
        !(await call(other, '/api/revisoes-cadastrais'))
          .json()
          .items.some((row: any) => row.id === request.json().id),
      );
    });
    await t.test(
      'edição do próprio órgão e criação concorrente não travam o contexto',
      async () => {
        const before = await detail('orgaos', ids.ati);
        try {
          const results = await Promise.all([
            edit(admin, 'orgaos', ids.ati, { phone: '8130009012' }),
            call(staff, '/api/setores', {
              organizationId: ids.aurora,
              name: 'Concorrência ' + randomUUID(),
            }),
          ]);
          for (const r of results) assert.equal(r.statusCode, 200, r.body);
        } finally {
          await owner.query('UPDATE organizations SET phone=$1 WHERE id=$2', [
            before.phone,
            ids.ati,
          ]);
        }
      },
    );
    await t.test(
      'edição institucional simultânea ao cadastro profissional não bloqueia a pessoa',
      async () => {
        const id = await org(),
          s = await sector(id),
          personName = (await owner.query('SELECT full_name FROM people WHERE id=$1', [ids.admin]))
            .rows[0].full_name;
        if (!embedded)
          await owner.query(
            "CREATE FUNCTION delay_profile_catalog_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id='20000000-0000-4000-8000-000000000001' THEN PERFORM pg_sleep(0.2); END IF; RETURN NEW; END $$; CREATE TRIGGER delay_profile_catalog_test BEFORE UPDATE ON people FOR EACH ROW EXECUTE FUNCTION delay_profile_catalog_test();",
          );
        try {
          const profile = call(admin, '/api/meu-cadastro/salvar', {
            name: personName,
            phone: '81999991234',
            workEmail: 'profile-' + randomUUID() + '@org.example',
            registrationNumber: '',
            organizationId: id,
            sectorId: s,
          });
          if (!embedded) await new Promise((resolve) => setTimeout(resolve, 50));
          const responses = await Promise.all([
            profile,
            edit(admin, 'orgaos', id, { phone: '8130000999' }),
          ]);
          for (const r of responses) assert.equal(r.statusCode, 200, r.body);
        } finally {
          if (!embedded)
            await owner.query(
              'DROP TRIGGER delay_profile_catalog_test ON people; DROP FUNCTION delay_profile_catalog_test();',
            );
          await owner.query('DELETE FROM professional_profiles WHERE person_id=$1', [ids.admin]);
        }
      },
    );
    await t.test('falha de auditoria desfaz aprovação, exclusão e solicitação', async () => {
      const id = await org();
      const r = await edit(staff, 'orgaos', id, { name: 'Não confirmar sem auditoria' });
      await owner.query(
        "CREATE FUNCTION fail_catalog_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action IN('catalog_change.approved','organization.deleted','catalog_change.submitted') THEN RAISE EXCEPTION 'test rollback'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_catalog_test BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION fail_catalog_test();",
      );
      try {
        const before = await detail('orgaos', id);
        assert.equal((await decide(r.json().id)).statusCode, 500);
        assert.deepEqual(await detail('orgaos', id), before);
        assert.equal(
          (await call(admin, '/api/revisoes-cadastrais/' + r.json().id)).json().request.status,
          'pending',
        );
        assert.equal((await remove(admin, 'orgaos', id)).statusCode, 500);
        assert.equal((await detail('orgaos', id)).active, true);
        const second = await org();
        assert.equal(
          (await edit(staff, 'orgaos', second, { name: 'Falha no envio' })).statusCode,
          500,
        );
        assert.equal(
          (
            await owner.query('SELECT 1 FROM catalog_change_requests WHERE resource_id=$1', [
              second,
            ])
          ).rows.length,
          0,
        );
      } finally {
        await owner.query(
          'DROP TRIGGER fail_catalog_test ON audit_events; DROP FUNCTION fail_catalog_test();',
        );
      }
    });
  } finally {
    await app.close();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});
