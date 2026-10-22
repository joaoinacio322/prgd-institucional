import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { Pool } from 'pg';
/** Apenas o usuário proprietário do esquema executa migrações. */
export async function migrate(db: Pool, directory = join(process.cwd(), 'db/migrations')) {
  const client = await db.connect();
  try {
    await client.query('SELECT pg_advisory_lock(73002101)');
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())',
    );
    for (const name of (await readdir(directory)).filter((f) => /^\d+.*\.sql$/.test(f)).sort()) {
      const sql = await readFile(join(directory, name), 'utf8'),
        checksum = createHash('sha256').update(sql).digest('hex');
      const previous = (
        await client.query('SELECT checksum FROM schema_migrations WHERE name=$1', [name])
      ).rows[0];
      if (previous) {
        if (previous.checksum !== checksum)
          throw Error(`Migração já aplicada foi alterada: ${name}`);
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations(name,checksum)VALUES($1,$2)', [
          name,
          checksum,
        ]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(73002101)');
    client.release();
  }
}
