// Company settings that sign-up fills in without asking.

export type CountryCode = 'IN' | 'US' | 'GB' | 'SG' | 'AE';
export type CurrencyCode = 'INR' | 'USD' | 'GBP' | 'SGD' | 'AED';

/**
 * The sign-up design board has no country field, so new companies start in India,
 * in rupees (the brief's default). A currency setting can change it later.
 */
export const DEFAULT_COMPANY_LOCALE = { country: 'IN', currency: 'INR' } as const satisfies {
  country: CountryCode;
  currency: CurrencyCode;
};
