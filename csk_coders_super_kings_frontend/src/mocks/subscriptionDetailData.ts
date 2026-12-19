import type {
  ActivityItem,
  ApprovalState,
  Contract,
  Seat,
  SeatFilter,
  SeatsResponse,
  SubscriptionDetail,
  UsageResponse,
} from '@/api/subscriptionDetail';
import type { Subscription } from '@/api/subscriptions';
import { MOCK_TODAY, MOCK_OWNERS } from './subscriptionsData';

const DAY = 24 * 3600 * 1000;
const daysFromToday = (iso: string) => Math.round((Date.parse(iso) - Date.parse(MOCK_TODAY)) / DAY);
const addDays = (iso: string, n: number) =>
  new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);

const ADOBE_NAME = 'Adobe Creative Cloud';
const isAdobe = (s: Subscription) => s.name === ADOBE_NAME;

export function detailFor(s: Subscription, approval: ApprovalState): SubscriptionDetail {
  const adobe = isAdobe(s);
  const pct = s.seatsPaid > 0 ? s.seatsUsed / s.seatsPaid : 0;
  const pricePerSeat = adobe ? 9_840 : Math.round(s.yearlyCost / Math.max(s.seatsPaid, 1));
  const spare = Math.max(s.seatsPaid - s.seatsUsed - Math.round(s.seatsPaid * 0.1), 0);
  const saving = adobe
    ? { amount: 580_000, changes: 2 }
    : { amount: spare * pricePerSeat, changes: spare > 0 ? 1 : 0 };

  const summary = adobe
    ? 'you pay for 120 seats, but only 76 people opened Adobe in the last 30 days, and that number has fallen every month since July.'
    : `you pay for ${s.seatsPaid.toLocaleString('en-IN')} seats, and ${s.seatsUsed.toLocaleString('en-IN')} people opened ${s.name.split(' ')[0]} in the last 30 days.`;

  const suggestion: SubscriptionDetail['suggestion'] = adobe
    ? {
        title: 'Move 48 people to a single-app plan and remove 22 unused seats',
        evidence: [
          '48 people opened only one Adobe app in the last 90 days, so a single-app plan covers them.',
          '22 seats were not opened at all in the last 90 days.',
          'People using Adobe each month has fallen from 98 in July to 76 in December.',
          'The two changes together save about ₹5.8 L a year.',
        ],
        approval,
      }
    : saving.amount > 0
      ? {
          title: `Remove ${spare} unused ${spare === 1 ? 'seat' : 'seats'}`,
          evidence: [
            `${spare} of ${s.seatsPaid} seats were not opened in the last 90 days.`,
            `Removing them saves about ${saving.amount.toLocaleString('en-IN')} rupees a year.`,
          ],
          approval,
        }
      : null;

  return {
    ...s,
    summary,
    utilisationTarget: 0.8,
    pricePerSeat,
    paidSoFar: adobe
      ? { amount: 890_000, invoices: 9, since: 'April' }
      : { amount: Math.round((s.yearlyCost * 0.75) / 1000) * 1000, invoices: 9, since: 'April' },
    saving,
    renewsInDays: s.renewsOn ? daysFromToday(s.renewsOn) : null,
    suggestion: pct >= 0 ? suggestion : null,
  };
}

export function usageFor(s: Subscription, months: number): UsageResponse {
  const end = new Date(`${MOCK_TODAY.slice(0, 7)}-01T00:00:00Z`);
  const adobe = [88, 91, 93, 96, 99, 101, 98, 94, 90, 84, 79, 76].slice(-months);
  const labels = Array.from({ length: months }, (_, k) => {
    const d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - (months - 1 - k), 1));
    return {
      month: d.toISOString().slice(0, 7),
      label: d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' }),
    };
  });
  const drift = s.attention.kind === 'good' ? 0.01 : 0.04;
  return {
    seatsPaid: s.seatsPaid,
    months: labels.map((m, k) => {
      const fromEnd = months - 1 - k;
      const active =
        isAdobe(s) && months <= 12
          ? adobe[k]!
          : Math.min(s.seatsPaid, Math.round(s.seatsUsed * (1 + drift * fromEnd)));
      return { ...m, active };
    }),
  };
}

export function contractFor(s: Subscription): Contract[] {
  if (!s.renewsOn) return [];
  const noticeDate = addDays(s.renewsOn, -30);
  return [
    {
      id: `ct_${s.id}`,
      startDate: addDays(s.renewsOn, -364),
      endDate: s.renewsOn,
      noticeDate,
      noticeDaysLeft: daysFromToday(noticeDate),
      autoRenew: true,
      renewalTermMonths: 12,
      pricePerSeat: isAdobe(s) ? 9_840 : Math.round(s.yearlyCost / Math.max(s.seatsPaid, 1)),
      purchaseOrder: isAdobe(s) ? 'PO-2025-0418' : null,
      documentUrl: `/files/contracts/${s.id}.pdf`,
      vendorName: s.vendor,
    },
  ];
}

const seat = (
  n: number,
  person: string,
  team: string,
  lastUsedDaysAgo: number | null,
  appsUsed: string[],
  status: Seat['status'],
  extra: Partial<Seat> = {},
): Seat => ({
  id: `seat_${n}`,
  personId: `p_${person.replace(/\W+/g, '').toLowerCase()}`,
  person,
  team,
  lastUsedDaysAgo,
  usedDaysIn90: 0,
  appsUsed,
  status,
  leftOn: null,
  ...extra,
});

const ADOBE_SEATS = (): Seat[] => [
  seat(1, 'Ananya R.', 'Design', 0, ['Photoshop', 'Illustrator', 'InDesign'], 'active', {
    usedDaysIn90: 71,
  }),
  seat(2, 'Karan M.', 'Marketing', 3, ['Acrobat'], 'one-app', { usedDaysIn90: 40 }),
  seat(3, 'Divya P.', 'Sales', 104, [], 'not-used'),
  seat(4, 'Rohit S.', 'Design', 1, ['Photoshop'], 'one-app', { usedDaysIn90: 55 }),
  seat(5, 'Neha J.', 'Marketing', null, [], 'left', { leftOn: '2026-10-28' }),
  seat(6, 'Sameer K.', 'Finance (was Design)', 62, ['Photoshop'], 'moved', { usedDaysIn90: 6 }),
  seat(7, 'Isha B.', 'Sales', 52, ['Acrobat'], 'rarely', { usedDaysIn90: 2 }),
];

const NAMES = [
  'Aditi V.',
  'Rahul T.',
  'Sneha G.',
  'Manish D.',
  'Pooja L.',
  'Imran Q.',
  'Latha S.',
  'Gaurav N.',
  'Tanvi H.',
  'Vivek B.',
  'Nandini C.',
  'Harsh Z.',
];
const TEAMS = ['Design', 'Marketing', 'Sales', 'Engineering', 'Finance', 'Operations'];
const STATUS_CYCLE: Seat['status'][] = [
  'active',
  'active',
  'one-app',
  'active',
  'rarely',
  'active',
  'not-used',
  'active',
  'moved',
  'left',
  'active',
  'one-app',
];

const genericSeats = (s: Subscription): Seat[] => {
  const tool = s.name.split(' ')[0]!;
  return NAMES.map((name, i) => {
    const status = STATUS_CYCLE[i]!;
    return seat(
      i + 1,
      name,
      TEAMS[i % TEAMS.length]!,
      status === 'not-used' ? 90 + i : status === 'left' ? null : i % 5,
      status === 'not-used' || status === 'left' ? [] : [tool],
      status,
      {
        usedDaysIn90: status === 'rarely' ? 3 : status === 'active' ? 60 : 20,
        leftOn: status === 'left' ? '2026-11-02' : null,
      },
    );
  });
};

const seatStore = new Map<string, Seat[]>();
const people = [
  { id: 'p_meghana', name: 'Meghana P.', team: 'Design' },
  { id: 'p_yash', name: 'Yash O.', team: 'Marketing' },
  { id: 'p_farah', name: 'Farah E.', team: 'Sales' },
  { id: 'p_dinesh', name: 'Dinesh W.', team: 'Engineering' },
];

export function seatsFor(key: string, s: Subscription, filter: SeatFilter): SeatsResponse {
  if (!seatStore.has(key)) seatStore.set(key, isAdobe(s) ? ADOBE_SEATS() : genericSeats(s));
  const all = seatStore.get(key)!;
  const rows = filter === 'everyone' ? all : all.filter((x) => x.status === filter);
  return { items: rows.slice(0, 25), total: rows.length, candidates: people };
}

export function reassign(
  key: string,
  s: Subscription,
  seatId: string,
  personId: string,
): Seat | null {
  seatsFor(key, s, 'everyone');
  const all = seatStore.get(key)!;
  const i = all.findIndex((x) => x.id === seatId);
  if (i < 0) return null;
  const target = people.find((p) => p.id === personId);
  const name = target?.name ?? all.find((x) => x.personId === personId)?.person ?? all[i]!.person;
  const next: Seat = target
    ? {
        ...all[i]!,
        personId: target.id,
        person: target.name,
        team: target.team,
        status: 'active',
        lastUsedDaysAgo: 0,
        leftOn: null,
        appsUsed: [],
      }
    : { ...all[i]!, personId, person: name };
  all[i] = next;
  return next;
}

export const resetDetails = () => {
  seatStore.clear();
  approvals.clear();
};

const approvals = new Map<string, ApprovalState>();
export const approvalOf = (key: string): ApprovalState => approvals.get(key) ?? 'NONE';
export const setApproval = (key: string, state: ApprovalState) => approvals.set(key, state);

export function activityFor(s: Subscription): ActivityItem[] {
  const owner = s.owner?.name ?? MOCK_OWNERS[0]!.name;
  return [
    {
      id: 'a1',
      at: '2026-12-01',
      text: `Usage data refreshed: ${s.seatsUsed} people opened ${s.name.split(' ')[0]} in the last 30 days`,
      by: 'SpendWise',
    },
    { id: 'a2', at: '2026-11-18', text: 'Savings idea created for this app', by: 'SpendWise' },
    {
      id: 'a3',
      at: '2026-11-03',
      text: 'A seat was flagged because the person left the company',
      by: 'SpendWise',
    },
    { id: 'a4', at: '2026-09-14', text: `Owner set to ${owner}`, by: 'Kavya L.' },
    { id: 'a5', at: '2025-12-15', text: 'App added from the contract', by: owner },
  ];
}
