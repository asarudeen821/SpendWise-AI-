import { withTenant } from '../lib/tenant';
import { routeQuestion, mentionsOtherCompany } from '../services/assistant/fallback';
import { runTool, TOOL_DECLARATIONS, TOOL_NAMES, toHref } from '../services/assistant/tools';
import { seedAssistantCompany } from './assistantFixtures';
import { cleanup, closeDb, createCompany } from './helpers';

let acme: Awaited<ReturnType<typeof createCompany>>;
let nova: Awaited<ReturnType<typeof createCompany>>;

const run = (merchantId: string, name: string, args: unknown = {}) =>
  withTenant(merchantId, (db) => runTool({ db, company: { name: 'Acme', slug: 'acme' } }, name, args));

beforeAll(async () => {
  acme = await createCompany('tools-acme');
  nova = await createCompany('tools-nova');
  await seedAssistantCompany(acme.id);
  await seedAssistantCompany(nova.id, { appName: 'Nova Secret App', cost: 987_654 });
});
afterAll(async () => {
  await cleanup([acme.id, nova.id], []);
  await closeDb();
});

describe('assistant tools', () => {
  it('every tool runs read-only on the tenant transaction and never returns Nova data for Acme', async () => {
    for (const name of TOOL_NAMES) {
      const out = await run(acme.id, name);
      expect(out.ok).toBe(true);
      expect(JSON.stringify(out)).not.toMatch(/Nova Secret App|987654|9,87,654|₹9\.\d+ L/);
    }
  });

  it('findUnusedSeats: seats idle 90+ days, with cost', async () => {
    const out = await run(acme.id, 'findUnusedSeats');
    if (!out.ok) throw new Error(out.error);
    expect(out.output.forModel).toMatchObject({ unusedSeats: 3, daysWithoutSignIn: 90 });
    expect(out.output.display.rows).toEqual([{ label: 'Zoom Business', detail: '3 seats', value: 30_000, valueFormatted: expect.any(String) }]);
    expect(out.output.answer).toMatch(/^Yes\. 3 seats had no sign-in for 90 days\./);
  });

  it('findLeaversWithSeats: names but never e-mail addresses', async () => {
    const out = await run(acme.id, 'findLeaversWithSeats');
    if (!out.ok) throw new Error(out.error);
    expect(out.output.forModel).toMatchObject({ leaversWithSeats: 1, seats: 1 });
    expect(JSON.stringify(out.output)).toMatch(/Rohan Leaver/);
    expect(JSON.stringify(out.output)).not.toMatch(/@/);
  });

  it('listSubscriptions and getUsage find apps by name', async () => {
    const list = await run(acme.id, 'listSubscriptions', { q: 'zoom' });
    expect(list.ok && list.output.forModel).toMatchObject({ matching: 1 });
    const usage = await run(acme.id, 'getUsage', { app: 'Zoom' });
    expect(usage.ok && usage.output.forModel).toMatchObject({ app: 'Zoom Business', seatsPurchased: 10, activeLast30Days: 2 });
    const missing = await run(acme.id, 'getUsage', { app: 'Nova Secret App' });
    expect(missing.ok && missing.output.forModel).toEqual({ found: false, app: 'Nova Secret App' });
  });

  it('getRenewals respects the window', async () => {
    const soon = await run(acme.id, 'getRenewals', { days: 30 });
    expect(soon.ok && soon.output.forModel).toMatchObject({ renewing: 1 });
    const never = await run(acme.id, 'getRenewals', { days: 5 });
    expect(never.ok && never.output.forModel).toMatchObject({ renewing: 0 });
  });

  it('bad arguments and unknown tools come back as errors for the model', async () => {
    expect(await run(acme.id, 'findUnusedSeats', { days: 5 })).toMatchObject({ ok: false });
    expect(await run(acme.id, 'dropTable')).toEqual({ ok: false, error: 'Unknown tool dropTable' });
  });

  it('declarations: no tool takes a company id; links are screen paths', () => {
    expect(JSON.stringify(TOOL_DECLARATIONS)).not.toMatch(/merchant|company_?id|tenant/i);
    expect(toHref('acme', 'renewals')).toBe('/m/acme/renewals');
  });
});

describe('keyword fallback router', () => {
  it.each([
    ['Are we paying for licences nobody uses?', 'findUnusedSeats'],
    ['Which seats have been idle for 120 days?', 'findUnusedSeats'],
    ['Who left but still has seats?', 'findLeaversWithSeats'],
    ['What is renewing this month?', 'getRenewals'],
    ['How much can we save?', 'getRecommendations'],
    ['Who is using Adobe Creative Cloud?', 'getUsage'],
    ['What software are we paying for?', 'listSubscriptions'],
    ['How are we doing?', 'getSpendSummary'],
  ])('%s → %s', (q, tool) => {
    expect(routeQuestion(q).tool).toBe(tool);
  });

  it('reads windows and names from the question', () => {
    expect(routeQuestion('What renews in the next 14 days?').args).toEqual({ days: 14 });
    expect(routeQuestion('Seats unused for 120 days?').args).toEqual({ days: 120 });
    expect(routeQuestion('Who is using Adobe Creative Cloud?').args).toEqual({ app: 'Adobe Creative Cloud' });
    expect(routeQuestion('What does the Sales team use?').args).toEqual({ team: 'Sales' });
  });

  it('spots a question about another of the person\'s companies', () => {
    expect(mentionsOtherCompany('How much does Nova spend?', ['Nova Retail'])).toBe('Nova Retail');
    expect(mentionsOtherCompany('How much do we spend?', ['Nova Retail'])).toBeUndefined();
  });
});
