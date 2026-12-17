import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import QRCode from 'qrcode';
import type { Config } from '../config.js';
import { assertScope } from '../auth/access.js';
import { SESSION_COOKIE } from '../auth/session.js';
import { signedIn } from '../auth/signed-in.js';
import { transaction } from '../db/database.js';
import { audit } from '../shared/audit.js';
import { ensure } from '../shared/errors.js';
import { smtpTransport } from '../shared/smtp.js';
import { mutate } from './catalogs.js';
import { scheduledDays, type EventScheduleRecord } from './event-schedule.js';
import { ticketCode } from './event-credentialing.js';
import { renderTicketPdf } from './event-ticket-pdf.js';

export async function enqueueReceipt(client: PoolClient, registrationId: string) {
  await client.query(
    'INSERT INTO event_receipt_deliveries(registration_id) VALUES($1) ON CONFLICT DO NOTHING',
    [registrationId],
  );
}

type Receipt = EventScheduleRecord & {
  id: string;
  event_id: string;
  organization_id: string;
  sector_id: string;
  person_id: string;
  title: string;
  location: string;
  venue_address: string | null;
  cover_image: string | null;
  ticket_credential: string;
  full_name: string;
  created_at: Date;
  email: string | null;
  work_email: string | null;
  phone: string | null;
  job_title: string | null;
  organization_name: string | null;
  organization_code: string | null;
  sector_name: string | null;
  event_slug: string | null;
  attended_at: Date | null;
  attendance_closed: boolean;
  identity_issuer: string | null;
};
async function receiptFor(db: Pool | PoolClient, id: string, owner?: string) {
  const {
    rows: [receipt],
  } = await db.query<Receipt>(
    `SELECT r.id,r.event_id,r.organization_id,r.sector_id,r.created_at,t.person_id,p.full_name,
      e.title,e.location,e.venue_address,e.starts_at,e.ends_at,e.day_schedule,e.additional_days,e.cover_image,
      r.ticket_credential,
      COALESCE(NULLIF(pp.work_email,''), NULLIF(t.work_email,'')) AS work_email,
      COALESCE(NULLIF(pp.phone,''), NULLIF(t.phone,'')) AS phone,
      COALESCE(NULLIF(pp.job_title,''), NULLIF(t.job_title,'')) AS job_title,
      o.name AS organization_name,
      o.code AS organization_code,
      sec.name AS sector_name,
      CASE WHEN sc.published IS NOT NULL THEN sc.slug ELSE NULL END AS event_slug,
      COALESCE(a.confirmed_at, CASE WHEN mc.action='checkin' THEN mc.created_at ELSE NULL END) AS attended_at,
      (ats.finalized_at IS NOT NULL OR ats.closes_at<=now()) IS TRUE AS attendance_closed,
      (SELECT i.issuer FROM identities i WHERE i.person_id=t.person_id AND i.active
       ORDER BY CASE WHEN i.issuer NOT IN ('urn:prgd:password','urn:prgd:development') THEN 0 ELSE 1 END, i.id LIMIT 1) AS identity_issuer,
      (SELECT COALESCE(g.verified_email,i.institutional_email,w.email)
       FROM identities i JOIN access_accounts a ON a.person_id=i.person_id AND a.status='active'
       LEFT JOIN google_profiles g ON g.identity_id=i.id
       LEFT JOIN password_accounts w ON w.identity_id=i.id AND w.invitation_expires_at IS NULL
       WHERE p.active AND i.person_id=t.person_id AND i.active AND COALESCE(g.verified_email,i.institutional_email,w.email) IS NOT NULL
       ORDER BY g.last_login_at DESC NULLS LAST, i.id LIMIT 1) AS email
     FROM registrations r
     JOIN participants t ON t.id=r.participant_id
     JOIN people p ON p.id=t.person_id
     JOIN events e ON e.id=r.event_id
     JOIN organizations o ON o.id=r.organization_id
     JOIN sectors sec ON sec.id=r.sector_id
     LEFT JOIN professional_profiles pp ON pp.person_id=t.person_id
     LEFT JOIN event_showcases sc ON sc.event_id=e.id
     LEFT JOIN event_attendances a ON a.registration_id=r.id
     LEFT JOIN LATERAL (
       SELECT action, created_at FROM event_checkin_events ce
       WHERE ce.registration_id=r.id ORDER BY ce.created_at DESC, ce.id DESC LIMIT 1
     ) mc ON true
     LEFT JOIN event_attendance_settings ats ON ats.event_id=e.id
     WHERE r.id=$1 AND ($2::uuid IS NULL OR t.person_id=$2) AND r.status='confirmed' AND e.status NOT IN ('draft','cancelled')`,
    [id, owner ?? null],
  );
  return receipt;
}

async function renderReceipt(receipt: Receipt) {
  return renderTicketPdf({
    title: receipt.title,
    name: receipt.full_name,
    id: receipt.id,
    location: receipt.location,
    address: receipt.venue_address,
    cover: receipt.cover_image,
    days: scheduledDays(receipt),
    code: ticketCode(receipt.ticket_credential),
  });
}

export type ReceiptMailer = (message: {
  to: string;
  title: string;
  pdf: Buffer;
  id: string;
}) => Promise<void>;
export async function deliverNextReceipt(db: Pool, send: ReceiptMailer) {
  await db.query(
    "UPDATE event_receipt_deliveries SET status='failed',updated_at=now() WHERE status='sending' AND updated_at<now()-interval '5 minutes'",
  );
  const {
    rows: [job],
  } = await db.query<{ registration_id: string; attempts: number }>(
    `WITH next AS (SELECT registration_id FROM event_receipt_deliveries WHERE status='pending'
       ORDER BY updated_at,registration_id LIMIT 1 FOR UPDATE SKIP LOCKED)
     UPDATE event_receipt_deliveries d SET status='sending',attempts=d.attempts+1,updated_at=now()
     FROM next WHERE d.registration_id=next.registration_id RETURNING d.registration_id,d.attempts`,
  );
  if (!job) return false;
  let result: 'sent' | 'failed' | 'unavailable' = 'unavailable';
  try {
    const receipt = await receiptFor(db, job.registration_id);
    if (receipt?.email && z.email().safeParse(receipt.email).success) {
      await send({
        to: receipt.email,
        title: receipt.title,
        pdf: await renderReceipt(receipt),
        id: receipt.id,
      });
      result = 'sent';
    }
  } catch {
    result = 'failed';
  }
  await transaction(db, async (client) => {
    const changed = await client.query(
      "UPDATE event_receipt_deliveries SET status=$2,updated_at=now() WHERE registration_id=$1 AND status='sending' AND attempts=$3",
      [job.registration_id, result, job.attempts],
    );
    if (changed.rowCount)
      await audit(
        client,
        { personId: null, membershipId: null, organizationId: null },
        'registration.receipt_delivery',
        'registration',
        job.registration_id,
        { status: result, attempt: job.attempts },
      );
  });
  return true;
}

function receiptMailer(config: Config): ReceiptMailer {
  const smtp = smtpTransport(config);
  return async ({ to, title, pdf, id }) => {
    const result = await smtp.sendMail({
      from: config.SMTP_FROM,
      to,
      subject: 'Comprovante de inscrição no PRGD',
      text: `Sua inscrição no evento ${title} foi confirmada. O comprovante está anexado e disponível em Minhas inscrições no PRGD.\n\n${config.APP_ORIGIN}\n\nGerência de Relacionamento do Governo Digital / ATI - PE`,
      attachments: [
        {
          filename: 'comprovante-inscricao-' + id + '.pdf',
          content: pdf,
          contentType: 'application/pdf',
        },
      ],
    });
    ensure(result.accepted.length === 1, 502, 'O servidor de e-mail não aceitou o envio.');
  };
}

export async function eventReceiptRoutes(app: FastifyInstance, db: Pool, config: Config) {
  app.get<{ Params: { id: string } }>(
    '/api/minhas-inscricoes/:id/comprovante/dados',
    async (req, reply) => {
      const viewer = await signedIn(db, req.cookies[SESSION_COOKIE]);
      const receipt = await receiptFor(db, z.uuid().parse(req.params.id), viewer.personId);
      ensure(receipt, 404, 'Comprovante não encontrado.');
      const code = ticketCode(receipt.ticket_credential);
      const year = new Date(receipt.created_at).getUTCFullYear();
      const protocol = `PRGD-${year}-${receipt.id.slice(0, 6).toUpperCase()}`;
      const identityMethod =
        receipt.identity_issuer &&
        !['urn:prgd:password', 'urn:prgd:development'].includes(receipt.identity_issuer)
          ? 'ldap'
          : receipt.identity_issuer === 'urn:prgd:password'
            ? 'password'
            : 'development';
      reply.header('Cache-Control', 'private, no-store');
      return {
        title: receipt.title,
        name: receipt.full_name,
        id: receipt.id,
        eventId: receipt.event_id,
        eventSlug: receipt.event_slug,
        protocol,
        createdAt: receipt.created_at,
        attendedAt: receipt.attended_at,
        attendanceClosed: receipt.attendance_closed,
        identityMethod,
        participant: {
          email: receipt.work_email || receipt.email || '',
          phone: receipt.phone || '',
          organizationName: receipt.organization_name || '',
          organizationCode: receipt.organization_code || '',
          sectorName: receipt.sector_name || '',
          jobTitle: receipt.job_title || '',
        },
        location: receipt.location,
        address: receipt.venue_address,
        cover: receipt.cover_image,
        days: scheduledDays(receipt),
        credential: { code, qr: await QRCode.toDataURL(code, { width: 384, margin: 4 }) },
      };
    },
  );
  app.get<{ Params: { id: string } }>(
    '/api/minhas-inscricoes/:id/comprovante',
    async (req, reply) => {
      const viewer = await signedIn(db, req.cookies[SESSION_COOKIE]);
      const id = z.uuid().parse(req.params.id);
      const receipt = await receiptFor(db, id, viewer.personId);
      ensure(receipt, 404, 'Comprovante não encontrado.');
      return reply
        .header('Cache-Control', 'private, no-store')
        .header('Content-Disposition', `attachment; filename="comprovante-inscricao-${id}.pdf"`)
        .type('application/pdf')
        .send(await renderReceipt(receipt));
    },
  );

  const resend = async (client: PoolClient, receipt: Receipt, ctx: Parameters<typeof audit>[1]) => {
    ensure(
      config.EVENT_RECEIPT_EMAIL,
      503,
      'O envio de comprovantes por e-mail não está habilitado.',
    );
    ensure(
      receipt.email && z.email().safeParse(receipt.email).success,
      409,
      'O participante precisa de um e-mail de acesso verificado.',
    );
    const queued = await client.query(
      `INSERT INTO event_receipt_deliveries(registration_id) VALUES($1)
       ON CONFLICT(registration_id) DO UPDATE SET status='pending',updated_at=now()
       WHERE event_receipt_deliveries.status NOT IN ('pending','sending') AND event_receipt_deliveries.updated_at<=now()-interval '1 minute'`,
      [receipt.id],
    );
    ensure(queued.rowCount, 409, 'O comprovante já está na fila ou foi processado recentemente.');
    await audit(client, ctx, 'registration.receipt_resend_requested', 'registration', receipt.id, {
      eventId: receipt.event_id,
    });
    return { status: 'pending' };
  };
  app.post<{ Params: { id: string } }>(
    '/api/minhas-inscricoes/:id/comprovante/reenviar',
    async (req) => {
      const id = z.uuid().parse(req.params.id);
      return transaction(db, async (client) => {
        const viewer = await signedIn(client, req.cookies[SESSION_COOKIE], true);
        const receipt = await receiptFor(client, id, viewer.personId);
        ensure(receipt, 404, 'Comprovante não encontrado.');
        return resend(client, receipt, {
          personId: viewer.personId,
          membershipId: null,
          organizationId: receipt.organization_id,
        });
      });
    },
  );
  app.post<{ Params: { id: string } }>('/api/inscricoes/:id/comprovante/reenviar', async (req) => {
    const id = z.uuid().parse(req.params.id);
    return mutate(db, req, async (client, ctx) => {
      const receipt = await receiptFor(client, id);
      ensure(receipt, 404, 'Comprovante não encontrado.');
      assertScope(ctx, receipt.organization_id, receipt.sector_id);
      return resend(client, receipt, ctx);
    });
  });

  if (config.EVENT_RECEIPT_EMAIL) {
    const send = receiptMailer(config);
    let running: Promise<boolean> | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    app.addHook('onListen', async () => {
      timer = setInterval(() => {
        if (running) return;
        running = deliverNextReceipt(db, send);
        void running
          .catch(() => app.log.warn('Falha ao processar a fila de comprovantes.'))
          .finally(() => {
            running = undefined;
          });
      }, 10000);
      timer.unref();
    });
    app.addHook('onClose', async () => {
      clearInterval(timer);
      await running?.catch(() => {});
    });
  }
}
