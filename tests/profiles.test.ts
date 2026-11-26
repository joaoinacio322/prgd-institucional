import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { hashToken } from '../apps/api/src/auth/access.js';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';
const origin = 'http://localhost:5173';
// accounts.test.ts precisa executar primeiro: exercita a migração legada no banco nativo compartilhado.
void test('Filtros de colaboradores e troca de perfil com revisão administrativa', async (t) => {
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
  await seedDevelopment(owner, { legacySectorFixture: true });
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
    sectorManager = await login(ids.sectorManager),
    common = await login(ids.pending);
  const commonProposal = {
    profile: 'common',
    organizationId: null,
    sectorId: null,
    validUntil: null,
    designation: null,
  };
  const proposal = (profile = 'nsi_manager', extra: Record<string, unknown> = {}) => ({
    ...commonProposal,
    profile,
    organizationId: ids.aurora,
    sectorId: profile === 'sector_manager' ? ids.sectorA : null,
    designation: profile === 'nsi_manager' ? 'titular' : null,
    ...extra,
  });
  const nonce = randomUUID().slice(0, 8);
  async function account(name = 'Pessoa') {
    const r = await call(admin, '/api/contas', {
      personMode: 'new',
      name: 'Acesso-' + nonce + ' ' + name + ' ' + randomUUID().slice(0, 6),
    });
    assert.equal(r.statusCode, 200, r.body);
    return r.json().personId as string;
  }
  async function state(id: string) {
    const r = await call(admin, '/api/contas/' + id + '/permissoes');
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  }
  async function change(id: string, p: Record<string, unknown>, u = admin) {
    return call(u, '/api/contas/' + id + '/perfil', {
      expectedVersion: (await state(id)).version,
      proposal: p,
      reason: 'Revisão funcional autorizada no teste',
    });
  }
  async function submitted(id: string, p: Record<string, unknown> = proposal()) {
    const r = await change(id, p, staff);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().status, 'pending');
    return r.json().id as string;
  }
  const decide = (id: string, decision = 'approve', extra = {}, u = admin) =>
    call(u, '/api/revisoes-acesso/' + id + '/decisao', {
      decision,
      reason: 'Decisão conferida pelo administrador',
      ...extra,
    });
  async function participant(
    personId: string,
    org = ids.aurora,
    sector = ids.sectorA,
    job = 'Analista de TIC',
  ) {
    const id = randomUUID();
    await owner.query(
      'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email,job_title)VALUES($1,$2,$3,$4,$5,$6)',
      [id, personId, org, sector, randomUUID() + '@teste.example', job],
    );
    return id;
  }
  async function grant(
    id: string,
    org = ids.aurora,
    sector: string | null = null,
    role = 'manager',
  ) {
    const r = await call(admin, '/api/vinculos', {
      personId: id,
      organizationId: org,
      sectorId: sector,
      role,
      validUntil: null,
    });
    assert.equal(r.statusCode, 200, r.body);
    return r.json().id as string;
  }
  try {
    await t.test('combina órgão, setor, cargo, situação e perfil antes da paginação', async () => {
      const u = await account('NSI filtrável');
      await participant(u);
      await grant(u);
      const other = await account('Outro órgão');
      await participant(other, ids.horizonte, ids.sectorB);
      await grant(other, ids.horizonte);
      const noAccount = randomUUID();
      await owner.query('INSERT INTO people(id,full_name)VALUES($1,$2)', [
        noAccount,
        'Acesso-' + nonce + ' Sem conta',
      ]);
      await participant(noAccount);
      const regular = await account('Comum');
      await participant(regular, ids.aurora, ids.sectorA2, 'Assistente');
      const blocked = await account('Bloqueado');
      await participant(blocked);
      await owner.query("UPDATE access_accounts SET status='blocked' WHERE person_id=$1", [
        blocked,
      ]);
      const unavailable = await account('Identidade inativa');
      await participant(unavailable);
      await owner.query('UPDATE identities SET active=false WHERE person_id=$1', [unavailable]);
      const sector = await account('Gestor de setor');
      await participant(sector);
      await owner.query(
        "INSERT INTO memberships(id,person_id,organization_id,sector_id,role,status,approved_by) VALUES($1,$2,$3,$4,'manager','active',$5)",
        [randomUUID(), sector, ids.aurora, ids.sectorA, ids.admin],
      );
      const params = new URLSearchParams({
        q: 'Acesso-' + nonce,
        organizationId: ids.aurora,
        sectorId: ids.sectorA,
        jobTitle: 'tic',
        accessStatus: 'enabled',
        accessProfile: 'nsi_manager',
        limit: '1',
      });
      const rows = (await call(staff, '/api/colaboradores?' + params)).json();
      assert.deepEqual(
        rows.items.map((r: any) => r.person_id),
        [u],
      );
      assert.equal(rows.nextOffset, null);
      for (const [status, expected] of [
        ['no_account', noAccount],
        ['blocked', blocked],
        ['unavailable', unavailable],
      ]) {
        const r = (
          await call(
            admin,
            '/api/colaboradores?' +
              new URLSearchParams({ q: 'Acesso-' + nonce, accessStatus: status }),
          )
        ).json();
        assert.deepEqual(
          r.items.map((x: any) => x.person_id),
          [expected],
        );
        assert.deepEqual(r.items[0].access_profiles, []);
      }
      const commons = (
        await call(
          admin,
          '/api/colaboradores?' +
            new URLSearchParams({ q: 'Acesso-' + nonce, accessProfile: 'common' }),
        )
      ).json().items;
      assert.deepEqual(
        commons.map((r: any) => r.person_id),
        [regular],
      );
      const sectors = (
        await call(
          admin,
          '/api/colaboradores?' +
            new URLSearchParams({ q: 'Acesso-' + nonce, accessProfile: 'sector_manager' }),
        )
      ).json().items;
      assert.deepEqual(
        sectors.map((r: any) => r.person_id),
        [sector],
      );
      assert.equal((await call(admin, '/api/colaboradores?accessProfile=owner')).statusCode, 400);
      assert.equal(
        (await call(admin, '/api/colaboradores?organizationId=inválido')).statusCode,
        400,
      );
    });
    await t.test(
      'gestores continuam limitados ao órgão e setor mesmo manipulando filtros',
      async () => {
        for (const u of [manager, sectorManager]) {
          const rows = (await call(u, '/api/colaboradores?organizationId=' + ids.horizonte)).json();
          assert.deepEqual(rows.items, []);
        }
        const rows = (
          await call(sectorManager, '/api/colaboradores?sectorId=' + ids.sectorA2)
        ).json();
        assert.deepEqual(rows.items, []);
        assert.equal((await call(common, '/api/colaboradores')).statusCode, 403);
      },
    );
    await t.test(
      'tipos efetivos ignoram vínculos vencidos, futuros, pendentes ou de abrangência inativa',
      async () => {
        const u = await account('Estados de vínculo');
        await participant(u);
        for (const [status, from, until] of [
          ['active', '-2 days', '-1 day'],
          ['active', '1 day', '2 days'],
          ['pending', '-1 day', '2 days'],
        ]) {
          await owner.query(
            `INSERT INTO memberships(id,person_id,organization_id,role,status,approved_by,valid_from,valid_until)VALUES($1,$2,$3,'grgd',$4,$5,now()+$6::interval,now()+$7::interval)`,
            [randomUUID(), u, ids.ati, status, status === 'active' ? ids.admin : null, from, until],
          );
        }
        assert.deepEqual((await state(u)).account.access_profiles, ['common']);
        const real = await grant(u);
        assert.deepEqual((await state(u)).account.access_profiles, ['nsi_manager']);
        await owner.query("UPDATE memberships SET status='revoked' WHERE id=$1", [real]);
        const inactiveOrg = randomUUID();
        await owner.query(
          "INSERT INTO organizations(id,code,name,active)VALUES($1,$2,'Órgão inativo de teste',false)",
          [inactiveOrg, 'OFF-' + randomUUID().slice(0, 8)],
        );
        await owner.query(
          "INSERT INTO memberships(id,person_id,organization_id,role,status,approved_by)VALUES($1,$2,$3,'grgd','active',$4)",
          [randomUUID(), u, inactiveOrg, ids.admin],
        );
        assert.deepEqual((await state(u)).account.access_profiles, ['common']);
      },
    );
    await t.test(
      'perfil de colaborador é associado pelo ID da pessoa e não por e-mail coincidente',
      async () => {
        const u = await account('Login'),
          unrelated = randomUUID(),
          email = randomUUID() + '@teste.example';
        await owner.query('INSERT INTO people(id,full_name)VALUES($1,$2)', [
          unrelated,
          'Acesso-' + nonce + ' Sem associação',
        ]);
        await owner.query(
          'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email)VALUES($1,$2,$3,$4,$5)',
          [randomUUID(), unrelated, ids.aurora, ids.sectorA, email],
        );
        const identity = randomUUID();
        await owner.query(
          "INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,'https://accounts.google.com',$3)",
          [identity, u, randomUUID()],
        );
        await owner.query('INSERT INTO google_profiles(identity_id,verified_email)VALUES($1,$2)', [
          identity,
          email,
        ]);
        const rows = (await call(admin, '/api/colaboradores?q=' + encodeURIComponent(email))).json()
          .items;
        assert.equal(rows[0].person_id, unrelated);
        assert.equal(rows[0].access_status, 'no_account');
      },
    );
    await t.test(
      'admin rebaixa para comum de forma atômica e preserva pessoa, login e inscrição',
      async () => {
        const u = await account('Rebaixamento'),
          m = await grant(u),
          p = await participant(u),
          session = await login(u),
          registration = randomUUID();
        await grant(u, ids.horizonte);
        await owner.query(
          "INSERT INTO memberships(id,person_id,organization_id,role,status)VALUES($1,$2,$3,'grgd','pending')",
          [randomUUID(), u, ids.ati],
        );
        await owner.query(
          `INSERT INTO memberships(id,person_id,organization_id,role,status,approved_by,valid_from)VALUES($1,$2,$3,'grgd','active',$4,now()+interval '1 day')`,
          [randomUUID(), u, ids.ati, ids.admin],
        );
        await owner.query(
          `INSERT INTO registrations(id,event_id,participant_id,organization_id,sector_id,created_by,membership_id,request_key)VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [registration, ids.event, p, ids.aurora, ids.sectorA, ids.admin, m, randomUUID()],
        );
        const r = await change(u, commonProposal);
        assert.equal(r.statusCode, 200, r.body);
        assert.equal(
          (
            await owner.query(
              "SELECT count(*)::int AS n FROM memberships WHERE person_id=$1 AND status<>'revoked'",
              [u],
            )
          ).rows[0].n,
          0,
        );
        const s = (await call(session, '/api/session')).json();
        assert.equal(s.authenticated, true);
        assert.equal(s.activeMembershipId, null);
        assert.deepEqual(s.memberships, []);
        assert.equal((await call(session, '/api/resumo')).statusCode, 403);
        const publicEvents = await call(session, '/api/area-eventos');
        assert.equal(publicEvents.statusCode, 200, publicEvents.body);
        assert.equal(
          publicEvents.json().items.some((e: any) => e.id === ids.restrictedEvent),
          false,
        );
        assert.equal(
          (await owner.query('SELECT id FROM registrations WHERE id=$1', [registration])).rowCount,
          1,
        );
        assert.equal(
          (await owner.query('SELECT active FROM participants WHERE id=$1', [p])).rows[0].active,
          true,
        );
        assert.deepEqual((await state(u)).account.access_profiles, ['common']);
      },
    );
    await t.test(
      'troca de órgão retira o escopo anterior e exige selecionar o novo vínculo',
      async () => {
        const u = await account('Troca de órgão');
        await grant(u);
        const session = await login(u);
        const invalid = await change(u, proposal('sector_manager'));
        assert.equal(invalid.statusCode, 400, invalid.body);
        const r = await change(u, proposal('nsi_manager', { organizationId: ids.horizonte }));
        assert.equal(r.statusCode, 200, r.body);
        const s = (await call(session, '/api/session')).json();
        assert.equal(s.memberships.length, 1);
        assert.equal(s.memberships[0].organization_id, ids.horizonte);
        assert.equal(s.memberships[0].sector_id, null);
        assert.equal(s.activeMembershipId, null);
        assert.equal(
          (await call(session, '/api/context', { membershipId: s.memberships[0].id })).statusCode,
          200,
        );
        const rows = (await call(session, '/api/colaboradores?organizationId=' + ids.aurora)).json()
          .items;
        assert.deepEqual(rows, []);
      },
    );
    await t.test(
      'GRGD propõe promoção sem aplicar; administrador pode ajustar antes de aprovar',
      async () => {
        const u = await account('Proposta ajustada'),
          id = await submitted(u, proposal('admin', { organizationId: ids.ati }));
        assert.deepEqual((await state(u)).account.access_profiles, ['common']);
        assert.equal((await decide(id, 'approve', {}, staff)).statusCode, 403);
        const r = await decide(id, 'approve', { proposal: proposal() });
        assert.equal(r.statusCode, 200, r.body);
        assert.deepEqual((await state(u)).account.access_profiles, ['nsi_manager']);
        const saved = (await owner.query('SELECT * FROM access_change_requests WHERE id=$1', [id]))
          .rows[0];
        assert.equal(saved.proposed_data.profile, 'admin');
        assert.equal(saved.applied_data.profile, 'nsi_manager');
        assert.equal(saved.reviewed_by, ids.admin);
        const audit = (
          await owner.query(
            "SELECT details FROM audit_events WHERE resource_id=$1 AND action='access_change.approved'",
            [id],
          )
        ).rows[0];
        assert.equal(audit.details.adjusted, true);
      },
    );
    await t.test('reprovação preserva os vínculos e exige motivo', async () => {
      const u = await account('Reprovação'),
        m = await grant(u),
        id = await submitted(u, commonProposal);
      assert.equal((await decide(id, 'reject', { reason: ' ' })).statusCode, 400);
      assert.equal((await decide(id, 'reject')).statusCode, 200);
      assert.equal(
        (await owner.query('SELECT status FROM memberships WHERE id=$1', [m])).rows[0].status,
        'active',
      );
      assert.equal((await decide(id, 'approve')).statusCode, 409);
    });
    await t.test(
      'aprovação aplica rebaixamento para comum e repetição não duplica auditoria',
      async () => {
        const u = await account('Aprovação repetida');
        await grant(u);
        const id = await submitted(u, commonProposal);
        const results = await Promise.all([decide(id), decide(id)]);
        for (const r of results) assert.equal(r.statusCode, 200, r.body);
        assert.equal(results.filter((r) => r.json().replayed).length, 1);
        assert.deepEqual((await state(u)).account.access_profiles, ['common']);
        assert.equal(
          (
            await owner.query(
              "SELECT count(*)::int AS n FROM audit_events WHERE action='account.profile_changed' AND resource_id=$1",
              [u],
            )
          ).rows[0].n,
          1,
        );
      },
    );
    await t.test(
      'versão impede envio antigo e aprovação após outra concessão ou bloqueio',
      async () => {
        const u = await account('Proposta desatualizada'),
          old = await state(u);
        await grant(u);
        assert.equal(
          (
            await call(admin, '/api/contas/' + u + '/perfil', {
              expectedVersion: old.version,
              proposal: commonProposal,
              reason: 'Ficha antiga',
            })
          ).statusCode,
          409,
        );
        const id = await submitted(u, commonProposal);
        await grant(u, ids.horizonte);
        const r = await decide(id);
        assert.equal(r.statusCode, 409, r.body);
        assert.equal(r.json().code, 'ACCESS_CHANGED');
        assert.equal((await call(admin, '/api/revisoes-acesso/' + id)).json().stale, true);
        assert.equal((await decide(id, 'reject')).statusCode, 200);
        const other = await account('Bloqueio após proposta'),
          pending = await submitted(other);
        await call(admin, '/api/contas/' + other + '/bloquear', {
          reason: 'Bloqueio anterior à revisão',
        });
        assert.equal((await decide(pending)).statusCode, 409);
        await call(admin, '/api/contas/' + other + '/reativar', {
          reason: 'Conta liberada novamente',
        });
        assert.equal((await decide(pending)).statusCode, 409);
        assert.equal((await decide(pending, 'reject')).statusCode, 200);
      },
    );
    await t.test('duas trocas concorrentes não reaplicam uma ficha já desatualizada', async () => {
      const u = await account('Concorrência de perfis');
      await grant(u);
      const before = await state(u);
      const results = await Promise.all(
        [commonProposal, proposal('grgd', { organizationId: ids.ati })].map((p) =>
          call(admin, '/api/contas/' + u + '/perfil', {
            expectedVersion: before.version,
            proposal: p,
            reason: 'Troca concorrente conferida',
          }),
        ),
      );
      assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409]);
      assert.equal((await state(u)).account.access_profiles.includes('nsi_manager'), false);
      assert.equal(
        (
          await owner.query(
            "SELECT count(*)::int AS n FROM audit_events WHERE action='account.profile_changed' AND resource_id=$1",
            [u],
          )
        ).rows[0].n,
        1,
      );
    });
    await t.test(
      'aprovação revalida o órgão proposto mesmo quando ele não era usado antes',
      async () => {
        const u = await account('Destino inativo'),
          created = await call(admin, '/api/orgaos', {
            code: 'NEW-' + randomUUID().slice(0, 8),
            name: 'Órgão de destino da proposta',
          });
        assert.equal(created.statusCode, 200, created.body);
        const orgId = created.json().id;
        const id = await submitted(u, proposal('nsi_manager', { organizationId: orgId }));
        const record = (await call(admin, '/api/orgaos/' + orgId)).json().record;
        const removed = await call(admin, '/api/orgaos/' + orgId + '/excluir', {
          expectedVersion: record.version,
          reason: 'Órgão retirado antes da aprovação',
        });
        assert.equal(removed.statusCode, 200, removed.body);
        assert.equal((await decide(id)).statusCode, 400);
        assert.equal(
          (await owner.query('SELECT status FROM access_change_requests WHERE id=$1', [id])).rows[0]
            .status,
          'pending',
        );
        assert.deepEqual((await state(u)).account.access_profiles, ['common']);
        assert.equal((await decide(id, 'reject')).statusCode, 200);
      },
    );
    await t.test('uma pendência por pessoa; GRGD cancela somente a própria proposta', async () => {
      const u = await account('Cancelamento'),
        id = await submitted(u);
      assert.equal(
        (await change(u, proposal('grgd', { organizationId: ids.ati }), staff)).statusCode,
        409,
      );
      assert.equal(
        (await call(admin, '/api/revisoes-acesso/' + id + '/cancelar', {})).statusCode,
        403,
      );
      assert.equal(
        (await call(staff, '/api/revisoes-acesso/' + id + '/cancelar', {})).statusCode,
        200,
      );
      assert.equal((await decide(id)).statusCode, 409);
      await submitted(u);
    });
    await t.test(
      'somente o administrador e o autor consultam a proposta; gestor e comum não gerenciam contas',
      async () => {
        const u = await account('Autor'),
          id = await submitted(u),
          other = await account('Outra equipe');
        await grant(other, ids.ati, null, 'grgd');
        const otherStaff = await login(other);
        assert.equal((await call(otherStaff, '/api/revisoes-acesso/' + id)).statusCode, 404);
        assert.equal(
          (await call(otherStaff, '/api/revisoes-acesso/' + id + '/cancelar', {})).statusCode,
          403,
        );
        assert.equal(
          (
            await call(
              otherStaff,
              '/api/revisoes-acesso?q=' + encodeURIComponent((await state(u)).account.full_name),
            )
          ).json().items.length,
          0,
        );
        for (const unauthorized of [manager, common]) {
          for (const path of [
            '/api/contas',
            '/api/contas/' + u,
            '/api/contas/' + u + '/permissoes',
            '/api/revisoes-acesso',
          ])
            assert.equal((await call(unauthorized, path)).statusCode, 403);
          assert.equal((await change(u, proposal(), unauthorized)).statusCode, 403);
        }
        const details = await call(staff, '/api/contas/' + u);
        assert.equal(details.statusCode, 200);
        assert.equal(details.json().identities, undefined);
      },
    );
    await t.test(
      'autoalteração, campos extras, perfis incompatíveis e setor de outro órgão são recusados',
      async () => {
        assert.equal((await change(ids.admin, commonProposal)).statusCode, 409);
        assert.equal((await change(ids.staff, proposal(), staff)).statusCode, 409);
        const u = await account('Validação');
        for (const p of [
          proposal('sector_manager', { sectorId: ids.sectorB }),
          proposal('nsi_manager', { sectorId: ids.sectorA }),
          proposal('admin', { validUntil: new Date(Date.now() + 86400000).toISOString() }),
          { ...commonProposal, organizationId: ids.aurora },
          { ...proposal(), role: 'admin' },
        ])
          assert.equal((await change(u, p)).statusCode, 400);
        const s = await state(u);
        const noCsrf = await app.inject({
          method: 'POST',
          url: '/api/contas/' + u + '/perfil',
          headers: { origin, cookie: admin.cookie },
          payload: { expectedVersion: s.version, proposal: commonProposal, reason: 'Sem CSRF' },
        });
        assert.equal(noCsrf.statusCode, 403);
      },
    );
    await t.test('concessão exige conta e abrangência ativas, e validade futura', async () => {
      const u = await account('Validade');
      assert.equal(
        (
          await change(
            u,
            proposal('grgd', { validUntil: new Date(Date.now() - 1000).toISOString() }),
          )
        ).statusCode,
        400,
      );
      await owner.query("UPDATE access_accounts SET status='blocked' WHERE person_id=$1", [u]);
      assert.equal((await change(u, proposal())).statusCode, 409);
      assert.equal((await change(u, commonProposal)).statusCode, 200);
      assert.equal((await state(u)).account.access_status, 'blocked');
    });
    await t.test(
      'troca e aprovação de perfil aceitam sessão ativa sem reconfirmação, com autorização, CSRF e auditoria',
      async () => {
        const u = await account('Confirmação');
        await owner.query(
          "INSERT INTO identities(id,person_id,issuer,subject) VALUES($1,$2,'urn:prgd:development',$3)",
          [randomUUID(), u, randomUUID()],
        );
        const oldAdmin = await login(ids.admin),
          oldStaff = await login(ids.staff);
        for (const actor of [oldAdmin, oldStaff])
          await owner.query(
            "UPDATE sessions SET authenticated_at=now()-interval '10 minutes' WHERE token_hash=$1",
            [hashToken(actor.cookie.split('=')[1])],
          );
        const newGrant = await call(oldAdmin, '/api/vinculos', {
          personId: u,
          organizationId: ids.aurora,
          role: 'manager',
        });
        assert.equal(newGrant.statusCode, 200, newGrant.body);
        assert.equal((await change(u, commonProposal, { ...oldAdmin, csrf: '' })).statusCode, 403);
        assert.equal((await change(u, commonProposal, manager)).statusCode, 403);
        const direct = await change(u, commonProposal, oldAdmin);
        assert.equal(direct.statusCode, 200, direct.body);
        const requested = await change(u, proposal(), oldStaff);
        assert.equal(requested.statusCode, 200, requested.body);
        const requestId = requested.json().id;
        assert.equal((await decide(requestId, 'reject', {}, oldAdmin)).statusCode, 428);
        assert.equal((await decide(requestId, 'approve', {}, oldStaff)).statusCode, 403);
        const approved = await decide(requestId, 'approve', {}, oldAdmin);
        assert.equal(approved.statusCode, 200, approved.body);
        assert.equal(
          (
            await owner.query(
              "SELECT count(*)::int AS n FROM audit_events WHERE action='access_change.approved' AND resource_id=$1",
              [requestId],
            )
          ).rows[0].n,
          1,
        );
        assert.equal(
          (await call(oldAdmin, '/api/contas', { personMode: 'new', name: 'Conta protegida' }))
            .statusCode,
          428,
        );
      },
    );
    await t.test(
      'proposta original e autor não podem ser reescritos pelo papel da aplicação',
      async () => {
        const u = await account('Imutabilidade'),
          id = await submitted(u);
        await assert.rejects(
          db.query("UPDATE access_change_requests SET proposed_data='{}' WHERE id=$1", [id]),
          /permission denied/,
        );
        await assert.rejects(
          db.query('UPDATE access_change_requests SET requested_by=$1 WHERE id=$2', [
            ids.admin,
            id,
          ]),
          /permission denied/,
        );
      },
    );
    await t.test(
      'falha de auditoria desfaz revogações, nova permissão, seleção da sessão e decisão',
      async () => {
        const u = await account('Rollback'),
          m = await grant(u),
          session = await login(u),
          id = await submitted(u, proposal('nsi_manager', { organizationId: ids.horizonte }));
        await owner.query(
          "CREATE FUNCTION fail_profile_audit_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='access_change.approved' THEN RAISE EXCEPTION 'test rollback'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_profile_audit_test BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION fail_profile_audit_test();",
        );
        try {
          assert.equal((await decide(id)).statusCode, 500);
          assert.equal(
            (await owner.query('SELECT status FROM memberships WHERE id=$1', [m])).rows[0].status,
            'active',
          );
          assert.equal(
            (await owner.query('SELECT status FROM access_change_requests WHERE id=$1', [id]))
              .rows[0].status,
            'pending',
          );
          assert.equal((await call(session, '/api/session')).json().activeMembershipId, m);
          assert.equal(
            (
              await owner.query('SELECT count(*)::int AS n FROM memberships WHERE person_id=$1', [
                u,
              ])
            ).rows[0].n,
            1,
          );
        } finally {
          await owner.query(
            'DROP TRIGGER fail_profile_audit_test ON audit_events; DROP FUNCTION fail_profile_audit_test()',
          );
        }
      },
    );
  } finally {
    await app.close();
    await db.end();
    await owner.end();
  }
});
