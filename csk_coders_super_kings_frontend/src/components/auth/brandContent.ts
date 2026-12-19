// Left-panel wording from the design boards, word for word.

export interface BrandItem {
  title: string;
  detail?: string;
}

export interface BrandContent {
  headline: string;
  /** "checks" = tick list (Sign in); "steps" = numbered circles (Sign up). */
  listStyle: 'checks' | 'steps';
  items: BrandItem[];
  footer: string;
  /** Max line length of the headline, to wrap like the board. */
  headlineWidth: string;
  /** Redesign: "SpendWise helps you …", one value at a time. */
  rotating: string[];
}

export const SIGN_IN_BRAND: BrandContent = {
  headline: 'Every software subscription. One clear view.',
  listStyle: 'checks',
  items: [
    { title: 'See which seats people actually use' },
    { title: 'Get savings ideas with the rupee amount' },
    { title: 'Decide before contracts renew on their own' },
  ],
  footer: "Your company's data is visible only to your own team.",
  headlineWidth: 'max-w-[15ch]',
  rotating: ['see unused seats', 'find savings in rupees', 'act before renewals'],
};

export const SIGN_UP_BRAND: BrandContent = {
  headline: 'Find your first software savings in about 10 minutes.',
  listStyle: 'steps',
  items: [
    { title: 'Add your company.', detail: "Your company's data stays private to your team." },
    {
      title: 'Upload a spreadsheet, or try sample data.',
      detail: 'We give you ready-made templates.',
    },
    {
      title: 'See where you can save.',
      detail: 'Unused seats, duplicate tools and renewals to act on.',
    },
  ],
  footer: 'Free during your pilot · No card needed',
  headlineWidth: 'max-w-[22ch]',
  rotating: ['add your company', 'upload a spreadsheet', 'see where to save'],
};
