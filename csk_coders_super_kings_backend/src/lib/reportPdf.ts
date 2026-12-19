import { existsSync } from 'fs';
import { logger } from './logger';
import { simplePdf } from './pdf';

/**
 * HTML -> PDF with Puppeteer (headless Chrome), so the PDF looks like the page.
 * Uses puppeteer-core with the Chrome / Edge installed on the machine (or PUPPETEER_EXECUTABLE_PATH), or the full
 * `puppeteer` package when that is installed instead. Without a browser (and always in tests, unless REPORT_PDF_ENGINE=puppeteer), a plain
 * one-page PDF with the same numbers is made instead, so downloads and emailed reports never fail.
 */
type Browser = {
  newPage(): Promise<{
    setContent(html: string, o: { waitUntil: string }): Promise<unknown>;
    pdf(o: Record<string, unknown>): Promise<Uint8Array>;
  }>;
  close(): Promise<void>;
};
type PuppeteerLike = { launch(o: Record<string, unknown>): Promise<Browser> };

// A variable module name keeps TypeScript from needing the package at build time
const load = async (name: string): Promise<PuppeteerLike | null> => {
  try {
    const mod = await import(name);
    return (mod.default ?? mod) as PuppeteerLike;
  } catch {
    return null;
  }
};

/** Where Chrome, Edge or Chromium usually live, for puppeteer-core (which brings no browser of its own). */
const BROWSER_PATHS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

/** PUPPETEER_EXECUTABLE_PATH when set, else the first browser installed in a usual place. */
export function findBrowser(): string | undefined {
  const fromEnv = process.env.PUPPETEER_EXECUTABLE_PATH;
  if (fromEnv) return existsSync(fromEnv) ? fromEnv : undefined;
  return BROWSER_PATHS.find((p) => existsSync(p));
}

let warned = false;

async function puppeteer(): Promise<{ lib: PuppeteerLike; executablePath?: string } | null> {
  const engine = process.env.REPORT_PDF_ENGINE;
  if (engine === 'basic') return null;
  if (process.env.NODE_ENV === 'test' && engine !== 'puppeteer') return null;
  const full = await load('puppeteer');
  if (full) return { lib: full, executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined };
  const core = await load('puppeteer-core');
  const executablePath = findBrowser();
  if (core && executablePath) return { lib: core, executablePath };
  if (!warned) {
    warned = true;
    logger.info('No browser for Puppeteer (set PUPPETEER_EXECUTABLE_PATH): report PDFs use the plain built-in layout');
  }
  return null;
}

export interface PdfResult {
  pdf: Buffer;
  engine: 'puppeteer' | 'basic';
}

/** `fallback` is the plain-text version (title and up to ~30 lines) used when Chrome is not available. */
export async function renderPdf(html: string, fallback: { title: string; lines: string[] }): Promise<PdfResult> {
  const p = await puppeteer();
  if (p) {
    let browser: Browser | undefined;
    try {
      browser = await p.lib.launch({ headless: true, executablePath: p.executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
      const page = await browser.newPage();
      // The HTML is built by us from escaped data and loads nothing from the network
      await page.setContent(html, { waitUntil: 'load' });
      const pdf = await page.pdf({ format: 'A4', printBackground: true, margin: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' } });
      return { pdf: Buffer.from(pdf), engine: 'puppeteer' };
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'Puppeteer PDF failed; using the plain layout');
    } finally {
      await browser?.close().catch(() => undefined);
    }
  }
  return { pdf: simplePdf(fallback.title, fallback.lines.slice(0, 30)), engine: 'basic' };
}

/** Escape text for the report HTML. */
export const esc = (s: unknown) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** The page around a report: SpendWise colours, readable on paper. */
export function reportHtml(title: string, subtitle: string, body: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
  body{font-family:Inter,Segoe UI,Arial,sans-serif;color:#0f172a;margin:0;font-size:12px}
  h1{font-size:22px;margin:0 0 4px} .sub{color:#64748b;margin:0 0 18px}
  table{width:100%;border-collapse:collapse;margin:8px 0 18px} th,td{text-align:left;padding:7px 8px;border-bottom:1px solid #e2e8f0}
  th{font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:.03em} td.n{text-align:right;font-variant-numeric:tabular-nums}
  .good{color:#047857;font-weight:600} .bad{color:#b91c1c;font-weight:600}
  .summary{background:#f8fafc;border-radius:8px;padding:10px 12px} .summary b{margin-right:14px}
  footer{margin-top:24px;color:#94a3b8;font-size:10px}
  </style></head><body><h1>${esc(title)}</h1><p class="sub">${esc(subtitle)}</p>${body}
  <footer>Made by SpendWise AI from the latest data.</footer></body></html>`;
}
