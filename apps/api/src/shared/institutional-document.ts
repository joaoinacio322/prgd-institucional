import PDFDocument from 'pdfkit';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
export const documentAsset = (name: string) =>
  resolve(process.cwd(), 'scripts/assets/documentos', name);
export const atiLogoAvailable = () => existsSync(documentAsset('ati-logo.png'));
export const documentDate = (value: Date | string) =>
  new Date(value).toLocaleString('pt-BR', {
    timeZone: 'America/Recife',
    dateStyle: 'short',
    timeStyle: 'short',
  });
export const displayValue = (value: unknown) =>
  value === null || value === undefined || value === '' ? 'Não informado' : String(value);
export function documentBrandHtml() {
  const grgd = readFileSync(documentAsset('grgd-logo.png')).toString('base64');
  const ati = atiLogoAvailable()
    ? `<img alt="ATI" src="data:image/png;base64,${readFileSync(documentAsset('ati-logo.png')).toString('base64')}">`
    : '<span class="institutional-ati">ATI<br><small>Agência Estadual de Tecnologia da Informação</small></span>';
  return `<div class="institutional-logos">${ati}<img alt="GRGD" src="data:image/png;base64,${grgd}"></div>`;
}
export const documentBrandCss = `.institutional-logos{display:flex;align-items:center;justify-content:space-between;gap:24px;margin-bottom:12px}.institutional-logos img{width:140px;height:64px;object-fit:contain}.institutional-ati{font-size:24px;font-weight:bold}.institutional-ati small{display:block;font-size:10px;font-weight:normal}`;
export type DocumentMeta = {
  title: string;
  emissionId: string;
  emittedBy: string;
  emittedAt?: Date;
  filters?: string[];
  layout?: 'portrait' | 'landscape';
};
/** Renderer comum, com fontes incorporadas, marcas locais e paginação independente do navegador. */
export class InstitutionalDocument {
  doc: PDFKit.PDFDocument;
  constructor(public meta: DocumentMeta) {
    this.doc = new PDFDocument({
      size: 'A4',
      layout: meta.layout ?? 'landscape',
      bufferPages: true,
      margins: { top: 112, bottom: 52, left: 36, right: 36 },
      info: {
        Title: meta.title,
        Author: 'ATI / GRGD — PRGD',
        Subject: 'Documento institucional',
        Creator: 'PRGD',
      },
    });
    this.doc.registerFont('Regular', documentAsset('DejaVuSans.ttf'));
    this.doc.registerFont('Bold', documentAsset('DejaVuSans-Bold.ttf'));
    this.doc.font('Regular').fontSize(9).fillColor('#233449');
  }
  ensure(height: number) {
    if (this.doc.y + height > this.doc.page.height - 52) this.doc.addPage();
  }
  heading(text: string) {
    this.ensure(45);
    this.doc
      .font('Bold')
      .fontSize(12)
      .fillColor('#084c94')
      .text(text, 36, this.doc.y, { width: this.doc.page.width - 72 });
    this.doc.moveDown(0.5);
  }
  paragraph(text: string) {
    this.doc
      .font('Regular')
      .fontSize(9)
      .fillColor('#233449')
      .text(text, 36, this.doc.y, { width: this.doc.page.width - 72, lineGap: 2 });
    this.doc.moveDown(0.6);
  }
  table(headers: string[], rows: unknown[][], widths: number[]) {
    const doc = this.doc,
      left = 36,
      line = 12,
      pad = 5;
    const wrap = (value: unknown, width: number, bold = false) => {
      doc.font(bold ? 'Bold' : 'Regular').fontSize(8);
      const lines: string[] = [];
      for (const paragraph of displayValue(value).split('\n')) {
        let current = '';
        for (const token of paragraph.split(/(\s+)/)) {
          if (doc.widthOfString(current + token) <= width - 2 * pad) {
            current += token;
            continue;
          }
          if (current.trim()) lines.push(current.trimEnd());
          current = token.trimStart();
          if (doc.widthOfString(current) > width - 2 * pad) {
            let piece = '';
            for (const char of current) {
              if (piece && doc.widthOfString(piece + char) > width - 2 * pad) {
                lines.push(piece);
                piece = '';
              }
              piece += char;
            }
            current = piece;
          }
        }
        lines.push(current.trimEnd());
      }
      return lines;
    };
    const draw = (cells: string[][], count: number, header = false) => {
      const y = doc.y,
        h = count * line + 2 * pad;
      let x = left;
      for (let i = 0; i < widths.length; i++) {
        doc.rect(x, y, widths[i], h).fillAndStroke(header ? '#edf3fa' : '#ffffff', '#d7dfe9');
        doc
          .font(header ? 'Bold' : 'Regular')
          .fontSize(8)
          .fillColor('#233449');
        for (const [j, lineText] of (cells[i] ?? []).entries())
          doc.text(lineText, x + pad, y + pad + j * line, { lineBreak: false });
        x += widths[i];
      }
      doc.y = y + h;
    };
    const heads = headers.map((h, i) => wrap(h, widths[i], true)),
      headCount = Math.max(...heads.map((x) => x.length));
    const header = () => {
      this.ensure(headCount * line + 2 * pad + 24);
      draw(heads, headCount, true);
    };
    header();
    for (const row of rows) {
      const cells = widths.map((w, i) => wrap(row[i], w));
      let remaining = Math.max(...cells.map((c) => c.length));
      const totalBodyLines = Math.floor(
        (doc.page.height - 112 - 52 - (headCount * line + 2 * pad) - 2 * pad) / line,
      );
      if (
        remaining <= totalBodyLines &&
        doc.y + remaining * line + 2 * pad > doc.page.height - 52
      ) {
        doc.addPage();
        header();
      }
      while (remaining > 0) {
        let count = Math.floor((doc.page.height - 52 - doc.y - 2 * pad) / line);
        if (count < 1) {
          doc.addPage();
          header();
          count = Math.floor((doc.page.height - 52 - doc.y - 2 * pad) / line);
        }
        count = Math.min(count, remaining);
        draw(
          cells.map((c) => c.splice(0, count)),
          count,
        );
        remaining -= count;
      }
    }
    doc.moveDown(0.8);
  }
  async finish() {
    const doc = this.doc,
      range = doc.bufferedPageRange(),
      at = this.meta.emittedAt ?? new Date();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const bottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const w = doc.page.width,
        h = doc.page.height;
      if (atiLogoAvailable())
        doc.image(documentAsset('ati-logo.png'), 36, 20, {
          fit: [120, 50],
          valign: 'center',
        });
      else {
        doc
          .font('Bold')
          .fontSize(21)
          .fillColor('#084c94')
          .text('ATI', 36, 22, { lineBreak: false });
        doc
          .font('Regular')
          .fontSize(6)
          .text('Agência Estadual de Tecnologia da Informação', 36, 48, {
            width: 145,
            lineBreak: false,
          });
      }
      doc.image(documentAsset('grgd-logo.png'), w - 158, 17, {
        fit: [122, 58],
        align: 'right',
        valign: 'center',
      });
      doc
        .font('Bold')
        .fontSize(14)
        .fillColor('#084c94')
        .text(this.meta.title, 182, 27, { width: w - 364, align: 'center', lineBreak: false });
      doc
        .font('Regular')
        .fontSize(8)
        .fillColor('#52657d')
        .text('PRGD · ATI / GRGD', 182, 51, { width: w - 364, align: 'center', lineBreak: false });
      doc
        .fontSize(7)
        .text(`Emitido em ${documentDate(at)} (Recife) · ${this.meta.emittedBy}`, 36, 81, {
          width: w - 72,
          lineBreak: false,
        });
      doc
        .moveTo(36, 99)
        .lineTo(w - 36, 99)
        .lineWidth(1)
        .strokeColor('#084c94')
        .stroke();
      doc
        .moveTo(36, h - 39)
        .lineTo(w - 36, h - 39)
        .strokeColor('#d7dfe9')
        .stroke();
      doc
        .font('Regular')
        .fontSize(7)
        .fillColor('#52657d')
        .text('PRGD · Emissão ' + this.meta.emissionId, 36, h - 30, { lineBreak: false });
      doc.text(`Página ${i - range.start + 1} de ${range.count}`, w - 150, h - 30, {
        width: 114,
        align: 'right',
        lineBreak: false,
      });
      if (!atiLogoAvailable())
        doc
          .fontSize(6)
          .fillColor('#9a4e00')
          .text('Modelo em conferência: arquivo oficial da marca ATI pendente.', 36, h - 18, {
            lineBreak: false,
          });
      doc.page.margins.bottom = bottom;
    }
    return new Promise<Buffer>((resolve, reject) => {
      const parts: Buffer[] = [];
      doc.on('data', (b) => parts.push(b));
      doc.once('error', reject);
      doc.once('end', () => resolve(Buffer.concat(parts)));
      doc.end();
    });
  }
}
