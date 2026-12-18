import {
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { smtpTransport } from '../shared/smtp.js';
import { z } from 'zod';
import type { Config } from '../config.js';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { changeProfileAccess } from './administration.js';
import { hashToken, viewerFor } from './access.js';
import { institutionalEmailExists, lockLoginEmail, loginEmail as email } from './login-email.js';
import { createSession, SESSION_COOKIE } from './session.js';

const issuer = 'urn:prgd:password';
const derive = promisify(scrypt);
async function hash(secret: string, pepper: string, salt = randomBytes(16).toString('hex')) {
  const input = createHmac('sha256', pepper).update(secret).digest();
  return salt + ':' + ((await derive(input, salt, 64)) as Buffer).toString('hex');
}
const credentials = z
  .object({ email, password: z.string().min(1).max(128), reauth: z.boolean().optional() })
  .strict();
const strongPassword = z
  .string()
  .min(12, 'A senha deve ter pelo menos 12 caracteres.')
  .max(128, 'A senha pode ter no máximo 128 caracteres.')
  .refine(
    (v) => !/^\d+$/.test(v),
    'Escolha uma senha com pelo menos um caractere que não seja número.',
  );
const activation = z
  .object({
    email,
    code: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine(
        (v) => /^\d{8}$/.test(v) || /^PRGD-[A-Z0-9]{6}$/.test(v),
        'Informe um código provisório válido (ex.: PRGD-XXXXXX ou 8 dígitos).',
      ),
    password: strongPassword,
    phone: z
      .string()
      .trim()
      .regex(/^[+()\d .-]{8,20}$/)
      .refine((v) => v.replace(/\D/g, '').length >= 8)
      .optional(),
    registrationNumber: z.string().trim().max(80).optional(),
    affiliation: z.string().trim().min(2).max(180).optional(),
  })
  .strict();
const forgotPasswordSchema = z.object({ email }).strict();
const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(20).max(200),
    password: strongPassword,
  })
  .strict();
const invitation = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('new'), name: z.string().trim().min(3).max(150), email }).strict(),
  z.object({ mode: z.literal('stakeholder'), stakeholderId: z.uuid(), email }).strict(),
  z.object({ mode: z.literal('resend'), personId: z.uuid() }).strict(),
]);
export type SendInvitation = (email: string, code: string) => Promise<void>;
export type SendPasswordReset = (email: string, resetUrl: string) => Promise<void>;
function smtpSender(config: Config): SendInvitation {
  const smtp = smtpTransport(config);
  return async (to, code) => {
    const result = await smtp.sendMail({
      from: config.SMTP_FROM,
      to,
      subject: 'Convite para o primeiro acesso ao PRGD',
      text: [
        'Olá!',
        '',
        'Sua conta no PRGD foi criada. Para ativá-la, acesse:',
        config.APP_ORIGIN,
        '',
        'Na aba Padrão, escolha Primeiro acesso com código provisório.',
        `Seu código provisório: ${code}`,
        '',
        'O código vale por 24 horas e pode ser usado uma vez. Durante a ativação, você vai definir sua senha.',
        'Se não esperava este convite, ignore esta mensagem.',
        '',
        'GERÊNCIA DE RELACIONAMENTO DO GOVERNO DIGITAL / ATI - PE',
      ].join('\n'),
    });
    ensure(result.accepted.length === 1, 502, 'O servidor de e-mail não aceitou o envio.');
  };
}

function smtpResetSender(config: Config): SendPasswordReset {
  const smtp = smtpTransport(config);
  return async (to, resetUrl) => {
    const result = await smtp.sendMail({
      from: config.SMTP_FROM,
      to,
      subject: 'Redefinição de senha — PRGD',
      text: [
        'Olá!',
        '',
        'Recebemos uma solicitação para redefinir a senha da sua Conta PRGD.',
        'Acesse o link abaixo para definir uma nova senha:',
        resetUrl,
        '',
        'Este link é seguro, válido por 30 minutos e pode ser utilizado apenas uma vez.',
        'Se você não solicitou a redefinição de senha, ignore esta mensagem.',
        '',
        'GERÊNCIA DE RELACIONAMENTO DO GOVERNO DIGITAL / ATI - PE',
      ].join('\n'),
    });
    ensure(result.accepted.length === 1, 502, 'O servidor de e-mail não aceitou o envio.');
  };
}

export async function passwordRoutes(
  app: FastifyInstance,
  db: Pool,
  config: Config,
  send?: SendInvitation,
  sendReset?: SendPasswordReset,
) {
  if (!config.PASSWORD_LOGIN) return;
  const pepper = config.PASSWORD_PEPPER!;
  const deliver = send ?? smtpSender(config);
  const deliverReset = sendReset ?? (config.SMTP_HOST && config.SMTP_FROM ? smtpResetSender(config) : undefined);
  const limited = { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } };

  app.post('/api/contas/convites', async (req, reply) => {
    const body = invitation.parse(req.body);
    const personId = await changeProfileAccess(db, req, async (client, ctx) => {
      let target: string;
      let address: string;
      if (body.mode === 'resend') {
        const row = (
          await client.query(
            `SELECT w.email FROM password_accounts w JOIN people p ON p.id=w.person_id
           JOIN access_accounts a ON a.person_id=p.id
           WHERE p.id=$1 AND p.active AND a.status='active' AND w.invitation_expires_at IS NOT NULL FOR UPDATE OF w`,
            [body.personId],
          )
        ).rows[0];
        ensure(row, 409, 'Reenvio disponível apenas para convites ainda não utilizados.');
        target = body.personId;
        address = row.email;
      } else {
        address = body.email;
        await lockLoginEmail(client, address);
        ensure(
          !(await institutionalEmailExists(client, address)),
          409,
          'Já existe uma conta com login institucional para este e-mail. Use o acesso existente.',
          'INSTITUTIONAL_EMAIL_IN_USE',
        );
        target = randomUUID();
        if (body.mode === 'new') {
          await client.query('INSERT INTO people(id,full_name) VALUES($1,$2)', [target, body.name]);
        } else {
          const row = (
            await client.query(
              `SELECT p.id FROM stakeholders s JOIN people p ON p.id=s.person_id
             JOIN organizations o ON o.id=s.organization_id
             WHERE s.id=$1 AND p.active AND o.active
             AND NOT EXISTS(SELECT 1 FROM identities i WHERE i.person_id=p.id)
             AND NOT EXISTS(SELECT 1 FROM access_accounts a WHERE a.person_id=p.id AND a.status='blocked')
             AND NOT EXISTS(SELECT 1 FROM memberships m WHERE m.person_id=p.id AND m.status<>'revoked'
               AND (m.role<>'manager' OR m.organization_id<>s.organization_id OR m.sector_id IS NOT NULL))`,
              [body.stakeholderId],
            )
          ).rows[0];
          ensure(row, 409, 'Este cadastro possui identidade ou vínculos que precisam de revisão.');
          target = row.id;
        }
        ensure(
          !(await client.query('SELECT 1 FROM password_accounts WHERE email=$1', [address]))
            .rows[0],
          409,
          'Já existe uma conta por senha com este e-mail.',
        );
        const identityId = randomUUID();
        await client.query(
          'INSERT INTO access_accounts(person_id) VALUES($1) ON CONFLICT DO NOTHING',
          [target],
        );
        await client.query(
          'INSERT INTO identities(id,person_id,issuer,subject) VALUES($1,$2,$3,$4)',
          [identityId, target, issuer, identityId],
        );
        await client.query(
          `INSERT INTO password_accounts(person_id,identity_id,email,credential_hash,invitation_expires_at)
           VALUES($1,$2,$3,'',now())`,
          [target, identityId, address],
        );
      }
      const code = randomInt(100_000_000).toString().padStart(8, '0');
      await client.query(
        `UPDATE password_accounts SET credential_hash=$2,invitation_expires_at=now()+interval '24 hours',
         failed_attempts=0,locked_until=NULL WHERE person_id=$1`,
        [target, await hash(code, pepper)],
      );
      await audit(
        client,
        ctx,
        body.mode === 'resend' ? 'account.invitation_resent' : 'account.invited',
        'account',
        target,
      );
      try {
        await deliver(address, code);
      } catch {
        ensure(
          false,
          502,
          'Não foi possível enviar o convite. Confira a configuração do e-mail e tente novamente.',
        );
      }
      return target;
    });
    return reply.code(201).send({ personId });
  });

  function signIn(address: string, secret: string, first?: z.infer<typeof activation>) {
    return transaction(db, async (client) => {
      const row = (
        await client.query(
          `SELECT w.*,w.invitation_expires_at>clock_timestamp() AS invite_valid,
           w.locked_until>clock_timestamp() AS locked
         FROM password_accounts w JOIN access_accounts a ON a.person_id=w.person_id
         JOIN people p ON p.id=a.person_id JOIN identities i ON i.id=w.identity_id
         WHERE w.email=$1 AND a.status='active' AND p.active AND i.active FOR UPDATE OF w`,
          [address],
        )
      ).rows[0];
      const expected = row?.credential_hash as string | undefined;
      const candidate = await hash(secret, pepper, expected?.split(':')[0] ?? 'unregistered');
      if (!row || row.locked || (first ? !row.invite_valid : row.invitation_expires_at))
        return null;
      if (
        !expected ||
        expected.length !== candidate.length ||
        !timingSafeEqual(Buffer.from(candidate), Buffer.from(expected))
      ) {
        const attempts = row.locked_until ? 1 : Number(row.failed_attempts) + 1;
        await client.query(
          `UPDATE password_accounts SET failed_attempts=$2,
             locked_until=CASE WHEN $2=5 THEN now()+interval '15 minutes' ELSE NULL END,
             invitation_expires_at=CASE WHEN $2=5 AND invitation_expires_at IS NOT NULL
               THEN now() ELSE invitation_expires_at END WHERE person_id=$1`,
          [row.person_id, attempts],
        );
        return null;
      }
      if (first) {
        await client.query(
          `UPDATE password_accounts
              SET credential_hash=$2,
                  invitation_expires_at=NULL,
                  phone=COALESCE($3, phone),
                  registration_number=COALESCE($4, registration_number),
                  affiliation=COALESCE($5, affiliation),
                  failed_attempts=0,
                  locked_until=NULL
            WHERE person_id=$1`,
          [
            row.person_id,
            await hash(first.password, pepper),
            first.phone ?? null,
            first.registrationNumber ?? null,
            first.affiliation ?? null,
          ],
        );
        await audit(
          client,
          { personId: row.person_id, membershipId: null, organizationId: null },
          'account.invitation_activated',
          'account',
          row.person_id,
        );
      } else if (row.failed_attempts) {
        await client.query(
          'UPDATE password_accounts SET failed_attempts=0,locked_until=NULL WHERE person_id=$1',
          [row.person_id],
        );
      }
      return { personId: row.person_id as string, identityId: row.identity_id as string };
    });
  }

  app.post('/auth/senha', limited, async (req, reply) => {
    const started = new Date();
    const input = credentials.parse(req.body);
    const current = input.reauth ? await viewerFor(db, req.cookies[SESSION_COOKIE]) : null;
    if (input.reauth)
      ensure(current?.assurance === 'local_password', 401, 'Entre novamente para continuar.');
    const login = await signIn(input.email, input.password);
    ensure(
      login && (!input.reauth || login.identityId === current?.identityId),
      401,
      'E-mail ou senha inválidos. Se recebeu um convite, use Primeiro acesso.',
    );
    await createSession(
      db,
      reply,
      config,
      login.personId,
      login.identityId,
      new Date(),
      req.cookies[SESSION_COOKIE],
      started,
      'local_password',
      input.reauth,
    );
    return { ok: true };
  });
  app.post('/auth/primeiro-acesso', limited, async (req, reply) => {
    const started = new Date();
    const input = activation.parse(req.body);
    const login = await signIn(input.email, input.code, input);
    ensure(login, 401, 'Código inválido ou vencido. Solicite outro convite à equipe responsável.');
    await createSession(
      db,
      reply,
      config,
      login.personId,
      login.identityId,
      new Date(),
      req.cookies[SESSION_COOKIE],
      started,
      'local_password',
    );
    return { ok: true };
  });

  app.post(
    '/auth/esqueci-senha',
    { config: { rateLimit: { max: 8, timeWindow: '1 minute' } } },
    async (req) => {
      ensure(
        deliverReset,
        503,
        'O serviço de envio de e-mail ainda não está configurado. Procure a equipe PRGD para redefinir sua senha.',
        'EMAIL_NOT_CONFIGURED',
      );
      const input = forgotPasswordSchema.parse(req.body);
      const issued = await transaction(db, async (client) => {
        const row = (
          await client.query(
            `SELECT w.person_id,w.email
             FROM password_accounts w
             JOIN access_accounts a ON a.person_id=w.person_id
             JOIN people p ON p.id=w.person_id
             JOIN identities i ON i.id=w.identity_id
             WHERE w.email=$1 AND w.invitation_expires_at IS NULL
               AND a.status='active' AND p.active AND i.active
             FOR UPDATE OF w`,
            [input.email],
          )
        ).rows[0];
        if (!row) return null;
        await client.query(
          'UPDATE password_reset_tokens SET used_at=now() WHERE person_id=$1 AND used_at IS NULL',
          [row.person_id],
        );
        const token = randomBytes(32).toString('base64url');
        await client.query(
          `INSERT INTO password_reset_tokens(token_hash,person_id,expires_at)
           VALUES($1,$2,now()+interval '30 minutes')`,
          [hashToken(token), row.person_id],
        );
        await audit(
          client,
          { personId: row.person_id, membershipId: null, organizationId: null },
          'account.password_reset_requested',
          'account',
          row.person_id,
        );
        return { email: row.email as string, token };
      });

      if (issued) {
        const resetUrl = `${config.APP_ORIGIN}/?redefinir-senha=${encodeURIComponent(issued.token)}`;
        try {
          await deliverReset(issued.email, resetUrl);
        } catch {
          ensure(
            false,
            502,
            'Não foi possível enviar o e-mail de redefinição. Tente novamente em instantes ou procure a equipe PRGD.',
          );
        }
      }

      return {
        ok: true,
        message:
          'Se o e-mail estiver cadastrado na Conta PRGD, você receberá um link de redefinição em instantes.',
      };
    },
  );

  app.get(
    '/auth/redefinir-senha',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req) => {
      const token = String((req.query as { token?: string }).token ?? '').trim();
      if (token.length < 20 || token.length > 200) return { valid: false };
      const row = (
        await db.query(
          `SELECT 1 FROM password_reset_tokens t
           JOIN password_accounts w ON w.person_id=t.person_id
           JOIN access_accounts a ON a.person_id=t.person_id
           JOIN people p ON p.id=t.person_id
           JOIN identities i ON i.id=w.identity_id
           WHERE t.token_hash=$1 AND t.used_at IS NULL AND t.expires_at>clock_timestamp()
             AND w.invitation_expires_at IS NULL AND a.status='active' AND p.active AND i.active`,
          [hashToken(token)],
        )
      ).rows[0];
      return { valid: Boolean(row) };
    },
  );

  app.post('/auth/redefinir-senha', limited, async (req) => {
    const input = resetPasswordSchema.parse(req.body);
    await transaction(db, async (client) => {
      const consumed = (
        await client.query(
          `UPDATE password_reset_tokens
           SET used_at=now()
           WHERE token_hash=$1 AND used_at IS NULL AND expires_at>clock_timestamp()
           RETURNING person_id`,
          [hashToken(input.token)],
        )
      ).rows[0];
      ensure(
        consumed,
        400,
        'Este link de redefinição é inválido, já foi utilizado ou expirou. Solicite um novo link.',
        'RESET_TOKEN_INVALID',
      );
      const activeAccount = (
        await client.query(
          `SELECT w.person_id
           FROM password_accounts w
           JOIN access_accounts a ON a.person_id=w.person_id
           JOIN people p ON p.id=w.person_id
           JOIN identities i ON i.id=w.identity_id
           WHERE w.person_id=$1 AND w.invitation_expires_at IS NULL
             AND a.status='active' AND p.active AND i.active
           FOR UPDATE OF w`,
          [consumed.person_id],
        )
      ).rows[0];
      ensure(
        activeAccount,
        403,
        'Conta bloqueada ou inativa. Procure a administração da PRGD.',
        'ACCOUNT_BLOCKED',
      );
      await client.query(
        `UPDATE password_accounts
         SET credential_hash=$2,failed_attempts=0,locked_until=NULL
         WHERE person_id=$1`,
        [consumed.person_id, await hash(input.password, pepper)],
      );
      await client.query('DELETE FROM sessions WHERE person_id=$1', [consumed.person_id]);
      await audit(
        client,
        { personId: consumed.person_id, membershipId: null, organizationId: null },
        'account.password_reset_completed',
        'account',
        consumed.person_id,
      );
    });
    return { ok: true };
  });

  const publicSignupSchema = z
    .object({
      name: z.string().trim().min(3).max(150),
      email,
      phone: z
        .string()
        .trim()
        .min(8)
        .max(30)
        .regex(/^[+0-9() .-]+$/)
        .refine((v) => v.replace(/\D/g, '').length >= 8),
      password: strongPassword,
      organizationId: z.string().uuid(),
      sectorId: z.string().uuid(),
      jobTitle: z.string().trim().max(120).default(''),
    })
    .strict();

  app.post(
    '/auth/cadastro-publico',
    { config: { rateLimit: { max: 8, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const started = new Date();
      const input = publicSignupSchema.parse(req.body);
      const { personId, identityId } = await transaction(db, async (client) => {
        await lockLoginEmail(client, input.email);
        ensure(
          !(await institutionalEmailExists(client, input.email)),
          409,
          'Já existe uma conta institucional para este e-mail. Use o acesso existente.',
          'INSTITUTIONAL_EMAIL_IN_USE',
        );
        ensure(
          !(await client.query('SELECT 1 FROM password_accounts WHERE email=$1', [input.email])).rows[0],
          409,
          'Já existe uma conta cadastrada com este e-mail. Entre com sua senha.',
          'EMAIL_ALREADY_REGISTERED',
        );
        const orgRow = (
          await client.query<{ org_name: string }>(
            `SELECT o.name AS org_name
             FROM sectors s
             JOIN organizations o ON o.id=s.organization_id
             WHERE s.id=$1 AND s.organization_id=$2 AND s.active AND o.active
             FOR SHARE OF s,o`,
            [input.sectorId, input.organizationId],
          )
        ).rows[0];
        ensure(orgRow, 400, 'Selecione um órgão e setor ativos.');
        const nextPersonId = randomUUID();
        const nextIdentityId = randomUUID();
        const credentialHash = await hash(input.password, pepper);
        await client.query('INSERT INTO people(id,full_name) VALUES($1,$2)', [
          nextPersonId,
          input.name,
        ]);
        await client.query('INSERT INTO access_accounts(person_id) VALUES($1)', [nextPersonId]);
        await client.query(
          'INSERT INTO identities(id,person_id,issuer,subject) VALUES($1,$2,$3,$4)',
          [nextIdentityId, nextPersonId, issuer, nextIdentityId],
        );
        await client.query(
          `INSERT INTO password_accounts(person_id,identity_id,email,credential_hash,invitation_expires_at,phone,affiliation)
           VALUES($1,$2,$3,$4,NULL,$5,$6)`,
          [nextPersonId, nextIdentityId, input.email, credentialHash, input.phone, orgRow.org_name],
        );
        await client.query(
          `INSERT INTO professional_profiles(person_id,full_name,phone,work_email,registration_number,job_title,organization_id,sector_id)
           VALUES($1,$2,$3,$4,'',$5,$6,$7)`,
          [
            nextPersonId,
            input.name,
            input.phone,
            input.email,
            input.jobTitle,
            input.organizationId,
            input.sectorId,
          ],
        );
        await audit(
          client,
          { personId: nextPersonId, membershipId: null, organizationId: input.organizationId },
          'account.public_registered',
          'account',
          nextPersonId,
        );
        return { personId: nextPersonId, identityId: nextIdentityId };
      });
      const session = await createSession(
        db,
        reply,
        config,
        personId,
        identityId,
        new Date(),
        req.cookies[SESSION_COOKIE],
        started,
        'local_password',
      );
      return reply.code(201).send({ ok: true, csrfToken: session.csrfToken });
    },
  );
}
