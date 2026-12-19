import type { AppNotification, ChecklistItem, DashboardSummary, NextStep } from '@/api/dashboard';

const L = 1_00_000;
const CR = 1_00_00_000;

/** Acme Corp: the numbers on the design board. */
const acme: DashboardSummary = {
  company: { name: 'Acme Corp' },
  isSample: true,
  lastSyncedAt: '',
  five: {
    apps: 86,
    yearlySpend: 2.84 * CR,
    seatsInUse: 3412,
    seatsTotal: 4180,
    unusedSeats: 412,
    unusedValue: 14.2 * L,
    renewingIn60Days: 7,
    needDecision: 2,
    savingsPerYear: 38.6 * L,
    savingsPercent: 13.6,
  },
  kpis: {
    yearlySpend: 2.84 * CR,
    apps: 86,
    vendors: 41,
    seatsInUse: 3412,
    seatsTotal: 4180,
    savingsFound: 38.6 * L,
    savingsPercent: 13.6,
    renewingSoon: 7,
    needDecisionThisWeek: 3,
  },
  waste: [
    {
      key: 'unused',
      label: 'Seats nobody uses',
      count: 412,
      unit: 'seats',
      amount: 14.2 * L,
    },
    { key: 'rarely-used', label: 'Rarely used', count: 236, unit: 'seats', amount: 9.8 * L },
    {
      key: 'duplicate-tools',
      label: 'Tools doing the same job',
      count: 5,
      unit: 'overlaps',
      amount: 8.9 * L,
    },
    {
      key: 'leavers',
      label: 'People who have left',
      count: 120,
      unit: 'seats',
      amount: 5.7 * L,
    },
  ],
  savingsStages: {
    identified: { amount: 38.6 * L, ideas: 24 },
    approved: { amount: 11.1 * L, changes: 7 },
    avoided: { amount: 5.7 * L },
    realised: { amount: 4.8 * L },
  },
  navCounts: {
    subscriptions: 86,
    applications: 94,
    vendors: 41,
    contracts: 63,
    licences: 4180,
    people: 4210,
    recommendations: 24,
    approvals: 3,
    execution: 5,
    renewals: 7,
    integrations: '1 issue',
  },
};

/** Nova Retail: its own, smaller numbers. */
const nova: DashboardSummary = {
  company: { name: 'Nova Retail' },
  isSample: true,
  lastSyncedAt: '',
  five: {
    apps: 52,
    yearlySpend: 1.26 * CR,
    seatsInUse: 1980,
    seatsTotal: 2450,
    unusedSeats: 210,
    unusedValue: 6.3 * L,
    renewingIn60Days: 4,
    needDecision: 1,
    savingsPerYear: 17.4 * L,
    savingsPercent: 13.8,
  },
  kpis: {
    yearlySpend: 1.26 * CR,
    apps: 52,
    vendors: 27,
    seatsInUse: 1980,
    seatsTotal: 2450,
    savingsFound: 17.4 * L,
    savingsPercent: 13.8,
    renewingSoon: 4,
    needDecisionThisWeek: 1,
  },
  waste: [
    {
      key: 'unused',
      label: 'Seats nobody uses',
      count: 210,
      unit: 'seats',
      amount: 6.3 * L,
    },
    { key: 'rarely-used', label: 'Rarely used', count: 140, unit: 'seats', amount: 4.6 * L },
    {
      key: 'duplicate-tools',
      label: 'Tools doing the same job',
      count: 3,
      unit: 'overlaps',
      amount: 3.9 * L,
    },
    {
      key: 'leavers',
      label: 'People who have left',
      count: 70,
      unit: 'seats',
      amount: 2.6 * L,
    },
  ],
  savingsStages: {
    identified: { amount: 17.4 * L, ideas: 15 },
    approved: { amount: 6.2 * L, changes: 4 },
    avoided: { amount: 2.1 * L },
    realised: { amount: 1.9 * L },
  },
  navCounts: {
    subscriptions: 52,
    applications: 61,
    vendors: 27,
    contracts: 34,
    licences: 2450,
    people: 2480,
    recommendations: 15,
    approvals: 1,
    execution: 3,
    renewals: 4,
  },
};

/** A company with nothing uploaded yet: every number is zero. */
const empty = (name: string): DashboardSummary => ({
  company: { name },
  isSample: false,
  lastSyncedAt: '',
  five: {
    apps: 0,
    yearlySpend: 0,
    seatsInUse: 0,
    seatsTotal: 0,
    unusedSeats: 0,
    unusedValue: 0,
    renewingIn60Days: 0,
    needDecision: 0,
    savingsPerYear: 0,
    savingsPercent: 0,
  },
  kpis: {
    yearlySpend: 0,
    apps: 0,
    vendors: 0,
    seatsInUse: 0,
    seatsTotal: 0,
    savingsFound: 0,
    savingsPercent: 0,
    renewingSoon: 0,
    needDecisionThisWeek: 0,
  },
  waste: [],
  savingsStages: {
    identified: { amount: 0, ideas: 0 },
    approved: { amount: 0, changes: 0 },
    avoided: { amount: 0 },
    realised: { amount: 0 },
  },
  navCounts: {},
});

/** Summary for a company id (the X-Merchant-Id header). */
export function summaryFor(companyId: string | null): DashboardSummary {
  const base =
    companyId === 'c_acme' ? acme : companyId === 'c_nova' ? nova : empty('Your company');
  return { ...base, lastSyncedAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString() };
}

const acmeSteps: NextStep[] = [
  {
    id: 'docusign',
    tag: 'due_tomorrow',
    text: 'DocuSign notice period ends tomorrow. Decide whether to renew.',
    actionLabel: 'Review',
    page: 'renewals?vendor=docusign',
    needs: 'approve',
  },
  {
    id: 'approvals',
    tag: 'waiting',
    text: '3 savings need your approval, worth ₹15.2 L a year.',
    actionLabel: 'Open approvals',
    page: 'approvals',
    needs: 'approve',
  },
  {
    id: 'zoom',
    tag: 'new',
    text: 'Zoom renews in 4 days. 312 users also have Teams.',
    actionLabel: 'See saving',
    page: 'savings-ideas?app=zoom',
    needs: 'view',
  },
];

const novaSteps: NextStep[] = [
  {
    id: 'slack',
    tag: 'due_tomorrow',
    text: 'Slack notice period ends tomorrow. Decide whether to renew.',
    actionLabel: 'Review',
    page: 'renewals?vendor=slack',
    needs: 'approve',
  },
  {
    id: 'approvals',
    tag: 'waiting',
    text: '1 saving needs your approval, worth ₹4.2 L a year.',
    actionLabel: 'Open approvals',
    page: 'approvals',
    needs: 'approve',
  },
  {
    id: 'figma',
    tag: 'new',
    text: 'Figma has 38 seats nobody has opened in 90 days.',
    actionLabel: 'See saving',
    page: 'savings-ideas?app=figma',
    needs: 'view',
  },
];

const item = (id: string, label: string, done: boolean, page: string): ChecklistItem => ({
  id,
  label,
  done,
  page,
});

export function nextStepsFor(companyId: string | null) {
  if (companyId === 'c_acme' || companyId === 'c_nova') {
    return {
      steps: companyId === 'c_acme' ? acmeSteps : novaSteps,
      gettingStarted: [
        item('details', 'Company details', true, 'settings'),
        item('upload', 'Upload subscriptions', true, 'subscriptions'),
        item('invite', 'Invite your team', true, 'people'),
        item('usage', 'Connect usage data', false, 'integrations'),
        item('approve', 'Approve your first saving', false, 'approvals'),
      ],
    };
  }
  return {
    steps: [] as NextStep[],
    gettingStarted: [
      item('details', 'Company details', true, 'settings'),
      item('upload', 'Upload subscriptions', false, 'subscriptions'),
      item('invite', 'Invite your team', false, 'people'),
      item('usage', 'Connect usage data', false, 'integrations'),
      item('approve', 'Approve your first saving', false, 'approvals'),
    ],
  };
}

/*
 * Times are counted in India's day (the mock companies' time zone, UTC+5:30 all year), so the
 * Notifications groups match on any machine, whatever its own time zone.
 */
const IST_OFFSET = 330 * 60_000;
/** Midnight in India, some days back from today there, as a UTC time. */
const istMidnight = (daysBack = 0) => {
  const there = new Date(Date.now() + IST_OFFSET);
  return (
    Date.UTC(there.getUTCFullYear(), there.getUTCMonth(), there.getUTCDate() - daysBack) -
    IST_OFFSET
  );
};
/** A moment today (never before midnight, so "Today" stays today when the tests run just after it). */
const today = (minutesAgo: number) =>
  new Date(Math.max(Date.now() - minutesAgo * 60_000, istMidnight() + 1_000)).toISOString();
/** The given time (India) on a day some days back. */
const dayAt = (daysBack: number, hour: number, minute: number) =>
  new Date(istMidnight(daysBack) + (hour * 60 + minute) * 60_000).toISOString();

/** Newest first. Read state is kept per company in handlers.ts. The words are the design board's. */
export function notificationsFor(companyId: string | null): AppNotification[] {
  if (companyId !== 'c_acme' && companyId !== 'c_nova') return [];
  return [
    {
      id: 'n1',
      title: 'DocuSign notice date is tomorrow',
      body: 'Decide whether to renew DocuSign Business (₹2.7 L). 38 of 60 seats are unused.',
      createdAt: today(30),
      read: false,
      page: 'renewals?vendor=docusign',
      category: 'renewals',
      action: 'Decide',
    },
    {
      id: 'n2',
      title: '3 savings need your approval',
      body: 'Zoom to Teams, leaver seats and Adobe plans, worth ₹15.2 L a year.',
      createdAt: today(60),
      read: false,
      page: 'approvals',
      category: 'approvals',
      action: 'Review',
    },
    {
      id: 'n3',
      title: 'Adobe connection needs attention',
      body: 'Sign-in expired, so Adobe usage data is 2 days old.',
      createdAt: today(90),
      read: false,
      page: 'integrations',
      category: 'system',
      action: 'Fix',
    },
    {
      id: 'n4',
      title: '2 new savings ideas',
      body: '68 unassigned Zoom seats and a cheaper Slack plan, ₹2.0 L a year.',
      createdAt: today(120),
      read: false,
      page: 'savings-ideas',
      category: 'savings',
      action: 'See ideas',
    },
    {
      id: 'n5',
      title: 'Kavya L. approved: remove 120 leaver seats',
      body: 'Sent to procurement. Seats will be freed this week.',
      createdAt: dayAt(1, 17, 12),
      read: true,
      page: 'approvals',
      category: 'approvals',
      action: 'View',
    },
    {
      id: 'n6',
      title: '8 apps found without approval',
      body: 'Notion, Canva, Grammarly and others, about ₹3.4 L a year.',
      createdAt: dayAt(1, 11, 20),
      read: true,
      page: 'applications',
      category: 'savings',
      action: 'Review',
    },
    {
      id: 'n7',
      title: 'Kavya joined as Finance',
      body: 'She accepted your invitation.',
      createdAt: dayAt(3, 10, 5),
      read: true,
      page: 'people',
      category: 'system',
      action: 'View',
    },
    {
      id: 'n8',
      title: 'Monthly spend summary sent',
      body: 'PDF emailed to Finance (3 people).',
      createdAt: dayAt(3, 9, 0),
      read: true,
      page: 'reports',
      category: 'system',
      action: 'Open',
    },
  ];
}
