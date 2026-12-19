import type { Confidence, Idea, IdeasResponse, IdeaType } from '@/api/recommendations';
import { MOCK_OWNERS } from './subscriptionsData';

const who = (name: string) => MOCK_OWNERS.find((o) => o.name === name) ?? null;

type Row = [IdeaType, string, string | null, Confidence, string, string, string[], number];

/**
 * Per type the money adds up to the board: Reassign 4.1 L (6), Downgrade 9.4 L (7), Consolidate 10.2 L (5),
 * Cancel 10.9 L (3), Reduce quantity 2.4 L (2), Review renewal 1.6 L (1): ₹38.6 L in all.
 */
const ROWS: Row[] = [
  [
    'consolidate',
    'Zoom Business',
    'Arun K.',
    'High',
    'Move Zoom users to Microsoft Teams',
    '312 of 380 Zoom users already have Teams. Zoom renews in 4 days.',
    [
      '312 of 380 Zoom users already have a Microsoft 365 licence with Teams.',
      'Teams meetings cover what Zoom is used for in 94% of the last 90 days of calls.',
      'Zoom renews in 4 days, so this is the cheapest moment to move.',
    ],
    590_000,
  ],
  [
    'cancel',
    '14 apps',
    'Kavya L.',
    'High',
    'Remove 120 seats held by people who left',
    'HR lists them as exited, but their licences are still assigned.',
    [
      'HR marks 120 people as having left the company.',
      'Their licences are still assigned across 14 apps.',
      'None of those seats were opened after the leaving date.',
    ],
    570_000,
  ],
  [
    'downgrade',
    'Adobe Creative Cloud',
    'Meera S.',
    'High',
    'Move 48 people to a single-app Adobe plan',
    'They opened only one Adobe app in the last 90 days.',
    [
      '48 people opened only one Adobe app in 90 days.',
      'A single-app plan costs far less per seat than All Apps.',
      'Moving them keeps everything they use.',
    ],
    360_000,
  ],
  [
    'cancel',
    'Miro Business',
    'Meera S.',
    'Medium',
    'Stop Miro and use the whiteboard in Microsoft 365',
    'Only 29% of seats used; most boards untouched for 60 days.',
    [
      'Only 29% of Miro seats were opened in the last 90 days.',
      'Most boards have not been edited for 60 days.',
      'Microsoft 365 already includes a whiteboard at no extra cost.',
    ],
    310_000,
  ],
  [
    'cancel',
    'Loom Business',
    'Priya N.',
    'Medium',
    'Stop Loom and record videos in Teams',
    'Nobody has recorded a video in 5 months.',
    ['No new recordings in the last 5 months.', 'Teams can record and share short videos.'],
    210_000,
  ],
  [
    'reassign',
    'Salesforce Sales Cloud',
    'Priya N.',
    'Medium',
    'Reassign 9 seats that are rarely used',
    'These 9 people signed in on 3 days or fewer in 90 days. 4 people in Sales are waiting for a seat.',
    [
      '9 people signed in on 3 days or fewer in the last 90 days.',
      '4 people in Sales have asked for a seat.',
    ],
    190_000,
  ],
  [
    'consolidate',
    'Asana and Monday.com',
    'Vikram R.',
    'Medium',
    'Keep one of Asana and Monday.com',
    'Two project tools used by the same 3 teams.',
    [
      '3 teams use both tools for the same plans.',
      'Monday.com has more active people, so it is the one to keep.',
    ],
    160_000,
  ],
  [
    'downgrade',
    'Atlassian Confluence',
    'Vikram R.',
    'Medium',
    'Move Confluence to the Standard plan',
    'Premium features were not used in 6 months.',
    ['No one used Premium-only features in 6 months.', 'Standard costs less per person.'],
    140_000,
  ],
  [
    'review-renewal',
    'Salesforce Sales Cloud',
    'Priya N.',
    'Medium',
    'Push back on the 9% Salesforce price rise before renewal',
    'The renewal quote is 9% higher than last year. Similar companies pay about 3% more. Notice date is 12 Jan.',
    [
      'The renewal quote is 9% higher than last year.',
      'Similar companies pay about 3% more.',
      'The notice date is 12 Jan, so there is still time to ask.',
    ],
    160_000,
  ],
  [
    'reduce-quantity',
    'DocuSign Business',
    'Priya N.',
    'High',
    'Buy 35 DocuSign seats at renewal instead of 60',
    'Only 22 of 60 seats sent an envelope in 90 days. Renewal is 3 Jan.',
    [
      'Only 22 of 60 seats sent an envelope in 90 days.',
      'Renewal is 3 Jan, the best time to cut seats.',
    ],
    130_000,
  ],
  [
    'downgrade',
    'Slack Business+',
    'Arun K.',
    'Medium',
    'Move Slack from Business+ to Pro',
    'Nobody used Business+ extras (exports, 99.99% uptime promise) in 6 months. Pro costs ₹2,520 less per person a year.',
    ['Nobody used Business+ extras in 6 months.', 'Pro costs ₹2,520 less per person a year.'],
    90_000,
  ],
  [
    'consolidate',
    'Dropbox and Box',
    'Kavya L.',
    'Medium',
    'Keep one file-sharing tool',
    'Dropbox and Box hold the same shared folders.',
    ['The same 140 people use both.', 'Box is already linked to Okta sign-in.'],
    120_000,
  ],
  [
    'downgrade',
    'Zendesk Suite',
    'Kavya L.',
    'Medium',
    'Move 20 Zendesk agents to Team',
    'They handled under 10 tickets a month.',
    ['20 agents handled under 10 tickets a month.', 'Team has everything those agents use.'],
    120_000,
  ],
  [
    'reduce-quantity',
    'Zoom Business',
    'Arun K.',
    'High',
    'Stop paying for 68 Zoom seats nobody has',
    'You pay for 380 seats but only 312 are given to anyone.',
    ['380 seats are paid for.', 'Only 312 are given to anyone.'],
    110_000,
  ],
  [
    'downgrade',
    'GitHub Enterprise',
    'Vikram R.',
    'Medium',
    'Move 30 read-only people to a free role',
    'They only read code and never push.',
    ['30 people have not pushed code in 90 days.', 'Read-only access is free.'],
    100_000,
  ],
  [
    'consolidate',
    'Canva and Figma',
    'Meera S.',
    'Low',
    'Use one design tool for slides',
    'Both tools are used for marketing slides.',
    ['Marketing builds slides in both tools.', 'Figma covers all slide needs.'],
    90_000,
  ],
  [
    'reassign',
    'Figma Organization',
    'Meera S.',
    'Medium',
    'Give 6 idle Figma seats to Product instead of buying new',
    'Product asked procurement for 6 new seats last week.',
    ['6 seats have been idle for 60 days.', 'Product asked for 6 new seats last week.'],
    90_000,
  ],
  [
    'downgrade',
    'HubSpot Marketing',
    'Arun K.',
    'Low',
    'Move to the Professional tier',
    'Enterprise automations are not used.',
    ['No Enterprise-only automations are running.', 'Professional costs less.'],
    80_000,
  ],
  [
    'consolidate',
    'Okta and Auth0',
    'Kavya L.',
    'Low',
    'Keep one sign-in tool',
    'Two sign-in tools cover the same staff.',
    ['Both tools manage the same 600 people.'],
    60_000,
  ],
  [
    'downgrade',
    'Notion Plus',
    'Meera S.',
    'Low',
    'Move 15 guests to free seats',
    'Guests only read pages.',
    ['15 guests only read pages.', 'Guest access is free.'],
    50_000,
  ],
  [
    'reassign',
    'Jira Software',
    'Vikram R.',
    'High',
    'Free 14 Jira seats from people who moved out of Engineering',
    'They changed team in the HR list and have not opened Jira since the move.',
    ['14 people changed team in the HR list.', 'None opened Jira since the move.'],
    50_000,
  ],
  [
    'reassign',
    'Zoom Business',
    'Arun K.',
    'Medium',
    'Reassign 5 Zoom seats that are rarely used',
    'They joined fewer than 3 meetings in 90 days.',
    ['5 people joined fewer than 3 meetings.'],
    40_000,
  ],
  [
    'reassign',
    'Slack Business+',
    'Arun K.',
    'Low',
    'Reassign 3 Slack seats of people on long leave',
    'They have not signed in for 80 days.',
    ['3 people on long leave have not signed in for 80 days.'],
    25_000,
  ],
  [
    'reassign',
    'Asana',
    'Vikram R.',
    'Low',
    'Reassign 2 idle Asana seats',
    'No tasks opened in 90 days.',
    ['2 seats had no activity in 90 days.'],
    15_000,
  ],
];

/** The backend engine's rule for each kind of idea; cancel is rule 3 for leavers and rule 4 for apps nobody opens. */
const RULE: Record<IdeaType, number> = {
  'reduce-quantity': 1,
  reassign: 2,
  cancel: 4,
  consolidate: 5,
  downgrade: 6,
  'review-renewal': 7,
};
const ruleFor = (type: IdeaType, title: string) =>
  type === 'cancel' && /\bpeople who left\b/i.test(title) ? 3 : RULE[type];

interface Stored extends Idea {
  status: 'open' | 'dismissed' | 'sent';
}

const build = (): Stored[] =>
  ROWS.map(([type, app, owner, confidence, title, reason, evidence, saving], i) => ({
    id: `idea_${i + 1}`,
    type,
    app,
    owner: owner ? who(owner) : null,
    confidence,
    title,
    reason,
    evidence,
    saving,
    rule: ruleFor(type, title),
    status: 'open' as const,
  })).sort((a, b) => b.saving - a.saving);

const stores = new Map<string, Stored[]>();
/** Acme has all 24 ideas; the other sample companies have a few. */
const storeFor = (companyId: string | null): Stored[] => {
  const key = companyId ?? 'none';
  if (!stores.has(key)) stores.set(key, key === 'c_acme' ? build() : build().slice(0, 4));
  return stores.get(key)!;
};

const TYPES: IdeaType[] = [
  'reassign',
  'downgrade',
  'consolidate',
  'cancel',
  'reduce-quantity',
  'review-renewal',
];

export function queryIdeas(companyId: string | null, type?: IdeaType): IdeasResponse {
  const open = storeFor(companyId).filter((i) => i.status === 'open');
  const byType = Object.fromEntries(
    TYPES.map((t) => {
      const rows = open.filter((i) => i.type === t);
      return [t, { count: rows.length, amount: rows.reduce((s, i) => s + i.saving, 0) }];
    }),
  ) as IdeasResponse['summary']['byType'];
  const items = (type ? open.filter((i) => i.type === type) : open).map(
    ({ status: _s, ...idea }) => idea,
  );
  return {
    items,
    summary: { total: open.reduce((s, i) => s + i.saving, 0), count: open.length, byType },
  };
}

export function setStatus(
  companyId: string | null,
  id: string,
  status: 'open' | 'dismissed',
): boolean {
  const idea = storeFor(companyId).find((i) => i.id === id);
  if (!idea) return false;
  idea.status = status;
  return true;
}

export function sendIdeas(companyId: string | null, ids: string[]): Idea[] | null {
  const rows = storeFor(companyId).filter((i) => ids.includes(i.id) && i.status === 'open');
  if (rows.length === 0) return null;
  rows.forEach((i) => (i.status = 'sent'));
  return rows.map(({ status: _s, ...idea }) => idea);
}

/** Ideas made elsewhere (People: one per seat), already sent for approval or still open. */
export function addIdeas(
  companyId: string | null,
  ideas: Idea[],
  status: 'open' | 'sent' = 'open',
) {
  storeFor(companyId).push(...ideas.map((i) => ({ ...i, status })));
}

/** Take back ideas made elsewhere (People's Undo). */
export function removeIdeas(companyId: string | null, ids: string[]) {
  const store = storeFor(companyId);
  for (let n = store.length - 1; n >= 0; n--) if (ids.includes(store[n]!.id)) store.splice(n, 1);
}

export const resetIdeas = () => stores.clear();
