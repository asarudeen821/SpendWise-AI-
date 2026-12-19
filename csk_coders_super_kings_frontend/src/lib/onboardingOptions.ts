import type { CurrencyCode } from './companyOptions';

// Choices and wording for the onboarding wizard, from the design boards.

export const ONBOARDING_STEPS = [
  { step: 1, title: 'Company', detail: 'Name, currency, year' },
  { step: 2, title: 'Your data', detail: 'Upload a CSV or use sample' },
  { step: 3, title: 'Team', detail: 'Invite approvers' },
  { step: 4, title: 'First savings', detail: 'See what we found' },
] as const;

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number]['step'];

export const isOnboardingStep = (n: number): n is OnboardingStep => n >= 1 && n <= 4;

/** Sidebar: 25% per finished step, about 2 minutes per step still to do. */
export function progressText(completedCount: number): { percent: number; text: string } {
  const percent = Math.min(100, completedCount * 25);
  const minutes = Math.max(0, (4 - completedCount) * 2);
  return {
    percent,
    text: minutes > 0 ? `${percent}% done · about ${minutes} min left` : `${percent}% done`,
  };
}

export const BRAND_COLOURS = [
  { value: '#4338CA', name: 'Indigo' },
  { value: '#0F766E', name: 'Teal' },
  { value: '#1D4ED8', name: 'Blue' },
  { value: '#7E22CE', name: 'Purple' },
  { value: '#334155', name: 'Slate' },
] as const;

export type BrandColour = (typeof BRAND_COLOURS)[number]['value'];
export const BRAND_COLOUR_VALUES = BRAND_COLOURS.map((c) => c.value) as [
  BrandColour,
  ...BrandColour[],
];

export const CURRENCIES: { value: CurrencyCode; label: string }[] = [
  { value: 'INR', label: 'Indian rupee (₹)' },
  { value: 'USD', label: 'US dollar ($)' },
  { value: 'GBP', label: 'Pound sterling (£)' },
  { value: 'SGD', label: 'Singapore dollar (S$)' },
  { value: 'AED', label: 'UAE dirham (AED)' },
];
export const CURRENCY_VALUES = ['INR', 'USD', 'GBP', 'SGD', 'AED'] as const;

export const TIME_ZONES = [
  { value: 'Asia/Kolkata', label: 'India (GMT+5:30)' },
  { value: 'Asia/Dubai', label: 'UAE (GMT+4:00)' },
  { value: 'Asia/Singapore', label: 'Singapore (GMT+8:00)' },
  { value: 'Europe/London', label: 'United Kingdom (GMT+0:00)' },
  { value: 'America/New_York', label: 'US Eastern (GMT−5:00)' },
  { value: 'America/Los_Angeles', label: 'US Pacific (GMT−8:00)' },
] as const;
export type TimeZone = (typeof TIME_ZONES)[number]['value'];
export const TIME_ZONE_VALUES = TIME_ZONES.map((t) => t.value) as [TimeZone, ...TimeZone[]];

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** People invited on step 3, and what each role does (role cards, word for word). */
export const INVITE_ROLES = [
  { value: 'ADMIN', label: 'Admin', description: 'Manages people, data and settings.' },
  {
    value: 'APP_OWNER',
    label: 'App owner',
    description: 'First to approve changes to their apps.',
  },
  { value: 'FINANCE', label: 'Finance', description: 'Approves savings and sees all spend.' },
  {
    value: 'PROCUREMENT',
    label: 'Procurement',
    description: 'Final approval; updates the contract.',
  },
] as const;
export type InviteRole = (typeof INVITE_ROLES)[number]['value'];
export const INVITE_ROLE_VALUES = INVITE_ROLES.map((r) => r.value) as [InviteRole, ...InviteRole[]];

/** Step 2 template cards. Only subscriptions can be uploaded during setup. */
export const TEMPLATES = [
  { kind: 'subscriptions', title: 'Subscriptions', detail: 'Apps, seats, price, renewal date' },
  {
    kind: 'procurement',
    title: 'Procurement records',
    detail: 'Purchase orders, contracts, seat requests',
  },
  { kind: 'employees', title: 'Employees', detail: 'Who works here, who left or moved team' },
  { kind: 'usage', title: 'Usage', detail: 'Who used which app, and when' },
  { kind: 'invoices', title: 'Invoices', detail: 'What finance has paid' },
] as const;
export type TemplateKind = (typeof TEMPLATES)[number]['kind'];

export const LOGO_MAX_BYTES = 1024 * 1024;
export const DATA_FILE_MAX_BYTES = 5 * 1024 * 1024;
