// Executado por operador autorizado, com credencial de migração. Não recebe senha LDAP.
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { readConfig } from '../apps/api/src/config.js';
import { createDatabase, transaction } from '../apps/api/src/db/database.js';
const input = z
  .object({
    name: z.string().min(3),
    issuer: z.string().url(),
    subject: z.string().min(1),
    organizationId: z.string().uuid().optional(),
  })
  .parse(
    Object.fromEntries(
      process.argv.slice(2).map((v) => {
        const i = v.indexOf('=');
        return [v.slice(0, i).replace(/^--/, ''), v.slice(i + 1)];
      }),
    ),
  );
const config = readConfig({
  ...process.env,
  DATABASE_URL: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL,
});
const db = createDatabase(config);
try {
  await transaction(db, async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(1347569476, 1)');
    const personId = randomUUID(),
      identityId = randomUUID();
    await c.query('INSERT INTO people(id,full_name)VALUES($1,$2)', [personId, input.name]);
    await c.query('INSERT INTO identities(id,person_id,issuer,subject)VALUES($1,$2,$3,$4)', [
      identityId,
      personId,
      input.issuer,
      input.subject,
    ]);
    await c.query('INSERT INTO access_accounts(person_id)VALUES($1)', [personId]);
    await c.query(
      "INSERT INTO audit_events(id,action,resource_type,resource_id,details)VALUES($1,'identity.provisioned','identity',$2,'{}')",
      [randomUUID(), identityId],
    );
    // Bootstrap administrativo é opt-in e só permitido quando ainda não existe administrador ativo.
    if (input.organizationId) {
      const existing = (
        await c.query("SELECT id FROM memberships WHERE role='admin'AND status='active'")
      ).rows;
      if (existing.length)
        throw Error('Já existe administrador. Aprove novos vínculos pela aplicação.');
      const id = randomUUID();
      await c.query(
        "INSERT INTO memberships(id,person_id,organization_id,role,status,approved_by)VALUES($1,$2,$3,'admin','active',$2)",
        [id, personId, input.organizationId],
      );
      await c.query(
        "INSERT INTO audit_events(id,actor_id,membership_id,organization_id,action,resource_type,resource_id,details)VALUES($1,$2,$3,$4,'bootstrap.admin','membership',$3,'{}')",
        [randomUUID(), personId, id, input.organizationId],
      );
    }
    console.log('Pessoa e identidade provisionadas. ID da pessoa:', personId);
  });
} finally {
  await db.end();
}
