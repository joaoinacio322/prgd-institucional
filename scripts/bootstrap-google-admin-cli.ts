/** Operação manual, com credencial proprietária temporária; não faz parte do startup web. */
import { readConfig } from '../apps/api/src/config.js';
import { createDatabase } from '../apps/api/src/db/database.js';
import { bootstrapGoogleAdmin } from './bootstrap-google-admin.js';
const email = process.env.BOOTSTRAP_ADMIN_EMAIL;
const organization = process.env.BOOTSTRAP_ADMIN_ORGANIZATION_CODE;
if (!email || !organization || !process.env.MIGRATION_DATABASE_URL)
  throw Error(
    'A operação manual exige BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_ORGANIZATION_CODE e MIGRATION_DATABASE_URL.',
  );
const db = createDatabase(
  readConfig({ ...process.env, DATABASE_URL: process.env.MIGRATION_DATABASE_URL }),
);
try {
  const result = await bootstrapGoogleAdmin(db, email, organization);
  console.log(
    result === 'created'
      ? 'Primeiro administrador provisionado com auditoria.'
      : 'Bootstrap já registrado; nenhuma concessão realizada.',
  );
} finally {
  await db.end();
}
