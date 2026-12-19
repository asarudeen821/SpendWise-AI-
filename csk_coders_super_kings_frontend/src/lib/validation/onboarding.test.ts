import { describe, expect, it } from 'vitest';
import { progressText } from '@/lib/onboardingOptions';
import { buildDemoSubscriptionsCsv, parseSubscriptionsCsv, readDate } from '@/mocks/onboarding';
import {
  companyStepSchema,
  makeTeamSchema,
  TEAM_MESSAGES,
  validateDataFile,
  validateLogo,
} from './onboarding';

const file = (name: string, type: string, bytes: number) =>
  new File([new Uint8Array(bytes)], name, { type });

describe('progressText', () => {
  it('is 25% per finished step and 2 minutes per step left', () => {
    expect(progressText(0).text).toBe('0% done · about 8 min left');
    expect(progressText(1).text).toBe('25% done · about 6 min left');
    expect(progressText(2).text).toBe('50% done · about 4 min left');
    expect(progressText(3).text).toBe('75% done · about 2 min left');
    expect(progressText(4).text).toBe('100% done');
  });
});

describe('company step', () => {
  const good = {
    name: 'Acme Corp',
    brandColour: '#4338CA',
    currency: 'INR',
    timeZone: 'Asia/Kolkata',
    fyStartMonth: 4,
  } as const;

  it('accepts the board defaults', () => {
    expect(companyStepSchema.safeParse(good).success).toBe(true);
  });

  it('needs a name of 2 to 80 characters', () => {
    const issue = (name: string) =>
      companyStepSchema.safeParse({ ...good, name }).error?.issues[0]?.message;
    expect(issue(' ')).toBe('Enter your company name');
    expect(issue('x'.repeat(81))).toBe('Use 80 characters or fewer');
  });

  it('logo: PNG, JPG or WebP up to 1 MB (what the API accepts)', () => {
    const problem = 'Use a PNG, JPG or WebP file up to 1 MB';
    expect(validateLogo(file('logo.png', 'image/png', 2000))).toBeNull();
    expect(validateLogo(file('logo.jpg', 'image/jpeg', 2000))).toBeNull();
    expect(validateLogo(file('logo.webp', 'image/webp', 2000))).toBeNull();
    expect(validateLogo(file('logo.svg', 'image/svg+xml', 2000))).toBe(problem);
    expect(validateLogo(file('logo.jpg', 'image/jpeg', 3 * 1024 * 1024))).toBe(problem);
    expect(validateLogo(file('big.png', 'image/png', 1024 * 1024 + 1))).toBe(problem);
  });
});

describe('data file', () => {
  it('takes .csv and .xlsx up to 5 MB', () => {
    expect(validateDataFile(file('subs.csv', 'text/csv', 10))).toBeNull();
    expect(validateDataFile(file('subs.xlsx', '', 10))).toBeNull();
    expect(validateDataFile(file('subs.pdf', 'application/pdf', 10))).toBe(
      'Use a .csv or .xlsx file',
    );
    expect(validateDataFile(file('subs.csv', 'text/csv', 5 * 1024 * 1024 + 1))).toMatch(/5 MB/);
  });

  it('the demo file has 86 rows and one bad date on row 7', () => {
    const rows = parseSubscriptionsCsv(buildDemoSubscriptionsCsv());
    if (!Array.isArray(rows)) throw new Error('columns missing');
    expect(rows).toHaveLength(86);
    expect(rows.filter((r) => r.problem)).toEqual([
      expect.objectContaining({
        row: 7,
        app: 'Miro Business',
        problem: "31 February isn't a real date.",
      }),
    ]);
    expect(rows[0]).toMatchObject({
      app: 'Salesforce Sales Cloud',
      seats: 200,
      renewsOn: '2027-01-14',
    });
  });

  it('reports missing columns and unreadable dates', () => {
    expect(parseSubscriptionsCsv('app,seats\nSlack,10')).toEqual({ missing: ['renewal_date'] });
    expect(readDate('2028-02-29')).toEqual({ iso: '2028-02-29' });
    expect(readDate('29/02/2027')).toEqual({ problem: "29 February isn't a real date." });
    expect(readDate('next year')).toEqual({
      problem: `"next year" isn't a date we can read. Use YYYY-MM-DD.`,
    });
  });
});

describe('team step', () => {
  const schema = makeTeamSchema('priya@acme-corp.example');
  const messages = (invites: { email: string; role: 'FINANCE' }[]) =>
    schema.safeParse({ invites }).error?.issues.map((i) => [i.path.join('.'), i.message]);

  it('ignores empty rows and lower-cases the rest', () => {
    const result = schema.parse({
      invites: [
        { email: 'Kavya@Acme.example', role: 'FINANCE' },
        { email: '', role: 'PROCUREMENT' },
      ],
    });
    expect(result.invites).toEqual([{ email: 'kavya@acme.example', role: 'FINANCE' }]);
  });

  it('needs at least one email', () => {
    expect(messages([{ email: '', role: 'FINANCE' }])).toEqual([
      ['invites.0.email', TEAM_MESSAGES.none],
    ]);
  });

  it('checks bad, repeated and own emails', () => {
    expect(
      messages([
        { email: 'not-an-email', role: 'FINANCE' },
        { email: 'a@x.example', role: 'FINANCE' },
        { email: 'A@x.example', role: 'FINANCE' },
        { email: 'priya@acme-corp.example', role: 'FINANCE' },
      ]),
    ).toEqual([
      ['invites.0.email', TEAM_MESSAGES.invalid],
      ['invites.2.email', TEAM_MESSAGES.duplicate],
      ['invites.3.email', TEAM_MESSAGES.self],
    ]);
  });
});
