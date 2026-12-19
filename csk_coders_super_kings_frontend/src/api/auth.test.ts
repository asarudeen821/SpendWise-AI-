import { http, HttpResponse } from 'msw';
import { bootstrapSession } from '@/lib/bootstrapSession';
import { session } from '@/lib/session';
import { server } from '@/mocks/server';
import { refresh } from './auth';

// The real backend calls a company a merchant. A page reload restores the session through
// /auth/refresh, so its memberships must be mapped like a sign-in's, or no X-Merchant-Id is sent.
const backendSession = {
  accessToken: 't',
  user: { id: 'u1', email: 'dev@consultant.app', name: 'Dev Consultant' },
  memberships: [
    {
      merchantId: '0cbdbd9b-18e9-4e29-9f1f-34bfd359fd2c',
      slug: 'acme',
      name: 'Acme Corp',
      role: 'ADMIN',
      status: 'ACTIVE',
    },
  ],
};

describe('refresh', () => {
  it("maps the backend's merchantId to companyId", async () => {
    server.use(http.post('/api/auth/refresh', () => HttpResponse.json(backendSession)));
    const res = await refresh();
    expect(res.memberships[0]).toMatchObject({
      companyId: '0cbdbd9b-18e9-4e29-9f1f-34bfd359fd2c',
      slug: 'acme',
    });
  });

  it('a reload restores memberships that carry the company id', async () => {
    server.use(http.post('/api/auth/refresh', () => HttpResponse.json(backendSession)));
    await bootstrapSession();
    expect(session.get().memberships[0]?.companyId).toBe('0cbdbd9b-18e9-4e29-9f1f-34bfd359fd2c');
  });
});
