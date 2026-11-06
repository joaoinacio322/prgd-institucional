import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { seedDevelopment, ids } from '../apps/api/src/db/seed.js';
import { buildApp } from '../apps/api/src/app.js';
import { createTestPools } from './pglite-pool.js';

const origin = 'http://localhost:5173';
void test('Cotas opcionais de eventos por órgão', async (t) => {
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
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$;",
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
    const session = (await app.inject({ url: '/api/session', headers: { cookie } })).json();
    return { cookie, csrf: session.csrfToken as string };
  }
  type Login = Awaited<ReturnType<typeof login>>;
  function call(u: Login, url: string, body?: Record<string, unknown>) {
    return app.inject({
      method: body === undefined ? 'GET' : 'POST',
      url,
      headers: { origin, cookie: u.cookie, 'x-csrf-token': u.csrf },
      ...(body === undefined ? {} : { payload: body }),
    });
  }
  const staff = await login(ids.staff),
    managerA = await login(ids.managerA),
    managerB = await login(ids.managerB),
    sector = await login(ids.sectorManager),
    common = await login(ids.pending);
  const data = (extra: Record<string, unknown> = {}) => ({
    title: 'Vagas por órgão ' + randomUUID(),
    description: 'Evento reservado aos gestores dos órgãos selecionados.',
    startsAt: new Date(Date.now() + 3 * 86400000).toISOString(),
    registrationOpensAt: new Date(Date.now() - 86400000).toISOString(),
    registrationClosesAt: new Date(Date.now() + 2 * 86400000).toISOString(),
    location: 'Auditório institucional',
    capacity: 5,
    audience: 'restricted',
    organizationIds: [ids.aurora, ids.horizonte],
    responsibleId: ids.staff,
    organizationQuotaEnabled: true,
    organizationQuotas: [
      { organizationId: ids.aurora, capacity: 1 },
      { organizationId: ids.horizonte, capacity: 1 },
    ],
    ...extra,
  });
  const register = (u: Login, id: string, participantId: string) =>
    call(u, '/api/eventos/' + id + '/inscricoes', { requestKey: randomUUID(), participantId });
  async function release(u: Login, id: string, mode: 'shared' | 'sector' = 'shared',
    sectorId = ids.sectorA, count = 1) {
    const url = '/api/eventos/' + id + '/distribuicao';
    const state = (await call(u, url)).json();
    const result = await call(u, url, {
      expectedVersion: state.allocationVersion, reason: 'Concluir a liberação do órgão',
      mode,
      allocations: state.sectors.map((s: any) => ({
        sectorId: s.sectorId, capacity: mode === 'sector' && s.sectorId === sectorId ? count : 0,
      })),
    });
    assert.equal(result.statusCode, 200, result.body);
  }
  try {
    await t.test('migração mantém eventos anteriores no modo de vagas compartilhadas', async () => {
      const old = (
        await owner.query('SELECT organization_quota_enabled FROM events WHERE id=$1', [ids.event])
      ).rows[0];
      assert.equal(old.organization_quota_enabled, false);
      assert.equal((await call(common, '/api/area-eventos')).statusCode, 200);
    });
    await t.test('público, órgãos, cotas positivas e soma são validados no servidor', async () => {
      for (const patch of [
        { audience: 'all', organizationIds: [], organizationQuotas: [] },
        {
          organizationQuotas: [
            { organizationId: ids.aurora, capacity: 6 },
            { organizationId: ids.horizonte, capacity: 1 },
          ],
        },
        { organizationQuotas: [{ organizationId: ids.aurora, capacity: 1 }] },
        {
          organizationQuotas: [
            { organizationId: ids.aurora, capacity: 1 },
            { organizationId: ids.aurora, capacity: 1 },
          ],
        },
        {
          organizationQuotas: [
            { organizationId: ids.aurora, capacity: 0 },
            { organizationId: ids.horizonte, capacity: 1 },
          ],
        },
        {
          organizationQuotaEnabled: false,
          organizationQuotas: [{ organizationId: ids.aurora, capacity: 1 }],
        },
      ]) {
        const r = await call(staff, '/api/eventos/publicar', data(patch));
        assert.equal(r.statusCode, 400, r.body);
      }
      assert.equal((await call(managerA, '/api/eventos/publicar', data())).statusCode, 403);
    });
    await t.test('a liberação é obrigatória e cada perfil recebe apenas os próprios números', async () => {
      const title = 'Liberação auditável ' + randomUUID();
      const email = randomUUID() + '@teste.example';
      const profile = await call(common, '/api/meu-cadastro/salvar', {
        name: 'Pessoa sem vínculo aprovado', phone: '81999991234', workEmail: email,
        registrationNumber: '', organizationId: ids.aurora, sectorId: ids.sectorA2,
      });
      assert.equal(profile.statusCode,200,profile.body);
      await owner.query(
        'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email,affiliation_verified)VALUES($1,$2,$3,$4,$5,true)',
        [randomUUID(),ids.pending,ids.aurora,ids.sectorA2,email],
      );
      const created = await call(staff, '/api/eventos/publicar', data({
        title, capacity: null, organizationIds: [ids.aurora],
        organizationQuotas: [{ organizationId: ids.aurora, capacity: 3 }],
      }));
      assert.equal(created.statusCode, 200, created.body);
      const id = created.json().id;
      const find = async (u: Login) =>
        (await call(u, '/api/eventos?q=' + encodeURIComponent(title))).json().items;
      assert.equal((await call(staff, '/api/eventos/' + id + '/edicao')).json().capacity, null);
      const nsi = (await find(managerA))[0];
      assert.equal(nsi.quota_capacity, 3);
      assert.equal(nsi.capacity, undefined);
      assert.equal(nsi.occupied, undefined);
      assert.equal((await find(managerB)).length, 0);
      assert.equal((await find(sector)).length, 0);
      assert.equal((await call(sector, '/api/eventos/' + id + '/distribuicao')).statusCode, 404);
      assert.equal((await call(common, '/api/area-eventos/' + id)).statusCode, 404);
      assert.equal((await call(common, '/api/area-eventos?q=' + encodeURIComponent(title))).json().items.length,0);
      assert.equal((await register(managerA, id, ids.participantA2)).json().code, 'DISTRIBUTION_PENDING');
      await release(managerA, id, 'sector', ids.sectorA, 1);
      const assigned = (await find(sector))[0];
      assert.equal(assigned.quota_capacity, 1);
      assert.equal(assigned.capacity, undefined);
      assert.equal(assigned.occupied, undefined);
      assert.equal((await call(sector, '/api/eventos/' + id + '/distribuicao')).json().sector.capacity,1);
      assert.equal((await call(common, '/api/area-eventos?q=' + encodeURIComponent(title))).json().items.length,0);
      await release(managerA, id, 'shared');
      const shared = (await find(sector))[0];
      assert.equal(shared.release_mode, 'shared');
      assert.equal(shared.quota_capacity, null);
      assert.equal((await call(sector, '/api/eventos/' + id + '/distribuicao')).json().sector,null);
      const offered = (await call(common, '/api/area-eventos?q=' + encodeURIComponent(title))).json().items[0];
      assert.equal(offered.id,id);
      assert.equal(offered.capacity,undefined);
      assert.equal((await call(common, '/api/area-eventos/' + id + '/inscricao', { requestKey: randomUUID() })).statusCode,200);
      assert.equal((await register(sector,id,ids.participantA)).statusCode,200);
    });
    await t.test('NSI só pode reservar vagas para setores elegíveis no público', async () => {
      const created=await call(staff,'/api/eventos/publicar',data({
        organizationIds:[ids.aurora],
        organizationQuotas:[{organizationId:ids.aurora,capacity:2}],
        sectorIds:[ids.sectorA],
      }));
      assert.equal(created.statusCode,200,created.body);
      const id=created.json().id, url='/api/eventos/'+id+'/distribuicao';
      const distribution=(await call(managerA,url)).json();
      assert.deepEqual(distribution.sectors.map((s:any)=>s.sectorId),[ids.sectorA]);
      const outside=await call(managerA,url,{
        expectedVersion:distribution.allocationVersion,
        reason:'Tentativa de reservar fora do público',
        mode:'sector',
        allocations:[{sectorId:ids.sectorA,capacity:1},{sectorId:ids.sectorA2,capacity:1}],
      });
      assert.equal(outside.statusCode,400,outside.body);
      assert.equal(outside.json().code,'INVALID_SECTOR_ALLOCATIONS');
    });
    await t.test('rascunho conserva cotas e publicação valida novamente os valores', async () => {
      const draft = {
        title: 'Cotas em planejamento',
        description: '',
        startsAt: '',
        endsAt: '',
        registrationOpensAt: '',
        registrationClosesAt: '',
        location: '',
        capacity: '5',
        audience: 'restricted',
        organizationIds: [ids.aurora],
        sectorIds: [],
        jobTitles: '',
        eligibleProfiles: [],
        responsibleId: ids.staff,
        organizationQuotaEnabled: true,
        organizationQuotas: [{ organizationId: ids.aurora, capacity: '2' }],
      };
      const saved = await call(staff, '/api/eventos/rascunhos', draft);
      assert.equal(saved.statusCode, 200, saved.body);
      const id = saved.json().id;
      assert.deepEqual(
        (await call(staff, '/api/eventos/rascunhos/' + id)).json().data.organizationQuotas,
        draft.organizationQuotas,
      );
      const invalid = await call(staff, '/api/eventos/rascunhos/' + id + '/publicar', {
        expectedVersion: 1,
        data: data({
          organizationIds: [ids.aurora],
          organizationQuotas: [{ organizationId: ids.aurora, capacity: 6 }],
        }),
      });
      assert.equal(invalid.statusCode, 400, invalid.body);
      assert.equal((await call(staff, '/api/eventos/rascunhos/' + id)).statusCode, 200);
      const published = await call(staff, '/api/eventos/rascunhos/' + id + '/publicar', {
        expectedVersion: 1,
        data: data({
          organizationIds: [ids.aurora],
          organizationQuotas: [{ organizationId: ids.aurora, capacity: 2 }],
        }),
      });
      assert.equal(published.statusCode, 200, published.body);
      assert.equal((await call(staff, '/api/eventos/rascunhos/' + id)).statusCode, 404);
      assert.equal(
        (await call(staff, '/api/eventos/' + id + '/edicao')).json().organization_quotas[0]
          .capacity,
        2,
      );
      assert.equal(
        (await call(managerB, '/api/eventos')).json().items.some((e: any) => e.id === id),
        false,
      );
    });
    await t.test('só gestores inscrevem e cada órgão tem sua própria cota', async () => {
      const title = 'Cotas separadas ' + randomUUID();
      const created = await call(staff, '/api/eventos/publicar', data({ title }));
      assert.equal(created.statusCode, 200, created.body);
      const id = created.json().id;
      assert.equal(
        (await call(common, '/api/area-eventos?q=' + encodeURIComponent(title))).json().items
          .length,
        0,
      );
      assert.equal((await call(common, '/api/area-eventos/' + id)).statusCode, 404);
      assert.equal(
        (await call(common, '/api/area-eventos/' + id + '/inscricao', { requestKey: randomUUID() }))
          .statusCode,
        403,
      );
      assert.equal(
        (
          await call(managerA, '/api/eventos/' + id + '/inscricao-pessoal', {
            requestKey: randomUUID(),
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (await call(managerA, '/api/eventos/' + id + '/minha-inscricao')).json().eligible,
        false,
      );
      assert.equal((await register(staff, id, ids.participantA)).statusCode, 403);
      assert.equal((await register(managerA, id, ids.participantB)).statusCode, 403);
      const card = (await call(managerA, '/api/eventos?q=' + encodeURIComponent(title))).json()
        .items[0];
      assert.equal(card.quota_capacity, 1);
      assert.equal(card.quota_occupied, 0);
      assert.equal(
        (await call(managerB, '/api/eventos?q=' + encodeURIComponent(title))).json().items[0]
          .quota_capacity,
        1,
      );
      await release(managerA, id, 'shared');
      await release(managerB, id, 'shared', ids.sectorB);
      const a = await register(managerA, id, ids.participantA2);
      assert.equal(a.statusCode, 200, a.body);
      assert.equal(
        (await register(sector, id, ids.participantA)).json().code,
        'ORGANIZATION_QUOTA_FULL',
      );
      const b = await register(managerB, id, ids.participantB);
      assert.equal(b.statusCode, 200, b.body);
      assert.equal(
        (await call(managerA, '/api/eventos?q=' + encodeURIComponent(title))).json().items[0]
          .quota_occupied,
        1,
      );
      const edited = (await call(staff, '/api/eventos/' + id + '/edicao')).json();
      const payload = {
        ...data({ title }),
        startsAt: edited.starts_at,
        registrationOpensAt: edited.registration_opens_at,
        registrationClosesAt: edited.registration_closes_at,
        endsAt: edited.ends_at,
        status: 'open',
      };
      assert.equal(
        (
          await call(staff, '/api/eventos/' + id + '/editar', {
            expectedVersion: edited.version,
            reason: 'Diminuir vagas ocupadas',
            data: { ...payload, organizationQuotas: [{ organizationId: ids.aurora, capacity: 1 }] },
          })
        ).statusCode,
        400,
      );
      assert.equal(
        (
          await call(staff, '/api/eventos/' + id + '/editar', {
            expectedVersion: edited.version,
            reason: 'Retirar órgão com inscrição',
            data: {
              ...payload,
              organizationIds: [ids.aurora],
              organizationQuotas: [{ organizationId: ids.aurora, capacity: 1 }],
            },
          })
        ).statusCode,
        409,
      );
      assert.equal(
        (await call(managerA, '/api/inscricoes/' + a.json().id + '/cancelar', {})).statusCode,
        200,
      );
      const distribution = (await call(managerA, '/api/eventos/' + id + '/distribuicao')).json();
      assert.equal((await call(managerA, '/api/eventos/' + id + '/distribuicao', {
        expectedVersion: distribution.allocationVersion,
        reason: 'Reservar a vaga liberada ao setor TI',
        mode: 'sector',
        allocations: distribution.sectors.map((s: any) => ({
          sectorId: s.sectorId, capacity: s.sectorId === ids.sectorA ? 1 : 0,
        })),
      })).statusCode, 200);
      assert.equal((await register(sector, id, ids.participantA)).statusCode, 200);
    });
    await t.test('colaborador indicado consulta o evento apenas em Minhas inscrições', async () => {
      const title = 'Convocação por cota ' + randomUUID();
      const created = await call(
        staff,
        '/api/eventos/publicar',
        data({
          title,
          organizationIds: [ids.aurora],
          organizationQuotas: [{ organizationId: ids.aurora, capacity: 2 }],
        }),
      );
      assert.equal(created.statusCode, 200, created.body);
      const id = created.json().id;
      const participantId = randomUUID();
      await owner.query(
        'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email,affiliation_verified)VALUES($1,$2,$3,$4,$5,true)',
        [participantId, ids.pending, ids.aurora, ids.sectorA, randomUUID() + '@aurora.example'],
      );
      assert.equal((await call(common, '/api/area-eventos/' + id)).statusCode, 404);
      await release(managerA, id, 'sector', ids.sectorA, 1);
      assert.equal((await register(managerA, id, participantId)).statusCode, 200);
      assert.equal(
        (await call(common, '/api/area-eventos?q=' + encodeURIComponent(title))).json().items
          .length,
        0,
      );
      assert.equal(
        (await call(common, '/api/minhas-inscricoes?q=' + encodeURIComponent(title))).json()
          .items[0].event_id,
        id,
      );
      assert.equal((await call(common, '/api/area-eventos/' + id)).json().event.id, id);
      assert.equal(
        (await call(common, '/api/area-eventos/' + id + '/inscricao', { requestKey: randomUUID() }))
          .statusCode,
        403,
      );
    });
    await t.test('painel de NSI e setor respeita reservas, transferências, versão e auditoria', async () => {
      const title = 'Gestão de reservas ' + randomUUID();
      const created = await call(staff, '/api/eventos/publicar', data({
        title, capacity: 5, organizationIds: [ids.aurora],
        organizationQuotas: [{ organizationId: ids.aurora, capacity: 4 }],
      }));
      assert.equal(created.statusCode, 200, created.body);
      const id = created.json().id;
      const url = '/api/eventos/' + id + '/distribuicao';
      const initial = (await call(managerA, url)).json();
      assert.equal(initial.organizationCapacity, 4);
      assert.equal(initial.directAvailable, 4);
      assert.ok(initial.sectors.length >= 2);
      assert.equal((await call(sector, url)).statusCode, 404);
      assert.equal((await call(sector, '/api/eventos?q=' + encodeURIComponent(title))).json().items.length,0);
      assert.equal((await call(staff, url)).statusCode, 403);
      assert.equal((await call(sector, url, {
        expectedVersion: 0, reason: 'Tentativa sem escopo',mode:'sector',
        allocations: initial.sectors.map((r: any) => ({sectorId:r.sectorId,capacity:0})),
      })).statusCode, 403);
      assert.equal((await register(sector, id, ids.participantA)).statusCode, 403);
      const first = await call(managerA, url, {
        expectedVersion: initial.allocationVersion,
        reason: 'Separar uma vaga ao setor TI',mode:'sector',
        allocations: initial.sectors.map((r: any) => ({sectorId:r.sectorId,capacity:r.sectorId===ids.sectorA?1:0})),
      });
      assert.equal(first.statusCode,200,first.body);
      assert.equal((await call(managerA, url, {
        expectedVersion: initial.allocationVersion,reason:'Versão desatualizada',mode:'sector',
        allocations: initial.sectors.map((r: any) => ({sectorId:r.sectorId,capacity:0})),
      })).json().code,'ALLOCATION_CHANGED');
      const managed = (await call(managerA, url)).json();
      assert.equal(managed.directAvailable,3);
      assert.equal((await call(sector, url)).json().sector.capacity,1);
      const sectorList = (await call(sector, '/api/eventos?q='+encodeURIComponent(title))).json().items[0];
      assert.equal(sectorList.quota_capacity,1);
      assert.equal(sectorList.quota_occupied,0);
      assert.equal((await register(managerA, id, ids.participantA2)).statusCode,200);
      const reservedRegistration=await register(sector, id, ids.participantA);
      assert.equal(reservedRegistration.statusCode,200,reservedRegistration.body);
      const afterUsed=(await call(managerA,url)).json();
      assert.equal(afterUsed.directOccupied,1);
      assert.equal(afterUsed.sectors.find((s:any)=>s.sectorId===ids.sectorA).occupied,1);
      const tooSmall=await call(managerA,url,{
        expectedVersion:afterUsed.allocationVersion,reason:'Tentar retirar a vaga já ocupada',mode:'sector',
        allocations:afterUsed.sectors.map((r:any)=>({sectorId:r.sectorId,capacity:0})),
      });
      assert.equal(tooSmall.json().code,'SECTOR_RESERVATION_OCCUPIED');
      const move=await call(managerA,url,{
        expectedVersion:afterUsed.allocationVersion,
        reason:'Transferir uma vaga ainda livre para Planejamento',mode:'sector',
        allocations:afterUsed.sectors.map((r:any)=>({
          sectorId:r.sectorId,capacity:r.sectorId===ids.sectorA?1:r.sectorId===ids.sectorA2?2:0,
        })),
      });
      assert.equal(move.statusCode,200,move.body);
      const moved=(await call(managerA,url)).json();
      assert.equal(moved.reservedTotal,3);
      assert.equal(moved.directAvailable,0);
      const noDirect=await register(managerA,id,ids.participantA);
      assert.equal(noDirect.json().code,'DUPLICATE_REGISTRATION');
      const extraPerson=randomUUID(),extraParticipant=randomUUID();
      await owner.query('INSERT INTO people(id,full_name)VALUES($1,$2)',[extraPerson,'Participante teste de reserva']);
      await owner.query(
        'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email,affiliation_verified)VALUES($1,$2,$3,$4,$5,true)',
        [extraParticipant,extraPerson,ids.aurora,ids.sectorA,randomUUID()+'@aurora.example'],
      );
      const directFull=await register(managerA,id,extraParticipant);
      assert.equal(directFull.json().code,'ORGANIZATION_DIRECT_FULL');
      assert.equal((await call(managerA,'/api/inscricoes/'+reservedRegistration.json().id+'/cancelar',{})).statusCode,200);
      const competing=await Promise.all([
        register(sector,id,ids.participantA),
        register(sector,id,extraParticipant),
      ]);
      assert.deepEqual(competing.map((r)=>r.statusCode).sort(),[200,409]);
      const winner=competing.find((r)=>r.statusCode===200)!;
      assert.equal((await call(managerA,'/api/inscricoes/'+winner.json().id+'/cancelar',{})).statusCode,200);
      const beforeTransfer=(await call(managerA,url)).json();
      const transferred=await call(managerA,url,{
        expectedVersion:beforeTransfer.allocationVersion,
        reason:'Transferir vaga livre de TI para Planejamento',mode:'sector',
        allocations:beforeTransfer.sectors.map((r:any)=>({
          sectorId:r.sectorId,
          capacity:r.sectorId===ids.sectorA?0:r.sectorId===ids.sectorA2?3:0,
        })),
      });
      assert.equal(transferred.statusCode,200,transferred.body);
      assert.equal((await call(sector,url)).statusCode,404);
      const journal=(await owner.query(
        "SELECT actor_id,details FROM audit_events WHERE action='event.sector_reservations_updated' AND resource_id=$1 ORDER BY created_at DESC",
        [id],
      )).rows;
      assert.equal(journal.length,3);
      assert.equal(journal[0].actor_id,ids.managerA);
      assert.ok(journal.some((r:any)=>r.details.reason.includes('Transferir')));
      const edit=(await call(staff,'/api/eventos/'+id+'/edicao')).json();
      const edited=await call(staff,'/api/eventos/'+id+'/editar',{
        expectedVersion:edit.version,reason:'Tentar reduzir cota abaixo das reservas',
        data:{...data({title,capacity:5,organizationIds:[ids.aurora],
          organizationQuotas:[{organizationId:ids.aurora,capacity:2}]}),
          startsAt:edit.starts_at,endsAt:edit.ends_at,registrationOpensAt:edit.registration_opens_at,
          registrationClosesAt:edit.registration_closes_at,status:'open',
        },
      });
      assert.equal(edited.json().code,'SECTOR_RESERVATIONS_EXCEED_QUOTA');
      const hidden=await call(staff,'/api/eventos/'+id+'/editar',{
        expectedVersion:edit.version,
        reason:'Tentar ocultar setor com vagas reservadas',
        data:{...data({title,capacity:5,organizationIds:[ids.aurora],
          organizationQuotas:[{organizationId:ids.aurora,capacity:4}],
          sectorIds:[ids.sectorA]}),
          startsAt:edit.starts_at,endsAt:edit.ends_at,
          registrationOpensAt:edit.registration_opens_at,
          registrationClosesAt:edit.registration_closes_at,status:'open',
        },
      });
      assert.equal(hidden.json().code,'SECTOR_RESERVATIONS_OUTSIDE_AUDIENCE');
    });
    await t.test(
      'duas inscrições simultâneas disputam somente a cota do próprio órgão',
      async () => {
        const created = await call(
          staff,
          '/api/eventos/publicar',
          data({
            organizationIds: [ids.aurora],
            organizationQuotas: [{ organizationId: ids.aurora, capacity: 1 }],
          }),
        );
        assert.equal(created.statusCode, 200, created.body);
        const id = created.json().id;
        await release(managerA, id, 'sector', ids.sectorA, 1);
        const outcomes = await Promise.all([
          register(managerA, id, ids.participantA2),
          register(sector, id, ids.participantA),
        ]);
        assert.deepEqual(outcomes.map((r) => r.statusCode).sort(), [200, 409]);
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
      },
    );
    await t.test('edição não reduz a cota abaixo das confirmações do órgão', async () => {
      const created = await call(
        staff,
        '/api/eventos/publicar',
        data({
          organizationIds: [ids.aurora],
          organizationQuotas: [{ organizationId: ids.aurora, capacity: 2 }],
        }),
      );
      assert.equal(created.statusCode, 200, created.body);
      const id = created.json().id;
      await release(managerA, id, 'shared');
      assert.equal((await register(managerA, id, ids.participantA2)).statusCode, 200);
      const d=(await call(managerA,'/api/eventos/'+id+'/distribuicao')).json();
      assert.equal((await call(managerA,'/api/eventos/'+id+'/distribuicao',{
        expectedVersion:d.allocationVersion,
        reason:'Reservar a última vaga ao setor TI',mode:'sector',
        allocations:d.sectors.map((s:any)=>({sectorId:s.sectorId,capacity:s.sectorId===ids.sectorA?1:0})),
      })).statusCode,200);
      assert.equal((await register(sector, id, ids.participantA)).statusCode, 200);
      const before = (await call(staff, '/api/eventos/' + id + '/edicao')).json();
      const payload = {
        ...data({
          organizationIds: [ids.aurora],
          organizationQuotas: [{ organizationId: ids.aurora, capacity: 1 }],
        }),
        title: before.title,
        startsAt: before.starts_at,
        endsAt: before.ends_at,
        registrationOpensAt: before.registration_opens_at,
        registrationClosesAt: before.registration_closes_at,
        status: 'open',
      };
      const reduced = await call(staff, '/api/eventos/' + id + '/editar', {
        expectedVersion: before.version,
        reason: 'Testar redução de cota ocupada',
        data: payload,
      });
      assert.equal(reduced.statusCode, 409, reduced.body);
      assert.equal(reduced.json().code, 'ORGANIZATION_QUOTA_OCCUPIED');
      assert.equal(
        (await call(staff, '/api/eventos/' + id + '/edicao')).json().organization_quotas[0]
          .capacity,
        2,
      );
    });
    await t.test(
      'filtro de perfil vale para o participante, não oculta a tarefa do gestor',
      async () => {
        const title = 'Indicação com perfil ' + randomUUID();
        const created = await call(
          staff,
          '/api/eventos/publicar',
          data({
            title,
            organizationIds: [ids.aurora],
            organizationQuotas: [{ organizationId: ids.aurora, capacity: 1 }],
            eligibleProfiles: ['grgd'],
          }),
        );
        assert.equal(created.statusCode, 200, created.body);
        const id = created.json().id;
        assert.equal(
          (await call(managerA, '/api/eventos?q=' + encodeURIComponent(title))).json().items[0].id,
          id,
        );
        assert.equal((await register(managerA, id, ids.participantA)).statusCode, 403);
      },
    );
  } finally {
    await app.close();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});
