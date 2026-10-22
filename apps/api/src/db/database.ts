import { Pool, type PoolClient } from 'pg';
import { readFileSync } from 'node:fs';
import type { Config } from '../config.js';
export type Database = Pool;
export function createDatabase(c: Config): Pool {
  return new Pool({
    connectionString: c.DATABASE_URL,
    max: 10,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    ...(c.DATABASE_SSL_CA
      ? { ssl: { ca: readFileSync(c.DATABASE_SSL_CA, 'utf8'), rejectUnauthorized: true } }
      : {}),
  });
}
/** Toda alteração funcional e sua auditoria devem confirmar juntas. */
export async function transaction<T>(
  db: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout='10s'");
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
