import { readConfig } from '../apps/api/src/config.js';
import { createDatabase } from '../apps/api/src/db/database.js';
import { migrate } from '../apps/api/src/db/migrate.js';
const config = readConfig({
  ...process.env,
  DATABASE_URL: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL,
});
const db = createDatabase(config);
try {
  await migrate(db);
  console.log('Migrações conferidas e aplicadas.');
} finally {
  await db.end();
}
