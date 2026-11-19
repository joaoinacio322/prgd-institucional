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
import { parseVenueCsv, venueImportHeaders } from '../apps/api/src/modules/venue-import.js';

void test('Locais: cadastro, conferência, importação e comparativos privados', async (t) => {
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
  await seedDevelopment(owner);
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
  const csv = (await readFile('tests/fixtures/locais-ficticios.csv', 'utf8'))
    .replaceAll('LOCAL ALFA — FICTÍCIO', prefix + ' IMPORT ALFA')
    .replaceAll('LOCAL BETA — FICTÍCIO', prefix + ' IMPORT BETA');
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
        assert.equal(options.importHeaders.length, 23);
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
          (await get(admin, '/api/locais?q=' + prefix + '%20ALFA&status=todos')).json().items
            .length,
          1,
        );
      },
    );
    await t.test(
      'CSV da referência mantém duas quantidades, milhares, campos vazios e confirmação',
      async () => {
        const parsed = parseVenueCsv(csv);
        assert.equal(parsed.rows.length, 2);
        const windowsCsv = parseVenueCsv('\uFEFF' + csv.replaceAll('\n', '\r\n'));
        assert.equal(windowsCsv.rows.length, 2);
        assert.equal(windowsCsv.rows[0].data!.microphone_count, 3);
        assert.equal(parseVenueCsv(csv.replaceAll(',', ';')).rows[1].data!.capacity, 2500);
        assert.equal(parsed.rows[0].data!.chair_count, 250);
        assert.equal(parsed.rows[0].data!.microphone_count, 3);
        assert.equal(parsed.rows[1].data!.capacity, 2500);
        assert.equal(parsed.rows[1].data!.resources.internet, null);
        assert.equal(parsed.rows[1].data!.resources.cadeiras, false);
        const response = await post(staff, '/api/locais/importar/previa', { csv });
        assert.equal(response.statusCode, 200, response.body);
        const p = response.json();
        assert.ok(p.rows.every((r: any) => r.data && !r.exists));
        assert.equal(
          (
            await post(staff, '/api/locais/importar/confirmar', {
              csv,
              sourceHash: p.sourceHash,
              confirm: false,
            })
          ).statusCode,
          400,
        );
        assert.equal(
          (
            await post(staff, '/api/locais/importar/confirmar', {
              csv: csv + '\n',
              sourceHash: p.sourceHash,
              confirm: true,
            })
          ).statusCode,
          409,
        );
        const r = await post(staff, '/api/locais/importar/confirmar', {
          csv,
          sourceHash: p.sourceHash,
          confirm: true,
        });
        assert.equal(r.statusCode, 200, r.body);
        assert.deepEqual(r.json(), { created: 2, skipped: 0 });
        const rows = (await get(admin, '/api/locais?q=' + prefix + '%20IMPORT')).json().items;
        assert.equal(rows.length, 2);
        const imported = rows.find((r: any) => r.name.endsWith('ALFA'));
        const { id, version, ...full } = imported;
        delete full.created_at;
        delete full.updated_at;
        delete full.updated_by_name;
        assert.equal(
          (
            await post(admin, '/api/locais/' + id, {
              ...full,
              address: 'Endereço fictício atualizado',
              version,
            })
          ).statusCode,
          200,
        );
        const repeat = await post(admin, '/api/locais/importar/confirmar', {
          csv,
          sourceHash: p.sourceHash,
          confirm: true,
        });
        assert.deepEqual(repeat.json(), { created: 0, skipped: 2 });
        assert.equal(
          (await get(admin, '/api/locais/' + id)).json().address,
          'Endereço fictício atualizado',
        );
        assert.ok(
          (await post(admin, '/api/locais/importar/previa', { csv }))
            .json()
            .rows.every((r: any) => r.exists),
        );
      },
    );
    await t.test(
      'importação concorrente e CSV inválido não duplicam nem descartam lacunas',
      async () => {
        const another = csv.replaceAll('IMPORT', 'CONCORRENTE'),
          p = (await post(admin, '/api/locais/importar/previa', { csv: another })).json();
        const r = await Promise.all([
          post(admin, '/api/locais/importar/confirmar', {
            csv: another,
            sourceHash: p.sourceHash,
            confirm: true,
          }),
          post(staff, '/api/locais/importar/confirmar', {
            csv: another,
            sourceHash: p.sourceHash,
            confirm: true,
          }),
        ]);
        assert.ok(r.every((v) => v.statusCode === 200));
        assert.equal(
          r.reduce((n, r) => n + r.json().created, 0),
          2,
        );
        for (const bad of ['Nome,Capacidade\nA,100', '"Local', '', csv.replace('300', '-300')]) {
          const result = await post(admin, '/api/locais/importar/previa', { csv: bad });
          if (result.statusCode === 200) {
            assert.ok(result.json().rows.some((r: any) => r.warnings.length || r.issues.length));
          } else assert.equal(result.statusCode, 400, result.body);
        }
        const warning = parseVenueCsv(
          csv.replace(',Sim,Sim,Sim,Sim,Sim,Não,', ',Talvez,Sim,Sim,Sim,Sim,Não,'),
        );
        assert.ok(warning.rows.some((r) => r.warnings.length));
        const inconsistent = parseVenueCsv(csv.replace(',Sim,250,', ',Sim,0,'));
        assert.equal(inconsistent.rows[0].data?.resources.cadeiras, null);
        assert.equal(inconsistent.rows[0].data?.chair_count, null);
        assert.ok(inconsistent.rows[0].data?.notes?.includes('quantidade (0) incompatíveis'));
      },
    );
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
        assert.ok(pages.length > 1);
        assert.ok(text.includes(prefix + ' PÁGINA 22'));
        assert.ok(text.includes('Não informado'));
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
          ['Comparativo', 'Recursos', 'Detalhes'],
        );
        const sheet = book.getWorksheet('Comparativo')!;
        assert.ok(sheet.rowCount > 26);
        assert.equal(sheet.getRow(6).getCell(1).value, 'Local');
        assert.ok(sheet.views[0].state === 'frozen');
        assert.ok(sheet.getColumn(1).values.some((v) => v === prefix + ' PÁGINA 22'));
        const selected = await post(admin, '/api/locais/exportar', {
          format: 'pdf',
          ids: [first.id],
          filters: { status: 'todos' },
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
        assert.equal(wb.getWorksheet('Comparativo')!.getCell('A7').value, formula.name);
      },
    );
    await t.test(
      'limites de exportação e duplicidades divergentes exigem conferência',
      async () => {
        // Mesma identidade, capacidade diferente; independente da quebra de linha da fixture.
        const columns = Array<string>(23).fill('');
        columns[0] = prefix + ' DUPLICADO';
        columns[1] = 'Sala fictícia';
        columns[3] = '300';
        const conflict = parseVenueCsv(
          [
            venueImportHeaders.join(','),
            columns.join(','),
            columns.map((v, i) => (i === 3 ? '301' : v)).join(','),
          ].join('\n'),
        );
        assert.ok(conflict.rows.some((r) => r.issues.some((i) => i.includes('dados diferentes'))));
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
      },
    );
    await t.test(
      'autorização, sessão, origem e CSRF em cadastro/importação/exportações',
      async () => {
        for (const actor of [manager, sector, common]) {
          for (const url of ['/api/locais', '/api/locais/opcoes', '/api/locais/' + first.id])
            assert.equal((await get(actor, url)).statusCode, 403);
          for (const [url, payload] of [
            ['/api/locais', fixture('NEGADO')],
            ['/api/locais/' + first.id, { ...fixture('NEGADO'), version: 2 }],
            ['/api/locais/importar/previa', { csv }],
            [
              '/api/locais/importar/confirmar',
              { csv, sourceHash: parseVenueCsv(csv).sourceHash, confirm: true },
            ],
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
      },
    );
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
                filters: { q: prefix + ' IMPORT' },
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
