import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { setupServer } from 'msw/node';
import type { AuditPage, Department, Member } from '@/api/settings';
import { mockAccounts } from './data';
import { onboardingHandlers, resetOnboardingMock } from './onboarding';
import { resetProfileMock } from './profileData';
import { resetSettingsMock, settingsHandlers } from './settingsData';

// The handlers use same-origin paths ("/api/members"); give Node an origin to match them against
vi.hoisted(() => {
  if (!globalThis.location) {
    Object.defineProperty(globalThis, 'location', {
      value: new URL('http://localhost/'),
      configurable: true,
    });
  }
});

/*
 * The settings API contract, as the mocks implement it (and the backend must): roles, the last
 * owner rule, owner-only changes, validation, audit entries and paging.
 */
// In the app's test run (jsdom) src/test/setup.ts already runs every mock; run alone in Node, start them here
const standalone = typeof document === 'undefined';
const server = standalone ? setupServer(...settingsHandlers, ...onboardingHandlers) : null;
beforeAll(() => server?.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  resetSettingsMock();
  resetOnboardingMock();
  resetProfileMock();
});
afterAll(() => server?.close());

/*
 * Under jsdom, FormData and File are jsdom's, which Node's fetch can't send (the body length comes out
 * wrong). Use Node's own for the logo upload, as Contracts.test does.
 */
const NodeFormData = (
  await new Response('a=1', {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  }).formData()
).constructor as typeof FormData;
beforeAll(() => {
  vi.stubGlobal('FormData', NodeFormData);
  vi.stubGlobal('File', NodeFile);
  vi.stubGlobal('Blob', NodeBlob);
});
afterAll(() => vi.unstubAllGlobals());

const API = `${globalThis.location.origin}/api`;
const token = (email: string) => `mock-access.${btoa(email)}.1`;
const call = async (
  email: string,
  companyId: string,
  method: string,
  path: string,
  body?: unknown,
) => {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token(email)}`,
      'X-Merchant-Id': companyId,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown = undefined;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = text;
  }
  return {
    status: res.status,
    body: json as Record<string, unknown> & {
      error?: { code: string; message: string; fields?: Record<string, string> };
    },
  };
};

const DEV = 'dev@consultant.app'; // ADMIN of Acme
const SETUP = 'setup@consultant.app'; // only OWNER of c_acme_corp
const MULTI = 'multi@consultant.app'; // FINANCE of Zenith, VIEWER of Orbit

const members = async (email = DEV, company = 'c_acme') =>
  ((await call(email, company, 'GET', '/members')).body as unknown as { items: Member[] }).items;

describe('members', () => {
  it('lists you first, owners next, invites last', async () => {
    const list = await members();
    expect(list[0]).toMatchObject({ email: DEV, isYou: true, role: 'ADMIN' });
    expect(list[1]).toMatchObject({ name: 'Kavya Reddy', role: 'OWNER' });
    expect(list.at(-1)).toMatchObject({
      email: 'rohan@acme.example',
      status: 'INVITED',
      name: null,
    });
  });

  it('only owners and admins may open it', async () => {
    expect((await call(MULTI, 'c_zenith', 'GET', '/members')).status).toBe(403);
    expect((await call(MULTI, 'c_orbit', 'GET', '/members')).status).toBe(403);
    const signedOut = await fetch(`${API}/members`, { headers: { 'X-Merchant-Id': 'c_acme' } });
    expect(signedOut.status).toBe(401);
  });

  it('changes a role, records it, and keeps sign-in data in step', async () => {
    const solo = (await members()).find((m) => m.email === 'solo@consultant.app')!;
    const res = await call(DEV, 'c_acme', 'PATCH', `/members/${solo.id}`, { role: 'FINANCE' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ role: 'FINANCE' });
    expect(
      mockAccounts['solo@consultant.app']!.memberships.find((m) => m.companyId === 'c_acme')?.role,
    ).toBe('FINANCE');
    // other accounts sharing the same membership object are untouched
    expect(
      mockAccounts['2fa@consultant.app']!.memberships.find((m) => m.companyId === 'c_acme')?.role,
    ).toBe('ADMIN');
    const audit = (await call(DEV, 'c_acme', 'GET', '/audit?type=SETTINGS'))
      .body as unknown as AuditPage;
    expect(audit.items[0]).toMatchObject({
      what: 'Changed a role',
      item: 'Sana Pillai: Admin to Finance',
    });
  });

  it('admins cannot touch owners or make owners', async () => {
    const list = await members();
    const kavya = list.find((m) => m.role === 'OWNER')!;
    const priya = list.find((m) => m.email === 'priya@acme.example')!;
    expect(
      (await call(DEV, 'c_acme', 'PATCH', `/members/${kavya.id}`, { role: 'ADMIN' })).body.error
        ?.code,
    ).toBe('OWNER_ONLY');
    expect(
      (await call(DEV, 'c_acme', 'PATCH', `/members/${priya.id}`, { role: 'OWNER' })).body.error
        ?.code,
    ).toBe('OWNER_ONLY');
    expect((await call(DEV, 'c_acme', 'DELETE', `/members/${kavya.id}`)).status).toBe(403);
  });

  it('the last owner cannot be removed or demoted, even by an owner', async () => {
    const list = await members(SETUP, 'c_acme_corp');
    expect(list).toHaveLength(1); // just the owner
    // Invite an admin, so there is someone else; the owner is still the last owner
    await call(SETUP, 'c_acme_corp', 'POST', '/invites', {
      invites: [{ email: 'new.admin@x.com', role: 'ADMIN' }],
    });
    const own = list[0]!;
    expect(
      (await call(SETUP, 'c_acme_corp', 'DELETE', `/members/${own.id}`)).body.error?.code,
    ).toBe('USE_LEAVE');
    expect(
      (await call(SETUP, 'c_acme_corp', 'PATCH', `/members/${own.id}`, { role: 'ADMIN' })).body
        .error?.code,
    ).toBe('OWN_ROLE');
  });

  it('an owner may demote another owner only while one owner is left', async () => {
    // Acme: make Kavya's co-owner via another owner... use setup's company: invite and promote
    const list = await members();
    const kavya = list.find((m) => m.role === 'OWNER')!;
    // give dev OWNER so dev can act as an owner
    mockAccounts[DEV]!.memberships = mockAccounts[DEV]!.memberships.map((m) =>
      m.companyId === 'c_acme' ? { ...m, role: 'OWNER' } : m,
    );
    // Kavya is still the only *active* owner in the list (dev's row was seeded as ADMIN)
    const refused = await call(DEV, 'c_acme', 'PATCH', `/members/${kavya.id}`, { role: 'ADMIN' });
    expect(refused.status).toBe(422);
    expect(refused.body.error?.code).toBe('LAST_OWNER');
    const removeRefused = await call(DEV, 'c_acme', 'DELETE', `/members/${kavya.id}`);
    expect(removeRefused.body.error?.code).toBe('LAST_OWNER');
    // Make Priya an owner too; now Kavya can step down
    const priya = list.find((m) => m.email === 'priya@acme.example')!;
    expect(
      (await call(DEV, 'c_acme', 'PATCH', `/members/${priya.id}`, { role: 'OWNER' })).status,
    ).toBe(200);
    expect(
      (await call(DEV, 'c_acme', 'PATCH', `/members/${kavya.id}`, { role: 'ADMIN' })).status,
    ).toBe(200);
  });

  it('invites: new ones join the list; repeats and bad roles are refused one by one', async () => {
    const res = await call(DEV, 'c_acme', 'POST', '/invites', {
      invites: [
        { email: 'New.Person@Acme.example', role: 'FINANCE' },
        { email: 'priya@acme.example', role: 'FINANCE' },
        { email: 'rohan@acme.example', role: 'FINANCE' },
        { email: 'x@acme.example', role: 'OWNER' },
      ],
    });
    expect(res.body).toEqual({
      sent: [{ email: 'new.person@acme.example', role: 'FINANCE' }],
      rejected: [
        { email: 'priya@acme.example', reason: 'Already in this company' },
        { email: 'rohan@acme.example', reason: 'Already invited' },
        { email: 'x@acme.example', reason: 'Choose Admin, App owner, Finance or Procurement' },
      ],
    });
    const added = (await members()).find((m) => m.email === 'new.person@acme.example');
    expect(added).toMatchObject({ status: 'INVITED', role: 'FINANCE' });
    // Resending straight away is too soon
    expect((await call(DEV, 'c_acme', 'POST', `/invites/${added!.id}/resend`)).status).toBe(429);
    // Cancelling the invite removes it
    expect((await call(DEV, 'c_acme', 'DELETE', `/members/${added!.id}`)).status).toBe(204);
    expect((await members()).some((m) => m.email === 'new.person@acme.example')).toBe(false);
  });

  it('removing someone drops them as a department head', async () => {
    const arjun = (await members()).find((m) => m.email === 'arjun@acme.example')!;
    expect((await call(DEV, 'c_acme', 'DELETE', `/members/${arjun.id}`)).status).toBe(204);
    const deps = (await call(DEV, 'c_acme', 'GET', '/departments')).body as unknown as {
      items: Department[];
    };
    expect(deps.items.find((d) => d.name === 'Engineering')).toMatchObject({
      headId: null,
      headName: null,
    });
  });
});

describe('departments', () => {
  it('adds, edits and removes, with the same rules as the form', async () => {
    const add = await call(DEV, 'c_acme', 'POST', '/departments', {
      name: 'Legal',
      costCentre: 'cc-2001',
      headId: null,
    });
    expect(add.status).toBe(201);
    expect(add.body).toMatchObject({
      name: 'Legal',
      costCentre: 'CC-2001',
      people: 0,
      yearlySpendInr: 0,
    });
    const dup = await call(DEV, 'c_acme', 'POST', '/departments', {
      name: 'legal',
      costCentre: 'CC-1001',
      headId: 'nobody',
    });
    expect(dup.status).toBe(400);
    expect(Object.keys(dup.body.error!.fields!)).toEqual(['name', 'costCentre', 'headId']);
    const id = (add.body as unknown as Department).id;
    const priya = (await members()).find((m) => m.email === 'priya@acme.example')!;
    const edit = await call(DEV, 'c_acme', 'PATCH', `/departments/${id}`, {
      name: 'Legal',
      costCentre: 'CC-2001',
      headId: priya.id,
    });
    expect(edit.body).toMatchObject({ headName: 'Priya Nair' });
    expect((await call(DEV, 'c_acme', 'DELETE', `/departments/${id}`)).status).toBe(204);
    expect((await call(DEV, 'c_acme', 'DELETE', `/departments/${id}`)).status).toBe(404);
  });
  it('a company without departments gets an empty list', async () => {
    const res = await call(DEV, 'c_nova', 'GET', '/departments');
    expect(res.body).toEqual({ items: [] });
  });
});

describe('approval chain and notifications', () => {
  it('starts as on the board and saves changes', async () => {
    expect((await call(DEV, 'c_acme', 'GET', '/approval-chain')).body).toEqual({
      appOwner: true,
      finance: true,
      procurement: false,
    });
    const saved = await call(DEV, 'c_acme', 'PUT', '/approval-chain', {
      appOwner: true,
      finance: true,
      procurement: true,
    });
    expect(saved.body).toEqual({ appOwner: true, finance: true, procurement: true });
    expect((await call(DEV, 'c_acme', 'PUT', '/approval-chain', { appOwner: 'yes' })).status).toBe(
      400,
    );
    const n = await call(DEV, 'c_acme', 'PUT', '/merchant/notification-policy', {
      mode: 'DAILY_9AM',
    });
    expect(n.body).toEqual({ mode: 'DAILY_9AM' });
    expect((await call(DEV, 'c_acme', 'GET', '/merchant/notification-policy')).body).toEqual({
      mode: 'DAILY_9AM',
    });
    // Strict, like the backend: the old body and unknown modes are refused
    for (const bad of [{ delivery: 'DAILY_SUMMARY' }, { mode: 'SMS' }, { mode: 'IN_APP', x: 1 }]) {
      expect((await call(DEV, 'c_acme', 'PUT', '/merchant/notification-policy', bad)).status).toBe(
        400,
      );
    }
    const audit = (await call(DEV, 'c_acme', 'GET', '/audit?type=SETTINGS&limit=2'))
      .body as unknown as AuditPage;
    expect(audit.items.map((e) => e.item)).toEqual([
      'Daily summary at 9 am',
      'Procurement turned on',
    ]);
  });
});

describe('audit log', () => {
  it('pages newest first, filters by type, and finance may read it', async () => {
    const first = (await call(MULTI, 'c_zenith', 'GET', '/audit?limit=25'))
      .body as unknown as AuditPage;
    expect(first.items).toHaveLength(25);
    expect(first.nextCursor).not.toBeNull();
    const second = (
      await call(MULTI, 'c_zenith', 'GET', `/audit?limit=25&cursor=${first.nextCursor}`)
    ).body as unknown as AuditPage;
    expect(second.nextCursor).toBeNull();
    const all = [...first.items, ...second.items];
    expect(new Set(all.map((e) => e.id)).size).toBe(all.length);
    expect(all.map((e) => e.at)).toEqual([...all.map((e) => e.at)].sort().reverse());
    const signIns = (await call(MULTI, 'c_zenith', 'GET', '/audit?type=SIGN_IN'))
      .body as unknown as AuditPage;
    expect(signIns.items.every((e) => e.type === 'SIGN_IN')).toBe(true);
    expect((await call(MULTI, 'c_zenith', 'GET', '/audit?type=NOPE')).status).toBe(400);
    expect((await call(MULTI, 'c_zenith', 'GET', '/audit?cursor=zz')).status).toBe(400);
    expect((await call(MULTI, 'c_orbit', 'GET', '/audit')).status).toBe(403); // viewer
  });
  it('exports every matching entry as CSV', async () => {
    const res = await fetch(`${API}/audit/export.csv?type=EXECUTION`, {
      headers: { Authorization: `Bearer ${token(DEV)}`, 'X-Merchant-Id': 'c_acme' },
    });
    const csv = await res.text();
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('When,Who,Email,What,Item,Type');
    expect(lines.slice(1).every((l) => l.endsWith(',EXECUTION'))).toBe(true);
    expect(lines.length).toBeGreaterThan(1);
  });
});

describe('expired invites and the logo', () => {
  it('an expired invite can be resent, which starts its 7 days again', async () => {
    const neha = (await members()).find((m) => m.email === 'neha@acme.example')!;
    expect(Date.now() - new Date(neha.invitedAt!).getTime()).toBeGreaterThan(7 * 86_400_000);
    const res = await call(DEV, 'c_acme', 'POST', `/invites/${neha.id}/resend`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: neha.id,
      kind: 'INVITE',
      status: 'INVITED',
      expired: false,
    });
    // Only pending invites: someone who already joined is not an invite
    const joined = (await members()).find((m) => m.status === 'ACTIVE')!;
    expect((await call(DEV, 'c_acme', 'POST', `/invites/${joined.id}/resend`)).status).toBe(404);
    expect(Date.now() - new Date(String(res.body.invitedAt)).getTime()).toBeLessThan(60_000);
  });
  it('logo changes are for owners and admins, and are logged', async () => {
    const upload = (email: string, companyId: string, type: string) => {
      const form = new FormData();
      form.append('file', new File([new Uint8Array(100)], 'logo', { type }));
      return fetch(`${API}/merchant/logo`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token(email)}`, 'X-Merchant-Id': companyId },
        body: form,
      });
    };
    expect((await upload(MULTI, 'c_zenith', 'image/png')).status).toBe(403);
    expect((await upload(DEV, 'c_acme', 'image/svg+xml')).status).toBe(422); // the API's types only
    expect((await upload(DEV, 'c_acme', 'image/webp')).status).toBe(200);
    const audit = (await call(DEV, 'c_acme', 'GET', '/audit?type=SETTINGS&limit=1'))
      .body as unknown as AuditPage;
    expect(audit.items[0]).toMatchObject({ what: 'Changed the company logo' });
  });
});

describe('general and danger zone', () => {
  it('only owners and admins may change General, and it is logged', async () => {
    const refused = await call(MULTI, 'c_zenith', 'PATCH', '/merchant', { name: 'Zed' });
    expect(refused.status).toBe(403);
    const ok = await call(DEV, 'c_acme', 'PATCH', '/merchant', {
      name: 'Acme Corporation',
      brandColour: '#4338CA',
      currency: 'INR',
      timeZone: 'Asia/Kolkata',
      fyStartMonth: 4,
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ name: 'Acme Corporation' });
    const audit = (await call(DEV, 'c_acme', 'GET', '/audit?type=SETTINGS&limit=1'))
      .body as unknown as AuditPage;
    expect(audit.items[0]).toMatchObject({
      what: 'Changed company details',
      item: 'Acme Corporation',
    });
  });
  it('removing a company needs its exact name, then everyone loses it', async () => {
    const wrong = await call(DEV, 'c_nova', 'DELETE', '/merchant', { confirmName: 'nova retail' });
    expect(wrong.body.error?.code).toBe('NAME_MISMATCH');
    const done = await call(DEV, 'c_nova', 'DELETE', '/merchant', { confirmName: 'Nova Retail' });
    expect(done.status).toBe(200);
    const until = new Date(String(done.body.restoreUntil)).getTime();
    expect(Math.round((until - Date.now()) / 86_400_000)).toBe(30);
    expect(
      Object.values(mockAccounts).some((a) => a.memberships.some((m) => m.companyId === 'c_nova')),
    ).toBe(false);
    expect((await call(DEV, 'c_nova', 'GET', '/members')).status).toBe(403);
  });
});
