import { readFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

/**
 * A PDF with no text layer (one page that is only a picture), made from the bundled sample contract:
 * page 1 is rendered to pixels and wrapped in a bare PDF. Used to test OCR of scanned contracts.
 * `textPage`: lines for a second, ordinary text page (a "mixed" PDF: scanned page, then text).
 */
export async function scannedSamplePdf(opts: { textPage?: string[] } = {}): Promise<Buffer> {
  const { PDFParse } = await import('pdf-parse');
  const sharp = (await import('sharp')).default;
  const parser = new PDFParse({ data: new Uint8Array(readFileSync(path.join(__dirname, '..', 'assets', 'sample-contract.pdf'))) });
  try {
    const shot = await parser.getScreenshot({ partial: [1], scale: 2, imageBuffer: true, imageDataUrl: false });
    const { data, info } = await sharp(Buffer.from(shot.pages[0].data)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return buildPdf(deflateSync(data), info.width, info.height, opts.textPage);
  } finally {
    await parser.destroy();
  }
}

const pdfText = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);

/** Page 1: the image, sized at 144 dpi. Page 2 (optional): the lines in Helvetica. */
function buildPdf(rgb: Buffer, w: number, h: number, textPage?: string[]): Buffer {
  const pw = (w * 72) / 144;
  const ph = (h * 72) / 144;
  const imageContent = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
  const textContent = textPage
    ? `BT /F1 12 Tf 50 ${ph - 60} Td 16 TL ${textPage.map((l) => `(${pdfText(l)}) Tj T*`).join(' ')} ET`
    : '';
  const kids = textPage ? '[3 0 R 6 0 R]' : '[3 0 R]';
  const objs: Buffer[] = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from(`<< /Type /Pages /Kids ${kids} /Count ${textPage ? 2 : 1} >>`),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`),
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${rgb.length} >>\nstream\n`),
      rgb,
      Buffer.from('\nendstream'),
    ]),
    Buffer.from(`<< /Length ${imageContent.length} >>\nstream\n${imageContent}\nendstream`),
  ];
  if (textPage) {
    objs.push(
      Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /Font << /F1 8 0 R >> >> /Contents 7 0 R >>`),
      Buffer.from(`<< /Length ${Buffer.byteLength(textContent)} >>\nstream\n${textContent}\nendstream`),
      Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
    );
  }
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n')];
  const offsets: number[] = [];
  let at = parts[0].length;
  objs.forEach((o, i) => {
    offsets.push(at);
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from('\nendobj\n')]);
    parts.push(b);
    at += b.length;
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`));
  return Buffer.concat(parts);
}
