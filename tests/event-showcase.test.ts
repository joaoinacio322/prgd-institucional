import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';
import { deliverNextReceipt } from '../apps/api/src/modules/event-receipts.js';
import { pdfText } from './pdf-text.js';

const origin = 'http://localhost:5173';
const uri = 'data:image/webp;base64,';
const banner =
  uri + 'UklGRjoAAABXRUJQVlA4IC4AAACQAQCdASoCAAIAAUAmJaACdLoAA5gA/vtV4/+lwf/S4P/pcH/pcH8bss4bpAAA';
const logo =
  uri + 'UklGRjoAAABXRUJQVlA4IC4AAADQAQCdASoCAAIAAUAmJaACdLoB+AADsAD+82mX/mwIGaH0wf+mkeNI8aR8poAA';
const page = {
  description: 'Apresentação revisada para divulgação',
  location: 'Campo legado que não substitui o endereço do evento',
  organizer: 'Organização Fictícia',
  map: { latitude: -8.06, longitude: -34.88 },
  contact: 'eventos@aurora.example',
  accent: '#ffe801',
  cover: null,
  logo,
  useCardCover: true,
};

void test('Página pública de eventos, divulgação e autorização', async (t) => {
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
      EVENT_RECEIPT_EMAIL: 'true',
      SMTP_HOST: 'smtp.example.test',
      SMTP_FROM: 'prgd@example.test',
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
  const id = randomUUID();
  await owner.query(
    `INSERT INTO events(id,title,description,starts_at,registration_opens_at,registration_closes_at,location,capacity,status,audience,responsible_id,created_by,cover_image,event_format)
     VALUES($1,'Encontro de Inovação','Notas internas',now()+interval '2 days',now()-interval '1 day',now()+interval '1 day','Endereço de bastidores',1,'open','all',$2,$2,$3,'presencial')`,
    [id, ids.staff, banner],
  );
  async function login(personId: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/auth/development',
      headers: { origin },
      payload: { personId },
    });
    assert.equal(response.statusCode, 200, response.body);
    const header = response.headers['set-cookie'];
    const cookie = (Array.isArray(header) ? header[0] : header)!.split(';')[0];
    const session = (await app.inject({ url: '/api/session', headers: { cookie } })).json();
    return { cookie, origin, 'x-csrf-token': session.csrfToken as string };
  }
  const admin = await login(ids.admin);
  const staff = await login(ids.staff);
  const manager = await login(ids.managerA);
  const participantId = randomUUID();
  await owner.query("INSERT INTO people(id,full_name) VALUES($1,'Participante Fictícia')", [
    participantId,
  ]);
  await owner.query(
    "INSERT INTO identities(id,person_id,issuer,subject) VALUES($1,$2,'urn:prgd:development',$3)",
    [randomUUID(), participantId, participantId],
  );
  await owner.query('INSERT INTO access_accounts(person_id) VALUES($1)', [participantId]);
  const participant = await login(participantId);
  const path = '/api/eventos/' + id + '/divulgacao';
  const post = (
    action: string,
    expectedRevision: number,
    draft: typeof page = page,
    headers = staff,
  ) =>
    app.inject({
      method: 'POST',
      url: path,
      headers,
      payload: {
        action,
        expectedRevision,
        ...(action === 'withdraw' ? {} : { draft }),
      },
    });
  const state = () => app.inject({ url: path, headers: admin });
  const start = (await state()).json();
  assert.match(start.slug, /^encontro-de-inovacao-/);
  const publicUrl = '/api/divulgacao/eventos/' + start.slug;
  const anonymous = () => app.inject({ url: publicUrl });
  const expectUnavailable = async () => {
    const response = await anonymous();
    assert.equal(response.statusCode, 404, response.body);
    assert.deepEqual(response.json(), unavailable.json());
  };
  const unavailable = await app.inject({ url: '/api/divulgacao/eventos/pagina-inexistente' });
  assert.equal(unavailable.statusCode, 404);

  await t.test('Área de edição só aceita Admin e GRGD com sessão e CSRF', async () => {
    assert.equal((await app.inject({ url: path })).statusCode, 401);
    for (const headers of [manager, participant]) {
      assert.equal((await app.inject({ url: path, headers })).statusCode, 403);
      assert.equal((await post('save', 0, page, headers)).statusCode, 403);
    }
    assert.equal(
      (await post('save', 0, page, { ...staff, 'x-csrf-token': 'invalid' })).json().code,
      'CSRF_DENIED',
    );
    assert.equal(
      (await post('save', 0, page, { ...staff, origin: 'https://example.test' })).json().code,
      'ORIGIN_DENIED',
    );
    assert.equal((await post('save', 0, { ...page, contact: 'invalid' })).statusCode, 400);
    assert.equal(
      (await post('save', 0, { ...page, logo: 'data:image/svg+xml;base64,AAAA' })).statusCode,
      400,
    );
    assert.equal(
      (await post('save', 0, { ...page, description: 'a'.repeat(263000) })).statusCode,
      413,
    );
  });
  let version = 0;
  await t.test('Eventos persistem as quatro combinações de credenciamento', async () => {
    const startsAt = new Date(Date.now() + 172800000).toISOString();
    const data = {
      title: 'Ensaio de credenciamento',
      description: 'Configuração de controle de acesso.',
      startsAt,
      registrationOpensAt: new Date(Date.now() - 3600000).toISOString(),
      registrationClosesAt: startsAt,
      location: 'Auditório fictício',
      capacity: null,
      audience: 'all',
      responsibleId: ids.staff,
    };
    for (const ticketCheckInEnabled of [false, true]) {
      for (const rotatingAttendanceEnabled of [false, true]) {
        const created = await app.inject({
          method: 'POST',
          url: '/api/eventos/publicar',
          headers: staff,
          payload: { ...data, ticketCheckInEnabled, rotatingAttendanceEnabled },
        });
        assert.equal(created.statusCode, 200, created.body);
        const eventUrl = '/api/eventos/' + created.json().id;
        const event = (await app.inject({ url: eventUrl + '/edicao', headers: staff })).json();
        assert.equal(event.ticket_check_in_enabled, ticketCheckInEnabled);
        assert.equal(event.rotating_attendance_enabled, rotatingAttendanceEnabled);
        if (!rotatingAttendanceEnabled) {
          const projection = await app.inject({
            method: 'POST',
            url: eventUrl + '/presenca/iniciar-projecao',
            headers: staff,
            payload: {},
          });
          assert.equal(projection.statusCode, 409, projection.body);
          assert.equal(projection.json().code, 'ATTENDANCE_DISABLED');
        }
      }
    }
  });
  await t.test('Rascunho e imagem do cartão ficam reservados até publicar', async () => {
    await expectUnavailable();
    const saved = await post('save', version);
    assert.equal(saved.statusCode, 200, saved.body);
    version = saved.json().revision;
    await expectUnavailable();
    const published = await post('publish', version);
    assert.equal(published.statusCode, 200, published.body);
    version = published.json().revision;
    const response = await anonymous();
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.headers['cache-control'], 'no-store');
    const data = response.json();
    const { useCardCover, location: _legacy, ...fields } = page;
    assert.deepEqual(data, {
      ...fields,
      cover: banner,
      location: 'Endereço de bastidores',
      address: null,
      id,
      title: 'Encontro de Inovação',
      starts_at: data.starts_at,
      additional_days: [],
      day_schedule: null,
      event_format: 'presencial',
      registration_state: 'open',
      registration_opens_at: data.registration_opens_at,
      program: [],
    });
  });
  await t.test(
    'Programação valida dois dias, oculta atividades internas e preserva a revisão',
    async () => {
      const dates = [2, 4].map((days) =>
        new Date(Date.now() + days * 86400000).toISOString().slice(0, 10),
      );
      const at = (day: number, time: string) =>
        new Date(`${dates[day]}T${time}:00-03:00`).toISOString();
      const daySchedule = [
        { startsAt: at(0, '09:00'), endsAt: at(0, '12:00') },
        { startsAt: at(1, '14:00'), endsAt: at(1, '17:00') },
      ];
      const data = {
        title: 'Evento com programação fictícia',
        description: 'Planejamento interno',
        startsAt: daySchedule[0].startsAt,
        daySchedule,
        registrationOpensAt: new Date(Date.now() - 3600000).toISOString(),
        registrationClosesAt: new Date(Date.now() + 3600000).toISOString(),
        location: 'Auditório de ensaio',
        capacity: null,
        audience: 'all',
        responsibleId: ids.staff,
      };
      const created = await app.inject({
        method: 'POST',
        url: '/api/eventos/publicar',
        headers: staff,
        payload: { ...data, showcase: { draft: { ...page, useCardCover: false }, publish: true } },
      });
      assert.equal(created.statusCode, 200, created.body);
      const eventId = created.json().id;
      const programUrl = '/api/eventos/' + eventId + '/programacao';
      assert.equal((await app.inject({ url: programUrl, headers: manager })).statusCode, 403);
      assert.deepEqual((await app.inject({ url: programUrl, headers: admin })).json(), {
        revision: 0,
        days: daySchedule,
        activities: [],
      });
      const first = {
        id: randomUUID(),
        title: 'Abertura',
        startsAt: at(0, '10:00'),
        endsAt: at(0, '11:00'),
        room: 'Sala 1',
        speakers: '',
        visible: true,
      };
      const second = {
        ...first,
        id: randomUUID(),
        title: 'Mesa de debate',
        startsAt: at(1, '14:30'),
        endsAt: at(1, '15:00'),
        speakers: 'Palestrante de exemplo',
      };
      const hidden = {
        ...first,
        id: randomUUID(),
        title: 'Documento interno de apoio',
        visible: false,
      };
      const save = (activities: (typeof first)[], headers = staff) =>
        app.inject({
          method: 'POST',
          url: programUrl,
          headers,
          payload: { expectedRevision: 0, activities },
        });
      assert.equal((await save([first], participant)).statusCode, 403);
      assert.equal(
        (await save([{ ...second, endsAt: at(1, '17:01') }])).json().code,
        'PROGRAM_OUTSIDE_EVENT',
      );
      const outcomes = await Promise.all([
        save([second, hidden, first]),
        save([second, hidden, first], admin),
      ]);
      assert.deepEqual(outcomes.map((response) => response.statusCode).sort(), [200, 409]);
      const publicState = (
        await app.inject({ url: '/api/eventos/' + eventId + '/divulgacao', headers: staff })
      ).json();
      const publicProgram = (
        await app.inject({ url: '/api/divulgacao/eventos/' + publicState.slug })
      ).json().program;
      assert.deepEqual(
        publicProgram.map((activity: { title: string }) => activity.title),
        ['Abertura', 'Mesa de debate'],
      );
      assert.equal(publicProgram[1].speakers, 'Palestrante de exemplo');
      assert.equal(Object.hasOwn(publicProgram[0], 'visible'), false);
      const editing = (
        await app.inject({ url: '/api/eventos/' + eventId + '/edicao', headers: staff })
      ).json();
      const shorten = await app.inject({
        method: 'POST',
        url: '/api/eventos/' + eventId + '/editar',
        headers: staff,
        payload: {
          expectedVersion: editing.version,
          reason: 'Reduzir a duração do evento',
          data: {
            ...data,
            daySchedule: [{ ...daySchedule[0], endsAt: at(0, '09:30') }, daySchedule[1]],
          },
        },
      });
      assert.equal(shorten.json().code, 'PROGRAM_OUTSIDE_EVENT');
    },
  );
  await t.test('Criação salva página e endereço de catálogo na mesma transação', async () => {
    const venueId = randomUUID();
    await owner.query(
      `INSERT INTO event_venues(id,name,space,nature,status,resources,address,address_number,neighborhood,municipality,state,postal_code,created_by,updated_by,identity_key)
       VALUES($1,'Biblioteca Fictícia','Auditório','estadual','ativo','{}','Rua de Ensaio','20','Bairro Exemplo','Recife','PE','50000000',$2,$2,$3)`,
      [venueId, ids.admin, 'venue-' + venueId],
    );
    const data = {
      title: 'Encontro de Teste ' + venueId,
      description: 'Informações internas',
      startsAt: new Date(Date.now() + 72e5).toISOString(),
      registrationOpensAt: new Date(Date.now() - 72e5).toISOString(),
      registrationClosesAt: new Date(Date.now() + 36e5).toISOString(),
      capacity: null,
      audience: 'all',
      responsibleId: ids.staff,
      venueId,
      eventFormat: 'presencial',
    };
    const create = (published: boolean, publish: boolean, extra = {}) =>
      app.inject({
        method: 'POST',
        url: published ? '/api/eventos/publicar' : '/api/eventos',
        headers: staff,
        payload: {
          ...data,
          ...extra,
          showcase: { draft: { ...page, useCardCover: false }, publish },
        },
      });
    assert.equal((await create(false, true)).statusCode, 400);
    assert.equal(
      (await create(true, false, { audience: 'restricted', organizationIds: [ids.aurora] }))
        .statusCode,
      400,
    );
    const invalidPublication = await app.inject({
      method: 'POST',
      url: '/api/eventos/publicar',
      headers: staff,
      payload: { ...data, showcase: { draft: page, publish: true } },
    });
    assert.equal(invalidPublication.json().code, 'SHOWCASE_NO_CARD');
    assert.equal(
      (await owner.query('SELECT 1 FROM events WHERE title=$1', [data.title])).rowCount,
      0,
    );
    const draft = await create(false, false);
    assert.equal(draft.statusCode, 200, draft.body);
    const getState = async (created: { id: string }) =>
      (
        await app.inject({
          url: '/api/eventos/' + created.id + '/divulgacao',
          headers: staff,
        })
      ).json();
    const saved = await getState(draft.json());
    assert.equal(saved.draft.organizer, page.organizer);
    assert.equal(saved.published, false);
    assert.equal(
      (await app.inject({ url: '/api/divulgacao/eventos/' + saved.slug })).statusCode,
      404,
    );

    const published = await create(true, true);
    assert.equal(published.statusCode, 200, published.body);
    const publishedId = published.json().id;
    const state = await getState({ id: publishedId });
    const publicLink = '/api/divulgacao/eventos/' + state.slug;
    const result = (await app.inject({ url: publicLink })).json();
    assert.equal(result.location, 'Biblioteca Fictícia — Auditório');
    assert.equal(result.address, 'Rua de Ensaio, 20 · Bairro Exemplo · Recife - PE · 50000-000');
    assert.deepEqual(result.map, page.map);
    await owner.query(
      "UPDATE event_venues SET address='Rua do Cadastro Corrigido',address_number=$2 WHERE id=$1",
      [venueId, 's/n'],
    );
    const editPath = '/api/eventos/' + publishedId;
    async function updateEvent(refreshVenueAddress: boolean) {
      const record = (await app.inject({ url: editPath + '/edicao', headers: staff })).json();
      const edit = await app.inject({
        method: 'POST',
        url: editPath + '/editar',
        headers: staff,
        payload: {
          expectedVersion: record.version,
          reason: 'Conferir o endereço do cadastro',
          data: { ...data, status: 'open', refreshVenueAddress },
        },
      });
      assert.equal(edit.statusCode, 200, edit.body);
      return (await app.inject({ url: editPath + '/edicao', headers: staff })).json();
    }
    assert.equal((await updateEvent(false)).venue_address, result.address);
    const corrected = 'Rua do Cadastro Corrigido, s/n · Bairro Exemplo · Recife - PE · 50000-000';
    assert.equal((await updateEvent(true)).venue_address, corrected);
    assert.equal((await app.inject({ url: publicLink })).json().address, result.address);
    const updated = await getState({ id: publishedId });
    assert.equal(updated.draft.map, null);
    assert.deepEqual((await app.inject({ url: publicLink })).json().map, page.map);
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: '/api/eventos/' + publishedId + '/divulgacao',
          headers: staff,
          payload: {
            action: 'publish',
            expectedRevision: state.revision,
            expectedEventVersion: state.eventVersion,
            draft: page,
          },
        })
      ).statusCode,
      409,
    );
  });
  await t.test(
    'Mapa automático usa o endereço publicado, confere o número e reaproveita resultados',
    async (t) => {
      const exactAddress = {
        house_number: '1356',
        road: 'Rua de Validação',
        city: 'Recife',
        postcode: '50000-000',
        country_code: 'br',
        'ISO3166-2-lvl4': 'BR-PE',
      };
      const lookup = t.mock.method(
        globalThis,
        'fetch',
        async (input: URL, options: RequestInit) => {
          assert.equal(input.origin, 'https://nominatim.openstreetmap.org');
          assert.equal(options.redirect, 'error');
          assert.match(new Headers(options.headers).get('user-agent') ?? '', /PRGD-Eventos/);
          const query = input.searchParams.get('q') ?? '';
          if (query === 'Rua de Validação, Bairro Exemplo, Recife, PE, Brasil') {
            return Response.json([
              {
                lat: '-8.069',
                lon: '-34.907',
                name: 'Rua de Validação',
                category: 'highway',
                address: { country_code: 'br', city: 'Recife' },
              },
            ]);
          }
          if (query.startsWith('Auditório ICSAU,')) return Response.json([]);
          if (query === 'ICSAU, Recife, Brasil') {
            const { house_number, ...unNumbered } = exactAddress;
            const institution = {
              lat: '-8.068',
              lon: '-34.906',
              name: 'Instituto Comunitário de Saúde (ICSAU)',
              category: 'amenity',
              address: unNumbered,
            };
            return Response.json([
              {
                ...institution,
                lat: '-8.061',
                address: { ...unNumbered, road: 'Rua Diferente' },
              },
              { ...institution, lat: '-8.062', name: 'Instituto ICSAU2' },
              institution,
            ]);
          }
          if (query.includes('Biblioteca Fictícia')) {
            assert.match(query, /^Biblioteca Fictícia, Rua de Validação, Bairro Exemplo, Recife/);
            assert.equal(input.searchParams.get('namedetails'), '1');
            const { house_number, ...unNumbered } = exactAddress;
            return Response.json([
              {
                lat: '-8.063',
                lon: '-34.901',
                name: 'Biblioteca Fictícia',
                category: 'highway',
                address: unNumbered,
              },
              {
                lat: '-8.064',
                lon: '-34.902',
                name: 'Biblioteca Fictícia',
                category: 'amenity',
                address: { ...unNumbered, postcode: '50001-000' },
              },
              {
                lat: '-8.067',
                lon: '-34.905',
                name: 'Biblioteca Municipal de Ensaio',
                category: 'amenity',
                namedetails: { short_name: 'Biblioteca Fictícia' },
                address: unNumbered,
              },
            ]);
          }
          if (query.includes('1356')) {
            assert.match(query, /1356 Rua de Validação, Bairro Exemplo, Recife, 50000-000, Brasil/);
            return Response.json([
              { lat: '-8.063', lon: '-34.901', address: { ...exactAddress, house_number: '1300' } },
              { lat: '-8.065', lon: '-34.903', address: exactAddress },
            ]);
          }
          return Response.json([
            { lat: '-8.063', lon: '-34.901', address: { ...exactAddress, house_number: '999' } },
          ]);
        },
      );
      async function fixture(
        number: string,
        format = 'presencial',
        location = 'Auditório de exemplo',
      ) {
        const fixtureId = randomUUID();
        await owner.query(
          `INSERT INTO events(id,title,description,starts_at,registration_opens_at,registration_closes_at,location,venue_address,event_format,status,audience,responsible_id,created_by)
         VALUES($1,'Localização fictícia','Descrição interna',now()+interval '2 days',now()-interval '1 day',now()+interval '1 day',
          $5,$2,$3,'open','all',$4,$4)`,
          [
            fixtureId,
            'Rua de Validação' +
              (number ? ', ' + number : '') +
              ' · Bairro Exemplo · Recife - PE · 50000-000 · Referência interna',
            format,
            ids.staff,
            location,
          ],
        );
        const preparedPath = '/api/eventos/' + fixtureId + '/divulgacao';
        const publish = await app.inject({
          method: 'POST',
          url: preparedPath,
          headers: staff,
          payload: {
            action: 'publish',
            expectedRevision: 0,
            draft: { ...page, map: null, useCardCover: false },
          },
        });
        assert.equal(publish.statusCode, 200, publish.body);
        return { id: fixtureId, url: '/api/divulgacao/eventos/' + publish.json().slug + '/mapa' };
      }
      const first = await fixture('1356');
      const ready = { status: 'ready', pin: { latitude: -8.065, longitude: -34.903 } };
      const [result, concurrent] = await Promise.all([
        app.inject({ url: first.url }),
        app.inject({ url: first.url }),
      ]);
      assert.ok([result, concurrent].some((r) => r.json().status === 'ready'));
      assert.deepEqual((await app.inject({ url: first.url })).json(), ready);
      assert.equal(lookup.mock.callCount(), 1);
      const sameAddress = await fixture('1356');
      assert.deepEqual((await app.inject({ url: sameAddress.url })).json(), ready);
      const differentAddress = await fixture('1250');
      assert.deepEqual((await app.inject({ url: differentAddress.url })).json(), {
        status: 'pending',
      });
      assert.equal(lookup.mock.callCount(), 1);
      await owner.query("UPDATE event_map_cache SET requested_at=now()-interval '10 seconds'");
      assert.deepEqual((await app.inject({ url: differentAddress.url })).json(), {
        status: 'not_found',
      });
      assert.equal(lookup.mock.callCount(), 3);
      assert.match(String(lookup.mock.calls[2].arguments[0]), /q=Audit/);
      const online = await fixture('1356', 'online');
      assert.deepEqual((await app.inject({ url: online.url })).json(), { status: 'not_found' });
      await owner.query("UPDATE events SET audience='restricted' WHERE id=$1", [first.id]);
      assert.equal((await app.inject({ url: first.url })).statusCode, 404);
      assert.equal(lookup.mock.callCount(), 3);

      await owner.query("UPDATE event_map_cache SET requested_at=now()-interval '10 seconds'");
      const noNumber = await fixture('s/n', 'presencial', 'Biblioteca Fictícia');
      const venuePin = { status: 'ready', pin: { latitude: -8.067, longitude: -34.905 } };
      assert.deepEqual((await app.inject({ url: noNumber.url })).json(), venuePin);
      const omittedNumber = await fixture('', 'presencial', 'Biblioteca Fictícia');
      assert.deepEqual((await app.inject({ url: omittedNumber.url })).json(), venuePin);
      assert.equal(lookup.mock.callCount(), 4);

      await owner.query("UPDATE event_map_cache SET requested_at=now()-interval '10 seconds'");
      const auditorium = await fixture('S/N', 'presencial', 'Auditório ICSAU');
      assert.deepEqual((await app.inject({ url: auditorium.url })).json(), {
        status: 'ready',
        pin: { latitude: -8.068, longitude: -34.906 },
      });
      assert.equal(lookup.mock.callCount(), 6);

      const previewRequest = {
        method: 'POST' as const,
        url: '/api/eventos/mapa/posicao',
        payload: {
          location: 'Espaço de Ensaio',
          address:
            'Rua de Validação, s/n · Bairro Exemplo · Recife - PE · 50000-000 · Referência interna',
        },
      };
      assert.equal((await app.inject({ ...previewRequest, headers: { origin } })).statusCode, 401);
      assert.equal((await app.inject({ ...previewRequest, headers: participant })).statusCode, 403);
      assert.equal(lookup.mock.callCount(), 6);
      await owner.query("UPDATE event_map_cache SET requested_at=now()-interval '10 seconds'");
      const center = { status: 'ready', pin: { latitude: -8.069, longitude: -34.907 } };
      assert.deepEqual((await app.inject({ ...previewRequest, headers: staff })).json(), center);
      assert.deepEqual((await app.inject({ ...previewRequest, headers: staff })).json(), center);
      assert.equal(lookup.mock.callCount(), 7);

      await owner.query("UPDATE event_map_cache SET requested_at=now()-interval '10 seconds'");
      const unconfirmed = await fixture('s/n', 'presencial', previewRequest.payload.location);
      assert.deepEqual((await app.inject({ url: unconfirmed.url })).json(), {
        status: 'not_found',
      });
      assert.equal(lookup.mock.callCount(), 9);
    },
  );
  await t.test('Endereço permanece estável e atualizações exigem revisão vigente', async () => {
    await owner.query("UPDATE events SET title='Encontro renomeado',cover_image=$2 WHERE id=$1", [
      id,
      logo,
    ]);
    assert.equal((await state()).json().slug, start.slug);
    assert.equal((await anonymous()).json().title, 'Encontro renomeado');
    assert.equal((await anonymous()).json().cover, banner);
    const responses = await Promise.all([
      post('save', version, { ...page, description: 'Rascunho A' }),
      post('save', version, { ...page, description: 'Rascunho B' }, admin),
    ]);
    assert.deepEqual(responses.map((r) => r.statusCode).sort(), [200, 409]);
    assert.equal(responses.find((r) => r.statusCode === 409)!.json().code, 'SHOWCASE_CHANGED');
    assert.equal((await anonymous()).json().description, page.description);
    assert.equal((await anonymous()).json().cover, banner);
    version = (await state()).json().revision;
  });
  await t.test(
    'Inscrição autentica e a divulgação reflete abertura, lotação e encerramento',
    async () => {
      await owner.query(
        "UPDATE events SET registration_opens_at=now()+interval '1 hour' WHERE id=$1",
        [id],
      );
      assert.equal((await anonymous()).json().registration_state, 'upcoming');
      await owner.query(
        "UPDATE events SET registration_opens_at=now()-interval '1 hour' WHERE id=$1",
        [id],
      );
      const profile = await app.inject({
        method: 'POST',
        url: '/api/meu-cadastro/salvar',
        headers: participant,
        payload: {
          name: 'Participante Fictícia',
          phone: '81999991234',
          workEmail: randomUUID() + '@aurora.example',
          registrationNumber: '',
          organizationId: ids.aurora,
          sectorId: ids.sectorA,
        },
      });
      assert.equal(profile.statusCode, 200, profile.body);
      const registration = await app.inject({
        method: 'POST',
        url: '/api/area-eventos/' + id + '/inscricao',
        headers: participant,
        payload: { requestKey: randomUUID() },
      });
      assert.equal(registration.statusCode, 200, registration.body);
      const registrationId = registration.json().id;
      const pdfUrl = '/api/minhas-inscricoes/' + registrationId + '/comprovante';
      const dataUrl = pdfUrl + '/dados';
      const readTicket = (headers = participant) => app.inject({ url: dataUrl, headers });
      const originalTicket = await readTicket();
      assert.equal(originalTicket.statusCode, 200, originalTicket.body);
      assert.match(originalTicket.json().credential.code, /^PRGD1:[0-9a-f-]{36}$/);
      const originalPdf = await app.inject({ url: pdfUrl, headers: participant });
      assert.equal(originalPdf.statusCode, 200, originalPdf.body);
      assert.ok(
        (await pdfText(originalPdf.rawPayload))
          .join(' ')
          .replace(/\s/g, '')
          .includes(originalTicket.json().credential.code),
      );
      await owner.query(
        'UPDATE events SET ticket_check_in_enabled=true,rotating_attendance_enabled=false WHERE id=$1',
        [id],
      );
      const ticket = await readTicket();
      assert.equal(ticket.statusCode, 200, ticket.body);
      assert.equal(ticket.headers['cache-control'], 'private, no-store');
      assert.equal(ticket.json().name, 'Participante Fictícia');
      assert.equal((await readTicket(admin)).statusCode, 404);
      assert.equal((await app.inject({ url: dataUrl })).statusCode, 401);
      const { code, qr } = ticket.json().credential;
      assert.match(code, /^PRGD1:[0-9a-f-]{36}$/);
      assert.notEqual(code.slice(6), registrationId);
      assert.match(qr, /^data:image\/png;base64,/);
      assert.equal(code, originalTicket.json().credential.code);
      const verify = (headers: Record<string, string> = staff, event = id) =>
        app.inject({
          method: 'POST',
          url: '/api/eventos/' + event + '/credenciamento/verificar',
          headers,
          payload: { code },
        });
      assert.equal((await verify({ origin })).statusCode, 401);
      assert.equal((await verify(manager)).statusCode, 403);
      assert.equal(
        (await verify({ ...staff, 'x-csrf-token': 'invalid' })).json().code,
        'CSRF_DENIED',
      );
      const verified = await verify();
      assert.equal(verified.statusCode, 200, verified.body);
      assert.equal(verified.headers['cache-control'], 'private, no-store');
      assert.deepEqual(verified.json(), {
        status: 'confirmed',
        participant: 'Participante Fictícia',
        registrationId,
        eventTitle: 'Encontro renomeado',
      });
      const reportUrl = '/api/eventos/' + id + '/relatorios';
      assert.equal((await app.inject({ url: reportUrl })).statusCode, 401);
      assert.equal((await app.inject({ url: reportUrl, headers: manager })).statusCode, 403);
      const beforePresence = (await app.inject({ url: reportUrl, headers: staff })).json();
      assert.equal(beforePresence.totals.registered, 1);
      assert.equal(beforePresence.totals.present, 0);
      assert.equal(beforePresence.totals.absent, null);
      assert.equal(beforePresence.organizations.length, 1);
      assert.doesNotMatch(
        JSON.stringify(beforePresence),
        /pessoa-verificada|ticket_credential|work_email/,
      );
      const otherEvent = randomUUID();
      await owner.query(
        `INSERT INTO events(id,title,description,starts_at,registration_opens_at,registration_closes_at,location,status,audience,responsible_id,created_by,ticket_check_in_enabled)
         SELECT $2,'Outro evento fictício',description,starts_at,registration_opens_at,registration_closes_at,location,status,audience,responsible_id,created_by,true FROM events WHERE id=$1`,
        [id, otherEvent],
      );
      assert.equal((await verify(staff, otherEvent)).json().code, 'TICKET_NOT_CONFIRMED');
      const attendanceUrl = '/api/minhas-inscricoes/' + registrationId + '/presenca';
      assert.equal(
        (await app.inject({ url: attendanceUrl, headers: participant })).json().state,
        'unavailable',
      );
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: attendanceUrl,
            headers: participant,
            payload: { code: '123456' },
          })
        ).statusCode,
        409,
      );
      assert.equal(
        (
          await owner.query('SELECT 1 FROM event_attendances WHERE registration_id=$1', [
            registrationId,
          ])
        ).rowCount,
        0,
      );
      assert.equal((await app.inject({ url: pdfUrl })).statusCode, 401);
      assert.equal((await app.inject({ url: pdfUrl, headers: admin })).statusCode, 404);
      const pdf = await app.inject({ url: pdfUrl, headers: participant });
      assert.equal(pdf.statusCode, 200, pdf.body);
      const pdfTask = getDocument({ data: new Uint8Array(pdf.rawPayload) });
      const ticketPdf = await pdfTask.promise;
      try {
        assert.equal(ticketPdf.numPages, 1);
        assert.ok((await ticketPdf.getPage(1)).view[2] < 500);
        const operators = await (await ticketPdf.getPage(1)).getOperatorList();
        assert.ok(operators.fnArray.filter((op) => op === OPS.paintImageXObject).length >= 2);
      } finally {
        await pdfTask.destroy();
      }
      assert.equal(pdf.headers['cache-control'], 'private, no-store');
      const pages = (await pdfText(pdf.rawPayload)).join(' ');
      assert.match(pages, /Participante Fictícia/);
      assert.match(pages, /Encontro renomeado/);
      assert.ok(pages.replace(/\s/g, '').includes(registrationId));
      assert.match(pages, /Ingresso digital/i);
      assert.ok(pages.replace(/\s/g, '').includes(code));

      const filters = {
        eventId: id,
        organizationId: ids.aurora,
        q: 'Participante Fictícia',
        status: 'confirmed',
      };
      const filtered = '/api/inscricoes?' + new URLSearchParams(filters);
      const staffList = await app.inject({ url: filtered, headers: staff });
      assert.deepEqual(
        staffList.json().items.map((row: { id: string }) => row.id),
        [registrationId],
      );
      assert.deepEqual(
        (await app.inject({ url: filtered, headers: await login(ids.managerB) })).json().items,
        [],
      );
      const csv = await app.inject({
        method: 'POST',
        url: '/api/inscricoes/exportar',
        headers: manager,
        payload: filters,
      });
      assert.equal(csv.statusCode, 200, csv.body);
      assert.equal(csv.body.trim().split('\n').length, 2);
      assert.match(csv.body, /Participante Fictícia/);

      await owner.query(
        "UPDATE identities SET institutional_email='pessoa-verificada@example.test' WHERE person_id=$1",
        [participantId],
      );
      assert.equal(
        await deliverNextReceipt(runtime, async ({ to }) => {
          assert.equal(to, 'pessoa-verificada@example.test');
          throw new Error('Falha fictícia no SMTP');
        }),
        true,
      );
      const delivery = async () =>
        (
          await owner.query(
            'SELECT status,attempts FROM event_receipt_deliveries WHERE registration_id=$1',
            [registrationId],
          )
        ).rows[0];
      assert.deepEqual(await delivery(), { status: 'failed', attempts: 1 });
      assert.equal((await app.inject({ url: pdfUrl, headers: participant })).statusCode, 200);
      await owner.query(
        "UPDATE event_receipt_deliveries SET updated_at=now()-interval '2 minutes' WHERE registration_id=$1",
        [registrationId],
      );
      const resend = () =>
        app.inject({ method: 'POST', url: pdfUrl + '/reenviar', headers: participant });
      assert.deepEqual((await resend()).json(), { status: 'pending' });
      assert.equal((await resend()).statusCode, 409);
      let mailedTo: string | undefined;
      assert.equal(
        await deliverNextReceipt(runtime, async ({ to, pdf }) => {
          mailedTo = to;
          assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
        }),
        true,
      );
      assert.equal(mailedTo, 'pessoa-verificada@example.test');
      assert.deepEqual(await delivery(), { status: 'sent', attempts: 2 });
      const auditRecord = await owner.query(
        "SELECT actor_id FROM audit_events WHERE resource_id=$1 AND action='registration.receipt_resend_requested'",
        [registrationId],
      );
      assert.deepEqual(auditRecord.rows, [{ actor_id: participantId }]);
      assert.equal((await anonymous()).json().registration_state, 'full');
      await owner.query(
        "UPDATE events SET registration_closes_at=now()-interval '1 minute' WHERE id=$1",
        [id],
      );
      assert.equal((await anonymous()).json().registration_state, 'closed');
      const cancellation = await app.inject({
        method: 'POST',
        url: '/api/minhas-inscricoes/' + registrationId + '/cancelar',
        headers: participant,
      });
      assert.equal(cancellation.statusCode, 200, cancellation.body);
      assert.equal((await app.inject({ url: pdfUrl, headers: participant })).statusCode, 404);
      assert.equal((await readTicket()).statusCode, 404);
      assert.equal((await verify()).json().code, 'TICKET_NOT_CONFIRMED');
      const afterCancellation = (await app.inject({ url: reportUrl, headers: staff })).json();
      assert.deepEqual(afterCancellation.totals, {
        registered: 0,
        present: 0,
        absent: null,
        cancelled: 1,
      });
    },
  );
  await t.test('Relatório por evento separa presentes, ausentes e cancelados', async () => {
    const reportEvent = randomUUID();
    const presentRegistration = randomUUID();
    await owner.query(
      `INSERT INTO events(id,title,description,starts_at,registration_opens_at,registration_closes_at,location,capacity,status,audience,responsible_id,created_by)
       SELECT $2,'Relatório fictício',description,starts_at,registration_opens_at,registration_closes_at,location,10,'closed',audience,responsible_id,created_by
       FROM events WHERE id=$1`,
      [id, reportEvent],
    );
    await owner.query(
      `INSERT INTO registrations(id,event_id,participant_id,organization_id,sector_id,status,created_by,membership_id,request_key,source)
       SELECT $2,$3,participant_id,organization_id,sector_id,'confirmed',created_by,membership_id,$4,source
       FROM registrations WHERE event_id=$1 LIMIT 1`,
      [id, presentRegistration, reportEvent, randomUUID()],
    );
    await owner.query(
      'INSERT INTO event_attendances(registration_id,event_id,confirmed_by,code_version) VALUES($1,$2,$3,1)',
      [presentRegistration, reportEvent, ids.staff],
    );
    const url = '/api/eventos/' + reportEvent + '/relatorios';
    const report = (await app.inject({ url, headers: admin })).json();
    assert.deepEqual(report.totals, { registered: 1, present: 1, absent: 0, cancelled: 0 });
    assert.equal(report.organizations[0].present, 1);
    await owner.query(
      "UPDATE events SET status='open',starts_at=now()-interval '2 days',registration_opens_at=now()-interval '4 days',registration_closes_at=now()-interval '3 days',ends_at=NULL WHERE id=$1",
      [reportEvent],
    );
    assert.equal((await app.inject({ url, headers: staff })).json().totals.absent, 0);
    assert.equal((await app.inject({ url, headers: participant })).statusCode, 403);
  });
  await t.test(
    'Privado, rascunho, encerrado, cancelado, terminado e retirada têm o mesmo 404',
    async () => {
      for (const [set, reset] of [
        ["status='draft'", "status='open'"],
        ["status='closed'", "status='open'"],
        ["status='cancelled'", "status='open'"],
        ["audience='restricted'", "audience='all'"],
        [
          "audience='restricted',organization_quota_enabled=true",
          "audience='all',organization_quota_enabled=false",
        ],
        [
          "starts_at=now()-interval '1 day',ends_at=now()-interval '1 hour',registration_opens_at=now()-interval '4 days',registration_closes_at=now()-interval '2 days'",
          "starts_at=now()+interval '2 days',ends_at=NULL,registration_opens_at=now()-interval '1 day',registration_closes_at=now()+interval '1 day'",
        ],
      ]) {
        await owner.query('UPDATE events SET ' + set + ' WHERE id=$1', [id]);
        await expectUnavailable();
        assert.equal((await post('publish', version)).json().code, 'SHOWCASE_NOT_AVAILABLE');
        await owner.query('UPDATE events SET ' + reset + ' WHERE id=$1', [id]);
      }
      const withdrawn = await post('withdraw', version);
      assert.equal(withdrawn.statusCode, 200, withdrawn.body);
      assert.equal(withdrawn.json().published, false);
      assert.match(withdrawn.json().draft.description, /^Rascunho [AB]$/);
      await expectUnavailable();
      assert.equal((await app.inject({ url: publicUrl + '/capa' })).statusCode, 404);
      const { rows } = await owner.query(
        "SELECT action,details FROM audit_events WHERE resource_id=$1 AND action LIKE 'event.showcase.%' ORDER BY created_at",
        [id],
      );
      assert.deepEqual(
        rows.map((row) => row.action),
        [
          'event.showcase.saved',
          'event.showcase.published',
          'event.showcase.saved',
          'event.showcase.withdrawn',
        ],
      );
      assert.ok(
        rows.every(
          (row) => row.details.slug === start.slug && Object.keys(row.details).length === 1,
        ),
      );
    },
  );
  await t.test(
    'Fechar o evento pela configuração retira a divulgação e reabrir não a restaura',
    async () => {
      const adminState = (await state()).json();
      const published = await post('publish', adminState.revision, {
        ...page,
        location: '',
        contact: '',
      });
      assert.equal(published.statusCode, 200, published.body);
      async function setStatus(status: 'closed' | 'open') {
        const route = '/api/eventos/' + id;
        const event = (await app.inject({ url: route + '/edicao', headers: admin })).json();
        const response = await app.inject({
          method: 'POST',
          url: route + '/editar',
          headers: admin,
          payload: {
            expectedVersion: event.version,
            reason: 'Verificação fictícia',
            data: {
              title: event.title,
              description: event.description,
              startsAt: event.starts_at,
              registrationOpensAt: event.registration_opens_at,
              registrationClosesAt: event.registration_closes_at,
              location: event.location,
              capacity: event.capacity,
              status,
              audience: event.audience,
              responsibleId: event.responsible_id,
            },
          },
        });
        assert.equal(response.statusCode, 200, response.body);
      }
      await setStatus('closed');
      await expectUnavailable();
      await setStatus('open');
      await expectUnavailable();
      assert.equal((await state()).json().published, false);
    },
  );
});
