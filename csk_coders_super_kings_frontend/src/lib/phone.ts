// Phone numbers: a country code plus the national number, stored as E.164 ("+919876543210"),
// which is what the API accepts. The input only ever holds digits, capped at the country's length.

export interface PhoneCountry {
  /** ISO code; the select's value (+1 is shared by the US and Canada, so the dial code can't be). */
  iso: string;
  name: string;
  /** Without the "+". */
  dialCode: string;
  /** Digits in the national number (without the trunk 0). */
  min: number;
  max: number;
  /** How the number is grouped when shown, e.g. [5, 5] -> "98765 43210". */
  groups: number[];
  example: string;
}

export const PHONE_COUNTRIES: readonly PhoneCountry[] = [
  {
    iso: 'IN',
    name: 'India',
    dialCode: '91',
    min: 10,
    max: 10,
    groups: [5, 5],
    example: '98765 43210',
  },
  {
    iso: 'US',
    name: 'United States / Canada',
    dialCode: '1',
    min: 10,
    max: 10,
    groups: [3, 3, 4],
    example: '201 555 0123',
  },
  {
    iso: 'GB',
    name: 'United Kingdom',
    dialCode: '44',
    min: 9,
    max: 10,
    groups: [4, 6],
    example: '7400 123456',
  },
  {
    iso: 'AE',
    name: 'United Arab Emirates',
    dialCode: '971',
    min: 9,
    max: 9,
    groups: [2, 3, 4],
    example: '50 123 4567',
  },
  {
    iso: 'SG',
    name: 'Singapore',
    dialCode: '65',
    min: 8,
    max: 8,
    groups: [4, 4],
    example: '8123 4567',
  },
  {
    iso: 'AU',
    name: 'Australia',
    dialCode: '61',
    min: 9,
    max: 9,
    groups: [3, 3, 3],
    example: '412 345 678',
  },
  {
    iso: 'LK',
    name: 'Sri Lanka',
    dialCode: '94',
    min: 9,
    max: 9,
    groups: [2, 3, 4],
    example: '71 234 5678',
  },
];

/** Any other country: the whole number typed with its country code (E.164 allows 7 to 15 digits). */
export const OTHER_COUNTRY: PhoneCountry = {
  iso: 'OTHER',
  name: 'Other country',
  dialCode: '',
  min: 7,
  max: 15,
  groups: [],
  example: '33 1 23 45 67 89',
};

export const DEFAULT_PHONE_COUNTRY = 'IN';

export const phoneCountry = (iso: string): PhoneCountry =>
  PHONE_COUNTRIES.find((c) => c.iso === iso) ?? OTHER_COUNTRY;

const digitsOnly = (value: string) => value.replace(/\D/g, '');

/**
 * Splits a stored E.164 number into country and national number. Picks the longest dial code
 * whose national part has a valid length; anything else is kept whole under "Other country".
 */
export function parsePhone(e164: string | null): { country: string; number: string } {
  if (!e164) return { country: DEFAULT_PHONE_COUNTRY, number: '' };
  const digits = digitsOnly(e164);
  const match = [...PHONE_COUNTRIES]
    .sort((a, b) => b.dialCode.length - a.dialCode.length)
    .find((c) => {
      if (!digits.startsWith(c.dialCode)) return false;
      const rest = digits.length - c.dialCode.length;
      return rest >= c.min && rest <= c.max;
    });
  return match
    ? { country: match.iso, number: digits.slice(match.dialCode.length) }
    : { country: OTHER_COUNTRY.iso, number: digits.slice(0, OTHER_COUNTRY.max) };
}

/**
 * What the number box keeps from typed or pasted text: digits only, at most the country's length,
 * so an extra digit simply doesn't go in. A pasted "+91 98765 43210" or "098765 43210" loses the
 * country code or trunk 0 first. That only happens for pastes (more than one digit arriving at
 * once, or a "+"): typing one more digit into a number that happens to start "91" must not chop it.
 */
export function cleanPhoneInput(raw: string, iso: string, previous = ''): string {
  const country = phoneCountry(iso);
  let digits = digitsOnly(raw);
  const pasted = raw.includes('+') || digits.length - previous.length > 1;
  if (pasted && country.dialCode && digits.length > country.max) {
    const rest = digits.length - country.dialCode.length;
    if (digits.startsWith(country.dialCode) && rest >= country.min && rest <= country.max) {
      digits = digits.slice(country.dialCode.length);
    } else if (
      digits.startsWith('0') &&
      digits.length - 1 >= country.min &&
      digits.length - 1 <= country.max
    ) {
      digits = digits.slice(1);
    }
  }
  return digits.slice(0, country.max);
}

/** A pasted "+<code>..." number of a listed country: switch to it. Null when it isn't one. */
export function detectCountry(raw: string): { country: string; number: string } | null {
  if (!raw.trim().startsWith('+')) return null;
  const parsed = parsePhone(`+${digitsOnly(raw)}`);
  return parsed.country === OTHER_COUNTRY.iso ? null : parsed;
}

/**
 * Every change to the number box goes through here.
 * - Starting with "+" types the whole international number: it is kept as a "+digits" draft
 *   (max 15 digits) until it is a complete number of a listed country, which is then selected.
 * - Otherwise: digits only, capped at the country's length (see cleanPhoneInput).
 */
export function applyPhoneInput(
  raw: string,
  iso: string,
  previous: string,
): { country: string; number: string } {
  if (raw.trimStart().startsWith('+')) {
    const digits = digitsOnly(raw).slice(0, OTHER_COUNTRY.max);
    const parsed = parsePhone(`+${digits}`);
    if (digits && parsed.country !== OTHER_COUNTRY.iso) return parsed;
    return { country: iso, number: `+${digits}` };
  }
  return { country: iso, number: cleanPhoneInput(raw, iso, previous) };
}

export const isPhoneDraft = (number: string) => number.startsWith('+');

/**
 * Leaving the box with an unfinished "+digits" draft: the current country's code is taken off if it
 * is there, otherwise the number is kept whole under "Other country". Then the usual checks apply.
 */
export function finishPhoneDraft(number: string, iso: string): { country: string; number: string } {
  if (!isPhoneDraft(number)) return { country: iso, number };
  const digits = digitsOnly(number);
  if (!digits) return { country: iso, number: '' };
  const country = phoneCountry(iso);
  if (country.dialCode && digits.startsWith(country.dialCode)) {
    return {
      country: iso,
      number: digits.slice(country.dialCode.length, country.dialCode.length + country.max),
    };
  }
  return { country: OTHER_COUNTRY.iso, number: digits.slice(0, OTHER_COUNTRY.max) };
}

/** The problem with a number, in plain words; null when it's fine (or empty, which clears it). */
export function phoneProblem(number: string, iso: string): string | null {
  if (number === '') return null;
  if (isPhoneDraft(number)) return 'Finish the number with its country code, e.g. +91 98765 43210';
  const country = phoneCountry(iso);
  if (!/^\d+$/.test(number)) return 'Use digits only';
  if (country === OTHER_COUNTRY) {
    if (number.startsWith('0')) return 'Start with the country code, e.g. 33 for France';
    if (number.length < country.min)
      return `Enter ${country.min} to ${country.max} digits, with the country code`;
    return null;
  }
  if (number.startsWith('0')) return 'Leave out the leading 0';
  if (number.length < country.min) {
    return country.min === country.max
      ? `Enter all ${country.max} digits (${number.length} so far)`
      : `Enter ${country.min} to ${country.max} digits (${number.length} so far)`;
  }
  return null;
}

/** "+919876543210", or null when there is no number. */
export function toE164(number: string, iso: string): string | null {
  if (!number) return null;
  return `+${phoneCountry(iso).dialCode}${number}`;
}

/** "+91 98765 43210" for showing a complete number. */
export function formatPhone(number: string, iso: string): string {
  const country = phoneCountry(iso);
  const total = country.groups.reduce((a, b) => a + b, 0);
  let body = number;
  if (country.groups.length && number.length === total) {
    let at = 0;
    body = country.groups
      .map((size) => {
        const part = number.slice(at, at + size);
        at += size;
        return part;
      })
      .join(' ');
  }
  return country.dialCode ? `+${country.dialCode} ${body}` : `+${body}`;
}
