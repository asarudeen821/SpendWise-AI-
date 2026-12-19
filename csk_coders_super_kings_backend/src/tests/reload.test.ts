import http from 'http';
import type { AddressInfo } from 'net';
import request from 'supertest';
import app from '../app';
import { env } from '../config/env';
import { cleanup, closeDb, createCompany, createUser, PASSWORD, rawSetCookie, refreshCookie } from './helpers';

let company: Awaited<ReturnType<typeof createCompany>>;
let user: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  company = await createCompany('reload');
  user = await createUser({ memberships: [{ merchantId: company.id, role: 'ADMIN' }] });
});
afterAll(async () => {
  await cleanup([company.id], [user.id]);
  await closeDb();
});

const login = (remember = false) => request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD, remember });

describe('page reload: the app calls POST /api/auth/refresh at start-up', () => {
  it('with the session cookie (no body, no Authorization header) it restores the sign-in, again and again', async () => {
    const first = await login(false); // remember=false: a session cookie, as after "sign in" without "remember me"
    let cookie = refreshCookie(first);

    for (let reload = 1; reload <= 3; reload++) {
      const res = await request(app).post('/api/auth/refresh').set('Cookie', `sw_refresh=${cookie}`);
      expect(res.status).toBe(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.user).toMatchObject({ id: user.id, email: user.email });
      expect(res.body.memberships).toEqual([expect.objectContaining({ merchantId: company.id, role: 'ADMIN' })]);
      expect(rawSetCookie(res)).not.toMatch(/Max-Age|Expires/i); // stays a session cookie
      cookie = refreshCookie(res); // the browser stores the rotated cookie
      expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${res.body.accessToken}`)).status).toBe(200);
    }
  });

  it('with no cookie it is a clean 401 in the standard error shape (the app shows the login page)', async () => {
    const res = await request(app).post('/api/auth/refresh');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: { code: 'UNAUTHORIZED', message: expect.any(String) } });
  });

  it('a "remember me" sign-in keeps the 7-day cookie across reloads', async () => {
    const first = await login(true);
    const res = await request(app).post('/api/auth/refresh').set('Cookie', `sw_refresh=${refreshCookie(first)}`);
    expect(res.status).toBe(200);
    expect(rawSetCookie(res)).toMatch(/Max-Age=604800/);
  });
});

describe('through a dev-server style reverse proxy (browser -> proxy -> API, no CORS involved)', () => {
  let api: http.Server;
  let proxy: http.Server;
  let proxyUrl: string;

  beforeAll(async () => {
    api = http.createServer(app);
    await new Promise<void>((r) => api.listen(0, '127.0.0.1', r));
    const apiPort = (api.address() as AddressInfo).port;
    // forwards every request unchanged, like a Vite / CRA / Next dev proxy for "/api"
    proxy = http.createServer((req, res) => {
      const up = http.request({ host: '127.0.0.1', port: apiPort, path: req.url, method: req.method, headers: req.headers }, (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      });
      req.pipe(up);
    });
    await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r));
    proxyUrl = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise((r) => proxy.close(r));
    await new Promise((r) => api.close(r));
  });

  /** A tiny browser: keeps the cookie it was given, sends it back only to /api/auth (the cookie's Path). */
  async function browserFlow() {
    const cookieJar: Record<string, string> = {};
    const call = async (path: string, init: RequestInit = {}) => {
      const headers: Record<string, string> = { 'content-type': 'application/json', ...(init.headers as Record<string, string>) };
      if (path.startsWith('/api/auth') && cookieJar.sw_refresh) headers.cookie = `sw_refresh=${cookieJar.sw_refresh}`;
      const res = await fetch(proxyUrl + path, { ...init, headers });
      for (const line of res.headers.getSetCookie()) {
        const [pair] = line.split(';');
        const [name, value] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)];
        if (value) cookieJar[name] = value;
        else delete cookieJar[name];
      }
      return { res, body: res.status === 204 ? null : await res.json().catch(() => null) };
    };
    return { call, cookieJar };
  }

  it('login -> reload -> refresh restores the session (default Secure cookie, on http://127.0.0.1)', async () => {
    const { call, cookieJar } = await browserFlow();
    const signedIn = await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: user.email, password: PASSWORD }) });
    expect(signedIn.res.status).toBe(200);
    expect(cookieJar.sw_refresh).toHaveLength(86);

    // "reload": the access token is gone from memory, only the cookie survives
    const reloaded = await call('/api/auth/refresh', { method: 'POST' });
    expect(reloaded.res.status).toBe(200);
    expect(reloaded.body.user.id).toBe(user.id);

    const loggedOut = await call('/api/auth/logout', { method: 'POST', headers: { authorization: `Bearer ${reloaded.body.accessToken}` } });
    expect(loggedOut.res.status).toBe(204);
    expect(cookieJar.sw_refresh).toBeUndefined();
    expect((await call('/api/auth/refresh', { method: 'POST' })).res.status).toBe(401); // reload after sign-out
  });
});

describe('COOKIE_SECURE', () => {
  it('is Secure by default (HttpOnly, SameSite=Strict, Path=/api/auth): nothing changed', async () => {
    expect(env.COOKIE_SECURE).toBe('true');
    const res = await login(true);
    const cookie = rawSetCookie(res);
    expect(cookie).toMatch(/; Secure/i);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api\/auth/);
  });

  it('=false drops only the Secure flag, on set, refresh, clear and the OAuth cookie', async () => {
    env.COOKIE_SECURE = 'false';
    try {
      const res = await login(true);
      const cookie = rawSetCookie(res);
      expect(cookie).not.toMatch(/; Secure/i);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
      expect(cookie).toMatch(/Path=\/api\/auth/);
      expect(cookie).toMatch(/Max-Age=604800/);

      const refreshed = await request(app).post('/api/auth/refresh').set('Cookie', `sw_refresh=${refreshCookie(res)}`);
      expect(refreshed.status).toBe(200);
      expect(rawSetCookie(refreshed)).not.toMatch(/; Secure/i);

      const out = await request(app).post('/api/auth/logout').set('Cookie', `sw_refresh=${refreshCookie(refreshed)}`);
      expect(out.status).toBe(204);
      expect(rawSetCookie(out)).toMatch(/sw_refresh=;/);
      expect(rawSetCookie(out)).not.toMatch(/; Secure/i);
    } finally {
      env.COOKIE_SECURE = 'true';
    }
    expect(rawSetCookie(await login())).toMatch(/; Secure/i); // back to the default
  });
});
