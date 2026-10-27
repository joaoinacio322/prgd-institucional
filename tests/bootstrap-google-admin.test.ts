import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Pool } from 'pg';
import { bootstrapGoogleAdmin } from '../scripts/bootstrap-google-admin.js';

type Fixture = {
  previousBootstrap?: boolean;
  existingAdmin?: boolean;
  identities?: Array<{ identity_id: string; person_id: string }>;
  organizations?: Array<{ id: string }>;
};

function fixture(options: Fixture = {}) {
  const calls: Array<{ sql: string; args?: unknown[] }> = [];
  let released = false;
  const client = {
    query: async (sql: string, args?: unknown[]) => {
      calls.push({ sql, args });
      if (sql.startsWith('SELECT 1 FROM audit_events'))
        return { rows: options.previousBootstrap ? [{ exists: 1 }] : [] };
      if (sql.startsWith('SELECT 1 FROM memberships'))
        return { rows: options.existingAdmin ? [{ exists: 1 }] : [] };
      if (sql.includes('FROM google_profiles g'))
        return {
          rows: options.identities ?? [{ identity_id: 'google-sub-id', person_id: 'person-id' }],
        };
      if (sql.includes('FROM organizations WHERE'))
        return { rows: options.organizations ?? [{ id: 'org-id' }] };
      return { rows: [] };
    },
    release: () => {
      released = true;
    },
  };
  const db = { connect: async () => client } as unknown as Pool;
  return { db, calls, wasReleased: () => released };
}

test('provisiona somente identidade Google existente com órgão ATI exato e grava auditoria', async () => {
  const f = fixture();
  assert.equal(await bootstrapGoogleAdmin(f.db, '  ADMIN@GMAIL.COM ', 'ati'), 'created');
  assert.equal(
    f.calls.some(({ sql }) => sql === 'COMMIT'),
    true,
  );
  assert.equal(
    f.calls.some(({ sql }) => sql.startsWith('ROLLBACK')),
    false,
  );
  const identityLookup = f.calls.find(({ sql }) => sql.includes('FROM google_profiles g'));
  const orgLookup = f.calls.find(({ sql }) => sql.includes('FROM organizations WHERE'));
  assert.deepEqual(identityLookup?.args, ['admin@gmail.com']);
  assert.deepEqual(orgLookup?.args, ['ATI']);
  assert.equal(f.calls.filter(({ sql }) => sql.includes('INSERT INTO memberships')).length, 1);
  assert.equal(f.calls.filter(({ sql }) => sql.includes('INSERT INTO audit_events')).length, 1);
  assert.equal(
    f.calls.some(
      ({ sql }) => sql.includes('INSERT INTO identities') || sql.includes('INSERT INTO people'),
    ),
    false,
  );
  assert.equal(f.wasReleased(), true);
});

test('não faz nova concessão depois que bootstrap foi registrado', async () => {
  const f = fixture({ previousBootstrap: true });
  assert.equal(await bootstrapGoogleAdmin(f.db, 'admin@gmail.com', 'ATI'), 'already');
  assert.equal(
    f.calls.some(({ sql }) => sql.includes('INSERT INTO memberships')),
    false,
  );
  assert.equal(
    f.calls.some(({ sql }) => sql === 'COMMIT'),
    true,
  );
});

test('não cria segundo administrador se há perfil admin ativo', async () => {
  const f = fixture({ existingAdmin: true });
  await assert.rejects(
    bootstrapGoogleAdmin(f.db, 'admin@gmail.com', 'ATI'),
    /Já existe um administrador/,
  );
  assert.equal(
    f.calls.some(({ sql }) => sql.includes('INSERT INTO memberships')),
    false,
  );
  assert.equal(
    f.calls.some(({ sql }) => sql === 'ROLLBACK'),
    true,
  );
  assert.equal(f.wasReleased(), true);
});

test('recusa identidade inexistente ou duplicada mesmo com e-mail coincidente', async () => {
  for (const identities of [
    [],
    [
      { identity_id: 'a', person_id: 'a' },
      { identity_id: 'b', person_id: 'b' },
    ],
  ]) {
    const f = fixture({ identities });
    await assert.rejects(
      bootstrapGoogleAdmin(f.db, 'admin@gmail.com', 'ATI'),
      /exatamente uma identidade Google ativa/,
    );
    assert.equal(
      f.calls.some(({ sql }) => sql.includes('INSERT INTO memberships')),
      false,
    );
    assert.equal(
      f.calls.some(({ sql }) => sql === 'ROLLBACK'),
      true,
    );
  }
});

test('recusa órgão ausente/inativo ou correspondência ambígua', async () => {
  for (const organizations of [[], [{ id: 'a' }, { id: 'b' }]]) {
    const f = fixture({ organizations });
    await assert.rejects(
      bootstrapGoogleAdmin(f.db, 'admin@gmail.com', 'ATI'),
      /Órgão de referência não identificado/,
    );
    assert.equal(
      f.calls.some(({ sql }) => sql.includes('INSERT INTO memberships')),
      false,
    );
  }
});

test('recusa entrada inválida antes de abrir conexão', async () => {
  const f = fixture();
  await assert.rejects(bootstrapGoogleAdmin(f.db, 'invalido', 'ATI'), /e-mail autorizado/);
  await assert.rejects(bootstrapGoogleAdmin(f.db, 'admin@gmail.com', 'ATI;DROP'), /código exato/);
  assert.equal(f.calls.length, 0);
});
