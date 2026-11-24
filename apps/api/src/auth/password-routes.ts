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
import nodemailer from 'nodemailer';
import { z } from 'zod';
import type { Config } from '../config.js';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { changeProfileAccess } from './administration.js';
import { viewerFor } from './access.js';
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
const activation = z
  .object({
    email,
    code: z.string().regex(/^\d{8}$/),
    password: z
      .string()
      .min(12)
      .max(128)
      .refine(
        (v) => !/^\d+$/.test(v),
        'Escolha uma senha com pelo menos um caractere que não seja número.',
      ),
    phone: z
      .string()
      .trim()
      .regex(/^[+()\d .-]{8,20}$/)
      .refine((v) => v.replace(/\D/g, '').length >= 8),
    registrationNumber: z.string().trim().max(80).optional(),
    affiliation: z.string().trim().min(2).max(180),
  })
  .strict();
const invitation = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('new'), name: z.string().trim().min(3).max(150), email }).strict(),
  z.object({ mode: z.literal('stakeholder'), stakeholderId: z.uuid(), email }).strict(),
  z.object({ mode: z.literal('resend'), personId: z.uuid() }).strict(),
]);
export type SendInvitation = (email: string, code: string) => Promise<void>;
function smtpSender(config: Config): SendInvitation {
  const smtp = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_PORT === 465,
    requireTLS: true,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 12000,
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
  });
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

export async function passwordRoutes(
  app: FastifyInstance,
  db: Pool,
  config: Config,
  send?: SendInvitation,
) {
  if (!config.PASSWORD_LOGIN) return;
  const pepper = config.PASSWORD_PEPPER!;
  const deliver = send ?? smtpSender(config);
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
          `UPDATE password_accounts SET credential_hash=$2,invitation_expires_at=NULL,
           phone=$3,registration_number=$4,affiliation=$5,failed_attempts=0,locked_until=NULL
           WHERE person_id=$1`,
          [
            row.person_id,
            await hash(first.password, pepper),
            first.phone,
            first.registrationNumber ?? null,
            first.affiliation,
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
}
