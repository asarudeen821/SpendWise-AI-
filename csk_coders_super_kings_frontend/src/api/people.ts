import { api } from './api';

/** People: everyone in the company, every app they have, when they last used it and what it costs. */

export interface Money {
  value: number;
  formatted: string;
}

/** The API's filters. The screen's chips use the first three; inactive30 is for links and reports. */
export type PeopleFilter = 'unused' | 'left_with_seats' | 'moved' | 'inactive30';
/** List tag, in board order of precedence: Left, Moved team, Unused seats, All in use. */
export type PersonTag = 'LEFT' | 'MOVED' | 'UNUSED' | 'ALL_IN_USE';
export type SeatUsage = 'IN_USE' | 'RARELY_USED' | 'NOT_USED';
export type SeatAction = 'KEEP' | 'SUGGEST_REMOVING' | 'REMOVE_SEAT' | 'REASSIGN';

export interface PeopleQuery {
  filter?: PeopleFilter;
  search?: string;
}

export interface PersonListItem {
  id: string;
  name: string;
  initials: string;
  team: string | null;
  appsCount: number;
  yearlyCost: Money;
  status: 'ACTIVE' | 'LEFT';
  tag: PersonTag;
}

export interface PeopleList {
  items: PersonListItem[];
  nextCursor: string | null;
  /** People matching the filter and search. */
  total: number;
  /** The whole company, whatever the filter. */
  header: { people: number; activeThisMonth: number };
  counts: { all: number; unused: number; leftWithSeats: number; moved: number; inactive30: number };
  /** True when the list is sample data (the mock), shown as "· sample data" under the list. */
  sampleData: boolean;
}

export interface PersonApp {
  /** The app's id (what the rest of the API calls a subscription). */
  subscriptionId: string;
  app: string;
  plan: string;
  lastUsedAt: string | null;
  /** Whole days since last used; null when never. */
  lastUsedDays: number | null;
  cost: Money;
  usage: SeatUsage;
  action: SeatAction;
  /** People waiting for a seat of this app. */
  waiting: number;
  ownerUserId: string | null;
  /** The savings idea already made for this seat. */
  idea: { id: string; status: string } | null;
}

export interface PersonDetail {
  person: {
    id: string;
    name: string;
    initials: string;
    email: string;
    aliases: string[];
    team: string | null;
    departmentId: string | null;
    manager: { id: string; name: string } | null;
    status: 'ACTIVE' | 'LEFT';
    leftOn: string | null;
    previousTeam: string | null;
    teamChangedAt: string | null;
    source: string;
  };
  tag: PersonTag;
  /** "Active", "Left on 12 Nov 2026" or "Moved from Design". */
  statusLabel: string;
  banner: string | null;
  kpis: { apps: number; yearlyCost: Money; unused: { count: number; yearlyCost: Money } };
  apps: PersonApp[];
  /** What "Free N seats" / "Send all for approval" sends. */
  freeable: { count: number; yearlySaving: Money; subscriptionIds: string[] };
}

export interface FromPersonResult {
  ideas: {
    id: string;
    subscriptionId: string;
    action: 'REASSIGN' | 'CANCEL';
    yearlySaving: number;
  }[];
  approvals: { id: string; ref: string; recommendationId: string; currentStep: string }[];
  skipped: { subscriptionId: string; reason: string }[];
  total: Money;
}

export interface UndoFromPersonResult {
  undone: number;
  removed: number;
  reopened: number;
}

export const PAGE_SIZE = 25;

export function peopleSearch(q: PeopleQuery, cursor?: string | null): string {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (q.filter) params.set('filter', q.filter);
  if (q.search) params.set('search', q.search);
  if (cursor) params.set('cursor', cursor);
  return `?${params.toString()}`;
}

export const getPeople = (q: PeopleQuery, cursor?: string | null) =>
  api<PeopleList>(`/people${peopleSearch(q, cursor)}`);

export const getPerson = (id: string) => api<PersonDetail>(`/people/${encodeURIComponent(id)}`);

export const ideasFromPerson = (id: string, subscriptionIds: string[]) =>
  api<FromPersonResult>(`/recommendations/from-person/${encodeURIComponent(id)}`, {
    method: 'POST',
    body: { subscriptionIds },
  });

export const undoFromPerson = (id: string, approvalIds: string[]) =>
  api<UndoFromPersonResult>(`/recommendations/from-person/${encodeURIComponent(id)}/undo`, {
    method: 'POST',
    body: { approvalIds },
  });
