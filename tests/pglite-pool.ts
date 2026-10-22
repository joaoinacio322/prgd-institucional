import { PGlite } from '@electric-sql/pglite';
import type { Pool } from 'pg';

/**
 * Adaptador exclusivo de testes para ambientes sem servidor PostgreSQL.
 * O PGlite executa PostgreSQL em WASM, com uma conexão. O mutex mantém cada
 * transação indivisível; concorrência entre conexões é validada na suíte nativa.
 * A aplicação distribuída sempre usa pg.Pool e um servidor PostgreSQL separado.
 */
export async function createTestPools() {
  const engine = new PGlite();
  await engine.waitReady;
  let tail: Promise<void> = Promise.resolve();
  async function acquire() {
    const previous = tail;
    let unlock!: () => void;
    tail = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    await previous;
    return unlock;
  }
  function pool(role: string): Pool {
    async function connect() {
      const unlock = await acquire();
      await engine.exec(`SET ROLE ${role}`);
      return {
        async query(sql: string, values?: unknown[]) {
          if (values) return engine.query(sql, values);
          const results = await engine.exec(sql);
          return results.at(-1) ?? { rows: [], affectedRows: 0 };
        },
        release() {
          unlock();
        },
      };
    }
    return {
      connect,
      async query(sql: string, values?: unknown[]) {
        const client = await connect();
        try {
          return await client.query(sql, values);
        } finally {
          client.release();
        }
      },
      async end() {},
    } as unknown as Pool;
  }
  return { owner: pool('postgres'), runtime: pool('prgd_app'), close: () => engine.close() };
}
