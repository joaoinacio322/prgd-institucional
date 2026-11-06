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
void test('Acesso comum imediato, eventos públicos e delegação de NSI', async (t) => {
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
  type Login = { id: string; cookie: string; csrf: string };
  async function login(id: string): Promise<Login> {
    const r = await app.inject({
      method: 'POST',
      url: '/auth/development',
      headers: { origin },
      payload: { personId: id },
    });
    assert.equal(r.statusCode, 200, r.body);
    const cookie = (
      Array.isArray(r.headers['set-cookie']) ? r.headers['set-cookie'][0] : r.headers['set-cookie']
    )!.split(';')[0];
    const s = (await app.inject({ url: '/api/session', headers: { cookie } })).json();
    return { id, cookie, csrf: s.csrfToken };
  }
  async function user() {
    const id = randomUUID();
    await owner.query("INSERT INTO people(id,full_name)VALUES($1,'Usuário comum de eventos')", [
      id,
    ]);
    await owner.query(
      "INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,'urn:prgd:development',$3)",
      [randomUUID(), id, id],
    );
    await owner.query('INSERT INTO access_accounts(person_id)VALUES($1)', [id]);
    return login(id);
  }
  const call = (u: Login, url: string, body?: Record<string, unknown>) =>
    app.inject({
      method: body === undefined ? 'GET' : 'POST',
      url,
      headers: { origin, cookie: u.cookie, 'x-csrf-token': u.csrf },
      ...(body === undefined ? {} : { payload: body }),
    });
  const profile = () => ({
    name: 'Usuário de eventos',
    phone: '81999991234',
    workEmail: randomUUID() + '@teste.example',
    registrationNumber: '',
    organizationId: ids.aurora,
    sectorId: ids.sectorA,
  });
  async function save(u: Login) {
    const b = profile();
    const r = await call(u, '/api/meu-cadastro/salvar', b);
    assert.equal(r.statusCode, 200, r.body);
    return b;
  }
  async function event({
    audience = 'all',
    status = 'open',
    capacity = 10,
    title = 'Evento ' + randomUUID(),
  }: { audience?: string; status?: string; capacity?: number | null; title?: string } = {}) {
    const id = randomUUID();
    await owner.query(
      "INSERT INTO events(id,title,description,starts_at,registration_opens_at,registration_closes_at,location,capacity,status,audience,responsible_id,created_by)VALUES($1,$2,'Descrição de evento de teste',now()+interval '2 days',now()-interval '1 hour',now()+interval '1 day','Sala teste',$3,$4,$5,$6,$6)",
      [id, title, capacity, status, audience, ids.admin],
    );
    if (audience === 'restricted')
      await owner.query('INSERT INTO event_organizations(event_id,organization_id)VALUES($1,$2)', [
        id,
        ids.aurora,
      ]);
    return id;
  }
  const admin = await login(ids.admin),
    staff = await login(ids.staff),
    manager = await login(ids.managerA);
  const reserve = (u: Login, id: string, key = randomUUID()) =>
    call(u, '/api/area-eventos/' + id + '/inscricao', { requestKey: key });
  try {
    await t.test(
      'agenda filtra antes de paginar, ordena e preserva o acesso por perfil',
      async () => {
        const u = await user();
        const prefix = 'Agenda QA ' + randomUUID();
        const near = await event({ title: prefix + ' B' });
        const far = await event({ title: prefix + ' A' });
        const closed = await event({ title: prefix + ' C', status: 'closed' });
        const soon = await event({ title: prefix + ' D' });
        const cancelled = await event({ title: prefix + ' E', status: 'cancelled' });
        const restricted = await event({ title: prefix + ' F', audience: 'restricted' });
        const draft = await event({ title: prefix + ' G', status: 'draft' });
        await owner.query("UPDATE events SET starts_at=now()+interval '4 days' WHERE id=$1", [far]);
        await owner.query(
          "UPDATE events SET registration_opens_at=now()+interval '1 hour' WHERE id=$1",
          [soon],
        );
        for (const [actor, path] of [
          [u, '/api/area-eventos'],
          [manager, '/api/eventos'],
          [admin, '/api/eventos'],
          [staff, '/api/eventos'],
        ] as const) {
          const base = path + '?q=' + encodeURIComponent(prefix);
          const expected = path === '/api/area-eventos' ? [near, far] : [near, restricted, far];
          const open = await call(actor, base + '&registration=open&sort=soonest');
          assert.equal(open.statusCode, 200, open.body);
          const items = open.json().items;
          assert.deepEqual(new Set(items.map((e: any) => e.id)), new Set(expected));
          assert.equal(items.at(-1).id, far);
          const first = (await call(actor, base + '&registration=open&sort=latest&limit=1')).json();
          assert.equal(first.items[0].id, far);
          assert.equal(first.nextOffset, 1);
          const second = (
            await call(actor, base + '&registration=open&sort=latest&limit=1&offset=1')
          ).json();
          assert.notEqual(second.items[0].id, far);
          const alphabetic = (await call(actor, base + '&registration=open&sort=title')).json()
            .items;
          assert.equal(alphabetic[0].id, far);
          const upcoming = (await call(actor, base + '&period=upcoming')).json().items;
          assert.ok(upcoming.some((e: any) => e.id === closed));
          assert.ok(upcoming.some((e: any) => e.id === soon));
          assert.ok(!upcoming.some((e: any) => [cancelled, draft].includes(e.id)));
          assert.equal((await call(actor, base + '&sort=invalid')).statusCode, 400);
          assert.equal((await call(actor, base + '&period=invalid')).statusCode, 400);
          assert.equal((await call(actor, base + '&registration=invalid')).statusCode, 400);
        }
        // A newly full event must disappear from the open-registration filter.
        await save(u);
        await owner.query('UPDATE events SET capacity=1 WHERE id=$1', [near]);
        assert.equal((await reserve(u, near)).statusCode, 200);
        assert.ok(
          !(
            await call(
              u,
              '/api/area-eventos?q=' + encodeURIComponent(prefix) + '&registration=open',
            )
          )
            .json()
            .items.some((e: any) => e.id === near),
        );
        await owner.query(
          "UPDATE events SET starts_at=now(), registration_opens_at=now()-interval '2 days', registration_closes_at=now()-interval '1 day' WHERE id=$1",
          [far],
        );
        assert.ok(
          !(await call(u, '/api/area-eventos?q=' + encodeURIComponent(prefix) + '&period=upcoming'))
            .json()
            .items.some((e: any) => e.id === far),
        );
      },
    );
    await t.test(
      'login sem vínculo acessa eventos públicos e continua impedido de gerenciar órgãos',
      async () => {
        const u = await user();
        assert.equal((await app.inject({ url: '/api/area-eventos' })).statusCode, 401);
        assert.equal((await call(u, '/api/area-eventos')).statusCode, 200);
        for (const path of [
          '/api/orgaos',
          '/api/colaboradores',
          '/api/contas',
          '/api/gestores-nsi',
          '/api/gestores-nsi/pessoas',
          '/api/solicitacoes-cadastro',
        ])
          assert.equal((await call(u, path)).statusCode, 403);
        assert.deepEqual((await call(u, '/api/session')).json().memberships, []);
      },
    );
    await t.test(
      'cadastro salva diretamente sem participação solicitada ou aprovação',
      async () => {
        const u = await user(),
          b = await save(u);
        assert.equal((await call(u, '/api/meu-cadastro')).json().profile.work_email, b.workEmail);
        assert.equal(
          (await owner.query('SELECT 1 FROM registration_requests WHERE person_id=$1', [u.id])).rows
            .length,
          0,
        );
        assert.equal(
          (await owner.query('SELECT 1 FROM memberships WHERE person_id=$1', [u.id])).rows.length,
          0,
        );
        for (const extra of [
          { role: 'admin' },
          { requestedKind: 'grgd' },
          { approvedBy: ids.admin },
        ])
          assert.equal(
            (await call(u, '/api/meu-cadastro/salvar', { ...b, ...extra })).statusCode,
            400,
          );
      },
    );
    await t.test('pedido legado pendente não impede cadastro nem acesso comum', async () => {
      const u = await user(),
        b = profile();
      const old = await call(u, '/api/meu-cadastro/solicitacoes', {
        ...b,
        requestedKind: 'participant',
        justification: 'Pedido antigo',
      });
      assert.equal(old.statusCode, 200, old.body);
      assert.equal((await call(u, '/api/meu-cadastro/salvar', b)).statusCode, 200);
      assert.equal((await call(u, '/api/area-eventos')).statusCode, 200);
      assert.equal(
        (await owner.query('SELECT status FROM registration_requests WHERE id=$1', [old.json().id]))
          .rows[0].status,
        'pending',
      );
    });
    await t.test('não há fallback para restritos quando não existem públicos', async () => {
      const u = await user(),
        name = 'Somente privado ' + randomUUID(),
        privateId = await event({ audience: 'restricted', title: name });
      assert.deepEqual(
        (await call(u, '/api/area-eventos?q=' + encodeURIComponent(name))).json().items,
        [],
      );
      assert.equal((await reserve(u, privateId)).statusCode, 403);
    });
    await t.test(
      'órgão informado ou colaborador validado não revela restritos na área comum',
      async () => {
        const u = await user(),
          b = await save(u),
          title = 'Privado confirmado ' + randomUUID(),
          id = await event({ audience: 'restricted', title });
        await owner.query(
          'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email,affiliation_verified)VALUES($1,$2,$3,$4,$5,true)',
          [randomUUID(), u.id, ids.aurora, ids.sectorA, b.workEmail],
        );
        assert.deepEqual(
          (await call(u, '/api/area-eventos?q=' + encodeURIComponent(title))).json().items,
          [],
        );
        assert.equal((await reserve(u, id)).statusCode, 403);
      },
    );
    await t.test('rascunho público não aparece nem permite inscrição pelo endereço', async () => {
      const u = await user(),
        title = 'Rascunho ' + randomUUID(),
        id = await event({ status: 'draft', title });
      assert.deepEqual(
        (await call(u, '/api/area-eventos?q=' + encodeURIComponent(title))).json().items,
        [],
      );
      assert.equal((await reserve(u, id)).statusCode, 403);
    });
    await t.test('inscrição própria exige cadastro e usa somente a pessoa da sessão', async () => {
      const u = await user(),
        id = await event();
      const missing = await reserve(u, id);
      assert.equal(missing.statusCode, 400);
      assert.equal(missing.json().code, 'PROFILE_REQUIRED');
      await save(u);
      assert.equal(
        (
          await call(u, '/api/area-eventos/' + id + '/inscricao', {
            requestKey: randomUUID(),
            participantId: ids.participantA,
          })
        ).statusCode,
        400,
      );
      const key = randomUUID(),
        r = await reserve(u, id, key);
      assert.equal(r.statusCode, 200, r.body);
      const row = (
        await owner.query(
          'SELECT r.*,t.person_id,t.affiliation_verified FROM registrations r JOIN participants t ON t.id=r.participant_id WHERE r.id=$1',
          [r.json().id],
        )
      ).rows[0];
      assert.equal(row.person_id, u.id);
      assert.equal(row.created_by, u.id);
      assert.equal(row.membership_id, null);
      assert.equal(row.source, 'self');
      assert.equal(row.affiliation_verified, false);
      assert.equal((await reserve(u, id, key)).json().id, r.json().id);
      assert.equal((await reserve(u, id)).statusCode, 409);
      const other = await user();
      assert.equal((await call(other, '/api/minhas-inscricoes')).json().items.length, 0);
      assert.equal(
        (await call(other, '/api/minhas-inscricoes/' + r.json().id + '/cancelar', {})).statusCode,
        404,
      );
      assert.equal((await call(u, '/api/minhas-inscricoes')).json().items[0].id, r.json().id);
      assert.equal(
        (await call(u, '/api/minhas-inscricoes/' + r.json().id + '/cancelar', {})).statusCode,
        200,
      );
      assert.equal(
        (await call(u, '/api/minhas-inscricoes/' + r.json().id + '/cancelar', {})).json().replayed,
        true,
      );
      assert.equal((await reserve(u, id)).statusCode, 200);
    });
    await t.test('histórico pessoal inclui somente a própria inscrição restrita', async () => {
      const u = await user(),
        b = await save(u),
        id = await event({ audience: 'restricted' }),
        part = randomUUID(),
        reg = randomUUID();
      await owner.query(
        'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email)VALUES($1,$2,$3,$4,$5)',
        [part, u.id, ids.aurora, ids.sectorA, b.workEmail],
      );
      await owner.query(
        'INSERT INTO registrations(id,event_id,participant_id,organization_id,sector_id,created_by,membership_id,request_key)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [reg, id, part, ids.aurora, ids.sectorA, ids.managerA, ids.membershipA, randomUUID()],
      );
      assert.equal((await call(u, '/api/minhas-inscricoes')).json().items[0].id, reg);
      assert.equal((await call(await user(), '/api/area-eventos/' + id)).statusCode, 404);
      assert.equal((await call(u, '/api/area-eventos/' + id)).statusCode, 200);
      assert.equal(
        (await call(u, '/api/minhas-inscricoes/' + reg + '/cancelar', {})).statusCode,
        200,
      );
    });
    await t.test(
      'término retira evento da agenda e mantém somente histórico pessoal e gestão global',
      async () => {
        const u = await user(),
          outsider = await user();
        await save(u);
        const title = 'Histórico ' + randomUUID(),
          id = await event({ title });
        const reg = (await reserve(u, id)).json().id;
        await owner.query(
          "UPDATE events SET registration_opens_at=now()-interval '5 hours', registration_closes_at=now()-interval '4 hours',starts_at=now()-interval '3 hours',ends_at=now()-interval '2 hours' WHERE id=$1",
          [id],
        );
        for (const actor of [u, outsider, manager]) {
          assert.deepEqual(
            (await call(actor, '/api/area-eventos?q=' + encodeURIComponent(title))).json().items,
            [],
          );
        }
        assert.deepEqual(
          (await call(manager, '/api/eventos?q=' + encodeURIComponent(title))).json().items,
          [],
        );
        for (const actor of [admin, staff]) {
          assert.equal(
            (await call(actor, '/api/eventos?q=' + encodeURIComponent(title))).json().items[0].id,
            id,
          );
          assert.equal((await call(actor, '/api/area-eventos/' + id)).statusCode, 200);
        }
        assert.equal((await call(outsider, '/api/area-eventos/' + id)).statusCode, 404);
        assert.equal((await call(manager, '/api/area-eventos/' + id)).statusCode, 404);
        assert.equal(
          (await call(manager, '/api/eventos/' + id + '/minha-inscricao')).statusCode,
          404,
        );
        const detail = (await call(u, '/api/area-eventos/' + id)).json();
        assert.equal(detail.event.lifecycle, 'finished');
        assert.equal(detail.registration.id, reg);
        assert.equal(detail.registration.attendance_closed, true);
        assert.equal((await call(u, '/api/minhas-inscricoes?period=past')).json().items[0].id, reg);
        assert.deepEqual(
          (await call(u, '/api/minhas-inscricoes?period=upcoming')).json().items,
          [],
        );
        assert.equal((await call(u, '/api/minhas-inscricoes?period=invalid')).statusCode, 400);
        assert.equal(
          (await call(u, '/api/minhas-inscricoes/' + reg + '/cancelar', {})).statusCode,
          409,
        );
        assert.equal((await reserve(outsider, id)).statusCode, 409);
        assert.deepEqual((await call(manager, '/api/inscricoes?eventId=' + id)).json().items, []);
        assert.equal((await call(staff, '/api/inscricoes?eventId=' + id)).json().items[0].id, reg);
        assert.equal(
          (await call(manager, '/api/presencas/acompanhamento?eventId=' + id)).statusCode,
          404,
        );
        assert.equal(
          (await call(manager, '/api/presencas/relatorio?eventId=' + id)).json().totals.total,
          0,
        );
        assert.equal(
          (await call(staff, '/api/presencas/relatorio?eventId=' + id)).json().totals.total,
          1,
        );
        const csv = await call(manager, '/api/inscricoes/exportar', { eventId: id });
        assert.equal(csv.statusCode, 200, csv.body);
        assert.ok(!csv.body.includes(title));
        // Gestor inscrito conserva somente sua própria linha histórica, sem dados dos colegas.
        const managerPart = randomUUID(),
          managerReg = randomUUID();
        await owner.query(
          'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email)VALUES($1,$2,$3,$4,$5)',
          [managerPart, ids.managerA, ids.aurora, ids.sectorA, randomUUID() + '@teste.example'],
        );
        await owner.query(
          'INSERT INTO registrations(id,event_id,participant_id,organization_id,sector_id,created_by,membership_id,request_key)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            managerReg,
            id,
            managerPart,
            ids.aurora,
            ids.sectorA,
            ids.managerA,
            ids.membershipA,
            randomUUID(),
          ],
        );
        const ownHistory = (await call(manager, '/api/presencas/relatorio?eventId=' + id)).json();
        assert.equal(ownHistory.totals.total, 1);
        assert.equal(ownHistory.items[0].id, managerReg);
        assert.equal(
          (await call(manager, '/api/area-eventos/' + id)).json().registration.id,
          managerReg,
        );
        assert.equal(
          (await call(staff, '/api/presencas/relatorio?eventId=' + id)).json().totals.total,
          2,
        );
        // Mudar de órgão ou perder vínculo não apaga o histórico do próprio inscrito.
        await owner.query("UPDATE events SET audience='restricted' WHERE id=$1", [id]);
        assert.equal((await call(u, '/api/area-eventos/' + id)).statusCode, 200);
        assert.equal(
          (await call(u, '/api/minhas-inscricoes/' + reg + '/presenca')).json().state,
          'closed',
        );
        assert.equal(
          (await call(outsider, '/api/minhas-inscricoes/' + reg + '/presenca')).statusCode,
          404,
        );
      },
    );
    await t.test(
      'eventos sem término usam fim do dia em Pernambuco e filtro precede paginação',
      async () => {
        const u = await user(),
          prefix = 'Calendário ' + randomUUID();
        for (let i = 0; i < 3; i++) {
          const id = await event({ title: prefix + ' anterior ' + i });
          await owner.query(
            "UPDATE events SET registration_opens_at=now()-interval '5 days',registration_closes_at=now()-interval '4 days',starts_at=now()-interval '3 days' WHERE id=$1",
            [id],
          );
          assert.equal((await call(u, '/api/area-eventos/' + id)).statusCode, 404);
        }
        const a = await event({ title: prefix + ' próximo A' }),
          b = await event({ title: prefix + ' próximo B' });
        const first = (
          await call(u, '/api/area-eventos?limit=1&q=' + encodeURIComponent(prefix))
        ).json();
        assert.equal(first.items.length, 1);
        assert.equal(first.nextOffset, 1);
        const second = (
          await call(u, '/api/area-eventos?limit=1&offset=1&q=' + encodeURIComponent(prefix))
        ).json();
        assert.equal(second.items.length, 1);
        assert.equal(second.nextOffset, null);
        assert.deepEqual(new Set([first.items[0].id, second.items[0].id]), new Set([a, b]));
        // 23:59:59 Recife ainda é o dia do evento; 00:00 do dia seguinte encerra.
        const sql =
          'SELECT ' +
          (await import('../apps/api/src/modules/event-visibility.js')).eventEndSql +
          " AS end FROM (SELECT '2030-02-01T22:00:00-03:00'::timestamptz AS starts_at,NULL::timestamptz AS ends_at)e";
        assert.equal(
          new Date((await owner.query(sql)).rows[0].end).toISOString(),
          '2030-02-02T03:00:00.000Z',
        );
      },
    );
    await t.test(
      'responsável do evento é restrito a GRGD e admin na API e no relatório',
      async () => {
        const common = await user(),
          title = 'Responsável privado ' + randomUUID(),
          id = await event({ title });
        const assertHidden = (event: any) => {
          assert.ok(!Object.hasOwn(event, 'responsible_id'));
          assert.ok(!Object.hasOwn(event, 'responsible_name'));
        };
        for (const actor of [common, manager]) {
          assertHidden(
            (await call(actor, '/api/area-eventos?q=' + encodeURIComponent(title))).json().items[0],
          );
          assertHidden((await call(actor, '/api/area-eventos/' + id)).json().event);
        }
        assertHidden(
          (await call(manager, '/api/eventos?q=' + encodeURIComponent(title))).json().items[0],
        );
        for (const actor of [admin, staff]) {
          assert.equal(
            (await call(actor, '/api/area-eventos/' + id)).json().event.responsible_name,
            (await owner.query('SELECT full_name FROM people WHERE id=$1', [ids.admin])).rows[0]
              .full_name,
          );
          const internal = (await call(actor, '/api/eventos?q=' + encodeURIComponent(title))).json()
            .items[0];
          assert.equal(internal.responsible_id, ids.admin);
          assert.ok(internal.responsible_name);
        }
        // Relatório gerencial acessível ao gestor mantém os demais dados do evento.
        await save(common);
        assert.equal((await reserve(common, id)).statusCode, 200);
        const print = await call(manager, '/api/presencas/imprimir', { eventId: id });
        assert.equal(print.statusCode, 200, print.body);
        assert.ok(print.body.includes(title));
        assert.ok(!print.body.includes('Responsável pelo evento'));
        const internal = await call(staff, '/api/presencas/imprimir', { eventId: id });
        assert.equal(internal.statusCode, 200, internal.body);
        assert.ok(internal.body.includes('Responsável pelo evento'));
      },
    );
    await t.test('capacidade global em branco permite várias inscrições sem expor números', async () => {
      const a = await user(), b = await user();
      await save(a);
      await save(b);
      const id = await event({ capacity: null });
      const listing = (await call(a, '/api/area-eventos')).json().items.find((e: any) => e.id === id);
      assert.ok(listing);
      assert.equal('capacity' in listing, false);
      assert.equal('occupied' in listing, false);
      const detail = (await call(a, '/api/area-eventos/' + id)).json().event;
      assert.equal('capacity' in detail, false);
      assert.equal('occupied' in detail, false);
      const results = await Promise.all([reserve(a, id), reserve(b, id)]);
      assert.deepEqual(results.map((r) => r.statusCode), [200, 200]);
      assert.equal((await owner.query(
        "SELECT count(*)::int AS total FROM registrations WHERE event_id=$1 AND status='confirmed'",
        [id],
      )).rows[0].total, 2);
    });
    await t.test('última vaga é compartilhada entre inscrições próprias e gerenciais', async () => {
      const u = await user();
      await save(u);
      const id = await event({ capacity: 1 });
      const rs = await Promise.all([
        reserve(u, id),
        call(manager, '/api/eventos/' + id + '/inscricoes', {
          participantId: ids.participantA,
          requestKey: randomUUID(),
        }),
      ]);
      assert.deepEqual(rs.map((r) => r.statusCode).sort(), [200, 409]);
      assert.equal(
        Number(
          (
            await owner.query(
              "SELECT count(*) FROM registrations WHERE event_id=$1 AND status='confirmed'",
              [id],
            )
          ).rows[0].count,
        ),
        1,
      );
    });
    await t.test('duas inscrições próprias simultâneas respeitam capacidade', async () => {
      const a = await user(),
        b = await user();
      await save(a);
      await save(b);
      const id = await event({ capacity: 1 });
      const rs = await Promise.all([reserve(a, id), reserve(b, id)]);
      assert.deepEqual(rs.map((r) => r.statusCode).sort(), [200, 409]);
    });
    await t.test('conta bloqueada e CSRF ausente não inscrevem', async () => {
      const u = await user();
      await save(u);
      const id = await event();
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/area-eventos/' + id + '/inscricao',
            headers: { cookie: u.cookie, origin },
            payload: { requestKey: randomUUID() },
          })
        ).statusCode,
        403,
      );
      await owner.query(
        "UPDATE access_accounts SET status='blocked',status_changed_by=$2 WHERE person_id=$1",
        [u.id, ids.admin],
      );
      assert.equal((await call(u, '/api/area-eventos')).statusCode, 401);
      assert.equal((await reserve(u, id)).statusCode, 401);
    });
    await t.test(
      'concessão direta de NSI exige administrador; GRGD usa revisão de perfil',
      async () => {
        const u = await user();
        const body = {
          personId: u.id,
          organizationId: ids.aurora,
          sectorId: ids.sectorA,
          validUntil: new Date(Date.now() + 86400000).toISOString(),
          designation: 'substituto',
          reason: 'Indicação formal de substituto',
        };
        assert.equal((await call(staff, '/api/gestores-nsi', body)).statusCode, 403);
        assert.equal((await call(admin, '/api/gestores-nsi', body)).statusCode, 200);
        const m = (await owner.query('SELECT * FROM memberships WHERE person_id=$1', [u.id]))
          .rows[0];
        assert.equal(m.role, 'manager');
        assert.equal(m.sector_id, ids.sectorA);
        assert.equal(m.approved_by, ids.admin);
        assert.equal(m.manager_designation, 'substituto');
        assert.equal(
          (
            await call(staff, '/api/gestores-nsi', {
              ...body,
              personId: (await user()).id,
              role: 'admin',
            })
          ).statusCode,
          400,
        );
        assert.equal(
          (
            await call(staff, '/api/vinculos', {
              personId: (await user()).id,
              organizationId: ids.ati,
              sectorId: null,
              role: 'grgd',
              validUntil: null,
            })
          ).statusCode,
          403,
        );
        assert.equal((await call(staff, '/api/contas')).statusCode, 200);
        assert.equal((await call(admin, '/api/gestores-nsi', body)).statusCode, 409);
        assert.equal((await call(manager, '/api/gestores-nsi', body)).statusCode, 403);
        assert.equal(
          (await call(staff, '/api/gestores-nsi', { ...body, personId: ids.staff })).statusCode,
          403,
        );
        const audit = (
          await owner.query(
            "SELECT details FROM audit_events WHERE action='nsi.approved' AND resource_id=$1",
            [m.id],
          )
        ).rows[0];
        assert.equal(audit.details.designation, 'substituto');
        const renewed = await call(admin, '/api/vinculos/' + m.id + '/renovar', {
          expectedValidUntil: new Date(m.valid_until).toISOString(),
          validUntil: new Date(Date.now() + 172800000).toISOString(),
          reason: 'Prorrogação da substituição autorizada',
        });
        assert.equal(renewed.statusCode, 200, renewed.body);
        assert.equal(
          (
            await owner.query('SELECT manager_designation FROM memberships WHERE id=$1', [
              renewed.json().id,
            ])
          ).rows[0].manager_designation,
          'substituto',
        );
      },
    );
    await t.test('GRGD opera órgãos e setores sem acesso às configurações de contas', async () => {
      const org = await call(staff, '/api/orgaos', {
        code: 'G' + randomUUID().slice(0, 8).toUpperCase(),
        name: 'Órgão criado pela equipe GRGD',
      });
      assert.equal(org.statusCode, 200, org.body);
      const sector = await call(staff, '/api/setores', {
        organizationId: org.json().id,
        name: 'Setor operacional',
      });
      assert.equal(sector.statusCode, 200, sector.body);
      assert.equal((await call(staff, '/api/contas/configuracao')).statusCode, 403);
      assert.equal(
        (await call(manager, '/api/orgaos', { code: 'NEGADO', name: 'Órgão indevido' })).statusCode,
        403,
      );
    });
    await t.test('falha na auditoria de autoinscrição desfaz participante e vaga', async () => {
      const u = await user();
      await save(u);
      const id = await event();
      await owner.query(
        "CREATE FUNCTION self_event_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='registration.self_confirmed' THEN RAISE EXCEPTION 'test rollback'; END IF; RETURN NEW; END $$; CREATE TRIGGER self_event_test_fail BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION self_event_test_fail();",
      );
      try {
        assert.equal((await reserve(u, id)).statusCode, 500);
        assert.equal(
          (await owner.query('SELECT 1 FROM participants WHERE person_id=$1', [u.id])).rows.length,
          0,
        );
        assert.equal(
          (await owner.query('SELECT 1 FROM registrations WHERE event_id=$1', [id])).rows.length,
          0,
        );
      } finally {
        await owner.query(
          'DROP TRIGGER self_event_test_fail ON audit_events; DROP FUNCTION self_event_test_fail();',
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
