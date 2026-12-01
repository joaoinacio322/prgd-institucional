import { randomUUID } from 'node:crypto';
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
import { InstitutionalDocument, documentDate } from '../shared/institutional-document.js';
import { smtpTransport } from '../shared/smtp.js';
import { mutate } from './catalogs.js';
import { scheduledDays, type EventScheduleRecord } from './event-schedule.js';
import { ticketCode } from './event-credentialing.js';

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
  ticket_credential: string | null;
  full_name: string;
  created_at: Date;
  email: string | null;
};
async function receiptFor(db: Pool | PoolClient, id: string, owner?: string) {
  const {
    rows: [receipt],
  } = await db.query<Receipt>(
    `SELECT r.id,r.event_id,r.organization_id,r.sector_id,r.created_at,t.person_id,p.full_name,
      e.title,e.location,e.venue_address,e.starts_at,e.ends_at,e.day_schedule,e.additional_days,e.cover_image,
      CASE WHEN e.ticket_check_in_enabled THEN r.ticket_credential END AS ticket_credential,
      (SELECT COALESCE(g.verified_email,i.institutional_email,w.email)
       FROM identities i JOIN access_accounts a ON a.person_id=i.person_id AND a.status='active'
       LEFT JOIN google_profiles g ON g.identity_id=i.id
       LEFT JOIN password_accounts w ON w.identity_id=i.id AND w.invitation_expires_at IS NULL
       WHERE p.active AND i.person_id=t.person_id AND i.active AND COALESCE(g.verified_email,i.institutional_email,w.email) IS NOT NULL
       ORDER BY g.last_login_at DESC NULLS LAST, i.id LIMIT 1) AS email
     FROM registrations r JOIN participants t ON t.id=r.participant_id JOIN people p ON p.id=t.person_id
     JOIN events e ON e.id=r.event_id
     WHERE r.id=$1 AND ($2::uuid IS NULL OR t.person_id=$2) AND r.status='confirmed' AND e.status NOT IN ('draft','cancelled')`,
    [id, owner ?? null],
  );
  return receipt;
}

async function renderReceipt(receipt: Receipt) {
  const pdf = new InstitutionalDocument({
    title: 'Comprovante de inscrição · Ingresso digital',
    emissionId: randomUUID(),
    emittedBy: 'Plataforma PRGD',
    layout: 'portrait',
  });
  const doc = pdf.doc;
  const width = doc.page.width - 72;
  doc.rect(36, doc.y, width, 5).fill('#0d665c');
  doc.y += 18;
  doc.font('Bold').fontSize(20).fillColor('#133349').text(receipt.title, 36, doc.y, { width });
  doc.moveDown(0.6);
  pdf.paragraph('Inscrição confirmada para ' + receipt.full_name);
  pdf.paragraph('Identificação da inscrição: ' + receipt.id);
  pdf.paragraph('Inscrição realizada em ' + documentDate(receipt.created_at) + ' (Recife)');
  if (receipt.location) pdf.paragraph('Local: ' + receipt.location);
  if (receipt.venue_address) pdf.paragraph(receipt.venue_address);
  pdf.heading('Datas e horários de Recife');
  for (const day of scheduledDays(receipt)) {
    const end = day.endsAt
      ? new Date(day.endsAt).toLocaleTimeString('pt-BR', {
          timeZone: 'America/Recife',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';
    pdf.paragraph(documentDate(day.startsAt) + (end ? ' até ' + end : ''));
  }
  if (receipt.ticket_credential) {
    const code = ticketCode(receipt.ticket_credential);
    const image = await QRCode.toBuffer(code, { width: 384, margin: 4 });
    pdf.ensure(182);
    doc.save().strokeColor('#a2b8ba').dash(4).moveTo(36, doc.y).lineTo(36 + width, doc.y).stroke().restore();
    doc.y += 12;
    const top = doc.y;
    doc.image(image, 36, top, { width: 126 });
    doc.font('Bold').fontSize(12).fillColor('#0d665c').text('Credencial individual', 178, top + 17, { width: width - 142 });
    doc.font('Regular').fontSize(9).fillColor('#233449').text('Apresente o QR Code à organização do evento.', { width: width - 142 });
    doc.moveDown(0.5);
    doc.text(code, { width: width - 142 });
    doc.y = top + 132;
  }
  return pdf.finish();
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
  app.get<{ Params: { id: string } }>('/api/minhas-inscricoes/:id/comprovante/dados', async (req, reply) => {
    const viewer = await signedIn(db, req.cookies[SESSION_COOKIE]);
    const receipt = await receiptFor(db, z.uuid().parse(req.params.id), viewer.personId);
    ensure(receipt, 404, 'Comprovante não encontrado.');
    const code = receipt.ticket_credential ? ticketCode(receipt.ticket_credential) : null;
    reply.header('Cache-Control', 'private, no-store');
    return {
      title: receipt.title,
      name: receipt.full_name,
      id: receipt.id,
      location: receipt.location,
      address: receipt.venue_address,
      cover: receipt.cover_image,
      days: scheduledDays(receipt),
      credential: code ? { code, qr: await QRCode.toDataURL(code, { width: 384, margin: 4 }) } : null,
    };
  });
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
