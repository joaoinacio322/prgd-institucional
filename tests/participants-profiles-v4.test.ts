import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';

const origin = 'http://localhost:5173';

void test('Participantes e Perfis V4: busca, filtros, perfil completo, edição persistida e escopo RBAC', async (t) => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  if (!embedded) assert.match(new URL(process.env.DATABASE_URL!).pathname, /_test$/);
  const owner =
    embedded?.owner ??
    new Pool({
      connectionString: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL,
    });
  await migrate(owner);
  await seedDevelopment(owner);
  await owner.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='prgd_app') THEN CREATE ROLE prgd_app NOLOGIN; END IF; END $$",
  );
  await owner.query(await readFile('db/roles.sql', 'utf8'));
  const runtime =
    embedded?.runtime ??
    new Pool({
      connectionString: process.env.DATABASE_URL,
      options: '-c role=prgd_app',
    });
  const app = await buildApp(
    readConfig({
      NODE_ENV: 'test',
      AUTH_MODE: 'development',
      APP_ORIGIN: origin,
      DATABASE_URL: 'postgresql://unused@localhost/prgd_test',
    }),
    runtime,
  );
  t.after(async () => {
    await app.close();
    if (embedded) await embedded.close();
    else {
      await runtime.end();
      await owner.end();
    }
  });

  async function loginAs(personId: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/development',
      headers: { origin },
      payload: { personId },
    });
    assert.equal(res.statusCode, 200, res.body);
    const cookie = res.cookies.find((c) => c.name === 'prgd_session')!;
    const sess = await app.inject({
      method: 'GET',
      url: '/api/session',
      cookies: { prgd_session: cookie.value },
    });
    const csrf = sess.json().csrfToken as string;
    return { cookie: cookie.value, csrf };
  }

  // Cria uma pessoa LDAP recorrente com 2 eventos (1 presente + 1 inscrito futuro)
  const ldapPersonId = randomUUID();
  const ldapIdentityId = randomUUID();
  const ldapParticipantId = randomUUID();
  await owner.query(`INSERT INTO people(id, full_name) VALUES($1, 'Mariana Costa Silva')`, [
    ldapPersonId,
  ]);
  await owner.query(
    `INSERT INTO identities(id, person_id, issuer, subject, institutional_email)
     VALUES($1, $2, 'urn:prgd:ldap', 'mariana.silva', 'mariana.silva@ati.pe.gov.br')`,
    [ldapIdentityId, ldapPersonId],
  );
  await owner.query(
    `INSERT INTO professional_profiles(person_id, full_name, phone, work_email, registration_number, organization_id, sector_id, job_title)
     VALUES($1, 'Mariana Costa Silva', '(81) 99812-4410', 'mariana.silva@ati.pe.gov.br', 'MAT-100', $2, $3, 'Gestora de Governança de TI')`,
    [ldapPersonId, ids.aurora, ids.sectorA],
  );
  await owner.query(
    `INSERT INTO participants(id, person_id, organization_id, sector_id, work_email, phone, job_title, affiliation_verified)
     VALUES($1, $2, $3, $4, 'mariana.silva@ati.pe.gov.br', '(81) 99812-4410', 'Gestora de Governança de TI', true)`,
    [ldapParticipantId, ldapPersonId, ids.aurora, ids.sectorA],
  );

  // Cria 2 eventos publicados e inscreve Mariana nos dois (presença no 1º)
  const evPastId = randomUUID();
  const evFutureId = randomUUID();
  const now = Date.now();
  await owner.query(
    `INSERT INTO events(id, title, description, starts_at, registration_opens_at, registration_closes_at, location, capacity, status, audience, event_format, responsible_id, created_by)
     VALUES
       ($1, 'Encontro de Gestores 02', 'Evento de governança.', $3, $4, $5, 'Auditório Principal da ATI', 100, 'closed', 'all', 'presencial', $9, $9),
       ($2, 'Fórum Pernambuco Digital', 'Fórum estadual.', $6, $7, $8, 'Recife/PE', 200, 'open', 'all', 'presencial', $9, $9)`,
    [
      evPastId,
      evFutureId,
      new Date(now - 5 * 86400e3),
      new Date(now - 20 * 86400e3),
      new Date(now - 6 * 86400e3),
      new Date(now + 20 * 86400e3),
      new Date(now - 2 * 86400e3),
      new Date(now + 19 * 86400e3),
      ids.admin,
    ],
  );

  const reg1Id = randomUUID();
  const reg2Id = randomUUID();
  await owner.query(
    `INSERT INTO registrations(id, event_id, participant_id, organization_id, sector_id, status, created_by, source, request_key)
     VALUES
       ($1, $3, $5, $6, $7, 'confirmed', $8, 'self', $9),
       ($2, $4, $5, $6, $7, 'confirmed', $8, 'self', $10)`,
    [
      reg1Id,
      reg2Id,
      evPastId,
      evFutureId,
      ldapParticipantId,
      ids.aurora,
      ids.sectorA,
      ldapPersonId,
      randomUUID(),
      randomUUID(),
    ],
  );
  await owner.query(
    `INSERT INTO event_checkin_events(id, registration_id, event_id, action, actor_id)
     VALUES($1, $2, $3, 'checkin', $4)`,
    [randomUUID(), reg1Id, evPastId, ids.admin],
  );

  const adminAuth = await loginAs(ids.admin);

  // 1. Listagem geral + KPIs + filtros
  const listRes = await app.inject({
    method: 'GET',
    url: '/api/participantes-perfis',
    cookies: { prgd_session: adminAuth.cookie },
  });
  assert.equal(listRes.statusCode, 200);
  const listBody = listRes.json();
  assert.ok(listBody.totals.totalMapped >= 1);
  assert.ok(listBody.totals.ldapAuthenticated >= 1);
  assert.ok(listBody.totals.recurrentParticipants >= 1);
  assert.ok(listBody.totals.organizationsRepresented >= 1);
  const marianaRow = listBody.participants.find(
    (p: { personId: string }) => p.personId === ldapPersonId,
  );
  assert.ok(marianaRow);
  assert.equal(marianaRow.authMode, 'LDAP');
  assert.equal(marianaRow.registrationsCount, 2);
  assert.equal(marianaRow.attendancesCount, 1);

  // Filtro por texto (telefone / e-mail) e por evento
  const filteredRes = await app.inject({
    method: 'GET',
    url: `/api/participantes-perfis?q=99812&eventId=${evPastId}`,
    cookies: { prgd_session: adminAuth.cookie },
  });
  assert.equal(filteredRes.statusCode, 200);
  assert.equal(filteredRes.json().participants.length, 1);
  assert.equal(filteredRes.json().participants[0].personId, ldapPersonId);

  // 2. Perfil completo do participante
  const detailRes = await app.inject({
    method: 'GET',
    url: `/api/participantes-perfis/${ldapPersonId}`,
    cookies: { prgd_session: adminAuth.cookie },
  });
  assert.equal(detailRes.statusCode, 200);
  const detail = detailRes.json();
  assert.equal(detail.person.fullName, 'Mariana Costa Silva');
  assert.equal(detail.person.ldapUid, 'mariana.silva');
  assert.equal(detail.person.authMode, 'LDAP');
  assert.equal(detail.summary.registrationsCount, 2);
  assert.equal(detail.summary.attendancesCount, 1);
  assert.equal(detail.summary.certificatesCount, 1);
  assert.equal(detail.history.length, 2);
  const pastItem = detail.history.find((h: { eventId: string }) => h.eventId === evPastId);
  const futureItem = detail.history.find((h: { eventId: string }) => h.eventId === evFutureId);
  assert.equal(pastItem.situation, 'Presente');
  assert.equal(pastItem.certificateStatus, 'Emitido');
  assert.equal(futureItem.situation, 'Inscrito');
  assert.equal(futureItem.certificateStatus, 'Aguardando');

  // 3. Edição persistida do perfil + auditoria
  const updateRes = await app.inject({
    method: 'PUT',
    url: `/api/participantes-perfis/${ldapPersonId}`,
    headers: { origin, 'x-csrf-token': adminAuth.csrf },
    cookies: { prgd_session: adminAuth.cookie },
    payload: {
      fullName: 'Mariana Costa Silva Atualizada',
      workEmail: 'mariana.atualizada@ati.pe.gov.br',
      phone: '(81) 99999-1234',
      organizationId: ids.aurora,
      jobTitle: 'Superintendente de Governança Digital',
    },
  });
  assert.equal(updateRes.statusCode, 200);
  const updated = updateRes.json();
  assert.equal(updated.person.fullName, 'Mariana Costa Silva Atualizada');
  assert.equal(updated.person.email, 'mariana.atualizada@ati.pe.gov.br');
  assert.equal(updated.person.phone, '(81) 99999-1234');
  assert.equal(updated.person.jobTitle, 'Superintendente de Governança Digital');

  const { rows: auditRows } = await owner.query(
    `SELECT action FROM audit_events WHERE action = 'participant_profile.updated' AND resource_id = $1`,
    [ldapPersonId],
  );
  assert.equal(auditRows.length, 1);

  // 4. RBAC: gestor de outro órgão (Horizonte) não pode visualizar nem editar perfil da Aurora
  const otherManagerAuth = await loginAs(ids.managerB);
  const forbiddenGet = await app.inject({
    method: 'GET',
    url: `/api/participantes-perfis/${ldapPersonId}`,
    cookies: { prgd_session: otherManagerAuth.cookie },
  });
  assert.equal(forbiddenGet.statusCode, 403);

  const forbiddenPut = await app.inject({
    method: 'PUT',
    url: `/api/participantes-perfis/${ldapPersonId}`,
    headers: { origin, 'x-csrf-token': otherManagerAuth.csrf },
    cookies: { prgd_session: otherManagerAuth.cookie },
    payload: {
      fullName: 'Tentativa Indevida',
      workEmail: 'indevida@horizonte.pe.gov.br',
      phone: '(81) 90000-0000',
      organizationId: ids.aurora,
      jobTitle: 'Invasor',
    },
  });
  assert.equal(forbiddenPut.statusCode, 403);
});
