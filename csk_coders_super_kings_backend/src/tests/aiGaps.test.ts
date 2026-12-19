import { checkAiModels, generateText, type AiConfig } from '../lib/ai';
import { coolDown, isCooling, MAX_COOLDOWN_MS, retryAfterMs } from '../lib/ai/cooldown';
import { groqMaxTokens, thinkingOff } from '../lib/ai/providers';
import { extractTerms, groundField } from '../services/contracts/extractTerms';
import { briefPrompt, factLines, onlyKnownNumbers } from '../services/vendorBrief.service';
import { readDocument } from '../services/contracts/readDocument';
import { makeJobQueue, MAX_RUNNING_EXTRACT_JOBS } from '../services/contracts/extract.service';
import { unknownNumbers } from '../services/assistant/verify';
import { REASON_CONCURRENCY, reasonOutdated, writeReason, writeReasons, type Candidate } from '../services/recommendationEngine';
import { scannedSamplePdf } from './scanPdf';

// No database: cancelling AI calls, rate limits, the reason queue, the contract privacy switch and OCR of
// scanned PDFs. fetch is mocked; OCR runs Tesseract for real (its English data is cached after the first run).

const CONFIG: AiConfig = {
  gemini: { apiKey: 'gem-key', model: 'gemini-test', timeoutMs: 2000 },
  groq: { apiKey: 'groq-key', model: 'groq-test', timeoutMs: 2000 },
};
const GEMINI_ONLY: AiConfig = { gemini: CONFIG.gemini };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const geminiSays = (text: string) => json({ candidates: [{ content: { parts: [{ text }] } }] });

const prompt = { system: 's', user: 'u', maxTokens: 50 };

let fetchMock: jest.SpyInstance;
beforeEach(() => {
  fetchMock = jest.spyOn(global, 'fetch');
});
afterEach(() => fetchMock.mockRestore());

/** A fetch that never answers until its signal aborts, like a slow model. */
const hangs = (_url: unknown, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });

const candidate = (i: number): Candidate => ({
  rule: 1,
  action: 'CANCEL' as Candidate['action'],
  fingerprint: `fp-${i}`,
  appId: null,
  appLabel: `App ${i}`,
  ownerUserId: null,
  title: `Cancel App ${i}`,
  template: `App ${i} is hardly used.`,
  evidence: [],
  confidence: 'HIGH' as Candidate['confidence'],
  saving: 0,
  basis: 0,
});

describe('generateText: cancelling and rate limits', () => {
  it('an aborted call stops at once, tries no other provider and uses the fallback', async () => {
    fetchMock.mockImplementation(hangs);
    const stop = new AbortController();
    const out = generateText({ prompt, fallback: () => 'template', signal: stop.signal }, CONFIG);
    stop.abort();
    expect(await out).toEqual({ text: 'template', source: 'rules', rateLimited: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a 429 from Gemini moves on to Groq; Groq answering means the run is not rate-limited', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 429)).mockResolvedValueOnce(json({ choices: [{ message: { content: 'From Groq.' } }] }));
    const out = await generateText({ prompt, fallback: () => 'template' }, CONFIG);
    expect(out).toEqual({ text: 'From Groq.', source: 'groq', rateLimited: false });
  });

  it('rateLimited when nothing answered and a provider was rate-limited', async () => {
    fetchMock.mockResolvedValue(json({}, 429));
    const out = await generateText({ prompt, fallback: () => 'template' }, CONFIG);
    expect(out).toEqual({ text: 'template', source: 'rules', rateLimited: true });
  });
});

describe('writeReason / writeReasons', () => {
  it('the timeout cancels the call in flight and keeps the template', async () => {
    let signal: AbortSignal | undefined;
    fetchMock.mockImplementation((url, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return hangs(url, init);
    });
    const out = await writeReason(candidate(1), 50, GEMINI_ONLY);
    expect(out.text).toBe('App 1 is hardly used.');
    expect(signal?.aborted).toBe(true);
  });

  it(`runs at most ${REASON_CONCURRENCY} calls at once and keeps the model's sentences`, async () => {
    let inFlight = 0;
    let most = 0;
    fetchMock.mockImplementation(async () => {
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight--;
      return geminiSays('Nobody opens it any more.');
    });
    const list = Array.from({ length: 10 }, (_, i) => candidate(i));
    const out = await writeReasons(list, { config: GEMINI_ONLY, timeoutMs: 2000 });
    expect(most).toBe(REASON_CONCURRENCY);
    expect(fetchMock).toHaveBeenCalledTimes(10);
    expect(out.size).toBe(10);
    expect(out.get('fp-3')).toBe('Nobody opens it any more.');
  });

  it('stops starting new calls after a 429; those ideas keep their template', async () => {
    fetchMock.mockResolvedValue(json({}, 429));
    const out = await writeReasons(Array.from({ length: 30 }, (_, i) => candidate(i)), { config: GEMINI_ONLY });
    expect(out.size).toBe(0);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(REASON_CONCURRENCY);
  });

  it('makes no calls when no model is set up', async () => {
    const out = await writeReasons([candidate(1)], { config: {} });
    expect(out.size).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('contract reading', () => {
  const PAGES = ['Vendor: Adobe\nTerm: 3 Jan 2026 to 2 Jan 2027\nSeats: 140 named users'];

  it('with AI off (AI_CONTRACTS=off) the text is never sent; the rules read it', async () => {
    const out = await extractTerms(PAGES, CONFIG, { useAi: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(out.source).toBe('rules');
    expect(out.fields.seats.value).toBe(140);
  });

  it('with AI on, the model is asked', async () => {
    fetchMock.mockResolvedValue(geminiSays('not json'));
    await extractTerms(PAGES, GEMINI_ONLY, { useAi: true });
    expect(fetchMock).toHaveBeenCalled();
  });

  it('a scanned PDF (no text layer) is read with OCR, page by page', async () => {
    fetchMock.mockRestore(); // Tesseract may fetch its language data
    const steps: string[] = [];
    const doc = await readDocument(await scannedSamplePdf(), 'application/pdf', async (p) => {
      steps.push(`${p.stage} ${p.page}/${p.pages}`);
    });
    expect(steps).toEqual(['READING_TEXT 1/1', 'OCR 1/1']);
    const text = doc.pages.join('\n');
    expect(text).toMatch(/Adobe Creative Cloud/);
    expect(text).toMatch(/140 named users/);
    const { fields } = await extractTerms(doc.pages, {}, { useAi: false });
    expect(fields.noticeDays.value).toBe(30);
    expect(fields.seats.value).toBe(140);
  }, 120_000);
});

describe('second review', () => {
  it('A: all the reason calls of one run stop at the budget, and calls in flight are cancelled', async () => {
    const signals: AbortSignal[] = [];
    fetchMock.mockImplementation((url, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal);
      return hangs(url, init);
    });
    const started = Date.now();
    const out = await writeReasons(Array.from({ length: 20 }, (_, i) => candidate(i)), { config: GEMINI_ONLY, timeoutMs: 5000, budgetMs: 200 });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(out.size).toBe(0);
    expect(signals).toHaveLength(REASON_CONCURRENCY); // no new call after the deadline
    expect(signals.every((s) => s.aborted)).toBe(true);
  });

  it('C: a reason quoting a number the facts no longer have is outdated', () => {
    const facts = { template: 'Zoom has 20 seats nobody used in 90 days.', evidence: ['20 of 140 seats are idle.', 'Zoom costs ₹3.4 L a year.'] };
    expect(reasonOutdated('12 seats have gone unused for 90 days.', facts)).toBe(true);
    expect(reasonOutdated('20 seats have gone unused for 90 days.', facts)).toBe(false);
    expect(reasonOutdated('Nobody has opened these seats in months.', facts)).toBe(false);
    expect(reasonOutdated('It costs ₹3.4 L a year, and 20 seats sit idle.', facts)).toBe(false);
  });

  it('D: numbers no tool returned are flagged; money, dates, percentages and small counts that match pass', () => {
    const tools = [{ openIdeas: 24, yearlySaving: '₹35.5 L', biggest: [{ app: 'Zoom Business', saving: '₹6.2 L', renews: '2027-01-03', usedPct: 41 }] }];
    const ok = 'You could save ₹35.5 L across 24 ideas. Zoom Business (41% used, renews 3 Jan 2027) is the biggest at ₹6.2 L; 3 more are close.';
    expect(unknownNumbers(ok, tools)).toEqual([]);
    expect(unknownNumbers('You could save ₹9.9 L across 24 ideas.', tools)).toEqual([9.9]);
    expect(unknownNumbers('Slack has 1,650 seats.', [{ seats: 1650 }])).toEqual([]);
    expect(unknownNumbers('Today is 5 Dec 2026.', ['Today is 5 Dec 2026.'])).toEqual([]);
  });

  it(`E: at most ${MAX_RUNNING_EXTRACT_JOBS} readings run at once; a failing one doesn't block the rest`, async () => {
    const queue = makeJobQueue(MAX_RUNNING_EXTRACT_JOBS);
    let running = 0;
    let most = 0;
    let finished = 0;
    const job = (fail = false) => async () => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 10));
      running--;
      finished++;
      if (fail) throw new Error('boom');
    };
    for (let i = 0; i < 7; i++) queue.add(job(i === 1));
    expect(queue.stats()).toEqual({ running: MAX_RUNNING_EXTRACT_JOBS, waiting: 5 });
    await new Promise((r) => setTimeout(r, 200));
    expect(most).toBe(MAX_RUNNING_EXTRACT_JOBS);
    expect(finished).toBe(7);
    expect(queue.stats()).toEqual({ running: 0, waiting: 0 });
  });

  it('B: a mixed PDF (scanned page, then a text page) keeps both pages', async () => {
    fetchMock.mockRestore();
    const lines = ['Schedule B: renewal terms', 'Either party may end this order with 30 days notice.', 'Support: email and phone, 9 am to 6 pm IST.'];
    const doc = await readDocument(await scannedSamplePdf({ textPage: lines }), 'application/pdf', async () => {});
    expect(doc.pages).toHaveLength(2);
    expect(doc.pages[0]).toMatch(/Adobe Creative Cloud/); // OCR
    expect(doc.pages[1]).toMatch(/Schedule B: renewal terms/); // its own text, untouched
  }, 120_000);
});

describe('thinkingOff: the setting each Gemini generation accepts', () => {
  it('Gemini 3+ flash and the -latest aliases: thinkingLevel; 2.x flash: thinkingBudget 0; others: nothing', () => {
    expect(thinkingOff('gemini-3.5-flash-lite')).toEqual({ thinkingConfig: { thinkingLevel: 'minimal' } });
    expect(thinkingOff('gemini-3.5-flash')).toEqual({ thinkingConfig: { thinkingLevel: 'minimal' } });
    expect(thinkingOff('gemini-flash-latest')).toEqual({ thinkingConfig: { thinkingLevel: 'minimal' } });
    expect(thinkingOff('gemini-2.5-flash')).toEqual({ thinkingConfig: { thinkingBudget: 0 } });
    expect(thinkingOff('gemini-3.1-pro-preview')).toEqual({});
  });
});

describe('third review', () => {
  const PAGES = [
    'Order form ADB-2026-0142\nVendor: Adobe\nSeats: 140 named users\nPrice: INR 2,450 per seat per year',
    "Renewal: this order renews automatically\nunless either party gives 30 days’ written notice before the end of the term.",
  ];
  const raw = (value: unknown, quote: string | null, page: number | null, confidence = 1) => ({ value, confidence, quote, page });

  it('1: a quote really in the document keeps HIGH confidence (case, curly quotes and line breaks aside)', () => {
    const f = groundField('noticeDays', raw(30, "gives 30 days' written notice", 2), PAGES);
    expect(f).toMatchObject({ value: 30, confidence: 1, page: 2 });
    expect(groundField('vendor', raw('Adobe', 'VENDOR: ADOBE', 1), PAGES).confidence).toBe(1);
    expect(groundField('autoRenew', raw(true, 'this order renews automatically unless either party', 2), PAGES).confidence).toBe(1);
  });

  it('1: a quote the document does not have: "Check this" (0.5) and the quote is dropped', () => {
    const f = groundField('seats', raw(200, 'Seats: 200 named users', 1), PAGES);
    expect(f).toEqual({ value: 200, confidence: 0.5, quote: null, page: null });
    expect(groundField('vendor', raw('Adobe', null, 1), PAGES).confidence).toBe(0.5);
  });

  it('1: a real quote that does not show the number is flagged but kept; a wrong page is corrected', () => {
    const f = groundField('pricePerSeat', raw(2400, 'Price: INR 2,450 per seat per year', 1), PAGES);
    expect(f).toMatchObject({ confidence: 0.5, quote: 'Price: INR 2,450 per seat per year' });
    expect(groundField('pricePerSeat', raw(2450, 'INR 2,450 per seat', 1), PAGES).confidence).toBe(1);
    expect(groundField('vendor', raw('Adobe', 'Vendor: Adobe', 2), PAGES).page).toBe(1);
  });

  it('2: the brief facts are plain words; our savings ideas are not an offer; every number still allowed', () => {
    const facts = {
      vendor: 'Microsoft', yearlySpend: '₹69.3 L', changeVsLastYear: '+6%', activeSubscriptions: 2, nextRenewal: '31 Mar 2027',
      daysToRenewal: 116, biggestSubscription: { name: 'Microsoft 365 E3', seatsPurchased: 1650, seatsUnassigned: 26 },
      seatsUnassignedTotal: 53, openSavingsIdeas: 1, openSavingsTotal: '₹3.1 L',
    };
    const text = factLines(facts);
    expect(text).toContain('not anything the vendor has offered');
    expect(text).toContain('Savings ideas our own tool found for this vendor and we have not acted on yet: 1, worth ₹3.1 L a year to us');
    expect(text).not.toMatch(/[{}"]/); // no JSON
    expect(onlyKnownNumbers(text, facts)).toBe(true);
    expect(briefPrompt(facts).system).toContain('a true-down');
  });
});

describe('fourth review', () => {
  it('groqMaxTokens: reasoning models get room to think; others only what was asked', () => {
    expect(groqMaxTokens('openai/gpt-oss-120b', 80)).toBe(1024);
    expect(groqMaxTokens('deepseek-r1-distill-llama-70b', 160)).toBe(1024);
    expect(groqMaxTokens('qwen/qwen3.8-27b', 80)).toBe(80);
    expect(groqMaxTokens('llama-3.1-8b-instant', 512)).toBe(512);
  });

  it('checkAiModels: a retired Groq model, a refused Gemini model and a busy provider are told apart', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ data: [{ id: 'qwen/qwen3.8-27b' }] }))
      .mockResolvedValueOnce(json({ error: { message: 'This model is no longer available to new users.' } }, 404));
    const out = await checkAiModels({
      groq: { apiKey: 'k', model: 'llama-3.3-70b-versatile', timeoutMs: 1000 },
      gemini: { apiKey: 'k', model: 'gemini-2.5-flash', timeoutMs: 1000 },
    });
    expect(out).toEqual([
      { provider: 'groq', model: 'llama-3.3-70b-versatile', ok: false, detail: 'Groq no longer offers this model' },
      { provider: 'gemini', model: 'gemini-2.5-flash', ok: false, detail: 'HTTP 404: This model is no longer available to new users.' },
    ]);

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(json({ data: [{ id: 'qwen/qwen3.8-27b' }] })).mockResolvedValueOnce(json({}, 429));
    const ok = await checkAiModels({
      groq: { apiKey: 'k', model: 'qwen/qwen3.8-27b', timeoutMs: 1000 },
      gemini: { apiKey: 'k', model: 'gemini-3.5-flash-lite', timeoutMs: 1000 },
    });
    expect(ok.map((c) => c.ok)).toEqual([true, null]); // 429 = busy, not a model problem
    expect(JSON.stringify(ok)).not.toContain('"k"'); // the key never appears
  });

  it('dates: a real quote that does not show the date is flagged; any date format the rules read counts', () => {
    const pages = ['Term: 3 Jan 2026 to 2 Jan 2027\nStart 2026-01-03'];
    const raw = (value: string, quote: string) => ({ value, confidence: 1, quote, page: 1 });
    expect(groundField('endDate', raw('2027-01-02', 'Term: 3 Jan 2026 to 2 Jan 2027'), pages).confidence).toBe(1);
    expect(groundField('startDate', raw('2026-01-03', 'Start 2026-01-03'), pages).confidence).toBe(1);
    // worked out by the model (the day after the end date), or simply wrong: "Check this"
    expect(groundField('renewalDate', raw('2027-01-03', 'Term: 3 Jan 2026 to 2 Jan 2027'), pages).confidence).toBe(0.5);
    expect(groundField('endDate', raw('2027-02-02', 'Term: 3 Jan 2026 to 2 Jan 2027'), pages).confidence).toBe(0.5);
  });
});

describe('cooldown after a 429', () => {
  it('Gemini answering 429 is skipped (no call) until the wait it asked for; Groq answers meanwhile', async () => {
    const geminiBusy = new Response(JSON.stringify({ error: { details: [{ retryDelay: '30s' }] } }), { status: 429 });
    fetchMock
      .mockResolvedValueOnce(geminiBusy)
      .mockImplementation(async () => json({ choices: [{ message: { content: 'From Groq.' } }] })); // a fresh body per call
    expect((await generateText({ prompt, fallback: () => 't' }, CONFIG)).source).toBe('groq');
    expect(isCooling('gemini')).toBe(true);
    expect(isCooling('gemini', Date.now() + 31_000)).toBe(false); // 30 s, as Gemini asked

    fetchMock.mockClear();
    expect((await generateText({ prompt, fallback: () => 't' }, CONFIG)).source).toBe('groq');
    expect(fetchMock).toHaveBeenCalledTimes(1); // Groq only: Gemini was skipped
    expect(String(fetchMock.mock.calls[0][0])).toContain('groq');
  });

  it('reads the wait from Retry-After (Groq) or retryDelay (Gemini), and never waits more than 15 minutes', () => {
    expect(retryAfterMs(new Headers({ 'retry-after': '12' }), '')).toBe(12_000);
    expect(retryAfterMs(new Headers(), '{"retryDelay": "16467s"}')).toBe(16_467_000);
    expect(retryAfterMs(new Headers(), '{}')).toBeUndefined();
    const now = Date.now();
    coolDown('groq', 16_467_000, now);
    expect(isCooling('groq', now + MAX_COOLDOWN_MS - 1)).toBe(true);
    expect(isCooling('groq', now + MAX_COOLDOWN_MS + 1)).toBe(false);
  });

  it('the startup check puts a Gemini whose daily quota is spent on cooldown', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"error":{"details":[{"retryDelay":"600s"}]}}', { status: 429 }));
    const [g] = await checkAiModels({ gemini: { apiKey: 'k', model: 'gemini-3.5-flash', timeoutMs: 1000 } });
    expect(g.ok).toBeNull();
    expect(isCooling('gemini')).toBe(true);
  });
});
