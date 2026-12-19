import os from 'node:os';
import { env } from '../../config/env';
import { DOCX_MIME, type ContractDocMime } from '../../middleware/upload';

/** Under this many characters a page, a PDF is taken to be a scan with no text layer. */
const MIN_CHARS_PER_PAGE = 40;
/** Word files have no pages; their text is cut into pieces of about this size. */
const WORD_PAGE_CHARS = 3000;

export type Progress = (p: { stage: 'READING_TEXT' | 'OCR'; page: number; pages: number | null }) => Promise<void>;

/** Why a file could not be read, in words the screen shows as they are. */
export class UnreadableError extends Error {}

export interface DocumentText {
  pages: string[];
  /** What the screen previews: the file itself (PDF, image) or the text (Word). */
  preview: { kind: 'pdf' | 'image' } | { kind: 'text'; pages: string[] };
}

/** At most this many pages are read (a contract longer than this keeps its first pages). */
const MAX_PDF_PAGES = 60;

/** A scanned PDF has its first this-many pages read with OCR (about 3-5 s a page). */
export const MAX_OCR_PAGES = 10;
/** Pages are rendered at this scale for OCR: sharp enough for Tesseract, small enough to be quick. */
const OCR_SCALE = 2;

const textChars = (pages: string[]) => pages.reduce((n, p) => n + p.replace(/\s/g, '').length, 0);

/**
 * Reads the text in these images with one Tesseract worker. The English language data is downloaded
 * once and cached in the temp folder, unless TESSERACT_LANG_PATH points at a local copy (for servers
 * with no internet). Throws when Tesseract can't run; returns '' for a page with no text.
 */
export async function ocrImages(images: Buffer[], progress: Progress): Promise<string[]> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    cachePath: os.tmpdir(),
    ...(env.TESSERACT_LANG_PATH ? { langPath: env.TESSERACT_LANG_PATH } : {}),
  });
  try {
    const out: string[] = [];
    for (let i = 0; i < images.length; i++) {
      await progress({ stage: 'OCR', page: i + 1, pages: images.length });
      out.push((await worker.recognize(images[i])).data.text);
    }
    return out;
  } finally {
    await worker.terminate();
  }
}

type PdfParser = {
  getInfo: () => Promise<{ total: number }>;
  getText: (p: { partial: number[] }) => Promise<{ pages: { num: number; text: string }[] }>;
  getScreenshot: (p: { partial: number[]; scale: number; imageBuffer: boolean; imageDataUrl: boolean }) => Promise<{
    pages: { pageNumber: number; data: Uint8Array }[];
  }>;
  destroy: () => Promise<void>;
};

async function readPdf(buf: Buffer, progress: Progress): Promise<string[]> {
  const pages: string[] = [];
  const unreadable = "We couldn't open this PDF. It may be damaged or password-protected.";
  const scanned = "We couldn't read this scanned PDF. Try a sharper scan, or enter the terms by hand.";
  let parser: PdfParser | null = null;
  try {
    let total = 0;
    try {
      const { PDFParse } = await import('pdf-parse');
      parser = new PDFParse({ data: new Uint8Array(buf) }) as unknown as PdfParser;
      total = Math.min((await parser.getInfo()).total, MAX_PDF_PAGES);
      // One page at a time, so the screen can say "Reading page 3 of 8".
      for (let i = 1; i <= total; i++) {
        const result = await parser.getText({ partial: [i] });
        pages.push(result.pages.find((p) => p.num === i)?.text ?? '');
        await progress({ stage: 'READING_TEXT', page: i, pages: total });
      }
    } catch {
      throw new UnreadableError(unreadable);
    }
    if (pages.length === 0) throw new UnreadableError(unreadable);
    // Scanned pages (no text layer), wherever they are: even when other pages have plenty of text, a scanned
    // page can hold the terms. Up to MAX_OCR_PAGES of them are rendered to images and read with OCR.
    const scannedPages = pages
      .map((t, i) => (t.replace(/\s/g, '').length < MIN_CHARS_PER_PAGE ? i : -1))
      .filter((i) => i >= 0)
      .slice(0, MAX_OCR_PAGES);
    if (scannedPages.length === 0) return pages;
    let ocrText: string[];
    try {
      const images: Buffer[] = [];
      for (const i of scannedPages) {
        const shot = await parser.getScreenshot({ partial: [i + 1], scale: OCR_SCALE, imageBuffer: true, imageDataUrl: false });
        const page = shot.pages.find((p) => p.pageNumber === i + 1) ?? shot.pages[0];
        images.push(Buffer.from(page?.data ?? new Uint8Array()));
      }
      ocrText = await ocrImages(images, progress);
    } catch {
      // OCR couldn't run (e.g. no language data offline): a PDF whose text layer is enough on its own is
      // still read as before; only a real scan is refused.
      if (textChars(pages) >= MIN_CHARS_PER_PAGE * pages.length) return pages;
      throw new UnreadableError(scanned);
    }
    // Every page is kept. A short page (a scan, or just a signature line) takes the OCR text only when OCR
    // found more than the page's own text layer.
    const merged = [...pages];
    scannedPages.forEach((pageIndex, k) => {
      const ocr = ocrText[k] ?? '';
      if (textChars([ocr]) > textChars([merged[pageIndex]])) merged[pageIndex] = ocr;
    });
    if (textChars(merged) < MIN_CHARS_PER_PAGE) throw new UnreadableError(scanned);
    return merged;
  } finally {
    await parser?.destroy().catch(() => undefined);
  }
}

/** Splits Word text into pieces of about WORD_PAGE_CHARS, at paragraph breaks where possible. */
export function splitText(text: string, size = WORD_PAGE_CHARS): string[] {
  const paragraphs = text.split(/\n{2,}/);
  const pages: string[] = [];
  let current = '';
  for (const p of paragraphs) {
    if (current && current.length + p.length > size) {
      pages.push(current);
      current = '';
    }
    current = current ? `${current}\n\n${p}` : p;
    while (current.length > size * 1.5) {
      pages.push(current.slice(0, size));
      current = current.slice(size);
    }
  }
  if (current.trim()) pages.push(current);
  return pages;
}

async function readWord(buf: Buffer, progress: Progress): Promise<string[]> {
  let text: string;
  try {
    const mammoth = await import('mammoth');
    text = (await mammoth.extractRawText({ buffer: buf })).value;
  } catch {
    throw new UnreadableError("We couldn't open this Word file. It may be damaged or password-protected.");
  }
  if (text.replace(/\s/g, '').length < MIN_CHARS_PER_PAGE) throw new UnreadableError('This Word file has no text to read.');
  const pages = splitText(text);
  await progress({ stage: 'READING_TEXT', page: pages.length, pages: pages.length });
  return pages;
}

async function readImage(buf: Buffer, progress: Progress): Promise<string[]> {
  let text = '';
  try {
    [text = ''] = await ocrImages([buf], progress);
  } catch {
    throw new UnreadableError("We couldn't read this scan. Try a sharper photo, or enter the terms by hand.");
  }
  if (text.replace(/\s/g, '').length < MIN_CHARS_PER_PAGE) {
    throw new UnreadableError("We couldn't find any text in this image. Try a sharper photo, or enter the terms by hand.");
  }
  return [text];
}

/** The text of each page of a contract. Throws UnreadableError with a message for the screen. */
export async function readDocument(buf: Buffer, mime: ContractDocMime, progress: Progress): Promise<DocumentText> {
  if (mime === 'application/pdf') return { pages: await readPdf(buf, progress), preview: { kind: 'pdf' } };
  if (mime === DOCX_MIME) {
    const pages = await readWord(buf, progress);
    return { pages, preview: { kind: 'text', pages: pages.slice(0, 3).map((p) => p.slice(0, 4000)) } };
  }
  return { pages: await readImage(buf, progress), preview: { kind: 'image' } };
}
