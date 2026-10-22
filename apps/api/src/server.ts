import { readConfig } from './config.js';
import { createDatabase } from './db/database.js';
import { buildApp } from './app.js';
const config = readConfig();
const db = createDatabase(config);
const app = await buildApp(config, db);
const shutdown = async () => {
  await app.close();
  await db.end();
  process.exit(0);
};
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
await db.query('SELECT 1');
await app.listen({ host: config.HOST, port: config.PORT });
