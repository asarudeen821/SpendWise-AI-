import { cleanText, generateText, type AiConfig } from '../lib/ai';
import { briefFacts, briefPrompt, onlyKnownNumbers, ruleBrief, type BriefFacts } from '../services/vendorBrief.service';
import type { VendorDetail } from '../services/vendors.service';

// No database: the AI layer and the brief's rules are pure apart from fetch, which is mocked.

const CONFIG: AiConfig = {
  gemini: { apiKey: 'gem-key', model: 'gemini-test', timeoutMs: 1000 },
  groq: { apiKey: 'groq-key', model: 'groq-test', timeoutMs: 1000 },
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const geminiSays = (text: string) => json({ candidates: [{ content: { parts: [{ text }] } }] });
const groqSays = (text: string) => json({ choices: [{ message: { content: text } }] });

const FACTS: BriefFacts = {
  vendor: 'Microsoft',
  yearlySpend: '₹69.3 L',
  changeVsLastYear: '+6%',
  activeSubscriptions: 2,
  nextRenewal: '31 Mar 2027',
  daysToRenewal: 117,
  biggestSubscription: { name: 'Microsoft 365 E3', seatsPurchased: 1650, seatsUnassigned: 26 },
  seatsUnassignedTotal: 53,
  openSavingsIdeas: 1,
  openSavingsTotal: '₹3.1 L',
};

const request = (accept?: (t: string) => boolean) => ({
  prompt: briefPrompt(FACTS),
  fallback: () => ruleBrief(FACTS),
  accept,
});

let fetchMock: jest.SpyInstance;
beforeEach(() => {
  fetchMock = jest.spyOn(global, 'fetch');
});
afterEach(() => fetchMock.mockRestore());

describe('generateText: Gemini first, then Groq, then the template', () => {
  it('uses Gemini when it answers, with the key in a header and the model in the URL', async () => {
    fetchMock.mockResolvedValueOnce(geminiSays('26 seats are unassigned. Ask for a true-down.'));
    const out = await generateText(request(), CONFIG);
    expect(out).toEqual({ text: '26 seats are unassigned. Ask for a true-down.', source: 'gemini', rateLimited: false });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/models/gemini-test:generateContent');
    expect(url).not.toContain('gem-key');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('gem-key');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('turns thinking off for Flash models and honours a base URL', async () => {
    fetchMock.mockResolvedValueOnce(geminiSays('Ask for a true-down.'));
    await generateText(request(), {
      gemini: { apiKey: 'gem-key', model: 'gemini-2.5-flash', timeoutMs: 1000, baseUrl: 'http://fake.local/' },
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://fake.local/v1beta/models/gemini-2.5-flash:generateContent');
    expect(JSON.parse(init.body as string).generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
  });

  it('falls back to Groq when Gemini is rate limited (429)', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'quota' }, 429)).mockResolvedValueOnce(groqSays('Spend is up 6%.'));
    const out = await generateText(request(), CONFIG);
    expect(out.source).toBe('groq');
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer groq-key');
    expect(JSON.parse(init.body as string).model).toBe('groq-test');
  });

  it('falls back to Groq when Gemini times out or the network fails', async () => {
    fetchMock
      .mockRejectedValueOnce(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))
      .mockResolvedValueOnce(groqSays('Ask for a true-down.'));
    expect((await generateText(request(), CONFIG)).source).toBe('groq');
  });

  it('uses the template when both fail', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 500)).mockRejectedValueOnce(new TypeError('fetch failed'));
    const out = await generateText(request(), CONFIG);
    expect(out).toEqual({ text: ruleBrief(FACTS), source: 'rules', rateLimited: false });
  });

  it('treats an empty answer as a failure', async () => {
    fetchMock.mockResolvedValueOnce(geminiSays('   ')).mockResolvedValueOnce(groqSays(''));
    expect((await generateText(request(), CONFIG)).source).toBe('rules');
  });

  it('throws away an answer with a number that is not in the facts', async () => {
    fetchMock
      .mockResolvedValueOnce(geminiSays('Ask for a 15% discount.'))
      .mockResolvedValueOnce(groqSays('26 of 1,650 seats are unassigned.'));
    const out = await generateText(request((t) => onlyKnownNumbers(t, FACTS)), CONFIG);
    expect(out).toEqual({ text: '26 of 1,650 seats are unassigned.', source: 'groq', rateLimited: false });
  });

  it('makes no network call when no key is set', async () => {
    const out = await generateText(request(), {});
    expect(out.source).toBe('rules');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('cleanText', () => {
  it('strips markdown, quotes and line breaks', () => {
    expect(cleanText('"**Ask** for a\n true-down."')).toBe('Ask for a true-down.');
  });
  it('cuts long text at a sentence end', () => {
    const long = `${'Word '.repeat(20).trim()}. ${'More '.repeat(80)}`;
    expect(cleanText(long, 120)).toBe(`${'Word '.repeat(20).trim()}.`);
  });
});

describe('brief facts and rules', () => {
  it('leads with unassigned seats on the biggest subscription', () => {
    expect(ruleBrief(FACTS)).toBe('26 of 1,650 Microsoft 365 E3 seats are not assigned to anyone. Ask for a true-down before the 31 Mar 2027 renewal.');
  });

  it('then open savings ideas, then the change in spend', () => {
    const noSeats = { ...FACTS, biggestSubscription: { name: 'X', seatsPurchased: 100, seatsUnassigned: 0 } };
    expect(ruleBrief(noSeats)).toBe('You have 1 open savings idea worth ₹3.1 L a year with this vendor. Raise them before the 31 Mar 2027 renewal.');
    expect(ruleBrief({ ...noSeats, openSavingsIdeas: 0, changeVsLastYear: '−12%' })).toContain('Spend is down 12% on last year');
    expect(ruleBrief({ ...noSeats, openSavingsIdeas: 0, changeVsLastYear: '+1%', nextRenewal: null })).toBe(
      'Spend is steady at ₹69.3 L a year. Ask for a multi-year discount before your next renewal.',
    );
  });

  it('accepts only numbers that appear in the facts', () => {
    expect(onlyKnownNumbers('Spend is ₹69.3 L, up 6%. Renews 31 Mar 2027.', FACTS)).toBe(true);
    expect(onlyKnownNumbers('Ask for 20% off.', FACTS)).toBe(false);
  });

  it('sends no contact details to the model', () => {
    const detail = {
      name: 'Microsoft',
      accountManager: { name: 'Ritu Sharma', email: 'ritu.s@partner.example', phone: null },
      contactEmail: 'ritu.s@partner.example',
      kpis: { yearlySpend: { value: 6_930_000, formatted: '₹69.3 L' }, changeVsLastYear: 0.06, nextRenewal: '2027-03-31' },
      apps: [{ name: 'Microsoft 365 E3', status: 'ACTIVE', seatsPurchased: 1650, seatsUsed: 1624 }],
      openRecommendations: [],
      openSavingsTotal: { value: 0, formatted: '₹0' },
    } as unknown as VendorDetail;
    const prompt = briefPrompt(briefFacts(detail, '2026-12-04'));
    expect(prompt.user).not.toMatch(/Ritu|partner\.example|@/);
    expect(prompt.user).toContain('Our next renewal with them: 31 Mar 2027, in 117 days');
  });
});
