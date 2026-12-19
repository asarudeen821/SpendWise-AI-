import type {
  FromPersonResult,
  PeopleFilter,
  PeopleList,
  PeopleQuery,
  PersonApp,
  PersonDetail,
  PersonListItem,
  PersonTag,
  SeatAction,
  SeatUsage,
  UndoFromPersonResult,
} from '@/api/people';
import type { Idea } from '@/api/recommendations';
import { formatINR } from '@/lib/formatINR';
import { createFromIdeas, removeApprovals } from './approvalsData';
import { addIdeas, removeIdeas } from './recommendationsData';
import { MOCK_TODAY } from './subscriptionsData';

/*
 * People, as on the design board (screenshot 6): Acme shows five sample people out of 4,210, word for word.
 * Nova has 30 generated people (so "Show more" pages), Zenith nobody yet.
 */

const money = (value: number) => ({ value, formatted: formatINR(value) });
const daysAgo = (n: number) => {
  const d = new Date(`${MOCK_TODAY}T09:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString();
};

interface SeatSpec {
  id: string;
  app: string;
  plan?: string;
  days: number | null;
  cost: number;
  usage: SeatUsage;
  action: SeatAction;
  waiting?: number;
  ownerUserId?: string | null;
}

interface PersonSpec {
  id: string;
  name: string;
  email: string;
  team: string;
  manager: string | null;
  tag: PersonTag;
  leftOn?: string;
  previousTeam?: string;
  movedDaysAgo?: number;
  banner: string | null;
  seats: SeatSpec[];
}

const MANAGERS: Record<string, string> = {
  'Priya N.': 'p_priya',
  'Arun K.': 'p_arun',
  'Kavya L.': 'p_kavya',
  'Vikram R.': 'p_vikram',
};

const ACME: PersonSpec[] = [
  {
    id: 'p_ananya',
    name: 'Ananya R.',
    email: 'ananya@acme.example',
    team: 'Design',
    manager: 'Arun K.',
    tag: 'ALL_IN_USE',
    banner: null,
    seats: [
      {
        id: 'app_figma',
        app: 'Figma',
        plan: 'Organization',
        days: 1,
        cost: 12_000,
        usage: 'IN_USE',
        action: 'KEEP',
      },
      {
        id: 'app_adobe',
        app: 'Adobe Creative Cloud',
        plan: 'All Apps',
        days: 2,
        cost: 9_840,
        usage: 'IN_USE',
        action: 'KEEP',
        ownerUserId: 'u_meera',
      },
      {
        id: 'app_miro',
        app: 'Miro',
        plan: 'Business',
        days: 5,
        cost: 4_080,
        usage: 'IN_USE',
        action: 'KEEP',
        ownerUserId: 'u_dev',
      },
      {
        id: 'app_m365',
        app: 'Microsoft 365',
        plan: 'E3',
        days: 0,
        cost: 4_200,
        usage: 'IN_USE',
        action: 'KEEP',
      },
      {
        id: 'app_slack',
        app: 'Slack',
        plan: 'Pro',
        days: 0,
        cost: 1_800,
        usage: 'IN_USE',
        action: 'KEEP',
      },
    ],
  },
  {
    id: 'p_karan',
    name: 'Karan M.',
    email: 'karan@acme.example',
    team: 'Marketing',
    manager: 'Priya N.',
    tag: 'UNUSED',
    banner:
      'Karan uses only Acrobat from Adobe. Moving him to a single-app plan and removing Miro saves ₹9,630 a year.',
    seats: [
      {
        id: 'app_adobe',
        app: 'Adobe Creative Cloud',
        plan: 'All Apps',
        days: 3,
        cost: 9_840,
        usage: 'RARELY_USED',
        action: 'SUGGEST_REMOVING',
        ownerUserId: 'u_meera',
      },
      {
        id: 'app_m365',
        app: 'Microsoft 365',
        plan: 'E3',
        days: 0,
        cost: 4_200,
        usage: 'IN_USE',
        action: 'KEEP',
      },
      {
        id: 'app_miro',
        app: 'Miro',
        plan: 'Business',
        days: 118,
        cost: 2_580,
        usage: 'NOT_USED',
        action: 'SUGGEST_REMOVING',
        ownerUserId: 'u_dev',
      },
      {
        id: 'app_slack',
        app: 'Slack',
        plan: 'Pro',
        days: 0,
        cost: 1_800,
        usage: 'IN_USE',
        action: 'KEEP',
      },
      {
        id: 'app_zoom',
        app: 'Zoom',
        plan: 'Business',
        days: 96,
        cost: 3_250,
        usage: 'NOT_USED',
        action: 'SUGGEST_REMOVING',
      },
      {
        id: 'app_docusign',
        app: 'DocuSign',
        plan: 'Business',
        days: 140,
        cost: 2_580,
        usage: 'NOT_USED',
        action: 'SUGGEST_REMOVING',
      },
    ],
  },
  {
    id: 'p_neha',
    name: 'Neha J.',
    email: 'neha@acme.example',
    team: 'Marketing',
    manager: 'Priya N.',
    tag: 'LEFT',
    leftOn: '2026-11-12',
    banner: 'Left on 12 Nov but still has 5 seats worth ₹38,520 a year.',
    seats: [
      {
        id: 'app_salesforce',
        app: 'Salesforce Sales Cloud',
        plan: 'Enterprise',
        days: 21,
        cost: 18_000,
        usage: 'IN_USE',
        action: 'REMOVE_SEAT',
      },
      {
        id: 'app_adobe',
        app: 'Adobe Creative Cloud',
        plan: 'All Apps',
        days: 21,
        cost: 9_840,
        usage: 'IN_USE',
        action: 'REMOVE_SEAT',
        ownerUserId: 'u_meera',
      },
      {
        id: 'app_zoom',
        app: 'Zoom',
        plan: 'Business',
        days: 21,
        cost: 4_680,
        usage: 'IN_USE',
        action: 'REMOVE_SEAT',
      },
      {
        id: 'app_m365',
        app: 'Microsoft 365',
        plan: 'E3',
        days: 21,
        cost: 4_200,
        usage: 'IN_USE',
        action: 'REMOVE_SEAT',
      },
      {
        id: 'app_slack',
        app: 'Slack',
        plan: 'Pro',
        days: 21,
        cost: 1_800,
        usage: 'IN_USE',
        action: 'REASSIGN',
        waiting: 2,
      },
    ],
  },
  {
    id: 'p_sameer',
    name: 'Sameer K.',
    email: 'sameer@acme.example',
    team: 'Finance',
    manager: 'Kavya L.',
    tag: 'MOVED',
    previousTeam: 'Design',
    movedDaysAgo: 20,
    banner:
      'Sameer moved from Design to Finance. Nobody else there uses Figma or Adobe Creative Cloud; giving those seats back saves ₹24,240 a year.',
    seats: [
      {
        id: 'app_figma',
        app: 'Figma',
        plan: 'Organization',
        days: 2,
        cost: 14_400,
        usage: 'IN_USE',
        action: 'REASSIGN',
      },
      {
        id: 'app_adobe',
        app: 'Adobe Creative Cloud',
        plan: 'All Apps',
        days: 4,
        cost: 9_840,
        usage: 'IN_USE',
        action: 'REASSIGN',
        ownerUserId: 'u_meera',
      },
      {
        id: 'app_m365',
        app: 'Microsoft 365',
        plan: 'E3',
        days: 0,
        cost: 4_200,
        usage: 'IN_USE',
        action: 'KEEP',
      },
      {
        id: 'app_slack',
        app: 'Slack',
        plan: 'Pro',
        days: 0,
        cost: 1_800,
        usage: 'IN_USE',
        action: 'KEEP',
      },
    ],
  },
  {
    id: 'p_divya',
    name: 'Divya P.',
    email: 'divya@acme.example',
    team: 'Sales',
    manager: 'Vikram R.',
    tag: 'UNUSED',
    banner: "Divya hasn't used Zoom in 100 days. Removing 1 unused seat saves ₹6,720 a year.",
    seats: [
      {
        id: 'app_salesforce',
        app: 'Salesforce Sales Cloud',
        plan: 'Enterprise',
        days: 1,
        cost: 24_000,
        usage: 'IN_USE',
        action: 'KEEP',
      },
      {
        id: 'app_zoom',
        app: 'Zoom',
        plan: 'Business',
        days: 100,
        cost: 6_720,
        usage: 'NOT_USED',
        action: 'SUGGEST_REMOVING',
      },
      {
        id: 'app_m365',
        app: 'Microsoft 365',
        plan: 'E3',
        days: 0,
        cost: 4_200,
        usage: 'IN_USE',
        action: 'KEEP',
      },
      {
        id: 'app_slack',
        app: 'Slack',
        plan: 'Pro',
        days: 0,
        cost: 1_800,
        usage: 'IN_USE',
        action: 'KEEP',
      },
    ],
  },
];

const NOVA_TEAMS = ['Stores', 'Supply chain', 'Finance', 'Marketing', 'Engineering'];
const NOVA_FIRST = [
  'Aditi',
  'Bharat',
  'Chitra',
  'Deepak',
  'Esha',
  'Farhan',
  'Gauri',
  'Harsh',
  'Isha',
  'Jatin',
];
const NOVA_LAST = ['A.', 'B.', 'C.'];
const novaPeople = (): PersonSpec[] =>
  NOVA_LAST.flatMap((last, j) =>
    NOVA_FIRST.map((first, i): PersonSpec => {
      const n = j * 10 + i;
      const idle = n % 4 === 0;
      return {
        id: `p_nova_${n}`,
        name: `${first} ${last}`,
        email: `${first.toLowerCase()}.${last[0]!.toLowerCase()}@nova.example`,
        team: NOVA_TEAMS[n % NOVA_TEAMS.length]!,
        manager: null,
        tag: idle ? 'UNUSED' : 'ALL_IN_USE',
        banner: idle
          ? `${first} hasn't used Zoom in 95 days. Removing 1 unused seat saves ₹3,250 a year.`
          : null,
        seats: [
          {
            id: 'app_m365',
            app: 'Microsoft 365',
            plan: 'E3',
            days: n % 3,
            cost: 4_200,
            usage: 'IN_USE',
            action: 'KEEP',
          },
          {
            id: 'app_zoom',
            app: 'Zoom',
            plan: 'Business',
            days: idle ? 95 : 2,
            cost: 3_250,
            usage: idle ? 'NOT_USED' : 'IN_USE',
            action: idle ? 'SUGGEST_REMOVING' : 'KEEP',
          },
        ],
      };
    }),
  );

interface SentBatch {
  personId: string;
  approvalIds: string[];
  ideaIds: string[];
  subscriptionIds: string[];
}

interface Store {
  people: PersonSpec[];
  /** person id -> seat id -> idea in approval */
  ideas: Map<string, Map<string, { id: string; status: string }>>;
  batches: SentBatch[];
  /** Whole-company figures (the board's 4,210 · 3,412); null = count the list. */
  header: { people: number; activeThisMonth: number } | null;
  sample: boolean;
}

const stores = new Map<string, Store>();
const storeFor = (companyId: string | null): Store => {
  const key = companyId ?? 'none';
  if (!stores.has(key)) {
    stores.set(
      key,
      key === 'c_acme'
        ? {
            people: ACME,
            ideas: new Map(),
            batches: [],
            header: { people: 4210, activeThisMonth: 3412 },
            sample: true,
          }
        : key === 'c_nova'
          ? { people: novaPeople(), ideas: new Map(), batches: [], header: null, sample: false }
          : { people: [], ideas: new Map(), batches: [], header: null, sample: false },
    );
  }
  return stores.get(key)!;
};
export const resetPeopleMock = () => stores.clear();

let ideaSeq = 1;

const seatsOf = (s: Store, p: PersonSpec): PersonApp[] =>
  p.seats.map((seat) => ({
    subscriptionId: seat.id,
    app: seat.app,
    plan: seat.plan ?? 'Standard',
    lastUsedAt: seat.days === null ? null : daysAgo(seat.days),
    lastUsedDays: seat.days,
    cost: money(seat.cost),
    usage: seat.usage,
    action: seat.action,
    waiting: seat.waiting ?? 0,
    ownerUserId: seat.ownerUserId ?? null,
    idea: s.ideas.get(p.id)?.get(seat.id) ?? null,
  }));

const MATCHES: Record<PeopleFilter, (p: PersonSpec) => boolean> = {
  unused: (p) => p.tag !== 'LEFT' && p.seats.some((s) => s.usage !== 'IN_USE'),
  left_with_seats: (p) => p.tag === 'LEFT' && p.seats.length > 0,
  moved: (p) => p.tag === 'MOVED',
  inactive30: (p) =>
    p.tag !== 'LEFT' && p.seats.length > 0 && p.seats.every((s) => s.days === null || s.days > 30),
};

const listItem = (p: PersonSpec): PersonListItem => ({
  id: p.id,
  name: p.name,
  initials: p.name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase(),
  team: p.team,
  appsCount: p.seats.length,
  yearlyCost: money(p.seats.reduce((n, s) => n + s.cost, 0)),
  status: p.tag === 'LEFT' ? 'LEFT' : 'ACTIVE',
  tag: p.tag,
});

/** Same order, filters, search and cursor rules as GET /api/people (an offset cursor "o:N" here). */
export function peopleListFor(
  companyId: string | null,
  q: PeopleQuery,
  limit: number,
  cursor: string | null,
): PeopleList {
  const s = storeFor(companyId);
  const needle = q.search?.toLowerCase();
  // By name, as the API; the board's sample keeps the board's order
  const ordered = s.sample
    ? s.people
    : [...s.people].sort(
        (a, b) =>
          a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id),
      );
  const rows = ordered
    .filter((p) => (q.filter ? MATCHES[q.filter](p) : true))
    .filter(
      (p) => !needle || [p.name, p.email, p.team].some((v) => v.toLowerCase().includes(needle)),
    );
  const offset = cursor ? Number(cursor.slice(2)) : 0;
  const page = rows.slice(offset, offset + limit);
  const count = (f: PeopleFilter) => s.people.filter(MATCHES[f]).length;
  const activeThisMonth = s.people.filter(
    (p) => p.tag !== 'LEFT' && p.seats.some((x) => x.days !== null && x.days <= 30),
  ).length;
  return {
    items: page.map(listItem),
    nextCursor: offset + limit < rows.length ? `o:${offset + limit}` : null,
    total: rows.length,
    header: s.header ?? { people: s.people.length, activeThisMonth },
    counts: {
      all: s.header?.people ?? s.people.length,
      unused: count('unused'),
      leftWithSeats: count('left_with_seats'),
      moved: count('moved'),
      inactive30: count('inactive30'),
    },
    sampleData: s.sample,
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fullDate = (iso: string) => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

export function personDetailFor(companyId: string | null, id: string): PersonDetail | null {
  const s = storeFor(companyId);
  const p = s.people.find((x) => x.id === id);
  if (!p) return null;
  const apps = seatsOf(s, p);
  const yearly = apps.reduce((n, a) => n + a.cost.value, 0);
  const unused = apps.filter((a) => a.usage !== 'IN_USE');
  const freeable = apps.filter((a) => a.action !== 'KEEP' && (!a.idea || a.idea.status === 'OPEN'));
  const left = p.tag === 'LEFT';
  return {
    person: {
      id: p.id,
      name: p.name,
      initials: listItem(p).initials,
      email: p.email,
      aliases: [],
      team: p.team,
      departmentId: `d_${p.team.toLowerCase().replace(/\s+/g, '_')}`,
      manager: p.manager ? { id: MANAGERS[p.manager] ?? 'p_manager', name: p.manager } : null,
      status: left ? 'LEFT' : 'ACTIVE',
      leftOn: p.leftOn ?? null,
      previousTeam: p.previousTeam ?? null,
      teamChangedAt: p.movedDaysAgo === undefined ? null : daysAgo(p.movedDaysAgo),
      source: 'HR',
    },
    tag: p.tag,
    statusLabel:
      left && p.leftOn
        ? `Left on ${fullDate(p.leftOn)}`
        : p.previousTeam
          ? `Moved from ${p.previousTeam}`
          : 'Active',
    banner: p.banner,
    kpis: {
      apps: apps.length,
      yearlyCost: money(yearly),
      unused: {
        count: unused.length,
        yearlyCost: money(unused.reduce((n, a) => n + a.cost.value, 0)),
      },
    },
    apps,
    freeable: {
      count: freeable.length,
      yearlySaving: money(freeable.reduce((n, a) => n + a.cost.value, 0)),
      subscriptionIds: freeable.map((a) => a.subscriptionId),
    },
  };
}

export type SendOutcome =
  | { ok: true; result: FromPersonResult }
  | { ok: false; status: 404 | 409 | 422; code: string; message: string };

/** POST /api/recommendations/from-person/:id: one idea per seat, sent straight to Approvals. */
export function sendFromPersonMock(
  companyId: string | null,
  personId: string,
  subscriptionIds: string[],
): SendOutcome {
  const s = storeFor(companyId);
  const p = s.people.find((x) => x.id === personId);
  if (!p) return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Person not found' };
  const held = new Map(seatsOf(s, p).map((a) => [a.subscriptionId, a]));
  if (subscriptionIds.some((id) => !held.has(id))) {
    return {
      ok: false,
      status: 422,
      code: 'NOT_THEIR_SEAT',
      message: `${p.name} has no seat of that app`,
    };
  }
  const chosen = subscriptionIds.map((id) => held.get(id)!);
  const skipped = chosen.filter((a) => a.idea && a.idea.status !== 'OPEN');
  const toSend = chosen.filter((a) => !skipped.includes(a));
  if (toSend.length === 0)
    return {
      ok: false,
      status: 409,
      code: 'ALREADY_IN_APPROVAL',
      message: 'Those seats are already in approval',
    };

  const ideas: Idea[] = toSend.map((a) => {
    const reassign = a.action === 'REASSIGN';
    return {
      id: `idea_p${ideaSeq++}`,
      type: reassign ? 'reassign' : 'cancel',
      app: a.app,
      owner: null,
      confidence: 'High',
      title: reassign ? `Reassign ${p.name}'s ${a.app} seat` : `Remove ${p.name}'s ${a.app} seat`,
      reason:
        p.tag === 'LEFT'
          ? `${p.name} has left but still holds a ${a.app} seat (${formatINR(a.cost.value)} a year).`
          : `${p.name} ${a.usage === 'NOT_USED' ? "hasn't used" : 'rarely uses'} ${a.app} (${formatINR(a.cost.value)} a year).`,
      evidence: [
        a.lastUsedDays === null
          ? 'The seat has never been used.'
          : `Last used ${a.lastUsedDays} days ago.`,
      ],
      saving: a.cost.value,
      rule: null,
    };
  });
  addIdeas(companyId, ideas, 'sent');
  const refs = createFromIdeas(companyId, ideas);
  const mine = s.ideas.get(p.id) ?? new Map<string, { id: string; status: string }>();
  toSend.forEach((a, i) => mine.set(a.subscriptionId, { id: ideas[i]!.id, status: 'IN_APPROVAL' }));
  s.ideas.set(p.id, mine);
  s.batches.push({
    personId: p.id,
    approvalIds: refs,
    ideaIds: ideas.map((i) => i.id),
    subscriptionIds: toSend.map((a) => a.subscriptionId),
  });
  const total = toSend.reduce((n, a) => n + a.cost.value, 0);
  return {
    ok: true,
    result: {
      ideas: toSend.map((a, i) => ({
        id: ideas[i]!.id,
        subscriptionId: a.subscriptionId,
        action: a.action === 'REASSIGN' ? 'REASSIGN' : 'CANCEL',
        yearlySaving: a.cost.value,
      })),
      approvals: refs.map((ref, i) => ({
        id: ref,
        ref,
        recommendationId: ideas[i]!.id,
        currentStep: 'FINANCE',
      })),
      skipped: skipped.map((a) => ({
        subscriptionId: a.subscriptionId,
        reason: 'Already in approval',
      })),
      total: money(total),
    },
  };
}

/** POST /api/recommendations/from-person/:id/undo */
export function undoFromPersonMock(
  companyId: string | null,
  personId: string,
  approvalIds: string[],
): { ok: true; result: UndoFromPersonResult } | { ok: false; status: 404 | 409; message: string } {
  const s = storeFor(companyId);
  const batch = s.batches.find(
    (b) => b.personId === personId && approvalIds.every((id) => b.approvalIds.includes(id)),
  );
  if (!batch) return { ok: false, status: 404, message: 'Nothing to take back' };
  removeApprovals(companyId, approvalIds);
  removeIdeas(companyId, batch.ideaIds);
  const mine = s.ideas.get(personId);
  batch.subscriptionIds.forEach((id) => mine?.delete(id));
  s.batches = s.batches.filter((b) => b !== batch);
  return {
    ok: true,
    result: { undone: approvalIds.length, removed: batch.ideaIds.length, reopened: 0 },
  };
}
