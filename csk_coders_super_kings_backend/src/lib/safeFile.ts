import type { Response } from 'express';

/**
 * Sending a stored file back to a browser without ever letting it run as a page on our origin.
 * The type is checked again here (uploads already check the file's own bytes): only these types are served as
 * themselves; anything else, or anything an upload path might one day let through (HTML, SVG, scripts), goes out as
 * an opaque download. Images also get a CSP that forbids scripts and sandboxes the document.
 */
const SERVED_AS_IS = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);
const IMAGES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export const safeMime = (mime: string | null | undefined, fallback = 'application/octet-stream') => {
  const m = (mime ?? '').split(';')[0].trim().toLowerCase();
  return SERVED_AS_IS.has(m) ? m : fallback;
};

export function sendStoredFile(
  res: Response,
  file: { data: Buffer; mime: string | null | undefined; fileName: string },
  opts: { download: boolean; fallbackMime?: string },
) {
  const mime = safeMime(file.mime, opts.fallbackMime);
  // A type we do not recognise is never shown in the browser, only saved.
  const attachment = opts.download || !SERVED_AS_IS.has(mime);
  const ascii = file.fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Length', String(file.data.length));
  res.setHeader(
    'Content-Disposition',
    `${attachment ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // PDFs keep the browser's own viewer (a sandbox policy stops Chrome from showing them); everything else is locked down.
  if (mime !== 'application/pdf') {
    res.setHeader('Content-Security-Policy', IMAGES.has(mime) ? "default-src 'none'; style-src 'unsafe-inline'; sandbox" : "default-src 'none'; sandbox");
  }
  res.end(file.data);
}
