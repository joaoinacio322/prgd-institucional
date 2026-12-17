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

void test('Credenciamento: perfis exclusivos de operadores por evento (criar, listar, revogar e RBAC)', async (t) => {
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

  const eventId = randomUUID();
  await owner.query(
    `INSERT INTO events(id,title,description,starts_at,registration_opens_at,registration_closes_at,location,capacity,status,audience,responsible_id,created_by,event_format,ticket_check_in_enabled)
     VALUES($1,'Fórum de Teste Credenciamento','Descrição do evento',now()+interval '3 days',now()-interval '1 day',now()+interval '2 days','Auditório ATI',100,'open','all',$2,$2,'presencial',true)`,
    [eventId, ids.staff],
  );

  async function login(personId: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/development',
      headers: { origin },
      payload: { personId },
    });
    assert.equal(res.statusCode, 200, res.body);
    const cookie = (Array.isArray(res.headers['set-cookie'])
      ? res.headers['set-cookie'][0]
      : res.headers['set-cookie'])!.split(';')[0];
    const sess = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
    return { cookie, csrf: sess.json().csrfToken as string };
  }

  const admin = await login(ids.admin);
  const manager = await login(ids.managerA);

  // Gestor comum não pode acessar operadores de credenciamento
  const denied = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/credenciamento/operadores`,
    headers: { cookie: manager.cookie },
  });
  assert.equal(denied.statusCode, 403);

  // Lista inicial vazia
  const initial = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/credenciamento/operadores`,
    headers: { cookie: admin.cookie },
  });
  assert.equal(initial.statusCode, 200);
  assert.deepEqual(initial.json().items, []);

  // Criar operador exclusivo
  const createdRes = await app.inject({
    method: 'POST',
    url: `/api/eventos/${eventId}/credenciamento/operadores`,
    headers: { origin, cookie: admin.cookie, 'x-csrf-token': admin.csrf },
    payload: {
      station: 'Equipe Recepção 01',
      operatorName: 'Lucas Ferreira',
      email: 'lucas.recepcao@ati.pe.gov.br',
      notifyEmail: true,
    },
  });
  assert.equal(createdRes.statusCode, 200, createdRes.body);
  const created = createdRes.json();
  assert.equal(created.station, 'Equipe Recepção 01');
  assert.equal(created.operator_name, 'Lucas Ferreira');
  assert.match(created.display_code, /^PRGD_LF\d{3}@ati$/);
  assert.equal(created.email_status, 'not_configured');

  // Conferir que o hash foi persistido e que a auditoria não gravou a senha em texto plano
  const {
    rows: [stored],
  } = await owner.query('SELECT access_code_hash FROM event_credentialing_operators WHERE id=$1', [
    created.id,
  ]);
  assert.ok(stored.access_code_hash.includes(':'));
  assert.notEqual(stored.access_code_hash, created.display_code);

  const {
    rows: [auditRow],
  } = await owner.query(
    "SELECT details FROM audit_events WHERE action='event.credentialing_operator.created' AND resource_id=$1",
    [eventId],
  );
  assert.ok(auditRow);
  assert.equal(JSON.stringify(auditRow.details).includes(created.display_code), false);

  // Listagem retorna o operador ativo
  const listed = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/credenciamento/operadores`,
    headers: { cookie: admin.cookie },
  });
  assert.equal(listed.json().items.length, 1);

  // Revogar operador
  const revoked = await app.inject({
    method: 'POST',
    url: `/api/eventos/${eventId}/credenciamento/operadores/${created.id}/revogar`,
    headers: { origin, cookie: admin.cookie, 'x-csrf-token': admin.csrf },
    payload: {},
  });
  assert.equal(revoked.statusCode, 200, revoked.body);
  assert.equal(revoked.json().revoked, true);

  // Lista volta vazia após revogação
  const after = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/credenciamento/operadores`,
    headers: { cookie: admin.cookie },
  });
  assert.deepEqual(after.json().items, []);

  // --- Validador QR Code PDV (resumo, busca, validar, já validado e não encontrado) ---
  const partRes = await owner.query<{ id: string }>(
    `SELECT id FROM participants WHERE person_id=$1 LIMIT 1`,
    [ids.managerA],
  );
  let participantId = partRes.rows[0]?.id;
  if (!participantId) {
    participantId = randomUUID();
    await owner.query(
      `INSERT INTO participants(id,person_id,organization_id,sector_id,work_email,job_title)
       VALUES($1,$2,$3,$4,'rafael@aurora.pe.gov.br','Gestor de TI')`,
      [participantId, ids.managerA, ids.aurora, ids.sectorA],
    );
  }
  const regId = randomUUID();
  const credUuid = randomUUID();
  await owner.query(
    `INSERT INTO registrations(id,event_id,participant_id,organization_id,sector_id,status,source,created_by,request_key,ticket_credential)
     VALUES($1,$2,$3,$4,$5,'confirmed','self',$6,$8,$7)`,
    [regId, eventId, participantId, ids.aurora, ids.sectorA, ids.admin, credUuid, randomUUID()],
  );

  // Gestor comum não acessa o validador
  const deniedVal = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/validador/resumo`,
    headers: { cookie: manager.cookie },
  });
  assert.equal(deniedVal.statusCode, 403);

  // Resumo inicial mostra 1 confirmado e 0 presentes
  const summaryBefore = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/validador/resumo`,
    headers: { cookie: admin.cookie },
  });
  assert.equal(summaryBefore.statusCode, 200, summaryBefore.body);
  assert.equal(summaryBefore.json().counts.confirmed, 1);
  assert.equal(summaryBefore.json().counts.present, 0);
  assert.equal(summaryBefore.json().recent.length, 0);

  // Busca manual encontra o inscrito
  const searchRes = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/validador/buscar?q=Rafael`,
    headers: { cookie: admin.cookie },
  });
  assert.equal(searchRes.statusCode, 200, searchRes.body);
  assert.equal(searchRes.json().items.length, 1);
  assert.equal(searchRes.json().items[0].registrationId, regId);
  assert.equal(searchRes.json().items[0].checkedIn, false);

  // Código inexistente retorna outcome 'not_found'
  const invalidScan = await app.inject({
    method: 'POST',
    url: `/api/eventos/${eventId}/validador/validar`,
    headers: { origin, cookie: admin.cookie, 'x-csrf-token': admin.csrf },
    payload: { code: 'PRGD-0000-9182' },
  });
  assert.equal(invalidScan.statusCode, 200, invalidScan.body);
  assert.equal(invalidScan.json().outcome, 'not_found');
  assert.equal(invalidScan.json().presentCount, 0);

  // Primeira leitura válida confirma presença e retorna QR + presentCount=1
  const validScan = await app.inject({
    method: 'POST',
    url: `/api/eventos/${eventId}/validador/validar`,
    headers: { origin, cookie: admin.cookie, 'x-csrf-token': admin.csrf },
    payload: { code: `PRGD1:${credUuid}` },
  });
  assert.equal(validScan.statusCode, 200, validScan.body);
  assert.equal(validScan.json().outcome, 'valid');
  assert.equal(validScan.json().registrationId, regId);
  assert.equal(validScan.json().presentCount, 1);
  assert.match(validScan.json().qr, /^data:image\/png;base64,/);

  // Segunda leitura do mesmo código retorna 'already' sem incrementar presentCount
  const alreadyScan = await app.inject({
    method: 'POST',
    url: `/api/eventos/${eventId}/validador/validar`,
    headers: { origin, cookie: admin.cookie, 'x-csrf-token': admin.csrf },
    payload: { code: `PRGD1:${credUuid}` },
  });
  assert.equal(alreadyScan.statusCode, 200, alreadyScan.body);
  assert.equal(alreadyScan.json().outcome, 'already');
  assert.equal(alreadyScan.json().presentCount, 1);

  // Resumo após check-in reflete 1 presente e 1 leitura recente real
  const summaryAfter = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/validador/resumo`,
    headers: { cookie: admin.cookie },
  });
  assert.equal(summaryAfter.statusCode, 200);
  assert.equal(summaryAfter.json().counts.present, 1);
  assert.equal(summaryAfter.json().recent.length, 1);
  assert.equal(summaryAfter.json().recent[0].registrationId, regId);

  // --- Acesso isolado ao Validador (Link Exclusivo) ---
  const infoRes = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/validador/info`,
  });
  assert.equal(infoRes.statusCode, 200, infoRes.body);
  assert.equal(infoRes.json().title, 'Fórum de Teste Credenciamento');

  // Criar operador exclusivo ativo para login no validador
  const op2Res = await app.inject({
    method: 'POST',
    url: `/api/eventos/${eventId}/credenciamento/operadores`,
    headers: { origin, cookie: admin.cookie, 'x-csrf-token': admin.csrf },
    payload: {
      station: 'Mesa Principal',
      operatorName: 'Camila Santos',
      email: 'camila.recepcao@ati.pe.gov.br',
      notifyEmail: false,
    },
  });
  assert.equal(op2Res.statusCode, 200, op2Res.body);
  const op2 = op2Res.json();

  // Senha incorreta é recusada com 401
  const badLogin = await app.inject({
    method: 'POST',
    url: `/api/eventos/${eventId}/validador/entrar`,
    headers: { origin },
    payload: { email: op2.email, accessCode: 'SENHA_ERRADA' },
  });
  assert.equal(badLogin.statusCode, 401);

  // Login válido emite cookie isolado do operador
  const goodLogin = await app.inject({
    method: 'POST',
    url: `/api/eventos/${eventId}/validador/entrar`,
    headers: { origin },
    payload: { email: op2.email, accessCode: op2.display_code },
  });
  assert.equal(goodLogin.statusCode, 200, goodLogin.body);
  const opCookie = (Array.isArray(goodLogin.headers['set-cookie'])
    ? goodLogin.headers['set-cookie'][0]
    : goodLogin.headers['set-cookie'])!.split(';')[0];
  const opCsrf = goodLogin.json().csrfToken as string;
  assert.ok(opCookie.startsWith('prgd_validator_op='));
  assert.equal(goodLogin.json().operator.station, 'Mesa Principal');

  // Operador isolado consegue ler resumo e validar no SEU evento (com CSRF)
  const opSummary = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/validador/resumo`,
    headers: { cookie: opCookie },
  });
  assert.equal(opSummary.statusCode, 200, opSummary.body);
  assert.equal(opSummary.json().operatorSession.mode, 'operator');

  const opScan = await app.inject({
    method: 'POST',
    url: `/api/eventos/${eventId}/validador/validar`,
    headers: { origin, cookie: opCookie, 'x-csrf-token': opCsrf },
    payload: { code: `PRGD1:${credUuid}` },
  });
  assert.equal(opScan.statusCode, 200, opScan.body);
  assert.equal(opScan.json().outcome, 'already');

  // Operador isolado NÃO consegue acessar rotas administrativas nem outro evento
  const opBlockedAdmin = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/credenciamento/operadores`,
    headers: { cookie: opCookie },
  });
  assert.equal(opBlockedAdmin.statusCode, 401);

  const opBlockedOtherEvent = await app.inject({
    method: 'GET',
    url: `/api/eventos/${ids.event}/validador/resumo`,
    headers: { cookie: opCookie },
  });
  assert.equal(opBlockedOtherEvent.statusCode, 401);

  // Ao revogar o operador, o cookie isolado é invalidado imediatamente
  await app.inject({
    method: 'POST',
    url: `/api/eventos/${eventId}/credenciamento/operadores/${op2.id}/revogar`,
    headers: { origin, cookie: admin.cookie, 'x-csrf-token': admin.csrf },
    payload: {},
  });
  const opAfterRevoke = await app.inject({
    method: 'GET',
    url: `/api/eventos/${eventId}/validador/resumo`,
    headers: { cookie: opCookie },
  });
  assert.equal(opAfterRevoke.statusCode, 401);
});
