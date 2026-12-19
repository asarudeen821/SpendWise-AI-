export const COMPANY_SIZES = ['1-10', '11-50', '51-200', '201-500', '201-1000', '501-1000', '1001-5000', '5000+'] as const;
export type CompanySize = (typeof COMPANY_SIZES)[number];

const EUR = ['DE', 'FR', 'NL', 'ES', 'IT', 'IE', 'BE', 'AT', 'PT', 'FI', 'GR'];
const CURRENCY: Record<string, string> = {
  IN: 'INR', US: 'USD', GB: 'GBP', AU: 'AUD', CA: 'CAD', SG: 'SGD', AE: 'AED', JP: 'JPY', CH: 'CHF',
  ...Object.fromEntries(EUR.map((c) => [c, 'EUR'])),
};

/** India -> INR (the app's money unit). Other countries get their usual currency, USD if unknown. */
export const currencyForCountry = (iso2: string) => CURRENCY[iso2.toUpperCase()] ?? 'USD';

const PERSONAL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.in', 'yahoo.co.in', 'ymail.com', 'outlook.com',
  'hotmail.com', 'live.com', 'msn.com', 'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com',
]);

/** True for free-mail domains (gmail / yahoo / outlook ...): the UI can then ask for a work address. */
export const isPersonalEmail = (email: string) => PERSONAL_DOMAINS.has(email.split('@')[1]?.toLowerCase() ?? '');
