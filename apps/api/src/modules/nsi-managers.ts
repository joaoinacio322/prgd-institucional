import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { current, pagination, page } from './catalogs.js';
import { ensure } from '../shared/errors.js';
import { changeNsiAccess } from '../auth/administration.js';
import { approveMembership } from './membership-grants.js';
import { audit } from '../shared/audit.js';
export async function nsiManagerRoutes(app: FastifyInstance, db: Pool) {
  async function authorized(req: Parameters<typeof current>[1]) {
    const ctx = await current(db, req);
    ensure(
      ctx.role === 'admin' || ctx.role === 'grgd',
      403,
      'Consulta restrita à administração e GRGD.',
    );
    return ctx;
  }
  app.get('/api/gestores-nsi/pessoas', async (req) => {
    const ctx = await authorized(req),
      f = pagination.parse(req.query);
    const rows = (
      await db.query(
        `SELECT p.id,p.full_name,(SELECT g.verified_email FROM google_profiles g JOIN identities i ON i.id=g.identity_id WHERE i.person_id=p.id ORDER BY g.last_login_at DESC LIMIT 1) AS google_email FROM people p JOIN access_accounts a ON a.person_id=p.id WHERE p.active AND a.status='active' AND p.id<>$1
   AND EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active) AND(p.full_name ILIKE $2 OR EXISTS(SELECT 1 FROM google_profiles g JOIN identities i ON i.id=g.identity_id WHERE i.person_id=p.id AND g.verified_email ILIKE $2)) ORDER BY p.full_name,p.id LIMIT $3 OFFSET $4`,
        [ctx.personId, '%' + f.q.trim() + '%', f.limit + 1, f.offset],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.get('/api/gestores-nsi', async (req) => {
    await authorized(req);
    const f = pagination.parse(req.query);
    const rows = (
      await db.query(
        `SELECT m.id,m.manager_designation AS designation,p.full_name,o.name AS organization_name,s.name AS sector_name,m.status,m.valid_until,approver.full_name AS approver_name
   FROM memberships m JOIN people p ON p.id=m.person_id JOIN organizations o ON o.id=m.organization_id LEFT JOIN sectors s ON s.id=m.sector_id LEFT JOIN people approver ON approver.id=m.approved_by
   WHERE m.role='manager' AND(p.full_name ILIKE $1 OR o.name ILIKE $1) ORDER BY m.created_at DESC,m.id DESC LIMIT $2 OFFSET $3`,
        ['%' + f.q.trim() + '%', f.limit + 1, f.offset],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.post('/api/gestores-nsi', async (req) => {
    const b = z
      .object({
        personId: z.string().uuid(),
        organizationId: z.string().uuid(),
        sectorId: z.string().uuid().nullable(),
        validUntil: z.string().datetime(),
        designation: z.enum(['titular', 'substituto']),
        reason: z.string().trim().min(3).max(300),
      })
      .strict()
      .parse(req.body);
    return changeNsiAccess(db, req, async (client, ctx) => {
      const grant = await approveMembership(client, ctx, {
        personId: b.personId,
        organizationId: b.organizationId,
        sectorId: b.sectorId,
        role: 'manager',
        validUntil: b.validUntil,
        managerDesignation: b.designation,
      });
      await audit(client, ctx, 'nsi.approved', 'membership', grant.id, {
        personId: b.personId,
        organizationId: b.organizationId,
        sectorId: b.sectorId,
        designation: b.designation,
        reason: b.reason,
        validUntil: b.validUntil,
      });
      return grant;
    });
  });
}
