import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
/** Lê o artefato PDF efetivamente emitido, incluindo todas as páginas. */
export async function pdfText(buffer: Buffer) {
  const task = getDocument({
    data: new Uint8Array(buffer),
    disableFontFace: true,
    useSystemFonts: false,
  });
  const doc = await task.promise;
  try {
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      pages.push(content.items.map((i) => ('str' in i ? i.str : '')).join(' '));
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
