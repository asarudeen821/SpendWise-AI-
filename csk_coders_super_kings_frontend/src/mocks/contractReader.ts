import { delay, http, HttpResponse } from 'msw';
import type { SaveFromJob } from '@/api/contractReader';
import { env } from '@/lib/env';
import {
  jobFileMock,
  MAX_BYTES,
  mimeOf,
  pollJobMock,
  recentReadsMock,
  saveFromJobMock,
  startJobMock,
  startSampleMock,
} from './contractReaderData';
import { mockPdf } from './contractsData';

/*
 * Read a contract with AI: same URLs, statuses and bodies as the backend (routes/contracts.ts).
 * Try the states in the browser with ?scenario= on the page URL:
 *   reader-fail  -> the reading ends with "We couldn't read this file"
 *   reader-error -> polling answers 500 (the inline error with Try again)
 *   reader-slow  -> each answer waits 2 s
 */

const companyOf = (request: Request) => request.headers.get('X-Merchant-Id');
const scenario = () => new URLSearchParams(globalThis.location?.search ?? '').get('scenario');
const wait = async () => {
  if (scenario() === 'reader-slow') await delay(2000);
  else await delay(env.isTest ? 0 : 300);
};

/** The backend's error body: { error: { code, message, fields? } }. */
const error = (status: number, code: string, message: string, fields?: Record<string, string>) =>
  HttpResponse.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status });

/** A 1 x 1 PNG, for a scan's preview. */
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

export const contractReaderHandlers = [
  http.post('/api/contracts/extract/sample', async ({ request }) => {
    await wait();
    return HttpResponse.json(
      { jobId: startSampleMock(companyOf(request), scenario() === 'reader-fail') },
      { status: 202 },
    );
  }),

  http.post('/api/contracts/extract', async ({ request }) => {
    await wait();
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return error(400, 'VALIDATION_ERROR', 'Validation failed', {
        file: 'Attach the contract: a PDF, Word file (.docx), PNG or JPG',
      });
    }
    if (file.size > MAX_BYTES) {
      return error(413, 'FILE_TOO_LARGE', 'The file must be 20 MB or smaller', {
        file: 'The file must be 20 MB or smaller',
      });
    }
    const mime = mimeOf(file.name);
    if (!mime)
      return error(400, 'VALIDATION_ERROR', 'Validation failed', {
        file: 'Attach a PDF, Word file (.docx), PNG or JPG',
      });
    const jobId = startJobMock(
      companyOf(request),
      { name: file.name, size: file.size, mime },
      scenario() === 'reader-fail',
    );
    return HttpResponse.json({ jobId }, { status: 202 });
  }),

  http.get('/api/contracts/extract', async ({ request }) => {
    await wait();
    const limit = Math.min(
      Math.max(Number(new URL(request.url).searchParams.get('limit')) || 5, 1),
      25,
    );
    return HttpResponse.json(recentReadsMock(companyOf(request), limit));
  }),

  http.get('/api/contracts/extract/:jobId/file', async ({ request, params }) => {
    await wait();
    const f = jobFileMock(companyOf(request), String(params.jobId));
    if (!f) return error(404, 'NOT_FOUND', "We couldn't find that reading");
    if (f.mime.startsWith('image/'))
      return new HttpResponse(PNG, { headers: { 'Content-Type': f.mime } });
    return new HttpResponse(mockPdf(f.name), { headers: { 'Content-Type': 'application/pdf' } });
  }),

  http.get('/api/contracts/extract/:jobId', async ({ request, params }) => {
    await wait();
    if (scenario() === 'reader-error') return error(500, 'SERVER_ERROR', 'Something went wrong');
    const job = pollJobMock(companyOf(request), String(params.jobId));
    return job ? HttpResponse.json(job) : error(404, 'NOT_FOUND', "We couldn't find that reading");
  }),
];

/** POST /api/contracts with { jobId, subscriptionId, fields } (called from the shared POST /api/contracts handler). */
export function saveFromJobResponse(request: Request, body: SaveFromJob) {
  const out = saveFromJobMock(companyOf(request), body);
  if (out.ok) return HttpResponse.json(out.contract, { status: 201 });
  return out.status === 400
    ? error(400, out.code, 'Validation failed', { 'fields.endDate': out.message })
    : error(out.status, out.code, out.message);
}
