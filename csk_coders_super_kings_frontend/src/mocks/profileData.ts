import { delay, http, HttpResponse } from 'msw';
import type {
  Avatar,
  LanguageCode,
  LinkedAccount,
  ProfileUpdate,
  SignedInDevice,
  SignInProvider,
} from '@/api/profile';
import { LANGUAGE_CODES, SIGN_IN_PROVIDERS } from '@/api/profile';
import { AVATAR_COLOURS, INITIALS_PATTERN, isAvatarColour, suggestedInitials } from '@/lib/avatar';
import { env } from '@/lib/env';
import { MOCK_2FA_CODE, MOCK_WRONG_PASSWORD, mockAccounts } from './data';

/*
 * Mock /api/profile/* and DELETE /api/memberships/:id. Same URLs, shapes, rules and error codes as
 * the backend. Any password except "wrong" is right; the authenticator code is MOCK_2FA_CODE.
 * dev@consultant.app is in 2 companies; setup@consultant.app is the only owner of its company.
 */

interface MockProfile {
  jobTitle: string | null;
  phone: string | null;
  language: LanguageCode;
  avatar: Avatar | null;
  twoFactorOn: boolean;
  pendingSecret: string | null;
  hasPassword: boolean;
  providers: LinkedAccount[];
  sessions: SignedInDevice[];
}

const profiles = new Map<string, MockProfile>();
/** Memberships as they were before anyone left a company, to put back between tests. */
const originalMemberships = new Map(
  Object.entries(mockAccounts).map(([email, a]) => [email, [...a.memberships]]),
);
const originalUsers = new Map(
  Object.entries(mockAccounts).map(([email, a]) => [email, { ...a.user }]),
);

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

function seedSessions(): SignedInDevice[] {
  return [
    {
      id: '7f1c2a4e-0001-4a6b-9c1d-000000000001',
      device: 'Chrome on Windows',
      browser: 'Chrome',
      os: 'Windows',
      city: 'Bengaluru',
      ip: '203.0.113.x',
      lastSeen: minutesAgo(0),
      createdAt: minutesAgo(600),
      current: true,
    },
    {
      id: '7f1c2a4e-0002-4a6b-9c1d-000000000002',
      device: 'Safari on iOS',
      browser: 'Safari',
      os: 'iOS',
      city: 'Mumbai',
      ip: '198.51.100.x',
      lastSeen: minutesAgo(130),
      createdAt: minutesAgo(9000),
      current: false,
    },
    {
      id: '7f1c2a4e-0003-4a6b-9c1d-000000000003',
      device: 'Edge on Windows',
      browser: 'Edge',
      os: 'Windows',
      city: 'Chennai',
      ip: '192.0.2.x',
      lastSeen: minutesAgo(60 * 24 * 3),
      createdAt: minutesAgo(60 * 24 * 20),
      current: false,
    },
  ];
}

function stateFor(email: string): MockProfile {
  let p = profiles.get(email);
  if (!p) {
    const account = mockAccounts[email]!;
    p = {
      jobTitle: email === 'dev@consultant.app' ? 'IT manager' : null,
      phone: null,
      language: 'en',
      avatar: null,
      twoFactorOn: account.requires2fa ?? false,
      pendingSecret: null,
      hasPassword: true,
      providers:
        email === 'dev@consultant.app'
          ? [{ provider: 'google', email, linkedAt: '2026-09-14T10:00:00Z' }]
          : [],
      sessions: seedSessions(),
    };
    profiles.set(email, p);
  }
  return p;
}

const owners = (companyId: string) =>
  Object.values(mockAccounts).filter((a) =>
    a.memberships.some((m) => m.companyId === companyId && m.role === 'OWNER'),
  ).length;

/** Same colour rule as the server would apply has no sync equivalent here; the first palette colour will do. */
function avatarOf(email: string): Avatar {
  const p = stateFor(email);
  const user = mockAccounts[email]!.user;
  return (
    p.avatar ?? {
      kind: 'INITIALS',
      initials: suggestedInitials(user.name),
      colour: AVATAR_COLOURS[0].value,
    }
  );
}

function profileJson(email: string) {
  const account = mockAccounts[email]!;
  const p = stateFor(email);
  return {
    id: account.user.id,
    name: account.user.name,
    email: account.user.email,
    jobTitle: p.jobTitle,
    phone: p.phone,
    language: p.language,
    avatar: avatarOf(email),
    twoFactorOn: p.twoFactorOn,
    hasPassword: p.hasPassword,
    providers: p.providers,
    // The real backend sends merchantId; the client maps it to companyId
    companies: account.memberships.map((m) => ({
      merchantId: m.companyId,
      slug: m.slug,
      name: m.name,
      logoUrl: m.logoUrl ?? null,
      role: m.role,
      status: 'ACTIVE' as const,
      isLastOwner: m.role === 'OWNER' && owners(m.companyId) === 1,
    })),
  };
}

const apiError = (status: number, code: string, message: string, fields?: Record<string, string>) =>
  HttpResponse.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status });
const validation = (fields: Record<string, string>) =>
  apiError(400, 'VALIDATION_ERROR', 'Validation failed', fields);
const wrongPassword = () => apiError(422, 'WRONG_PASSWORD', 'Wrong password');

/** The signed-in email, read out of a mock access token ("mock-access.<base64 email>.<time>"). */
function emailOf(request: Request): string | null {
  const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  const [prefix, encoded] = token.split('.');
  if (prefix !== 'mock-access' || !encoded) return null;
  try {
    const email = atob(encoded);
    return mockAccounts[email] ? email : null;
  } catch {
    return null;
  }
}

const wait = () => delay(env.isTest ? 0 : 350);
const scenario = () => new URLSearchParams(globalThis.location?.search ?? '').get('scenario');

function backupCodes(): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 10 }, () => {
    const pick = () => alphabet[Math.floor(Math.random() * alphabet.length)];
    return `${Array.from({ length: 4 }, pick).join('')}-${Array.from({ length: 4 }, pick).join('')}`;
  });
}

/** A tiny QR-looking SVG: the mock can't make a real one without a library. */
const fakeQrSvg = (seed: string) => {
  const cells = Array.from(seed.repeat(4)).slice(0, 64);
  const rects = cells
    .map((ch, i) =>
      ch.charCodeAt(0) % 2
        ? `<rect x="${(i % 8) * 4}" y="${Math.floor(i / 8) * 4}" width="4" height="4"/>`
        : '',
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" shape-rendering="crispEdges"><rect width="32" height="32" fill="#fff"/><g fill="#0f172a">${rects}</g></svg>`;
};

async function toDataUrl(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${file.type};base64,${btoa(binary)}`;
}

export function resetProfileMock() {
  profiles.clear();
  for (const [email, list] of originalMemberships) {
    const account = mockAccounts[email];
    if (!account) continue;
    account.memberships = [...list];
    account.user = { ...originalUsers.get(email)! };
  }
}

const unauthorized = () => apiError(401, 'UNAUTHORIZED', 'Not signed in');

export const profileHandlers = [
  http.get('/api/profile', async ({ request }) => {
    await delay(env.isTest ? 0 : scenario() === 'profile-slow' ? 4000 : 400);
    const email = emailOf(request);
    if (!email) return unauthorized();
    if (scenario() === 'profile-error')
      return apiError(500, 'SERVER_ERROR', 'Something went wrong');
    return HttpResponse.json(profileJson(email));
  }),

  http.patch('/api/profile', async ({ request }) => {
    await wait();
    const email = emailOf(request);
    if (!email) return unauthorized();
    const body = (await request.json()) as ProfileUpdate;
    const fields: Record<string, string> = {};
    if (body.name !== undefined && (!body.name.trim() || body.name.trim().length > 100))
      fields.name = 'Name is required';
    if (body.jobTitle && body.jobTitle.length > 100)
      fields.jobTitle = 'Keep the job title under 100 characters';
    if (body.phone && !/^\+[1-9]\d{6,14}$/.test(body.phone.replace(/[\s\-().]/g, ''))) {
      fields.phone = 'Use the international format, e.g. +91 98765 43210';
    }
    if (
      body.language !== undefined &&
      !(LANGUAGE_CODES as readonly string[]).includes(body.language)
    ) {
      fields.language = `Language must be one of: ${LANGUAGE_CODES.join(', ')}`;
    }
    if (Object.keys(body).length === 0) fields.body = 'Send at least one field to change';
    if (Object.keys(fields).length) return validation(fields);

    const p = stateFor(email);
    const account = mockAccounts[email]!;
    if (body.name !== undefined) account.user = { ...account.user, name: body.name.trim() };
    if (body.jobTitle !== undefined) p.jobTitle = body.jobTitle?.trim() || null;
    if (body.phone !== undefined)
      p.phone = body.phone ? body.phone.replace(/[\s\-().]/g, '') : null;
    if (body.language !== undefined) p.language = body.language;
    return HttpResponse.json(profileJson(email));
  }),

  http.post('/api/profile/avatar', async ({ request }) => {
    await wait();
    const email = emailOf(request);
    if (!email) return unauthorized();
    const p = stateFor(email);

    if ((request.headers.get('Content-Type') ?? '').startsWith('multipart/form-data')) {
      const photo = (await request.formData()).get('photo');
      if (!(photo instanceof File))
        return validation({ photo: 'Attach a photo, or send initials and a colour as JSON' });
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(photo.type)) {
        return validation({ photo: 'Photo must be a PNG, JPG or WebP' });
      }
      if (photo.size > 5 * 1024 * 1024)
        return validation({ photo: 'Photo must be 5 MB or smaller' });
      p.avatar = { kind: 'PHOTO', url: await toDataUrl(photo) };
      return HttpResponse.json({ avatar: p.avatar });
    }

    const body = (await request.json()) as { initials?: string; colour?: string };
    const initials = (body.initials ?? '').trim().toUpperCase();
    const colour = (body.colour ?? '').toUpperCase();
    const fields: Record<string, string> = {};
    if (!INITIALS_PATTERN.test(initials)) fields.initials = 'Use 1 to 3 letters';
    if (!isAvatarColour(colour)) fields.colour = 'Pick one of the palette colours';
    if (Object.keys(fields).length) return validation(fields);
    p.avatar = { kind: 'INITIALS', initials, colour };
    return HttpResponse.json({ avatar: p.avatar });
  }),

  http.post('/api/profile/password', async ({ request }) => {
    await wait();
    const email = emailOf(request);
    if (!email) return unauthorized();
    const p = stateFor(email);
    const body = (await request.json()) as { current?: string; new?: string };
    const next = body.new ?? '';
    if (next.length < 8) return validation({ new: 'Use at least 8 characters' });
    if (!/\d/.test(next)) return validation({ new: 'Include at least one number' });
    if (p.hasPassword) {
      if (body.current === undefined) return validation({ current: 'Enter your current password' });
      if (body.current === MOCK_WRONG_PASSWORD) return wrongPassword();
      if (body.current === next)
        return validation({ new: 'Choose a password different from your current one' });
    }
    if (next.toLowerCase() === email) return validation({ new: 'Password must not be your email' });
    p.hasPassword = true;
    const revoked = p.sessions.filter((s) => !s.current).length;
    p.sessions = p.sessions.filter((s) => s.current);
    return HttpResponse.json({ changed: true, otherSessionsRevoked: revoked });
  }),

  http.post('/api/profile/2fa/setup', async ({ request }) => {
    await wait();
    const email = emailOf(request);
    if (!email) return unauthorized();
    const p = stateFor(email);
    if (p.twoFactorOn) return apiError(409, 'CONFLICT', 'Two-step verification is already on');
    const secret = Array.from(
      { length: 16 },
      () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[Math.floor(Math.random() * 32)],
    ).join('');
    p.pendingSecret = secret;
    return HttpResponse.json({
      secret,
      otpauthUrl: `otpauth://totp/SpendWise:${encodeURIComponent(email)}?secret=${secret}&issuer=SpendWise`,
      qrSvg: fakeQrSvg(secret),
    });
  }),

  http.post('/api/profile/2fa/enable', async ({ request }) => {
    await wait();
    const email = emailOf(request);
    if (!email) return unauthorized();
    const p = stateFor(email);
    const { code } = (await request.json()) as { code?: string };
    if (!/^\d{6}$/.test(code ?? '')) return validation({ code: 'Enter the 6-digit code' });
    if (p.twoFactorOn) return apiError(409, 'CONFLICT', 'Two-step verification is already on');
    if (!p.pendingSecret) return apiError(422, 'SETUP_NOT_STARTED', 'Start the setup first');
    if (code !== MOCK_2FA_CODE) return apiError(422, 'INVALID_CODE', 'Invalid code');
    p.twoFactorOn = true;
    p.pendingSecret = null;
    return HttpResponse.json({ twoFactorOn: true, backupCodes: backupCodes() });
  }),

  http.post('/api/profile/2fa/disable', async ({ request }) => {
    await wait();
    const email = emailOf(request);
    if (!email) return unauthorized();
    const p = stateFor(email);
    const { password } = (await request.json()) as { password?: string };
    if (!password) return validation({ password: 'Password is required' });
    if (!p.twoFactorOn) return apiError(422, 'TWO_FACTOR_OFF', 'Two-step verification is not on');
    if (!p.hasPassword) return apiError(422, 'PASSWORD_NOT_SET', 'Set a password first');
    if (password === MOCK_WRONG_PASSWORD) return wrongPassword();
    p.twoFactorOn = false;
    return HttpResponse.json({ twoFactorOn: false });
  }),

  http.post('/api/profile/2fa/backup-codes', async ({ request }) => {
    await wait();
    const email = emailOf(request);
    if (!email) return unauthorized();
    const p = stateFor(email);
    const { password } = (await request.json()) as { password?: string };
    if (!password) return validation({ password: 'Password is required' });
    if (!p.twoFactorOn) return apiError(422, 'TWO_FACTOR_OFF', 'Two-step verification is not on');
    if (password === MOCK_WRONG_PASSWORD) return wrongPassword();
    return HttpResponse.json({ backupCodes: backupCodes() });
  }),

  // The real API returns a URL at Google/Microsoft; the mock links at once and "returns" straight away
  http.post('/api/profile/providers/:provider/connect', async ({ request, params }) => {
    await wait();
    const email = emailOf(request);
    if (!email) return unauthorized();
    const provider = String(params.provider) as SignInProvider;
    if (!(SIGN_IN_PROVIDERS as readonly string[]).includes(provider)) {
      return validation({ provider: 'Provider must be google or microsoft' });
    }
    const p = stateFor(email);
    if (p.providers.some((x) => x.provider === provider)) {
      return apiError(
        409,
        'ALREADY_LINKED',
        'That account type is already linked. Disconnect it first.',
      );
    }
    p.providers = [...p.providers, { provider, email, linkedAt: new Date().toISOString() }];
    return HttpResponse.json({ url: `/settings/profile?linked=${provider}` });
  }),

  http.delete('/api/profile/providers/:provider', async ({ request, params }) => {
    await wait();
    const email = emailOf(request);
    if (!email) return unauthorized();
    const p = stateFor(email);
    const provider = String(params.provider);
    if (!p.providers.some((x) => x.provider === provider))
      return apiError(404, 'NOT_FOUND', 'That account is not linked');
    if (!p.hasPassword && p.providers.length === 1) {
      return apiError(
        422,
        'LAST_SIGN_IN_METHOD',
        'This is the only way you can sign in. Set a password or link another account first.',
      );
    }
    p.providers = p.providers.filter((x) => x.provider !== provider);
    return new HttpResponse(null, { status: 204 });
  }),

  http.get('/api/profile/sessions', async ({ request }) => {
    await wait();
    const email = emailOf(request);
    if (!email) return unauthorized();
    const p = stateFor(email);
    p.sessions = p.sessions.map((s) =>
      s.current ? { ...s, lastSeen: new Date().toISOString() } : s,
    );
    return HttpResponse.json({ items: p.sessions, nextCursor: null });
  }),

  http.delete('/api/profile/sessions', async ({ request }) => {
    await wait();
    const email = emailOf(request);
    if (!email) return unauthorized();
    const p = stateFor(email);
    const revoked = p.sessions.filter((s) => !s.current).length;
    p.sessions = p.sessions.filter((s) => s.current);
    return HttpResponse.json({ revoked });
  }),

  http.delete('/api/profile/sessions/:id', async ({ request, params }) => {
    await wait();
    const email = emailOf(request);
    if (!email) return unauthorized();
    const p = stateFor(email);
    const target = p.sessions.find((s) => s.id === params.id);
    if (!target) return apiError(404, 'NOT_FOUND', 'Session not found');
    if (target.current)
      return apiError(422, 'USE_SIGN_OUT', 'To end this session, sign out instead');
    p.sessions = p.sessions.filter((s) => s.id !== params.id);
    return new HttpResponse(null, { status: 204 });
  }),

  http.delete('/api/memberships/:merchantId', async ({ request, params }) => {
    await wait();
    const email = emailOf(request);
    if (!email) return unauthorized();
    const account = mockAccounts[email]!;
    const mine = account.memberships.find((m) => m.companyId === params.merchantId);
    if (!mine) return apiError(404, 'NOT_FOUND', 'You are not a member of that company');
    if (mine.role === 'OWNER' && owners(mine.companyId) === 1) {
      return apiError(
        422,
        'LAST_OWNER',
        'You are the only owner. Make someone else an owner before you leave.',
      );
    }
    account.memberships = account.memberships.filter((m) => m.companyId !== mine.companyId);
    return new HttpResponse(null, { status: 204 });
  }),
];
