// The 24 savings ideas of the Acme demo, kept apart from seed.ts because that file runs the seed when imported.
// Totals per action: Reassign 6 = ₹4.1 L, Downgrade 7 = ₹9.4 L, Consolidate 5 = ₹10.2 L, Cancel 3 = ₹10.9 L,
// Reduce quantity 2 = ₹2.4 L, Review renewal 1 = ₹1.6 L. Together ₹38.6 L a year.
import type { Confidence, RecommendationAction } from '../models/Recommendation';

/** The people who own apps in the demo. Each becomes an APP_OWNER user of Acme. */
export const IDEA_OWNERS = {
  'Arun K.': { email: 'arun@acme.example', name: 'Arun Kumar' },
  'Vikram R.': { email: 'vikram@acme.example', name: 'Vikram Rao' },
  'Priya N.': { email: 'priya.n@acme.example', name: 'Priya Narayan' },
  'Kavya L.': { email: 'kavya.l@acme.example', name: 'Kavya Lal' },
  'Meera S.': { email: 'meera@acme.example', name: 'Meera Shah' },
} as const;
export type IdeaOwner = keyof typeof IDEA_OWNERS;

export interface IdeaSpec {
  rule: number;
  action: RecommendationAction;
  /** What the card says; for one app, its name. */
  app: string;
  owner: IdeaOwner;
  confidence: Confidence;
  title: string;
  reason: string;
  evidence: [string, string] | [string, string, string];
  yearlySaving: number;
}

const idea = (
  rule: number, action: RecommendationAction, app: string, owner: IdeaOwner, confidence: Confidence,
  title: string, reason: string, evidence: IdeaSpec['evidence'], yearlySaving: number,
): IdeaSpec => ({ rule, action, app, owner, confidence, title, reason, evidence, yearlySaving });

export function acmeIdeas(): IdeaSpec[] {
  return [
    // Consolidate: ₹10.2 L over 5
    idea(5, 'CONSOLIDATE', 'Zoom Business', 'Arun K.', 'HIGH', 'Move Zoom users to Microsoft Teams',
      '312 of 380 Zoom users already have Teams. Zoom renews in 4 days.',
      ['312 of 380 Zoom users already have a Microsoft 365 licence with Teams.', 'Teams meetings cover what Zoom is used for in most calls.', 'Zoom renews in 4 days, so this is the cheapest moment to move.'], 590_000),
    idea(5, 'CONSOLIDATE', 'Asana and Monday.com', 'Vikram R.', 'MEDIUM', 'Keep one of Asana and Monday.com',
      'Two project tools used by the same 3 teams.',
      ['3 teams use both tools for the same plans.', 'Monday.com has more active people, so it is the one to keep.'], 160_000),
    idea(5, 'CONSOLIDATE', 'Dropbox and Box', 'Kavya L.', 'MEDIUM', 'Keep one file-sharing tool',
      'Dropbox and Box hold the same shared folders.',
      ['The same 140 people use both.', 'Box is already linked to Okta sign-in.'], 120_000),
    idea(5, 'CONSOLIDATE', 'Canva and Figma', 'Meera S.', 'LOW', 'Use one design tool for slides',
      'Both tools are used for marketing slides.',
      ['Marketing builds slides in both tools.', 'Figma covers all slide needs.'], 90_000),
    idea(5, 'CONSOLIDATE', 'Okta and Auth0', 'Kavya L.', 'LOW', 'Keep one sign-in tool',
      'Two sign-in tools cover the same staff.',
      ['Both tools manage the same 600 people.', 'One of them can take over everything.'], 60_000),

    // Cancel: ₹10.9 L over 3
    idea(3, 'CANCEL', '14 apps', 'Kavya L.', 'HIGH', 'Remove 120 seats held by people who left',
      'HR lists them as exited, but their licences are still assigned.',
      ['HR marks 120 people as having left the company.', 'Their licences are still assigned across 14 apps.', 'None of those seats were opened after the leaving date.'], 570_000),
    idea(4, 'CANCEL', 'Miro Business', 'Meera S.', 'MEDIUM', 'Stop Miro and use the whiteboard in Microsoft 365',
      'Only 29% of seats used; most boards untouched for 60 days.',
      ['Only 29% of Miro seats were opened in the last 90 days.', 'Most boards have not been edited for 60 days.', 'Microsoft 365 already includes a whiteboard at no extra cost.'], 310_000),
    idea(4, 'CANCEL', 'Loom Business', 'Priya N.', 'MEDIUM', 'Stop Loom and record videos in Teams',
      'Nobody has recorded a video in 5 months.',
      ['No new recordings in the last 5 months.', 'Teams can record and share short videos.'], 210_000),

    // Downgrade: ₹9.4 L over 7
    idea(6, 'DOWNGRADE', 'Adobe Creative Cloud', 'Meera S.', 'HIGH', 'Move 48 people to a single-app Adobe plan',
      'They opened only one Adobe app in the last 90 days.',
      ['48 people opened only one Adobe app in 90 days.', 'A single-app plan costs far less per seat than All Apps.', 'Moving them keeps everything they use.'], 360_000),
    idea(6, 'DOWNGRADE', 'Atlassian Confluence', 'Vikram R.', 'MEDIUM', 'Move Confluence to the Standard plan',
      'Premium features were not used in 6 months.',
      ['No one used Premium-only features in 6 months.', 'Standard costs less per person.'], 140_000),
    idea(6, 'DOWNGRADE', 'Zendesk Suite', 'Kavya L.', 'MEDIUM', 'Move 20 Zendesk agents to Team',
      'They handled under 10 tickets a month.',
      ['20 agents handled under 10 tickets a month.', 'Team has everything those agents use.'], 120_000),
    idea(6, 'DOWNGRADE', 'GitHub Enterprise', 'Vikram R.', 'MEDIUM', 'Move 30 read-only people to a free role',
      'They only read code and never push.',
      ['30 people have not pushed code in 90 days.', 'Read-only access is free.'], 100_000),
    idea(6, 'DOWNGRADE', 'Slack Business+', 'Arun K.', 'MEDIUM', 'Move Slack from Business+ to Pro',
      'Nobody used Business+ extras (exports, 99.99% uptime promise) in 6 months. Pro costs ₹2,520 less per person a year.',
      ['Nobody used Business+ extras in 6 months.', 'Pro costs ₹2,520 less per person a year.'], 90_000),
    idea(6, 'DOWNGRADE', 'HubSpot Marketing', 'Arun K.', 'LOW', 'Move to the Professional tier',
      'Enterprise automations are not used.',
      ['No Enterprise-only automations are running.', 'Professional costs less.'], 80_000),
    idea(6, 'DOWNGRADE', 'Notion Plus', 'Meera S.', 'LOW', 'Move 15 guests to free seats',
      'Guests only read pages.',
      ['15 guests only read pages.', 'Guest access is free.'], 50_000),

    // Reassign: ₹4.1 L over 6
    idea(2, 'REASSIGN', 'Salesforce Sales Cloud', 'Priya N.', 'MEDIUM', 'Reassign 9 seats that are rarely used',
      'These 9 people signed in on 3 days or fewer in 90 days. 4 people in Sales are waiting for a seat.',
      ['9 people signed in on 3 days or fewer in the last 90 days.', '4 people in Sales have asked for a seat.'], 190_000),
    idea(2, 'REASSIGN', 'Figma Organization', 'Meera S.', 'MEDIUM', 'Give 6 idle Figma seats to Product instead of buying new',
      'Product asked procurement for 6 new seats last week.',
      ['6 seats have been idle for 60 days.', 'Product asked for 6 new seats last week.'], 90_000),
    idea(2, 'REASSIGN', 'Jira Software', 'Vikram R.', 'HIGH', 'Free 14 Jira seats from people who moved out of Engineering',
      'They changed team in the HR list and have not opened Jira since the move.',
      ['14 people changed team in the HR list.', 'None opened Jira since the move.'], 50_000),
    idea(2, 'REASSIGN', 'Zoom Business', 'Arun K.', 'MEDIUM', 'Reassign 5 Zoom seats that are rarely used',
      'They joined fewer than 3 meetings in 90 days.',
      ['5 people joined fewer than 3 meetings.', 'Their seats can go to people who ask for one.'], 40_000),
    idea(2, 'REASSIGN', 'Slack Business+', 'Arun K.', 'LOW', 'Reassign 3 Slack seats of people on long leave',
      'They have not signed in for 80 days.',
      ['3 people on long leave have not signed in for 80 days.', 'Their seats can be used by others meanwhile.'], 25_000),
    idea(2, 'REASSIGN', 'Asana', 'Vikram R.', 'LOW', 'Reassign 2 idle Asana seats',
      'No tasks opened in 90 days.',
      ['2 seats had no activity in 90 days.', 'Someone waiting for a seat can use them.'], 15_000),

    // Reduce quantity: ₹2.4 L over 2
    idea(1, 'REDUCE_QUANTITY', 'DocuSign Business', 'Priya N.', 'HIGH', 'Buy 35 DocuSign seats at renewal instead of 60',
      'Only 22 of 60 seats sent an envelope in 90 days. Renewal is 3 Jan.',
      ['Only 22 of 60 seats sent an envelope in 90 days.', 'Renewal is 3 Jan, the best time to cut seats.'], 130_000),
    idea(1, 'REDUCE_QUANTITY', 'Zoom Business', 'Arun K.', 'HIGH', 'Stop paying for 68 Zoom seats nobody has',
      'You pay for 380 seats but only 312 are given to anyone.',
      ['380 seats are paid for.', 'Only 312 are given to anyone.'], 110_000),

    // Review renewal: ₹1.6 L over 1
    idea(7, 'REVIEW_RENEWAL', 'Salesforce Sales Cloud', 'Priya N.', 'MEDIUM', 'Push back on the 9% Salesforce price rise before renewal',
      'The renewal quote is 9% higher than last year. Similar companies pay about 3% more. Notice date is 12 Jan.',
      ['The renewal quote is 9% higher than last year.', 'Similar companies pay about 3% more.', 'The notice date is 12 Jan, so there is still time to ask.'], 160_000),
  ];
}

/** Nova Retail has a couple, matching its two savings. */
export function novaIdeas(): IdeaSpec[] {
  return [
    idea(1, 'REDUCE_QUANTITY', 'Shopify Plus', 'Priya N.', 'MEDIUM', 'Buy fewer Shopify Plus seats at renewal',
      '12 of 40 seats were not opened in 90 days.', ['12 of 40 seats were not opened in 90 days.', 'Renewal is a good time to cut them.'], 250_000),
    idea(6, 'DOWNGRADE', 'Klaviyo', 'Priya N.', 'LOW', 'Move Klaviyo to a smaller plan',
      'The contact list is far below the plan limit.', ['Contacts are at 40% of the plan limit.', 'A smaller plan covers them.'], 170_000),
  ];
}

export const fingerprintOf = (i: IdeaSpec) => `seed:${i.rule}:${i.app.toLowerCase().replace(/[^a-z0-9]+/g, '-')}:${i.action.toLowerCase()}`;
