import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { migrate } from '../apps/api/src/db/migrate.js';
import { createTestPools } from './pglite-pool.js';

void test('Integridade de migrações entre clones Windows e Linux', async (t) => {
  const wasm = process.env.PRGD_WASM_TEST === '1';
  if (!wasm) {
    assert.ok(process.env.DATABASE_URL, 'Use banco descartável de testes.');
    for (const url of [process.env.DATABASE_URL, process.env.MIGRATION_DATABASE_URL].filter(
      Boolean,
    ))
      assert.match(new URL(url!).pathname, /_test$/, 'A suíte exige banco terminado em _test.');
  }
  const embedded = wasm ? await createTestPools() : null;
  const owner =
    embedded?.owner ??
    new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL });
  const root = await mkdtemp(join(tmpdir(), 'prgd-lines-'));
  const hash = (s: string) => createHash('sha256').update(s).digest('hex');
  try {
    await migrate(owner, root);
    for (const [label, previousEnding, currentEnding] of [
      ['legado LF e clone CRLF', '\n', '\r\n'],
      ['legado CRLF e clone LF', '\r\n', '\n'],
      ['migração nova CRLF registra LF', '', '\r\n'],
      ['migração nova LF registra LF', '', '\n'],
    ]) {
      await t.test(label, async () => {
        const suffix = randomUUID().replaceAll('-', '');
        const table = 'test_lines_' + suffix;
        const name = '990_' + suffix + '.sql';
        const sql = `-- Conteúdo de teste: ação.\nCREATE TABLE ${table}(id integer PRIMARY KEY,value text);\nINSERT INTO ${table} VALUES(1,'registro preservado');\n`;
        const file = join(root, name);
        const currentSql = sql.replaceAll('\n', currentEnding);
        const previousChecksum = previousEnding
          ? hash(sql.replaceAll('\n', previousEnding))
          : hash(sql);
        try {
          await writeFile(file, currentSql);
          if (previousEnding) {
            await owner.query(sql);
            await owner.query('INSERT INTO schema_migrations(name,checksum)VALUES($1,$2)', [
              name,
              previousChecksum,
            ]);
          }
          const before = (
            await owner.query(
              'SELECT checksum,applied_at::text FROM schema_migrations WHERE name=$1',
              [name],
            )
          ).rows[0];
          await migrate(owner, root);
          await migrate(owner, root);
          const after = (
            await owner.query(
              'SELECT checksum,applied_at::text FROM schema_migrations WHERE name=$1',
              [name],
            )
          ).rows[0];
          assert.equal(after.checksum, previousChecksum);
          if (before)
            assert.deepEqual(after, before, 'Histórico e data anteriores não são reescritos.');
          assert.deepEqual((await owner.query(`SELECT * FROM ${table}`)).rows, [
            { id: 1, value: 'registro preservado' },
          ]);
          // Uma mudança real, mesmo com conversão de quebras de linha, continua bloqueada.
          await writeFile(file, currentSql.replace('value text', 'value varchar(100)'));
          await assert.rejects(migrate(owner, root), /Migração já aplicada foi alterada/);
          assert.deepEqual(
            (
              await owner.query(
                'SELECT checksum,applied_at::text FROM schema_migrations WHERE name=$1',
                [name],
              )
            ).rows[0],
            after,
          );
          assert.equal(
            Number((await owner.query(`SELECT count(*) FROM ${table}`)).rows[0].count),
            1,
          );
        } finally {
          await rm(file, { force: true });
          await owner.query(`DROP TABLE IF EXISTS ${table}`);
          await owner.query('DELETE FROM schema_migrations WHERE name=$1', [name]);
        }
      });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
    await owner.end();
    await embedded?.close();
  }
});
