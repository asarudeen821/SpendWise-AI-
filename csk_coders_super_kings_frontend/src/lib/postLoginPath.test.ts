import type { LoginResponse, Membership } from '@/api/auth';
import { homePath, landingPath, postLoginPath, safeNext } from './postLoginPath';

const company = (slug: string): Membership => ({
  companyId: `c_${slug}`,
  slug,
  name: slug,
  role: 'OWNER',
});

const signedIn = (memberships: Membership[]): LoginResponse => ({
  requires2fa: false,
  accessToken: 't',
  user: { id: 'u', name: 'U', email: 'u@x.in' },
  memberships,
});

describe('safeNext', () => {
  it.each(['/m/acme/renewals', '/companies?tab=1'])('allows same-site path %s', (next) => {
    expect(safeNext(next)).toBe(next);
  });

  it.each(['//evil.com', '/\\evil.com', 'https://evil.com', 'evil', '', null])(
    'rejects %s',
    (next) => {
      expect(safeNext(next)).toBeNull();
    },
  );
});

describe('postLoginPath', () => {
  it('sends 2FA users to /verify with the challenge and next', () => {
    expect(postLoginPath({ requires2fa: true, challengeId: 'ch_1' }, '/m/acme/vendors')).toBe(
      '/verify?c=ch_1&next=%2Fm%2Facme%2Fvendors',
    );
  });

  it('honours a safe ?next= first', () => {
    expect(postLoginPath(signedIn([company('acme')]), '/m/acme/vendors')).toBe('/m/acme/vendors');
  });

  it('ignores an unsafe ?next=', () => {
    expect(postLoginPath(signedIn([company('acme')]), '//evil.com')).toBe('/m/acme/overview');
  });

  it('one company → its overview', () => {
    expect(postLoginPath(signedIn([company('acme')]), null)).toBe('/m/acme/overview');
  });

  it('several companies → /companies', () => {
    expect(postLoginPath(signedIn([company('a'), company('b')]), null)).toBe('/companies');
  });

  it('no companies → /onboarding', () => {
    expect(postLoginPath(signedIn([]), null)).toBe('/onboarding');
  });
});

describe('landingPath (shared by Sign in and the 2-step check)', () => {
  it('uses a safe next, else goes by number of companies', () => {
    expect(landingPath([company('a')], '/companies')).toBe('/companies');
    expect(landingPath([company('a')], 'https://evil.com')).toBe('/m/a/overview');
    expect(landingPath([company('a'), company('b')], null)).toBe('/companies');
    expect(landingPath([], null)).toBe('/onboarding');
  });
});

describe('homePath', () => {
  it('prefers the last company the user opened', () => {
    expect(homePath([company('a'), company('b')], 'b')).toBe('/m/b/overview');
  });

  it('falls back to /companies when the last company is no longer theirs', () => {
    expect(homePath([company('a'), company('b')], 'gone')).toBe('/companies');
  });
});
