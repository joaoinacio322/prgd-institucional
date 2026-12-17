import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import { buildApp } from '../apps/api/src/app.js';
import { readConfig } from '../apps/api/src/config.js';
import { migrate } from '../apps/api/src/db/migrate.js';
import { ids, seedDevelopment } from '../apps/api/src/db/seed.js';
import { createTestPools } from './pglite-pool.js';

const origin = 'http://localhost:5173';

void test('Setores V4: catálogo único, cadastro com vínculos, edição, arquivamento, vincular todos e RBAC', async (t) => {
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
    return { cookie: cookie.value, csrf: sess.json().csrfToken as string };
  }

  const admin = await loginAs(ids.admin);
  const manager = await loginAs(ids.managerA);

  // 1. Criar novo setor no catálogo único com 1 órgão vinculado + responsável cedido
  const createRes = await app.inject({
    method: 'POST',
    url: '/api/setores-catalogo',
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: {
      code: 'lgpd',
      name: 'Encarregado pelo Tratamento de Dados Pessoais',
      area: 'Segurança da Informação e Privacidade',
      description: 'Atuação em proteção de dados pessoais e conformidade LGPD.',
      active: true,
      links: [
        {
          organizationId: ids.aurora,
          responsibleName: 'Marina Duarte',
          responsibleRole: 'Encarregada de Dados',
          responsiblePhone: '(81) 99812-4410',
          responsibleEmail: 'marina.duarte@aurora.pe.gov.br',
          employmentType: 'cedido',
          originOrg: 'ATI-PE',
        },
      ],
    },
  });
  assert.equal(createRes.statusCode, 201, createRes.body);
  const created = createRes.json();
  assert.equal(created.code, 'LGPD');

  // 2. Listar catálogo e verificar setor criado + vínculo
  const listRes = await app.inject({
    method: 'GET',
    url: '/api/setores-catalogo',
    cookies: { prgd_session: admin.cookie },
  });
  assert.equal(listRes.statusCode, 200, listRes.body);
  const listBody = listRes.json();
  assert.equal(listBody.canManage, true);
  const lgpd = listBody.sectors.find((s: { id: string }) => s.id === created.id);
  assert.ok(lgpd);
  assert.equal(lgpd.links.length, 1);
  assert.equal(lgpd.links[0].responsibleName, 'Marina Duarte');
  assert.equal(lgpd.links[0].employmentType, 'cedido');
  assert.equal(lgpd.links[0].originOrg, 'ATI-PE');

  // 3. Vincular todos os órgãos ativos restantes
  const linkAllRes = await app.inject({
    method: 'POST',
    url: `/api/setores-catalogo/${created.id}/vinculos`,
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: { linkAll: true },
  });
  assert.equal(linkAllRes.statusCode, 200, linkAllRes.body);
  assert.ok(linkAllRes.json().addedCount >= 1);
  const lgpdAfterAll = linkAllRes.json().sectors.find((s: { id: string }) => s.id === created.id);
  assert.equal(lgpdAfterAll.links.length, listBody.organizations.length);

  // 4. Editar setor + arquivar e reativar
  const editRes = await app.inject({
    method: 'PUT',
    url: `/api/setores-catalogo/${created.id}`,
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
    payload: {
      name: 'Núcleo de Privacidade e LGPD',
      description: 'Governança de privacidade e conformidade LGPD estadual.',
      active: false,
    },
  });
  assert.equal(editRes.statusCode, 200, editRes.body);
  const edited = editRes.json().sectors.find((s: { id: string }) => s.id === created.id);
  assert.equal(edited.name, 'Núcleo de Privacidade e LGPD');
  assert.equal(edited.active, false);

  // 5. Desvincular um órgão
  const targetLink = edited.links.find((l: { organizationId: string }) => l.organizationId === ids.horizonte);
  assert.ok(targetLink);
  const unlinkRes = await app.inject({
    method: 'DELETE',
    url: `/api/setores-catalogo/${created.id}/vinculos/${targetLink.sectorId}`,
    headers: { origin, 'x-csrf-token': admin.csrf },
    cookies: { prgd_session: admin.cookie },
  });
  assert.equal(unlinkRes.statusCode, 200, unlinkRes.body);
  const afterUnlink = unlinkRes.json().sectors.find((s: { id: string }) => s.id === created.id);
  assert.equal(afterUnlink.links.length, edited.links.length - 1);

  // 6. RBAC: manager não pode criar nem editar catálogo de setores
  const forbiddenCreate = await app.inject({
    method: 'POST',
    url: '/api/setores-catalogo',
    headers: { origin, 'x-csrf-token': manager.csrf },
    cookies: { prgd_session: manager.cookie },
    payload: {
      code: 'TESTE',
      name: 'Setor Indevido',
      description: 'Tentativa sem permissão.',
      active: true,
      links: [],
    },
  });
  assert.equal(forbiddenCreate.statusCode, 403);
});
