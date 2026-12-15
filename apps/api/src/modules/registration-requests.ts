import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { membershipsFor } from '../auth/access.js';
import { signedIn as personal } from '../auth/signed-in.js';
import { LDAP_ISSUER } from '../auth/ldap.js';
import { SESSION_COOKIE } from '../auth/session.js';
import { adminContext, changeAccess } from '../auth/administration.js';
import { transaction } from '../db/database.js';
import { ensure } from '../shared/errors.js';
import { audit } from '../shared/audit.js';
import { pagination, page } from './catalogs.js';
import { approveMembership } from './membership-grants.js';

const kind = z.enum(['participant', 'manager', 'grgd']);
const reason = z.string().trim().min(3).max(500);
const registration = z
  .object({
    name: z.string().trim().min(3).max(150),
    phone: z
      .string()
      .trim()
      .min(8)
      .max(30)
      .regex(/^[+0-9() .-]+$/)
      .refine((v) => v.replace(/\D/g, '').length >= 8),
    workEmail: z.string().trim().email().max(200),
    registrationNumber: z.string().trim().max(40).default(''),
    jobTitle: z.string().trim().max(120).default(''),
    organizationId: z.string().uuid(),
    sectorId: z.string().uuid(),
    requestedKind: kind,
    justification: reason,
  })
  .strict();
const decision = z
  .object({
    kind,
    scope: z.enum(['participant', 'sector', 'organization', 'global']),
    validUntil: z.string().datetime().nullable().default(null),
    reason,
    participantMode: z.enum(['new', 'existing']),
    participantId: z.string().uuid().optional(),
  })
  .strict()
  .refine((v) => (v.participantMode === 'existing' ? !!v.participantId : !v.participantId), {
    message: 'Selecione explicitamente o colaborador existente ou crie um novo.',
  });
const selection = `SELECT r.*,o.name AS organization_name,s.name AS sector_name,
  reviewer.full_name AS reviewer_name,m.valid_until,participant.work_email AS participant_email,
  (SELECT g.verified_email FROM google_profiles g JOIN identities i ON i.id=g.identity_id
   WHERE i.person_id=r.person_id ORDER BY g.last_login_at DESC LIMIT 1) AS google_email
 FROM registration_requests r JOIN organizations o ON o.id=r.organization_id
 JOIN sectors s ON s.id=r.sector_id LEFT JOIN people reviewer ON reviewer.id=r.reviewed_by
 LEFT JOIN memberships m ON m.id=r.membership_id LEFT JOIN participants participant ON participant.id=r.participant_id`;

async function activeSector(client: PoolClient, organizationId: string, sectorId: string) {
  ensure(
    (
      await client.query(
        'SELECT s.id FROM sectors s JOIN organizations o ON o.id=s.organization_id WHERE s.id=$1 AND s.organization_id=$2 AND s.active AND o.active FOR SHARE OF s,o',
        [sectorId, organizationId],
      )
    ).rows[0],
    400,
    'Selecione um setor ativo do órgão informado.',
  );
}
export async function registrationRequestRoutes(app: FastifyInstance, db: Pool) {
  app.get('/api/meu-cadastro', async (req) => {
    const v = await personal(db, req.cookies[SESSION_COOKIE]);
    const profile =
      (
        await db.query(
          `SELECT p.*,o.name AS organization_name,o.code AS organization_code,s.name AS sector_name,
            COALESCE(NULLIF(p.job_title,''), (
              SELECT pt.job_title FROM participants pt
              WHERE pt.person_id=p.person_id AND pt.active AND pt.job_title<>''
              ORDER BY pt.affiliation_verified DESC, pt.id LIMIT 1
            ), '') AS job_title
           FROM professional_profiles p
           JOIN organizations o ON o.id=p.organization_id
           JOIN sectors s ON s.id=p.sector_id
           WHERE p.person_id=$1`,
          [v.personId],
        )
      ).rows[0] ?? null;
    const email =
      (
        await db.query('SELECT verified_email FROM google_profiles WHERE identity_id=$1', [
          v.identityId,
        ])
      ).rows[0]?.verified_email ?? null;
    const identity =
      (
        await db.query('SELECT issuer,institutional_email FROM identities WHERE id=$1', [
          v.identityId,
        ])
      ).rows[0] ?? null;
    const firstAccess =
      (
        await db.query(
          'SELECT email,phone,registration_number,affiliation FROM password_accounts WHERE person_id=$1 AND invitation_expires_at IS NULL',
          [v.personId],
        )
      ).rows[0] ?? null;
    return {
      name: v.name,
      googleEmail: email,
      institutionalEmail: identity?.institutional_email ?? null,
      identityIssuer: identity?.issuer ?? null,
      profile,
      firstAccess,
    };
  });
  app.get('/api/meu-cadastro/orgaos', async (req) => {
    await personal(db, req.cookies[SESSION_COOKIE]);
    const f = pagination.parse(req.query);
    const rows = (
      await db.query(
        'SELECT id,code,name FROM organizations WHERE active AND(name ILIKE $1 OR code ILIKE $1) ORDER BY name,id LIMIT $2 OFFSET $3',
        ['%' + f.q.trim() + '%', f.limit + 1, f.offset],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.get('/api/meu-cadastro/setores', async (req) => {
    await personal(db, req.cookies[SESSION_COOKIE]);
    const f = pagination.extend({ organizationId: z.string().uuid() }).parse(req.query);
    const rows = (
      await db.query(
        'SELECT s.id,s.name,s.organization_id FROM sectors s JOIN organizations o ON o.id=s.organization_id WHERE s.organization_id=$1 AND s.active AND o.active AND s.name ILIKE $2 ORDER BY s.name,s.id LIMIT $3 OFFSET $4',
        [f.organizationId, '%' + f.q.trim() + '%', f.limit + 1, f.offset],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.get('/api/meu-cadastro/solicitacoes', async (req) => {
    const v = await personal(db, req.cookies[SESSION_COOKIE]);
    const f = pagination.parse(req.query);
    const rows = (
      await db.query(
        selection + ' WHERE r.person_id=$1 ORDER BY r.created_at DESC,r.id DESC LIMIT $2 OFFSET $3',
        [v.personId, f.limit + 1, f.offset],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  const profileFields = registration.omit({ requestedKind: true, justification: true });

  async function saveProfile(client: PoolClient, personId: string, b: z.infer<typeof profileFields>) {
    await activeSector(client, b.organizationId, b.sectorId);
    await client.query(
      `INSERT INTO professional_profiles(person_id,full_name,phone,work_email,registration_number,job_title,organization_id,sector_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(person_id) DO UPDATE SET full_name=EXCLUDED.full_name,phone=EXCLUDED.phone,work_email=EXCLUDED.work_email,registration_number=EXCLUDED.registration_number,job_title=EXCLUDED.job_title,organization_id=EXCLUDED.organization_id,sector_id=EXCLUDED.sector_id,updated_at=clock_timestamp()`,
      [
        personId,
        b.name,
        b.phone,
        b.workEmail.toLowerCase(),
        b.registrationNumber,
        b.jobTitle,
        b.organizationId,
        b.sectorId,
      ],
    );
    await client.query('UPDATE people SET full_name=$2 WHERE id=$1', [personId, b.name]);
    await audit(
      client,
      { personId, membershipId: null, organizationId: b.organizationId },
      'profile.updated',
      'account',
      personId,
      {
        fields: [
          'name',
          'phone',
          'workEmail',
          'registrationNumber',
          'organizationId',
          'sectorId',
        ],
      },
    );
  }

  app.post('/api/meu-cadastro/salvar', async (req) => {
    const body = profileFields.parse(req.body);
    return transaction(db, async (client) => {
      const viewer = await personal(client, req.cookies[SESSION_COOKIE], true);
      await saveProfile(client, viewer.personId, body);
      return { ok: true };
    });
  });

  app.post('/api/portal/primeiro-acesso', async (req) => {
    const body = profileFields.pick({ phone: true, organizationId: true, sectorId: true })
      .extend({ jobTitle: z.string().trim().min(1).max(120) }).parse(req.body);
    return transaction(db, async (client) => {
      const viewer = await personal(client, req.cookies[SESSION_COOKIE], true);
      ensure(viewer.issuer === LDAP_ISSUER, 403, 'Esta etapa é exclusiva do acesso LDAP.');
      const identity = (await client.query<{ institutional_email: string | null }>(
        'SELECT institutional_email FROM identities WHERE id=$1',
        [viewer.identityId],
      )).rows[0];
      ensure(identity?.institutional_email, 409, 'O diretório não informou seu e-mail institucional.');
      const profile = (await client.query<{ registration_number: string }>(
        'SELECT registration_number FROM professional_profiles WHERE person_id=$1',
        [viewer.personId],
      )).rows[0];
      const membership = (await membershipsFor(client, viewer.personId)).find(
        (item) => item.id === viewer.membershipId,
      );
      ensure(!membership || (membership.organization_id === body.organizationId &&
        (!membership.sector_id || membership.sector_id === body.sectorId)),
        403, 'Use a lotação do seu vínculo institucional.');
      await saveProfile(client, viewer.personId, profileFields.parse({
        ...body,
        name: viewer.name,
        workEmail: identity.institutional_email,
        registrationNumber: profile?.registration_number ?? '',
      }));
      return { ok: true };
    });
  });
  app.post('/api/meu-cadastro/solicitacoes', async (req) => {
    const b = registration.parse(req.body);
    return transaction(db, async (client) => {
      const v = await personal(client, req.cookies[SESSION_COOKIE], true);
      ensure(
        !(
          await client.query(
            "SELECT id FROM registration_requests WHERE person_id=$1 AND status='pending'",
            [v.personId],
          )
        ).rows[0],
        409,
        'Você já possui uma solicitação em análise. Cancele-a antes de enviar uma correção.',
        'REQUEST_PENDING',
      );
      await activeSector(client, b.organizationId, b.sectorId);
      await client.query(
        `INSERT INTO professional_profiles(person_id,full_name,phone,work_email,registration_number,job_title,organization_id,sector_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(person_id) DO UPDATE SET full_name=EXCLUDED.full_name,phone=EXCLUDED.phone,work_email=EXCLUDED.work_email,registration_number=EXCLUDED.registration_number,job_title=EXCLUDED.job_title,organization_id=EXCLUDED.organization_id,sector_id=EXCLUDED.sector_id,updated_at=clock_timestamp()`,
        [
          v.personId,
          b.name,
          b.phone,
          b.workEmail.toLowerCase(),
          b.registrationNumber,
          b.jobTitle,
          b.organizationId,
          b.sectorId,
        ],
      );
      const id = randomUUID();
      await client.query(
        `INSERT INTO registration_requests(id,person_id,full_name,phone,work_email,registration_number,organization_id,sector_id,requested_kind,justification)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          id,
          v.personId,
          b.name,
          b.phone,
          b.workEmail.toLowerCase(),
          b.registrationNumber,
          b.organizationId,
          b.sectorId,
          b.requestedKind,
          b.justification,
        ],
      );
      await audit(
        client,
        { personId: v.personId, membershipId: null, organizationId: b.organizationId },
        'registration_request.submitted',
        'access_request',
        id,
        { personId: v.personId, organizationId: b.organizationId, requestedKind: b.requestedKind },
      );
      return { id };
    });
  });
  app.post('/api/meu-cadastro/solicitacoes/:id/cancelar', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    return transaction(db, async (client) => {
      const v = await personal(client, req.cookies[SESSION_COOKIE], true);
      const r = (
        await client.query(
          'SELECT * FROM registration_requests WHERE id=$1 AND person_id=$2 FOR UPDATE',
          [id, v.personId],
        )
      ).rows[0];
      ensure(r, 404, 'Solicitação não encontrada.');
      ensure(
        r.status === 'pending',
        409,
        'Esta solicitação já foi concluída. Atualize a página.',
        'REQUEST_CLOSED',
      );
      await client.query(
        "UPDATE registration_requests SET status='cancelled',reviewed_at=clock_timestamp(),reviewed_by=$2,review_reason='Cancelada pela própria pessoa' WHERE id=$1",
        [id, v.personId],
      );
      await audit(
        client,
        { personId: v.personId, membershipId: null, organizationId: r.organization_id },
        'registration_request.cancelled',
        'access_request',
        id,
        { personId: v.personId, organizationId: r.organization_id },
      );
      return { ok: true };
    });
  });
  app.get('/api/solicitacoes-cadastro', async (req) => {
    await adminContext(db, req);
    const f = pagination
      .extend({
        status: z.enum(['all', 'pending', 'approved', 'rejected', 'cancelled']).default('pending'),
        organizationId: z.string().uuid().optional(),
      })
      .parse(req.query);
    const rows = (
      await db.query(
        selection +
          ` WHERE(r.full_name ILIKE $1 OR r.work_email ILIKE $1 OR o.name ILIKE $1)
      AND($2='all' OR r.status=$2) AND($2<>'pending' OR r.requested_kind<>'participant') AND($3::uuid IS NULL OR r.organization_id=$3)
      ORDER BY r.created_at DESC,r.id DESC LIMIT $4 OFFSET $5`,
        ['%' + f.q.trim() + '%', f.status, f.organizationId ?? null, f.limit + 1, f.offset],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.get('/api/solicitacoes-cadastro/:id', async (req) => {
    await adminContext(db, req);
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const r = (await db.query(selection + ' WHERE r.id=$1', [id])).rows[0];
    ensure(r, 404, 'Solicitação não encontrada.');
    return r;
  });
  app.get('/api/solicitacoes-cadastro/:id/colaboradores', async (req) => {
    await adminContext(db, req);
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const f = pagination.parse(req.query);
    const r = (
      await db.query(
        'SELECT person_id,organization_id,sector_id FROM registration_requests WHERE id=$1',
        [id],
      )
    ).rows[0];
    ensure(r, 404, 'Solicitação não encontrada.');
    const rows = (
      await db.query(
        `SELECT t.id,t.person_id,p.full_name,t.work_email,t.phone,t.registration_number FROM participants t JOIN people p ON p.id=t.person_id
      WHERE t.organization_id=$1 AND t.sector_id=$2 AND t.active AND p.active AND(p.full_name ILIKE $3 OR t.work_email ILIKE $3)
      AND(t.person_id=$4 OR(NOT EXISTS(SELECT 1 FROM identities i WHERE i.person_id=t.person_id)
        AND NOT EXISTS(SELECT 1 FROM access_accounts a WHERE a.person_id=t.person_id)
        AND NOT EXISTS(SELECT 1 FROM memberships m WHERE m.person_id=t.person_id)))
      ORDER BY p.full_name,t.id LIMIT $5 OFFSET $6`,
        [
          r.organization_id,
          r.sector_id,
          '%' + f.q.trim() + '%',
          r.person_id,
          f.limit + 1,
          f.offset,
        ],
      )
    ).rows;
    return page(rows, f.limit, f.offset);
  });
  app.post('/api/solicitacoes-cadastro/:id/rejeitar', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const b = z.object({ reason }).strict().parse(req.body);
    return changeAccess(db, req, async (client, ctx) => {
      const r = (
        await client.query('SELECT * FROM registration_requests WHERE id=$1 FOR UPDATE', [id])
      ).rows[0];
      ensure(r, 404, 'Solicitação não encontrada.');
      ensure(
        r.person_id !== ctx.personId,
        409,
        'Outro administrador deve revisar sua solicitação.',
        'SELF_APPROVAL_DENIED',
      );
      ensure(r.status === 'pending', 409, 'Esta solicitação já foi concluída.', 'REQUEST_CLOSED');
      await client.query(
        "UPDATE registration_requests SET status='rejected',reviewed_at=clock_timestamp(),reviewed_by=$2,review_reason=$3 WHERE id=$1",
        [id, ctx.personId, b.reason],
      );
      await audit(client, ctx, 'registration_request.rejected', 'access_request', id, {
        personId: r.person_id,
        organizationId: r.organization_id,
        reason: b.reason,
      });
      return { ok: true };
    });
  });
  app.post('/api/solicitacoes-cadastro/:id/aprovar', async (req) => {
    const id = z
      .string()
      .uuid()
      .parse((req.params as { id: string }).id);
    const b = decision.parse(req.body);
    return changeAccess(db, req, async (client, ctx) => {
      const r = (
        await client.query('SELECT * FROM registration_requests WHERE id=$1 FOR UPDATE', [id])
      ).rows[0];
      ensure(r, 404, 'Solicitação não encontrada.');
      ensure(
        r.person_id !== ctx.personId,
        409,
        'Outro administrador deve aprovar seu cadastro.',
        'SELF_APPROVAL_DENIED',
      );
      ensure(r.status === 'pending', 409, 'Esta solicitação já foi concluída.', 'REQUEST_CLOSED');
      ensure(
        (b.kind === 'participant' && b.scope === 'participant' && !b.validUntil) ||
          (b.kind === 'manager' && b.scope === 'organization' && !!b.validUntil) ||
          (b.kind === 'grgd' && b.scope === 'global' && !!b.validUntil),
        400,
        'Confira o perfil, abrangência e validade da aprovação.',
      );
      ensure(
        (
          await client.query(
            "SELECT p.id FROM people p JOIN access_accounts a ON a.person_id=p.id WHERE p.id=$1 AND p.active AND a.status='active' AND EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id AND i.active) FOR SHARE OF a,p",
            [r.person_id],
          )
        ).rows[0],
        409,
        'A conta solicitante está bloqueada ou inativa.',
      );
      await activeSector(client, r.organization_id, r.sector_id);
      let participantId = b.participantId;
      let previousPersonId: string | null = null;
      if (b.participantMode === 'existing') {
        const t = (
          await client.query(
            'SELECT t.*,p.active AS person_active FROM participants t JOIN people p ON p.id=t.person_id WHERE t.id=$1 FOR UPDATE OF t,p',
            [participantId],
          )
        ).rows[0];
        ensure(
          t &&
            t.active &&
            t.person_active &&
            t.organization_id === r.organization_id &&
            t.sector_id === r.sector_id,
          409,
          'O colaborador selecionado precisa estar ativo no mesmo órgão e setor.',
        );
        if (t.person_id !== r.person_id) {
          ensure(
            !(
              await client.query(
                'SELECT 1 WHERE EXISTS(SELECT 1 FROM identities WHERE person_id=$1) OR EXISTS(SELECT 1 FROM access_accounts WHERE person_id=$1) OR EXISTS(SELECT 1 FROM memberships WHERE person_id=$1)',
                [t.person_id],
              )
            ).rows[0],
            409,
            'Este colaborador já possui conta ou histórico de acesso. A associação foi recusada.',
            'PERSON_ALREADY_REGISTERED',
          );
          previousPersonId = t.person_id;
          await client.query('UPDATE participants SET person_id=$2 WHERE id=$1', [
            participantId,
            r.person_id,
          ]);
        }
      } else {
        ensure(
          !(
            await client.query(
              'SELECT id FROM participants WHERE active AND organization_id=$1 AND(person_id=$2 OR lower(work_email)=lower($3))',
              [r.organization_id, r.person_id, r.work_email],
            )
          ).rows[0],
          409,
          'Já existe um colaborador para esta pessoa ou e-mail no órgão. Revise a associação ao cadastro existente.',
          'PARTICIPANT_REVIEW_REQUIRED',
        );
        participantId = randomUUID();
        await client.query(
          'INSERT INTO participants(id,person_id,organization_id,sector_id,work_email,phone,registration_number)VALUES($1,$2,$3,$4,$5,$6,$7)',
          [
            participantId,
            r.person_id,
            r.organization_id,
            r.sector_id,
            r.work_email,
            r.phone,
            r.registration_number,
          ],
        );
      }
      await client.query('UPDATE participants SET affiliation_verified=true WHERE id=$1', [
        participantId,
      ]);
      let membershipId: string | null = null;
      if (b.kind !== 'participant') {
        const grant = await approveMembership(client, ctx, {
          personId: r.person_id,
          organizationId: r.organization_id,
          sectorId: null,
          role: b.kind,
          validUntil: b.validUntil,
        });
        membershipId = grant.id;
      }
      await client.query('UPDATE people SET full_name=$2 WHERE id=$1', [r.person_id, r.full_name]);
      await client.query(
        "UPDATE registration_requests SET status='approved',reviewed_at=clock_timestamp(),reviewed_by=$2,review_reason=$3,approved_kind=$4,approved_scope=$5,participant_id=$6,membership_id=$7 WHERE id=$1",
        [id, ctx.personId, b.reason, b.kind, b.scope, participantId, membershipId],
      );
      await audit(client, ctx, 'registration_request.approved', 'access_request', id, {
        personId: r.person_id,
        organizationId: r.organization_id,
        kind: b.kind,
        scope: b.scope,
        validUntil: b.validUntil,
        participantId,
        membershipId,
        participantMode: b.participantMode,
        previousPersonId,
        reason: b.reason,
      });
      return { participantId, membershipId };
    });
  });
}
