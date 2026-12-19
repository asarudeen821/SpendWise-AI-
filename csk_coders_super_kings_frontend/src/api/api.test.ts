import { http, HttpResponse } from 'msw';
import { session } from '@/lib/session';
import { server } from '@/mocks/server';
import { mockAccounts } from '@/mocks/data';
import { api, ApiError, apiStream, authEvents } from './api';
import { login } from './auth';

const dev = mockAccounts['dev@consultant.app']!;

/** /api/secret answers only the "fresh" token; /auth/refresh hands it out. */
function setupRefreshScenario(refreshOk: boolean) {
  let refreshCalls = 0;
  const seen: { auth: string | null; company: string | null }[] = [];

  server.use(
    http.get('/api/secret', ({ request }) => {
      const auth = request.headers.get('Authorization');
      seen.push({ auth, company: request.headers.get('X-Merchant-Id') });
      return auth === 'Bearer fresh'
        ? HttpResponse.json({ ok: true })
        : HttpResponse.json({ message: 'expired' }, { status: 401 });
    }),
    http.post('/api/auth/refresh', () => {
      refreshCalls += 1;
      return refreshOk
        ? HttpResponse.json({ accessToken: 'fresh', user: dev.user, memberships: dev.memberships })
        : HttpResponse.json({ message: 'no session' }, { status: 401 });
    }),
  );

  return { refreshCalls: () => refreshCalls, seen };
}

describe('api client', () => {
  beforeEach(() => {
    session.signIn({ accessToken: 'stale', user: dev.user, memberships: dev.memberships });
    session.setCompany('c_acme');
  });

  it('sends the token and company header, refreshes once for parallel 401s, then retries', async () => {
    const scenario = setupRefreshScenario(true);

    const results = await Promise.all([api('/secret'), api('/secret'), api('/secret')]);

    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(scenario.refreshCalls()).toBe(1);
    expect(scenario.seen[0]).toEqual({ auth: 'Bearer stale', company: 'c_acme' });
    expect(session.getAccessToken()).toBe('fresh');
  });

  it('signs out and goes to /signed-out?reason=expired when refresh fails', async () => {
    setupRefreshScenario(false);
    const onExpired = vi.spyOn(authEvents, 'onSessionExpired').mockImplementation(() => {});

    await expect(api('/secret')).rejects.toBeInstanceOf(ApiError);
    expect(onExpired).toHaveBeenCalledTimes(1);
    expect(session.get().status).toBe('signedOut');
    onExpired.mockRestore();
  });

  it('apiStream refreshes once on 401 and returns the raw response', async () => {
    const scenario = setupRefreshScenario(true);

    const res = await apiStream('/secret');

    expect(res.ok).toBe(true);
    expect(await res.json()).toEqual({ ok: true });
    expect(scenario.refreshCalls()).toBe(1);
  });

  it('apiStream goes to /signed-out?reason=expired when refresh fails', async () => {
    setupRefreshScenario(false);
    const onExpired = vi.spyOn(authEvents, 'onSessionExpired').mockImplementation(() => {});

    await expect(apiStream('/secret')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(onExpired).toHaveBeenCalledTimes(1);
    onExpired.mockRestore();
  });

  it('never treats a wrong password as an expired session', async () => {
    const scenario = setupRefreshScenario(true);

    await expect(
      login({ email: 'dev@consultant.app', password: 'wrong', remember: true }),
    ).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    expect(scenario.refreshCalls()).toBe(0);
  });

  it('sends a JSON body with a JSON Content-Type', async () => {
    const seen: { type: string | null; body: string }[] = [];
    server.use(
      http.post('/api/echo', async ({ request }) => {
        seen.push({ type: request.headers.get('Content-Type'), body: await request.text() });
        return HttpResponse.json({ ok: true });
      }),
    );
    await expect(api('/echo', { method: 'POST', body: { name: 'Notion' } })).resolves.toEqual({
      ok: true,
    });
    expect(seen[0]).toEqual({ type: 'application/json', body: '{"name":"Notion"}' });
  });
});
