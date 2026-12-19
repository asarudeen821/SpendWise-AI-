import { scrub } from '../lib/audit';
import { decryptSecret, encryptSecret } from '../lib/crypto';
import { formatInr } from '../lib/money';

describe('formatInr', () => {
  it.each([
    [3_860_000, '₹38.6 L'],
    [28_400_000, '₹2.84 Cr'],
    [3_820_000, '₹38.2 L'],
    [12_345, '₹12,345'],
    [3_800_000, '₹38 L'],
    [0, '₹0'],
    [-150_000, '-₹1.5 L'],
  ])('%d -> %s', (n, s) => expect(formatInr(n)).toBe(s));
});

describe('AES-256-GCM secrets', () => {
  it('round-trips, uses a fresh IV, and detects tampering', () => {
    const a = encryptSecret('xoxb-secret-token');
    const b = encryptSecret('xoxb-secret-token');
    expect(a.ciphertext).not.toContain('xoxb');
    expect(a.iv).not.toBe(b.iv);
    expect(decryptSecret(a)).toBe('xoxb-secret-token');
    const forged = { ...a, ciphertext: Buffer.from('tampered-data!!').toString('base64') };
    expect(() => decryptSecret(forged)).toThrow();
  });
});

describe('sealSecret (users.totp_secret)', () => {
  it('round-trips as one string and never contains the plaintext', async () => {
    const { sealSecret, openSecret } = await import('../lib/crypto');
    const sealed = sealSecret('JBSWY3DPEHPK3PXP');
    expect(sealed.split('.')).toHaveLength(3);
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(openSecret(sealed)).toBe('JBSWY3DPEHPK3PXP');
  });
});

describe('audit scrub', () => {
  it('removes secret-looking keys at any depth', () => {
    expect(scrub({ name: 'x', password: 'p', nested: { accessToken: 't', ok: 1 }, list: [{ apiKey: 'k', v: 2 }] })).toEqual({
      name: 'x',
      nested: { ok: 1 },
      list: [{ v: 2 }],
    });
  });
});

describe('slugify / nextSlug', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { slugify, nextSlug } = require('../lib/slug');
  it.each([
    ['Acme Corp', 'acme-corp'], ['  ACME!! ', 'acme'], ['Café & Co.', 'cafe-co'], ['---', 'company'],
    ['Ünïcödé Ltd', 'unicode-ltd'], ['a'.repeat(60), 'a'.repeat(40)], ['日本', 'company'],
  ])('%j -> %s', (name, slug) => expect(slugify(name)).toBe(slug));

  it('picks base, then base-2, base-3 ... skipping what is taken', () => {
    expect(nextSlug('acme', [])).toBe('acme');
    expect(nextSlug('acme', ['acme'])).toBe('acme-2');
    expect(nextSlug('acme', ['acme', 'acme-2'])).toBe('acme-3');
    expect(nextSlug('acme', ['acme-2'])).toBe('acme');
    expect(nextSlug('acme', ['acme', 'acme-3'])).toBe('acme-2');
    expect(nextSlug('api', [])).toBe('api-2'); // reserved
  });
});

describe('company helpers', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { currencyForCountry, isPersonalEmail } = require('../lib/company');
  it('currency by country (INR for India)', () => {
    expect(currencyForCountry('IN')).toBe('INR');
    expect(currencyForCountry('in')).toBe('INR');
    expect(currencyForCountry('US')).toBe('USD');
    expect(currencyForCountry('FR')).toBe('EUR');
    expect(currencyForCountry('ZZ')).toBe('USD');
  });
  it('flags free-mail domains', () => {
    for (const d of ['gmail.com', 'yahoo.com', 'outlook.com', 'Hotmail.com']) expect(isPersonalEmail(`a@${d}`)).toBe(true);
    for (const d of ['acme.com', 'gmail.com.evil.io', 'mygmail.com']) expect(isPersonalEmail(`a@${d}`)).toBe(false);
  });
});
