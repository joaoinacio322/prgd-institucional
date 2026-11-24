import type { Pool } from 'pg';
import { transaction } from './database.js';
export const ids = {
  ati: '10000000-0000-4000-8000-000000000001',
  aurora: '10000000-0000-4000-8000-000000000002',
  horizonte: '10000000-0000-4000-8000-000000000003',
  admin: '20000000-0000-4000-8000-000000000001',
  staff: '20000000-0000-4000-8000-000000000002',
  managerA: '20000000-0000-4000-8000-000000000003',
  managerB: '20000000-0000-4000-8000-000000000004',
  pending: '20000000-0000-4000-8000-000000000005',
  sectorManager: '20000000-0000-4000-8000-000000000006',
  sectorA: '40000000-0000-4000-8000-000000000001',
  sectorA2: '40000000-0000-4000-8000-000000000002',
  sectorB: '40000000-0000-4000-8000-000000000003',
  membershipA: '50000000-0000-4000-8000-000000000003',
  membershipB: '50000000-0000-4000-8000-000000000004',
  participantA: '70000000-0000-4000-8000-000000000001',
  participantA2: '70000000-0000-4000-8000-000000000002',
  participantB: '70000000-0000-4000-8000-000000000003',
  event: '80000000-0000-4000-8000-000000000001',
  restrictedEvent: '80000000-0000-4000-8000-000000000002',
};
/** Dados fictícios opt-in. Esta função nunca é chamada pelo servidor. */
export async function seedDevelopment(db: Pool, { legacySectorFixture = false } = {}) {
  await transaction(db, async (c) => {
    for (const [id, code, name] of [
      [ids.ati, 'ATI-DEMO', 'GRGD · ambiente de demonstração'],
      [ids.aurora, 'AURORA', 'Órgão Aurora — fictício'],
      [ids.horizonte, 'HORIZONTE', 'Órgão Horizonte — fictício'],
    ])
      await c.query(
        'INSERT INTO organizations(id,code,name)VALUES($1,$2,$3)ON CONFLICT(id)DO NOTHING',
        [id, code, name],
      );
    for (const [id, org, name] of [
      [ids.sectorA, ids.aurora, 'Tecnologia da Informação'],
      [ids.sectorA2, ids.aurora, 'Planejamento'],
      [ids.sectorB, ids.horizonte, 'Tecnologia da Informação'],
    ])
      await c.query(
        'INSERT INTO sectors(id,organization_id,name)VALUES($1,$2,$3)ON CONFLICT(id)DO NOTHING',
        [id, org, name],
      );
    const users = [
      [ids.admin, 'Administração PRGD'],
      [ids.staff, 'Marina — equipe GRGD'],
      [ids.managerA, 'Rafael — gestor Aurora'],
      [ids.managerB, 'Carolina — gestora Horizonte'],
      [ids.pending, 'Pessoa sem vínculo aprovado'],
      ...(legacySectorFixture ? [[ids.sectorManager, 'Gestor do setor TI Aurora']] : []),
    ];
    for (const [index, [id, name]] of users.entries()) {
      await c.query('INSERT INTO people(id,full_name)VALUES($1,$2)ON CONFLICT(id)DO NOTHING', [
        id,
        name,
      ]);
      await c.query(
        "INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,'urn:prgd:development',$3)ON CONFLICT(id)DO NOTHING",
        [
          `30000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
          id,
          'demo-' + (index + 1),
        ],
      );
    }
    for (const [id] of users)
      await c.query(
        'INSERT INTO access_accounts(person_id)VALUES($1)ON CONFLICT(person_id)DO NOTHING',
        [id],
      );
    const grants = [
      [ids.admin, ids.ati, null, 'admin'],
      [ids.staff, ids.ati, null, 'grgd'],
      [ids.managerA, ids.aurora, null, 'manager'],
      [ids.managerB, ids.horizonte, null, 'manager'],
      ...(legacySectorFixture ? [[ids.sectorManager, ids.aurora, ids.sectorA, 'manager']] : []),
    ];
    for (const [index, [person, org, sector, role]] of grants.entries())
      await c.query(
        "INSERT INTO memberships(id,person_id,organization_id,sector_id,role,status,approved_by)VALUES($1,$2,$3,$4,$5,'active',$6)ON CONFLICT(id)DO NOTHING",
        [
          `50000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
          person,
          org,
          sector,
          role,
          ids.admin,
        ],
      );
    for (const [membership, person, org] of [
      [ids.membershipA, ids.managerA, ids.aurora],
      [ids.membershipB, ids.managerB, ids.horizonte],
    ])
      await c.query(
        'INSERT INTO stakeholders(id,person_id,organization_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
        [membership, person, org],
      );
    const participants = [
      ['Ana Martins', ids.participantA, ids.aurora, ids.sectorA, 'ana@aurora.example'],
      ['Bruno Costa', ids.participantA2, ids.aurora, ids.sectorA2, 'bruno@aurora.example'],
      ['Elisa Gomes', ids.participantB, ids.horizonte, ids.sectorB, 'elisa@horizonte.example'],
    ];
    for (const [index, [name, id, org, sector, email]] of participants.entries()) {
      const person = `60000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
      await c.query('INSERT INTO people(id,full_name)VALUES($1,$2)ON CONFLICT(id)DO NOTHING', [
        person,
        name,
      ]);
      await c.query(
        'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email)VALUES($1,$2,$3,$4,$5)ON CONFLICT(id)DO NOTHING',
        [id, person, org, sector, email],
      );
    }
    for (const [id, title, audience, capacity] of [
      [ids.event, 'Encontro de Governo Digital', 'all', 12],
      [ids.restrictedEvent, 'Oficina de jornadas — Órgão Aurora', 'restricted', 4],
    ])
      await c.query(
        "INSERT INTO events(id,title,description,starts_at,registration_opens_at,registration_closes_at,location,capacity,status,audience,responsible_id,created_by)VALUES($1,$2,'Evento fictício para avaliar o fluxo de participação.',now()+interval '30 days',now()-interval '1 day',now()+interval '29 days','Local de demonstração',$3,'open',$4,$5,$5)ON CONFLICT(id)DO NOTHING",
        [id, title, capacity, audience, ids.staff],
      );
    await c.query(
      'INSERT INTO event_organizations(event_id,organization_id)VALUES($1,$2)ON CONFLICT DO NOTHING',
      [ids.restrictedEvent, ids.aurora],
    );
  });
}
