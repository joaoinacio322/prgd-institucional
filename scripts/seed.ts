import { readConfig } from '../apps/api/src/config.js';
import { createDatabase } from '../apps/api/src/db/database.js';
import { seedDevelopment } from '../apps/api/src/db/seed.js';
const c = readConfig({
  ...process.env,
  DATABASE_URL: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL,
});
if (c.NODE_ENV === 'production' || c.AUTH_MODE !== 'development')
  throw Error('Carga fictícia permitida somente com AUTH_MODE=development fora de produção.');
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(c.DATABASE_URL).hostname))
  throw Error('A carga fictícia só pode atingir um banco local.');
const db = createDatabase(c);
try {
  await seedDevelopment(db);
  console.log('Dados fictícios disponíveis para testes locais.');
} finally {
  await db.end();
}
