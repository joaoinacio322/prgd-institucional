import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import ExcelJS from 'exceljs';
import { pdfText } from './pdf-text.js';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';

void test('Locais: cadastro, CEP e comparativos privados', async (t) => {
  const embedded = process.env.PRGD_WASM_TEST === '1' ? await createTestPools() : null;
  if (!embedded)
    for (const url of [process.env.DATABASE_URL, process.env.MIGRATION_DATABASE_URL].filter(
      Boolean,
    ))
      assert.match(new URL(url!).pathname, /_test$/);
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
      new Pool({ connectionString: process.env.DATABASE_URL, options: '-c role=prgd_app' }),
    origin = 'http://localhost:5173';
  const app = await buildApp(
    readConfig({
      NODE_ENV: 'test',
      AUTH_MODE: 'development',
      APP_ORIGIN: origin,
      DATABASE_URL: 'postgresql://unused@localhost/prgd_venues_test',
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
    return { cookie, origin, 'x-csrf-token': s.csrfToken };
  }
  const admin = await login(ids.admin),
    staff = await login(ids.staff),
    manager = await login(ids.managerA),
    sector = await login(ids.sectorManager),
    common = await login(ids.pending);
  type Actor = typeof admin;
  const get = (a: Actor, url: string) => app.inject({ url, headers: a });
  const post = (a: Actor, url: string, payload: unknown) =>
    app.inject({
      method: 'POST',
      url,
      headers: { ...a, 'content-type': 'application/json' },
      payload: JSON.stringify(payload),
    });
  const prefix = 'LOC-' + randomUUID().slice(0, 8),
    fixture = (s: string) => ({
      name: prefix + ' ' + s,
      space: 'Auditório fictício',
      capacity: 100,
      resources: { cadeiras: true, internet: true },
      chair_count: 80,
    });
  async function create(s: string, extra = {}) {
    const r = await post(admin, '/api/locais', { ...fixture(s), ...extra });
    assert.equal(r.statusCode, 201, r.body);
    return (await get(admin, '/api/locais/' + r.json().id)).json();
  }
  const snapshot = async () =>
    Promise.all(
      ['events', 'registrations', 'people', 'participants', 'memberships'].map(
        async (table) =>
          (
            await owner.query(
              `SELECT to_jsonb(t) AS value FROM ${table} t ORDER BY to_jsonb(t)::text`,
            )
          ).rows,
      ),
    );
  const before = await snapshot();
  let first: any;
  try {
    await t.test(
      'migração preserva o banco; cadastro mantém recursos desconhecidos e natureza separada',
      async () => {
        first = await create('ALFA', {
          nature: 'entidade',
          administrator: 'Entidade fictícia',
          municipality: 'Município fictício',
        });
        assert.equal(first.resources.internet, true);
        assert.equal(first.resources.som, null);
        assert.equal(first.microphone_count, null);
        assert.equal(first.nature, 'entidade');
        assert.equal(first.administrator, 'Entidade fictícia');
        assert.equal(first.version, 1);
        assert.deepEqual(await snapshot(), before);
        const duplicate = await post(admin, '/api/locais', {
          ...fixture('alfa'),
          municipality: 'Município fictício',
        });
        assert.equal(duplicate.statusCode, 409, duplicate.body);
        const options = (await get(staff, '/api/locais/opcoes')).json();
        assert.equal(options.resources.iluminacao, 'Iluminação');
        assert.deepEqual(options.natures, {
          estadual: 'Estadual',
          municipal: 'Municipal',
          privado: 'Privado',
          outro: 'Outro',
        });
        const legacy = (await get(admin, '/api/locais?nature=outro&q=' + prefix)).json();
        assert.ok(legacy.items.some((row: { id: string }) => row.id === first.id));
      },
    );
    await t.test('valida quantidades, URLs, e-mail, Unicode e campos permitidos', async () => {
      for (const patch of [
        { capacity: -1 },
        { chair_count: 0 },
        { resources: { cadeiras: false }, chair_count: 2 },
        { resources: { cadeiras: null }, chair_count: 2 },
        { capacity: 1.5 },
        { capacity: 1000001 },
        { email: 'inválido' },
        { photos_url: 'javascript:alert(1)' },
        { photos_url: 'https://usuario:senha@example.invalid' },
        { resources: { iluminacao: 'Sim' } },
        { resources: { desconhecido: true } },
        { created_by: ids.staff },
        { name: '\u0000' },
        { name: '\ud800' },
        { name: '' },
      ]) {
        const r = await post(admin, '/api/locais', { ...fixture('INVÁLIDO'), ...patch });
        assert.equal(r.statusCode, 400, r.body);
      }
      const literal = await create('LITERAL <script>alert(1)</script>', {
        notes: 'Texto literal <img src=x> e ação =1+1',
        resources: { cadeiras: false },
        chair_count: 0,
      });
      assert.ok(literal.notes.includes('<img'));
      assert.equal(literal.chair_count, 0);
    });
    await t.test('filtros combinados, não informado, inativos e paginação', async () => {
      await create('SEM RECURSO', {
        resources: { cadeiras: false, internet: false },
        chair_count: 0,
        capacity: null,
      });
      await create('INATIVO', { status: 'inativo' });
      for (let n = 0; n < 23; n++) await create('PÁGINA ' + n);
      const list = (
        await get(
          staff,
          '/api/locais?' +
            new URLSearchParams({
              q: prefix,
              capacityMin: '90',
              chairsMin: '70',
              resources: 'cadeiras,internet',
              limit: '2',
            }),
        )
      ).json();
      assert.equal(list.items.length, 2);
      assert.equal(list.nextOffset, 2);
      const p2 = (
        await get(
          staff,
          '/api/locais?' +
            new URLSearchParams({
              q: prefix,
              capacityMin: '90',
              chairsMin: '70',
              resources: 'cadeiras,internet',
              limit: '2',
              offset: '2',
            }),
        )
      ).json();
      assert.ok(!p2.items.some((r: any) => list.items.some((a: any) => a.id === r.id)));
      assert.ok(
        list.items.every(
          (r: any) => r.capacity >= 90 && r.chair_count >= 70 && r.resources.internet === true,
        ),
      );
      const none = (
        await get(admin, '/api/locais?q=' + prefix + '&resources=acessibilidade')
      ).json();
      assert.equal(none.items.length, 0);
      assert.equal(
        (await get(admin, '/api/locais?q=' + prefix + '&status=inativo')).json().items.length,
        1,
      );
      for (const query of [
        'q=%00',
        'resources=__proto__',
        'capacityMin=-1',
        'limit=101',
        'status=publico',
        'offset=-1',
      ])
        assert.equal((await get(admin, '/api/locais?' + query)).statusCode, 400);
    });
    await t.test(
      'edições concorrentes não se sobrescrevem; inativação preserva registro',
      async () => {
        const { id, version, ...data } = first;
        const clean = fixture('ALFA');
        const a = {
          ...clean,
          municipality: 'Município fictício',
          nature: 'entidade',
          administrator: 'Entidade fictícia',
          version,
          status: 'inativo',
        };
        const results = await Promise.all([
          post(admin, '/api/locais/' + id, a),
          post(staff, '/api/locais/' + id, { ...a, notes: 'Outra alteração' }),
        ]);
        assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409]);
        const current = (await get(admin, '/api/locais/' + id)).json();
        assert.equal(current.version, 2);
        assert.equal(current.status, 'inativo');
        assert.equal(
          (await get(admin, '/api/locais?q=' + prefix + '%20ALFA')).json().items.length,
          0,
        );
        assert.equal(
          (await get(admin, '/api/locais?q=' + prefix + '%20ALFA&status=inativo')).json().items
            .length,
          1,
        );
      },
    );
    await t.test('arquiva e restaura com versionamento, sem expor no catálogo normal', async () => {
      const record = await create('ARQUIVO', { address_reference: 'Marco a preservar' });
      const path = `/api/locais/${record.id}/arquivo`;
      assert.equal(
        (await post(manager, path, { version: record.version, archived: true })).statusCode,
        403,
      );
      assert.equal(
        (await post(staff, path, { version: record.version, archived: true })).statusCode,
        200,
      );
      assert.equal(
        (await post(staff, path, { version: record.version, archived: false })).statusCode,
        409,
      );
      const query = '/api/locais?q=' + encodeURIComponent(record.name);
      for (const status of ['ativo', 'todos', 'indisponivel'])
        assert.deepEqual((await get(admin, query + '&status=' + status)).json().items, []);
      const archived = (await get(admin, query + '&status=inativo')).json().items[0];
      assert.equal(archived.id, record.id);
      assert.equal(archived.address_reference, 'Marco a preservar');
      const pdf = await post(admin, '/api/locais/exportar', {
        format: 'pdf',
        filters: { q: record.name, status: 'todos' },
      });
      assert.ok((await pdfText(pdf.rawPayload)).join(' ').includes('Nenhum espaço'));
      assert.equal(
        (await post(admin, path, { version: archived.version, archived: false })).statusCode,
        200,
      );
      const restored = (await get(admin, query)).json().items[0];
      assert.equal(restored.id, record.id);
      assert.equal(restored.version, record.version + 2);
    });
    await t.test(
      'consulta CEP com sessão autorizada, valida resposta e permite preenchimento manual',
      async (t) => {
        const mock = t.mock.method(
          globalThis,
          'fetch',
          async (url: string, options: RequestInit) => {
            assert.equal(options.redirect, 'error');
            if (url.endsWith('/00000000/json/')) return Response.json({ erro: 'true' });
            if (url.endsWith('/11111111/json/')) return Response.json({}, { status: 502 });
            if (url.endsWith('/22222222/json/')) return Response.json({ localidade: 'Cidade' });
            assert.equal(url, 'https://viacep.com.br/ws/50030015/json/');
            return Response.json({
              logradouro: 'Rua fictícia',
              bairro: 'Bairro fictício',
              localidade: 'Recife',
              uf: 'PE',
            });
          },
        );
        const url = '/api/locais/cep/';
        assert.equal((await app.inject(url + '50030015')).statusCode, 401);
        assert.equal((await get(manager, url + '50030015')).statusCode, 403);
        assert.equal((await get(admin, url + '123')).statusCode, 400);
        assert.equal(mock.mock.callCount(), 0);
        assert.deepEqual((await get(staff, url + '50030015')).json(), {
          address: 'Rua fictícia',
          neighborhood: 'Bairro fictício',
          municipality: 'Recife',
          state: 'PE',
        });
        assert.equal((await get(admin, url + '00000000')).statusCode, 404);
        assert.equal((await get(admin, url + '11111111')).statusCode, 503);
        assert.equal((await get(admin, url + '22222222')).statusCode, 503);
      },
    );
    await t.test(
      'persiste endereço do CEP, número e referência e expõe os dados no comparativo',
      async () => {
        const address = {
          postal_code: '50030015',
          address: 'Rua fictícia',
          state: 'PE',
          municipality: 'Recife',
          address_number: '120A',
          address_reference: 'Marco fictício',
        };
        const saved = await create('ENDEREÇO', address);
        for (const [key, value] of Object.entries(address)) assert.equal(saved[key], value);
        const differentNumber = await create('ENDEREÇO', { ...address, address_number: '122' });
        assert.notEqual(differentNumber.id, saved.id);
        const response = await post(admin, '/api/locais/exportar', {
          format: 'pdf',
          ids: [saved.id],
        });
        assert.equal(response.statusCode, 200);
        const content = (await pdfText(response.rawPayload)).join(' ');
        for (const part of ['Rua fictícia, 120A', '50030-015', 'Marco fictício', 'Recife - PE'])
          assert.ok(content.includes(part), part);
      },
    );
    await t.test('valida, salva e exporta os contatos opcionais', async () => {
      const contacts = {
        contact_name_1: 'Portaria fictícia',
        contact_phone_1: '8132345678',
        contact_name_2: 'Equipe fictícia',
        contact_phone_2: '81991234567',
        email: 'local@example.invalid',
        contact: 'Recepção (cadastro antigo)',
      };
      const record = await create('CONTATOS', contacts);
      for (const [key, value] of Object.entries(contacts)) assert.equal(record[key], value);
      for (const phone of ['819123', '819234567890', 'abcdefghij'])
        assert.equal(
          (await post(admin, '/api/locais', { ...fixture('INVÁLIDO'), contact_phone_1: phone }))
            .statusCode,
          400,
        );
      assert.equal(
        (
          await post(admin, '/api/locais', {
            ...fixture('E-MAIL INVÁLIDO'),
            email: 'endereco-invalido',
          })
        ).statusCode,
        400,
      );

      const empty = await create('SEM CONTATOS');
      assert.equal(empty.contact_phone_1, null);
      const filters = { ids: [record.id, empty.id] };
      const pdf = await post(admin, '/api/locais/exportar', { ...filters, format: 'pdf' });
      assert.equal(pdf.statusCode, 200);
      const content = (await pdfText(pdf.rawPayload)).join(' ');
      for (const part of [
        '(81) 3234-5678',
        '(81) 99123-4567',
        'local@example.invalid',
        'NÃO INFORMADO',
      ])
        assert.ok(content.includes(part), part);

      const xlsx = await post(admin, '/api/locais/exportar', { ...filters, format: 'xlsx' });
      assert.equal(xlsx.statusCode, 200);
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(xlsx.rawPayload as any);
      const sheet = book.getWorksheet('Comparativo')!;
      assert.equal(sheet.getCell('I6').value, 'Contatos');
      assert.equal(
        sheet.getCell('I7').value,
        '(81) 3234-5678 · Portaria fictícia\n(81) 99123-4567 · Equipe fictícia\nlocal@example.invalid\nRecepção (cadastro antigo)',
      );
      assert.equal(sheet.getCell('I8').value, 'NÃO INFORMADO');
    });
    await t.test(
      'PDF padronizado e XLSX incluem todos os resultados, textos literais e dados não informados',
      async () => {
        const request = { filters: { q: prefix, status: 'todos' }, ids: [] };
        const pdf = await post(admin, '/api/locais/exportar', { ...request, format: 'pdf' });
        assert.equal(pdf.statusCode, 200, pdf.body.slice(0, 200));
        assert.match(String(pdf.headers['content-type']), /^application\/pdf/);
        assert.equal(pdf.rawPayload.subarray(0, 5).toString(), '%PDF-');
        const pages = await pdfText(pdf.rawPayload),
          text = pages.join(' ');
        assert.ok(pages.length > 1 && pages.length <= 4, String(pages.length));
        assert.ok(text.includes(prefix + ' PÁGINA 22'));
        assert.ok(text.includes('Quantidade não informada'));
        assert.ok(text.includes('<script>alert(1)</script>'));
        for (let n = 0; n < pages.length; n++) {
          assert.ok(pages[n].includes('Comparativo de locais para eventos'));
          assert.ok(pages[n].includes(`Página ${n + 1} de ${pages.length}`));
        }
        const xlsx = await post(staff, '/api/locais/exportar', { ...request, format: 'xlsx' });
        assert.equal(xlsx.statusCode, 200, xlsx.body.slice(0, 100));
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(xlsx.rawPayload as any);
        assert.deepEqual(
          book.worksheets.map((s) => s.name),
          ['Comparativo'],
        );
        const sheet = book.getWorksheet('Comparativo')!;
        assert.ok(sheet.rowCount > 26);
        assert.equal(sheet.getRow(6).getCell(1).value, 'Local');
        assert.ok(sheet.views[0].state === 'frozen');
        assert.ok(
          sheet.getColumn(1).values.some((v) => String(v).startsWith(prefix + ' PÁGINA 22')),
        );
        const selected = await post(admin, '/api/locais/exportar', {
          format: 'pdf',
          ids: [first.id],
          filters: { status: 'inativo' },
        });
        const selectedText = (await pdfText(selected.rawPayload)).join(' ');
        assert.ok(selectedText.includes(prefix + ' ALFA'));
        assert.ok(!selectedText.includes(prefix + ' PÁGINA 22'));
        const empty = await post(admin, '/api/locais/exportar', {
          format: 'pdf',
          filters: { q: 'nenhum-' + randomUUID() },
        });
        assert.ok((await pdfText(empty.rawPayload)).join(' ').includes('Nenhum espaço encontrado'));
        const formula = await create('=1+1', {
          name: '=1+1 ' + prefix,
          notes: '=HYPERLINK("https://example.invalid")',
        });
        const safe = await post(admin, '/api/locais/exportar', {
          format: 'xlsx',
          ids: [formula.id],
          filters: { status: 'todos' },
        });
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(safe.rawPayload as any);
        assert.equal(wb.getWorksheet('Comparativo')!.getCell('A7').type, ExcelJS.ValueType.String);
        assert.equal(
          wb.getWorksheet('Comparativo')!.getCell('A7').value,
          formula.name + ' — ' + formula.space,
        );
      },
    );
    await t.test('limites de exportação exigem refinar a seleção', async () => {
      const idsBulk = Array.from({ length: 501 }, () => randomUUID());
      await owner.query(
        `INSERT INTO event_venues(id,name,space,nature,status,resources,identity_key,created_by,updated_by)
        SELECT id,$2||n::text,'Sala fictícia','nao_informado','ativo','{}'::jsonb,id::text,$3,$3 FROM unnest($1::uuid[]) WITH ORDINALITY AS t(id,n)`,
        [idsBulk, prefix + ' LIMITE ', ids.admin],
      );
      const limited = await post(admin, '/api/locais/exportar', {
        format: 'pdf',
        filters: { q: prefix + ' LIMITE' },
      });
      assert.equal(limited.statusCode, 422, limited.body);
      assert.equal(
        (await post(admin, '/api/locais/exportar', { format: 'xlsx', ids: idsBulk, filters: {} }))
          .statusCode,
        400,
      );
    });
    await t.test('autorização, sessão, origem e CSRF em cadastro e exportações', async () => {
      for (const actor of [manager, sector, common]) {
        for (const url of ['/api/locais', '/api/locais/opcoes', '/api/locais/' + first.id])
          assert.equal((await get(actor, url)).statusCode, 403);
        for (const [url, payload] of [
          ['/api/locais', fixture('NEGADO')],
          ['/api/locais/' + first.id, { ...fixture('NEGADO'), version: 2 }],
          ['/api/locais/exportar', { format: 'pdf', filters: {} }],
        ])
          assert.equal((await post(actor, String(url), payload)).statusCode, 403);
      }
      for (const headers of [{}, { authorization: 'Bearer token-invalido' }])
        assert.equal((await app.inject({ url: '/api/locais', headers })).statusCode, 401);
      for (const headers of [
        { cookie: admin.cookie, origin },
        { ...admin, 'x-csrf-token': 'errado' },
        { ...admin, origin: 'http://outro.example' },
      ]) {
        const r = await app.inject({
          method: 'POST',
          url: '/api/locais',
          headers,
          payload: fixture('CSRF'),
        });
        assert.equal(r.statusCode, 403);
      }
      assert.equal((await get(admin, '/api/locais/' + randomUUID())).statusCode, 404);
    });
    await t.test(
      'auditoria e mudança confirmam juntas; papel limitado não apaga locais',
      async () => {
        const auditBefore = (
          await owner.query("SELECT count(*) FROM audit_events WHERE action='venue.created'")
        ).rows[0].count;
        await owner.query(
          "CREATE FUNCTION venue_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action IN ('venue.created','venue.exported') THEN RAISE EXCEPTION 'falha fictícia'; END IF; RETURN NEW; END $$; CREATE TRIGGER venue_test_fail BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION venue_test_fail();",
        );
        try {
          assert.equal((await post(admin, '/api/locais', fixture('ROLLBACK'))).statusCode, 500);
          assert.equal(
            (
              await post(admin, '/api/locais/exportar', {
                format: 'xlsx',
                filters: { q: prefix + ' ENDEREÇO' },
              })
            ).statusCode,
            500,
          );
        } finally {
          await owner.query(
            'DROP TRIGGER venue_test_fail ON audit_events; DROP FUNCTION venue_test_fail();',
          );
        }
        assert.equal(
          (await get(admin, '/api/locais?q=' + prefix + '%20ROLLBACK')).json().items.length,
          0,
        );
        assert.equal(
          (await owner.query("SELECT count(*) FROM audit_events WHERE action='venue.created'"))
            .rows[0].count,
          auditBefore,
        );
        for (const sql of ['DELETE FROM event_venues', 'TRUNCATE event_venues'])
          await assert.rejects(db.query(sql), /permission denied/i);
        assert.deepEqual(await snapshot(), before);
      },
    );
  } finally {
    await app.close();
    await db.end();
    await owner.end();
    await embedded?.close();
  }
});
