import { describe, expect, it } from 'vitest';
import {
  applyPhoneInput,
  cleanPhoneInput,
  detectCountry,
  finishPhoneDraft,
  formatPhone,
  isPhoneDraft,
  parsePhone,
  phoneProblem,
  toE164,
} from './phone';
import { detailsSchema } from './validation/profile';

/** Types `text` one character at a time, the way the input sees it. */
const typeInto = (text: string, iso = 'IN') =>
  Array.from(text).reduce((value, ch) => cleanPhoneInput(value + ch, iso, value), '');

describe('phone input, as typed', () => {
  it('stops at 10 digits for India: typing 24 sevens keeps 10 (the reported bug)', () => {
    expect(typeInto('7'.repeat(24))).toBe('7777777777');
  });
  it('drops anything that is not a digit', () => {
    expect(typeInto('98a76-5 4(3)2.1x0')).toBe('9876543210');
  });
  it('typing an 11th digit never chops a number that starts with the country code', () => {
    expect(typeInto('91987654321')).toBe('9198765432');
    expect(typeInto('447400123456', 'GB')).toBe('4474001234');
  });
  it('each country has its own length', () => {
    expect(typeInto('1234567890123', 'SG')).toBe('12345678');
    expect(typeInto('5012345678999', 'AE')).toBe('501234567');
    expect(typeInto('3312345678901234567', 'OTHER')).toBe('331234567890123');
  });
});

describe('phone input, as pasted', () => {
  it('removes the country code or the trunk 0 from a pasted number', () => {
    expect(cleanPhoneInput('+91 98765 43210', 'IN', '')).toBe('9876543210');
    expect(cleanPhoneInput('91 98765 43210', 'IN', '')).toBe('9876543210');
    expect(cleanPhoneInput('098765 43210', 'IN', '')).toBe('9876543210');
    expect(cleanPhoneInput('(201) 555-0123', 'US', '')).toBe('2015550123');
  });
  it('a pasted number of another listed country switches the country', () => {
    expect(detectCountry('+44 7400 123456')).toEqual({ country: 'GB', number: '7400123456' });
    expect(detectCountry('+1 201 555 0123')).toEqual({ country: 'US', number: '2015550123' });
    expect(detectCountry('98765 43210')).toBeNull(); // no "+": stays in the chosen country
    expect(detectCountry('+33 1 23 45 67 89')).toBeNull(); // not listed: stays as typed
  });
});

/** Types `text` through the form's handler, which can also switch the country. */
const typeWithCountry = (text: string, iso = 'IN') =>
  Array.from(text).reduce(
    (state, ch) => applyPhoneInput(state.number + ch, state.country, state.number),
    { country: iso, number: '' },
  );

describe('typing an international number', () => {
  it('typing "+91 98765 43210" key by key selects India and keeps the 10 digits', () => {
    expect(typeWithCountry('+91 98765 43210')).toEqual({ country: 'IN', number: '9876543210' });
    expect(typeWithCountry('+919876543210', 'GB')).toEqual({ country: 'IN', number: '9876543210' });
  });
  it('switches to another listed country once its number is complete', () => {
    expect(typeWithCountry('+447400123456')).toEqual({ country: 'GB', number: '7400123456' });
    expect(typeWithCountry('+6581234567')).toEqual({ country: 'SG', number: '81234567' });
  });
  it('keeps extra digits out after the switch: 10 for India', () => {
    expect(typeWithCountry('+91' + '7'.repeat(24))).toEqual({
      country: 'IN',
      number: '7777777777',
    });
  });
  it('an unfinished draft is a draft, never saved as is', () => {
    expect(typeWithCountry('+91 987')).toEqual({ country: 'IN', number: '+91987' });
    expect(isPhoneDraft('+91987')).toBe(true);
    expect(phoneProblem('+91987', 'IN')).toMatch(/^Finish the number/);
    expect(
      detailsSchema.safeParse({
        name: 'Dev',
        jobTitle: '',
        phoneCountry: 'IN',
        phone: '+91987',
        language: 'en',
      }).success,
    ).toBe(false);
  });
  it('leaving the box settles a draft', () => {
    expect(finishPhoneDraft('+91987', 'IN')).toEqual({ country: 'IN', number: '987' });
    expect(finishPhoneDraft('+33123456789', 'IN')).toEqual({
      country: 'OTHER',
      number: '33123456789',
    });
    expect(finishPhoneDraft('+', 'IN')).toEqual({ country: 'IN', number: '' });
    expect(finishPhoneDraft('9876543210', 'IN')).toEqual({ country: 'IN', number: '9876543210' });
  });
  it('without a "+", typing stays in the chosen country', () => {
    expect(typeWithCountry('7'.repeat(24))).toEqual({ country: 'IN', number: '7777777777' });
  });
});

describe('messages, saving and showing', () => {
  it('says what is wrong, live', () => {
    expect(phoneProblem('', 'IN')).toBeNull(); // empty clears the phone
    expect(phoneProblem('98765', 'IN')).toBe('Enter all 10 digits (5 so far)');
    expect(phoneProblem('0987654321', 'IN')).toBe('Leave out the leading 0');
    expect(phoneProblem('9876543210', 'IN')).toBeNull();
    expect(phoneProblem('74001234', 'GB')).toBe('Enter 9 to 10 digits (8 so far)');
    expect(phoneProblem('123', 'OTHER')).toBe('Enter 7 to 15 digits, with the country code');
  });
  it('saves E.164 that the API accepts, and shows it grouped', () => {
    expect(toE164('9876543210', 'IN')).toBe('+919876543210');
    expect(toE164('', 'IN')).toBeNull();
    expect(toE164('33123456789', 'OTHER')).toBe('+33123456789');
    expect(formatPhone('9876543210', 'IN')).toBe('+91 98765 43210');
    expect(formatPhone('2015550123', 'US')).toBe('+1 201 555 0123');
    for (const e164 of ['+919876543210', '+12015550123', '+447400123456', '+33123456789']) {
      expect(e164).toMatch(/^\+[1-9]\d{6,14}$/); // the server's rule
    }
  });
  it('reads a saved number back into country + digits, and round-trips', () => {
    expect(parsePhone(null)).toEqual({ country: 'IN', number: '' });
    expect(parsePhone('+919876543210')).toEqual({ country: 'IN', number: '9876543210' });
    expect(parsePhone('+971501234567')).toEqual({ country: 'AE', number: '501234567' });
    expect(parsePhone('+33123456789')).toEqual({ country: 'OTHER', number: '33123456789' });
    for (const e164 of [
      '+919876543210',
      '+12015550123',
      '+447400123456',
      '+6581234567',
      '+33123456789',
    ]) {
      const { country, number } = parsePhone(e164);
      expect(toE164(number, country)).toBe(e164);
    }
  });
});

describe('the details form rules', () => {
  const base = { name: 'Dev', jobTitle: '', phoneCountry: 'IN', phone: '', language: 'en' };
  it('accepts an empty phone or a complete one; refuses a short one on the phone field', () => {
    expect(detailsSchema.safeParse(base).success).toBe(true);
    expect(detailsSchema.safeParse({ ...base, phone: '9876543210' }).success).toBe(true);
    const short = detailsSchema.safeParse({ ...base, phone: '98765' });
    expect(short.success).toBe(false);
    expect(short.error?.issues[0]?.path).toEqual(['phone']);
    expect(detailsSchema.safeParse({ ...base, phoneCountry: 'XX' }).success).toBe(false);
  });
});
