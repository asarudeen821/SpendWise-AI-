import { delay, http, HttpResponse } from 'msw';
import type { ApproveInput, FlagInput, NewApplication } from '@/api/applications';
import { env } from '@/lib/env';
import {
  applicationOptionsFor,
  approveMock,
  askOwnerMock,
  createMock,
  flagMock,
  type MockResult,
  queryApplications,
  undoMock,
} from './applicationsData';

/*
 * Applications (shadow IT). Same URLs, shapes and error codes as the backend.
 * ?scenario=applications-error on the page URL shows the error state, ?scenario=applications-slow the skeletons.
 */

const companyOf = (request: Request) => request.headers.get('X-Merchant-Id');
const scenario = () => new URLSearchParams(globalThis.location?.search ?? '').get('scenario');
const wait = async (ms = 400) => {
  if (scenario() === 'applications-slow') await delay(4000);
  else await delay(env.isTest ? 0 : ms);
};

async function bodyOf<T>(request: Request): Promise<Partial<T>> {
  try {
    return ((await request.json()) ?? {}) as Partial<T>;
  } catch {
    return {};
  }
}

function reply<T extends object>(result: MockResult<T>, okStatus = 200) {
  if (result.ok)
    return HttpResponse.json(result.body as Record<string, unknown>, { status: okStatus });
  const { status, code, message, fields } = result;
  return HttpResponse.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status });
}

export const applicationHandlers = [
  http.get('/api/applications', async ({ request }) => {
    await wait(500);
    if (scenario() === 'applications-error') {
      return HttpResponse.json(
        { error: { code: 'SERVER_ERROR', message: 'Something went wrong' } },
        { status: 500 },
      );
    }
    return HttpResponse.json(
      queryApplications(companyOf(request), new URL(request.url).searchParams),
    );
  }),

  http.get('/api/applications/options', async ({ request }) => {
    await wait(200);
    return HttpResponse.json(applicationOptionsFor(companyOf(request)));
  }),

  http.post('/api/applications', async ({ request }) => {
    await wait();
    return reply(createMock(companyOf(request), await bodyOf<NewApplication>(request)), 201);
  }),

  http.post('/api/applications/discoveries', async ({ request }) => {
    await wait();
    const { events } = await bodyOf<{ events: unknown[] }>(request);
    const received = Array.isArray(events) ? events.length : 0;
    if (received < 1 || received > 1000) {
      return HttpResponse.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Validation failed',
            fields: { events: 'Send 1 to 1,000 events' },
          },
        },
        { status: 400 },
      );
    }
    return HttpResponse.json({ received, stored: received, matched: 0, newApps: [] });
  }),

  http.post('/api/applications/:id/approve', async ({ request, params }) => {
    await wait();
    return reply(
      approveMock(companyOf(request), String(params.id), await bodyOf<ApproveInput>(request)),
    );
  }),

  http.post('/api/applications/:id/flag', async ({ request, params }) => {
    await wait();
    return reply(flagMock(companyOf(request), String(params.id), await bodyOf<FlagInput>(request)));
  }),

  http.post('/api/applications/:id/ask-owner', async ({ request, params }) => {
    await wait();
    return reply(
      askOwnerMock(
        companyOf(request),
        String(params.id),
        await bodyOf<{ ownerUserId: string }>(request),
      ),
    );
  }),

  http.post('/api/applications/:id/undo', async ({ request, params }) => {
    await wait(300);
    return reply(undoMock(companyOf(request), String(params.id)));
  }),
];
