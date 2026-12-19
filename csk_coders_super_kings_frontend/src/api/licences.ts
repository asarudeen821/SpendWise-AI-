import { api } from './api';

export type LicenceFilter = 'unassigned' | 'idle';
export type NextStepKind = 'GIVE_TO_WAITING' | 'REDUCE_UNASSIGNED' | 'SEE_IDLE' | 'NONE';

export interface LicencePoolItem {
  /** The subscription (app) id. */
  id: string;
  name: string;
  /** Seats you pay for. */
  paid: number;
  /** Seats given to someone. */
  assigned: number;
  /** Given seats used in the last 30 days. */
  active30d: number;
  /** Given but not used (assigned - active30d). */
  idle: number;
  /** Paid but not given to anyone (paid - assigned). */
  unassigned: number;
  /** People who asked for a seat. */
  waiting: number;
  /** Rupees a year the unassigned seats cost. */
  unassignedValue: number;
  bestNextStep: { kind: NextStepKind; count: number };
}

export interface LicencePool {
  kpis: {
    apps: number;
    paid: number;
    assigned: number;
    assignedPercent: number;
    used: number;
    usedPercent: number;
    unassigned: number;
    /** Rupees a year. */
    unassignedValue: number;
    unassignedValueFormatted: string;
  };
  items: LicencePoolItem[];
}

export interface ReassignResult {
  given: number;
  fromUnassigned: number;
  reclaimed: number;
  stillWaiting: number;
  item: LicencePoolItem;
}

export const getLicencePool = (filter?: LicenceFilter) =>
  api<LicencePool>(`/licences/pool${filter ? `?filter=${filter}` : ''}`);

/** Gives free or unused seats to the people waiting. Nothing new is bought. */
export const reassignSeats = (subscriptionId: string, count: number) =>
  api<ReassignResult>(`/licences/${subscriptionId}/reassign`, { method: 'POST', body: { count } });

/** The new idea, as the API answers POST /recommendations (201). */
export interface CreatedSaving {
  id: string;
  type: string;
  /** e.g. "Reduce Zoom Business by 68 seats" */
  title: string;
  /** Rupees a year. */
  amount: number;
  amountFormatted: string;
  status: string;
  app: { id: string; name: string } | null;
  decidedBy: { id: string; name: string } | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Adds a "reduce quantity" idea to Savings ideas. */
export const createReduceIdea = (appId: string, count: number) =>
  api<CreatedSaving>('/recommendations', {
    method: 'POST',
    body: { kind: 'REDUCE_QUANTITY', appId, count },
  });
