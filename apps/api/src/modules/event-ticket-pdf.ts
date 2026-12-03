import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { documentAsset } from '../shared/institutional-document.js';

export type TicketPdfData = {
  title: string;
  name: string;
  id: string;
  location: string;
  address: string | null;
  cover: string | null;
  days: { startsAt: string; endsAt: string | null }[];
  code: string;
};

const recifeDate = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
});
const recifeTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Recife',
  hour: '2-digit',
  minute: '2-digit',
});
const navy = '#132c48';
const blue = '#1353ae';
const muted = '#5e748c';
const line = '#dce6f1';
const pageWidth = 420;
const left = 29;
const contentWidth = pageWidth - left * 2;

/** Um ingresso por página, com fonte incorporada e QR que também pode ser lido no PDF. */
export async function renderTicketPdf(ticket: TicketPdfData): Promise<Buffer> {
  const measure = new PDFDocument({ size: [pageWidth, 950], margin: 0 });
  measure.registerFont('Regular', documentAsset('DejaVuSans.ttf'));
  measure.registerFont('Bold', documentAsset('DejaVuSans-Bold.ttf'));
  const titleHeight = measure
    .font('Bold')
    .fontSize(18)
    .heightOfString(ticket.title, { width: contentWidth - 10 });
  const nameHeight = measure.font('Bold').fontSize(12).heightOfString(ticket.name, { width: 166 });
  const venueHeight = ticket.location
    ? measure
        .font('Bold')
        .fontSize(10.5)
        .heightOfString(ticket.location, { width: contentWidth - 18 })
    : 0;
  const addressHeight = ticket.address
    ? measure
        .font('Regular')
        .fontSize(9)
        .heightOfString(ticket.address, { width: contentWidth - 18 })
    : 0;
  const scheduleHeight = ticket.days.length * 21;
  const topHeight = ticket.cover ? 137 : 105;
  const summaryHeight =
    43 +
    titleHeight +
    20 +
    scheduleHeight +
    (ticket.location ? 28 + venueHeight + addressHeight : 0) +
    19;
  const holderHeight = Math.max(248, 218 + nameHeight);
  const height = Math.max(620, topHeight + summaryHeight + holderHeight + 45);
  measure.end();
  const render = new PDFDocument({
    size: [pageWidth, height],
    margin: 0,
    info: {
      Title: 'Ingresso digital · ' + ticket.title,
      Author: 'ATI / GRGD — PRGD',
      Creator: 'PRGD',
    },
  });
  render.registerFont('Regular', documentAsset('DejaVuSans.ttf'));
  render.registerFont('Bold', documentAsset('DejaVuSans-Bold.ttf'));
  render.rect(0, 0, pageWidth, height).fill('#eaf1f8');
  render.roundedRect(9, 9, pageWidth - 18, height - 18, 15).fill('#ffffff');
  render.save();
  render.roundedRect(9, 9, pageWidth - 18, topHeight - 9, 15).clip();
  render.rect(9, 9, pageWidth - 18, topHeight - 9).fill('#0c3765');
  if (ticket.cover) {
    try {
      const cover = Buffer.from(ticket.cover.slice(ticket.cover.indexOf(',') + 1), 'base64');
      const png = await sharp(cover)
        .resize({ width: 1100, height: 350, fit: 'contain', background: '#ffffff' })
        .png()
        .toBuffer();
      render.image(png, 9, 9, {
        fit: [pageWidth - 18, topHeight - 9],
        align: 'center',
        valign: 'center',
      });
    } catch {
      // A imagem não impede a emissão do ingresso; o cabeçalho institucional continua legível.
    }
  } else {
    render.save().strokeColor('#3b8db4').lineWidth(1.4);
    for (let i = 0; i < 7; i++) render.circle(350, 22, 32 + 18 * i).stroke();
    render.restore();
    render.font('Bold').fontSize(20).fillColor('#ffffff').text('PRGD', left, 42);
    render
      .font('Regular')
      .fontSize(8)
      .fillColor('#d5ebf6')
      .text('Plataforma de Relacionamento do Governo Digital', left, 70, { width: 240 });
  }
  render.restore();

  let y = topHeight + 15;
  render.font('Bold').fontSize(9).fillColor(blue).text('INGRESSO DIGITAL', left, y);
  y += 23;
  render
    .font('Bold')
    .fontSize(18)
    .fillColor(navy)
    .text(ticket.title, left, y, { width: contentWidth - 10 });
  y += titleHeight + 19;
  render.font('Bold').fontSize(9).fillColor(muted).text('DATA E HORÁRIO · RECIFE', left, y);
  y += 19;
  for (const day of ticket.days) {
    const label = `${recifeDate.format(new Date(day.startsAt))} · ${recifeTime.format(new Date(day.startsAt))}${day.endsAt ? ' às ' + recifeTime.format(new Date(day.endsAt)) : ''}`;
    render
      .font('Regular')
      .fontSize(9.2)
      .fillColor(navy)
      .text(label, left, y, { width: contentWidth });
    y += 21;
  }
  if (ticket.location) {
    y += 8;
    render.font('Bold').fontSize(9).fillColor(muted).text('LOCAL', left, y);
    y += 19;
    render
      .font('Bold')
      .fontSize(10.5)
      .fillColor(navy)
      .text(ticket.location, left, y, { width: contentWidth - 18 });
    y += venueHeight + 4;
    if (ticket.address) {
      render
        .font('Regular')
        .fontSize(9)
        .fillColor(muted)
        .text(ticket.address, left, y, { width: contentWidth - 18 });
      y += addressHeight;
    }
  }
  y += 19;
  render
    .save()
    .strokeColor(line)
    .dash(4, { space: 3 })
    .moveTo(20, y)
    .lineTo(pageWidth - 20, y)
    .stroke()
    .restore();
  render.circle(9, y, 9).fill('#eaf1f8');
  render.circle(pageWidth - 9, y, 9).fill('#eaf1f8');
  y += 18;
  render.font('Bold').fontSize(9).fillColor(blue).text('TITULAR', left, y);
  y += 19;
  render
    .font('Bold')
    .fontSize(12)
    .fillColor(navy)
    .text(ticket.name, left, y, { width: contentWidth });
  y += Math.max(24, nameHeight + 10);
  render
    .font('Regular')
    .fontSize(8)
    .fillColor(muted)
    .text('Inscrição confirmada · Identificação individual', left, y, { width: contentWidth });
  y += 18;
  const qr = await QRCode.toBuffer(ticket.code, {
    type: 'png',
    width: 512,
    margin: 4,
    errorCorrectionLevel: 'M',
  });
  render.roundedRect(left, y, 153, 153, 8).fillAndStroke('#ffffff', line);
  render.image(qr, left + 5, y + 5, { width: 143, height: 143 });
  render
    .font('Bold')
    .fontSize(8)
    .fillColor(muted)
    .text('Nº DA INSCRIÇÃO', 196, y + 16, { width: 178 });
  render
    .font('Regular')
    .fontSize(9)
    .fillColor(navy)
    .text(ticket.id, 196, y + 37, { width: 175 });
  render
    .font('Bold')
    .fontSize(8)
    .fillColor(muted)
    .text('CÓDIGO DO INGRESSO', 196, y + 93, { width: 178 });
  render
    .font('Regular')
    .fontSize(8.2)
    .fillColor(navy)
    .text(ticket.code, 196, y + 112, { width: 175 });
  const footerY = height - 47;
  render.image(documentAsset('grgd-logo.png'), left, footerY, { fit: [71, 28] });
  render
    .font('Regular')
    .fontSize(7)
    .fillColor(muted)
    .text('ATI-PE  ·  Plataforma PRGD', 111, footerY + 9, { width: 265, align: 'right' });
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    render.on('data', (chunk: Buffer) => chunks.push(chunk));
    render.on('end', () => resolve(Buffer.concat(chunks)));
    render.on('error', reject);
    render.end();
  });
}
