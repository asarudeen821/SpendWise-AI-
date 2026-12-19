import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import type { Role } from '@/api/auth';
import type { SaveFromJob } from '@/api/contractReader';
import { checkContractFile } from '@/components/contracts/contractFormat';
import { progressText } from '@/components/contractReader/readerFormat';
import { POLL_MS } from '@/hooks/useContractReader';
import { session } from '@/lib/session';
import { subscriptionsFor } from '@/mocks/subscriptionsData';
import { mockAccounts } from '@/mocks/data';
import { server } from '@/mocks/server';
import { renderRoute } from '@/test/renderRoute';

// pdf.js needs a real canvas; the preview's drawing is checked by hand in the browser.
vi.mock('@/components/contractReader/pdfRender', () => ({
  openPdf: async () => ({ pages: 1, draw: async () => {}, close: async () => {} }),
}));

/* jsdom's FormData and File can't go through Node's fetch, so uploads use Node's own (as in Contracts.test). */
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

// Polling runs on timers: tests move the clock on 1.5 s at a time.
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
});

const dev = mockAccounts['dev@consultant.app']!;
function signInAs(role: Role) {
  session.signIn({
    accessToken: 't',
    user: dev.user,
    memberships: [{ ...dev.memberships[0]!, role }],
  });
}

const setup = (opts: Parameters<typeof userEvent.setup>[0] = {}) =>
  userEvent.setup({ advanceTimers: vi.advanceTimersByTime, ...opts });

/** One more poll. */
const tick = () => act(() => vi.advanceTimersByTimeAsync(POLL_MS));

/** Polls until "What we found" (or the failure card) shows. */
async function readToEnd(until: () => HTMLElement | null) {
  for (let i = 0; i < 10 && !until(); i++) await tick();
  return waitFor(() => expect(until()).not.toBeNull());
}
const foundForm = () => screen.queryByRole('form', { name: 'What we found' });

function withMobile(run: () => Promise<void>) {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  return run().finally(() => {
    window.matchMedia = original;
  });
}

/** Counts requests to a route without answering them (they fall through to the mock). */
function count(method: 'get' | 'post', path: string) {
  const seen = { n: 0, bodies: [] as unknown[] };
  server.use(
    http[method](path, async ({ request }) => {
      seen.n += 1;
      if (method === 'post' && request.headers.get('Content-Type')?.includes('json')) {
        seen.bodies.push(await request.clone().json());
      }
      return undefined;
    }),
  );
  return seen;
}

describe('contract reader helpers', () => {
  it('accepts PDF, Word, PNG and JPG up to 20 MB', () => {
    const file = (name: string, type: string, size = 10) => {
      const f = new File(['x'], name, { type });
      Object.defineProperty(f, 'size', { value: size });
      return f;
    };
    expect(checkContractFile(file('a.pdf', 'application/pdf'))).toBeNull();
    expect(checkContractFile(file('a.docx', ''))).toBeNull();
    expect(checkContractFile(file('scan.JPG', 'image/jpeg'))).toBeNull();
    expect(checkContractFile(file('a.zip', 'application/zip'))).toBe(
      'Choose a PDF, Word file (.docx), PNG or JPG',
    );
    expect(checkContractFile(file('big.pdf', 'application/pdf', 21 * 1024 * 1024))).toBe(
      'This file is over 20 MB. Save a smaller copy and try again.',
    );
  });

  it('says which page it is reading', () => {
    expect(progressText({ stage: 'READING_TEXT', page: 3, pages: 8 })).toBe('Reading page 3 of 8…');
    expect(progressText({ stage: 'FINDING_TERMS', page: 8, pages: 8 })).toBe(
      'Finding the dates and prices…',
    );
  });
});

describe('Read a contract with AI', () => {
  it('shows the intro, the drop zone and the last readings', async () => {
    signInAs('ADMIN');
    renderRoute('/m/acme/contracts/read');
    expect(
      await screen.findByRole('heading', { name: 'Read a contract with AI' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Upload a contract or order form. SpendWise finds the renewal date, notice period, price and seats, so you only check them.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('PDF, Word or a scanned image, up to 20 MB')).toBeInTheDocument();
    expect(
      screen.getByText(/Otherwise it's read by pattern matching on our server/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose a file' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try a sample contract' })).toBeInTheDocument();

    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByText('sample-contract.pdf')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Adobe Creative Cloud')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Ready to check')).toBeInTheDocument();
    expect(within(rows[2]!).getByText("Couldn't read")).toBeInTheDocument();
    expect(within(rows[0]!).getByText(/^\d{1,2} [A-Z][a-z]{2} \d{4}$/)).toBeInTheDocument();
  });

  it('refuses other file types and files over 20 MB in place, without uploading', async () => {
    const user = setup({ applyAccept: false });
    const uploads = count('post', '/api/contracts/extract');
    signInAs('ADMIN');
    renderRoute('/m/acme/contracts/read');
    const input = await screen.findByLabelText('Contract file');

    await user.upload(input, new File(['PK'], 'contracts.zip', { type: 'application/zip' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Choose a PDF, Word file (.docx), PNG or JPG',
    );

    const big = new File(['%PDF-'], 'big.pdf', { type: 'application/pdf' });
    Object.defineProperty(big, 'size', { value: 21 * 1024 * 1024 });
    await user.upload(input, big);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This file is over 20 MB. Save a smaller copy and try again.',
    );
    expect(uploads.n).toBe(0);
  });

  it('the sample, end to end: reading, what we found, a check, saved', async () => {
    const user = setup();
    signInAs('ADMIN');
    renderRoute('/m/acme/contracts/read');
    render(<Toaster />);
    await user.click(await screen.findByRole('button', { name: 'Try a sample contract' }));

    // Step 2
    await tick();
    expect(
      await screen.findByRole('progressbar', { name: 'Reading the contract' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Reading page 1 of 1…');

    // Step 3
    await readToEnd(foundForm);
    const form = foundForm()!;
    expect(within(form).getByLabelText('Vendor')).toHaveValue('Adobe');
    expect(within(form).getByLabelText('End date')).toHaveValue('2027-01-02');
    expect(within(form).getByLabelText('Renewal date')).toHaveValue('2027-01-03');
    expect(within(form).getByLabelText('Notice period (days)')).toHaveValue(30);
    expect(within(form).getByLabelText('Seats')).toHaveValue(140);
    await waitFor(() =>
      expect(within(form).getByLabelText('App')).toHaveDisplayValue('Adobe Creative Cloud'),
    );
    expect(within(form).getAllByText('High').length).toBeGreaterThan(5);
    expect(within(form).getByText('Check this')).toBeInTheDocument();
    expect(within(form).getByText('Read by Gemini.')).toBeInTheDocument();
    expect(within(form).queryByText(/Found by pattern matching/)).not.toBeInTheDocument();
    expect(within(form).getByText(/30 days' written notice/)).toBeInTheDocument();
    expect(within(form).getAllByRole('button', { name: 'Found on page 1' }).length).toBeGreaterThan(
      0,
    );

    await user.click(within(form).getByRole('button', { name: 'Notice period (days) is right' }));
    await user.click(within(form).getByRole('button', { name: 'Looks right, save' }));

    // Step 4
    expect(
      await screen.findByRole('heading', { name: 'Contract saved to Adobe Creative Cloud' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Contract saved to Adobe Creative Cloud', {
        selector: '[data-title]',
      }),
    ).toBeInTheDocument();
    const adobe = subscriptionsFor('c_acme').find((s) => s.name === 'Adobe Creative Cloud')!;
    expect(screen.getByRole('link', { name: 'See renewal' })).toHaveAttribute(
      'href',
      `/m/acme/renewals?app=${encodeURIComponent(adobe.id)}`,
    );
    expect(screen.getByRole('link', { name: 'Open contract' }).getAttribute('href')).toMatch(
      /^\/m\/acme\/contracts\?contract=c-ai-\d+$/,
    );

    await user.click(screen.getByRole('button', { name: 'Read another contract' }));
    expect(
      await screen.findByRole('button', { name: 'Try a sample contract' }),
    ).toBeInTheDocument();
  });

  it('a "Check this" field blocks saving until it is ticked or changed; save posts { jobId, subscriptionId, fields }', async () => {
    const user = setup();
    const saves = count('post', '/api/contracts');
    signInAs('FINANCE');
    renderRoute('/m/acme/contracts/read');
    await user.click(await screen.findByRole('button', { name: 'Try a sample contract' }));
    await readToEnd(foundForm);
    const form = foundForm()!;
    await waitFor(() =>
      expect(within(form).getByLabelText('App')).toHaveDisplayValue('Adobe Creative Cloud'),
    );

    await user.click(within(form).getByRole('button', { name: 'Looks right, save' }));
    expect(
      await within(form).findByText("Check this value, or tick it if it's right"),
    ).toBeInTheDocument();
    expect(saves.n).toBe(0);

    // Changing the value counts as checking it.
    const notice = within(form).getByLabelText('Notice period (days)');
    await user.clear(notice);
    await user.type(notice, '45');
    await user.click(within(form).getByRole('button', { name: 'Looks right, save' }));

    await screen.findByRole('heading', { name: 'Contract saved to Adobe Creative Cloud' });
    expect(saves.n).toBe(1);
    const body = saves.bodies[0] as SaveFromJob;
    expect(Object.keys(body).sort()).toEqual(['fields', 'jobId', 'subscriptionId']);
    expect(body.subscriptionId).toBe(
      subscriptionsFor('c_acme').find((s) => s.name === 'Adobe Creative Cloud')!.id,
    );
    expect(body.fields).toEqual({
      vendorName: 'Adobe',
      startDate: '2026-01-03',
      endDate: '2027-01-02',
      renewalDate: '2027-01-03',
      noticeDays: 45,
      pricePerSeat: 2450,
      seats: 140,
      autoRenew: true,
    });
  });

  it("a file that can't be read says so and offers to enter it by hand", async () => {
    const user = setup();
    signInAs('PROCUREMENT');
    renderRoute('/m/acme/contracts/read');
    await user.upload(
      await screen.findByLabelText('Contract file'),
      new File(['\u0089PNG'], 'Miro scan.png', { type: 'image/png' }),
    );
    await readToEnd(() => screen.queryByRole('heading', { name: "We couldn't read this file" }));
    expect(screen.getByText(/Try a sharper photo/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Enter it by hand' }));
    expect(await screen.findByRole('dialog', { name: 'Add a contract' })).toBeInTheDocument();
  });

  it('Cancel stops asking about the reading and goes back to the start', async () => {
    const user = setup();
    signInAs('ADMIN');
    renderRoute('/m/acme/contracts/read');
    await user.click(await screen.findByRole('button', { name: 'Try a sample contract' }));
    await screen.findByRole('progressbar', { name: 'Reading the contract' });
    const polls = count('get', '/api/contracts/extract/:jobId');

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(
      await screen.findByRole('button', { name: 'Try a sample contract' }),
    ).toBeInTheDocument();
    await tick();
    await tick();
    expect(polls.n).toBe(0);
  });

  it('a failed check on the reading shows Try again, which recovers', async () => {
    const user = setup();
    signInAs('ADMIN');
    let fail = true;
    server.use(
      http.get('/api/contracts/extract/:jobId', () =>
        fail
          ? HttpResponse.json({ error: { code: 'SERVER_ERROR', message: 'Down' } }, { status: 500 })
          : undefined,
      ),
    );
    renderRoute('/m/acme/contracts/read');
    await user.click(await screen.findByRole('button', { name: 'Try a sample contract' }));
    expect(await screen.findByText("We couldn't check on the reading.")).toBeInTheDocument();

    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await readToEnd(foundForm);
  });

  it('a viewer cannot read contracts with AI', async () => {
    signInAs('VIEWER');
    renderRoute('/m/acme/contracts/read');
    expect(await screen.findByText("You can't read contracts with AI")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try a sample contract' })).not.toBeInTheDocument();
  });

  it('an app owner can read, and picks only from the apps they own', async () => {
    const user = setup();
    signInAs('APP_OWNER');
    renderRoute('/m/acme/contracts/read');
    await user.click(await screen.findByRole('button', { name: 'Try a sample contract' }));
    await readToEnd(foundForm);
    const options = within(within(foundForm()!).getByLabelText('App')).getAllByRole('option');
    const owned = subscriptionsFor('c_acme').filter(
      (s) => s.status === 'active' && s.owner?.id === dev.user.id,
    );
    expect(options).toHaveLength(owned.length + 1); // + "Choose a subscription"
  });

  it('works at 360px: recent readings as cards, the document folded away', async () => {
    await withMobile(async () => {
      const user = setup();
      signInAs('ADMIN');
      renderRoute('/m/acme/contracts/read');
      expect(await screen.findByText('sample-contract.pdf')).toBeInTheDocument();
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(
        within(screen.getByRole('list', { name: 'Read recently' })).getAllByRole('listitem'),
      ).toHaveLength(3);

      await user.click(screen.getByRole('button', { name: 'Try a sample contract' }));
      await readToEnd(foundForm);
      expect(screen.getByText('Show the document')).toBeInTheDocument();
    });
  });
});
