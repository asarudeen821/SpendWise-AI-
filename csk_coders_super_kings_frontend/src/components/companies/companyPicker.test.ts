import type { CompanyMembership } from '@/api/me';
import {
  cardLabel,
  filterMemberships,
  lastOpenedId,
  memberOfText,
  sortMemberships,
  statusLine,
  tileColour,
} from './companyPicker';

const company = (over: Partial<CompanyMembership>): CompanyMembership => ({
  companyId: 'c_x',
  slug: 'x',
  name: 'X',
  role: 'ADMIN',
  status: 'ACTIVE',
  pendingForYou: 0,
  lastOpenedAt: null,
  ...over,
});

const acme = company({
  companyId: 'c_acme',
  slug: 'acme',
  name: 'Acme Corp',
  pendingForYou: 3,
  lastOpenedAt: '2026-12-02T09:14:00Z',
  appCount: 86,
  savingsFoundInr: 38_60_000,
});
const nova = company({
  companyId: 'c_nova',
  slug: 'nova',
  name: 'Nova Retail',
  lastOpenedAt: '2026-11-20T15:02:00Z',
  appCount: 24,
  savingsFoundInr: 4_20_000,
});
const paused = company({
  companyId: 'c_p',
  slug: 'paused',
  name: 'Paused Co',
  status: 'SUSPENDED',
  lastOpenedAt: '2026-12-03T00:00:00Z',
});
const never = company({ companyId: 'c_b', slug: 'beta', name: 'Beta' });

describe('company picker rules', () => {
  it('sorts active first, newest opened first, then by name; paused last', () => {
    expect(sortMemberships([never, paused, nova, acme]).map((m) => m.name)).toEqual([
      'Acme Corp',
      'Nova Retail',
      'Beta',
      'Paused Co',
    ]);
  });

  it('gives "Last opened" to the newest active company only', () => {
    expect(lastOpenedId([nova, paused, acme])).toBe('c_acme');
    expect(lastOpenedId([never, paused])).toBeNull();
  });

  it('searches name or slug, ignoring case', () => {
    expect(filterMemberships([acme, nova], '  ACME ')).toEqual([acme]);
    expect(filterMemberships([acme, nova], 'nov')).toEqual([nova]);
    expect(filterMemberships([acme, nova], '')).toEqual([acme, nova]);
  });

  it('uses the board wording', () => {
    expect(memberOfText(2)).toBe("You're a member of 2 companies. Which one do you want to open?");
    expect(memberOfText(1)).toMatch(/^You're a member of 1 company\./);
    expect(memberOfText(0)).toBe('None of your companies can be opened right now.');
    expect(statusLine(acme)).toBe('3 approvals waiting on you');
    expect(statusLine(company({ pendingForYou: 1 }))).toBe('1 approval waiting on you');
    expect(statusLine(nova)).toBe('No actions waiting');
  });

  it('reads the whole card in one sentence', () => {
    expect(cardLabel(acme)).toBe(
      'Open Acme Corp. Your role: Admin. 86 apps. ₹38.6 L savings found. 3 approvals waiting on you. Last opened 2 Dec 2026.',
    );
    expect(cardLabel(paused)).toContain('Paused by SpendWise. Contact your admin.');
    expect(cardLabel(paused)).not.toContain('Open ');
  });

  it('keeps the board colours: Acme indigo, Nova teal', () => {
    expect(tileColour('acme')).toBe('#4338CA');
    expect(tileColour('nova')).toBe('#0F766E');
  });
});
