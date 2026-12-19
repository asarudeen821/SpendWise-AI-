import { api } from './api';

export type ManualKind = 'subscription' | 'employee' | 'usage' | 'invoice' | 'contract';

/** What the form holds: every box is text until it is saved. Dates are ISO once they are real dates. */
export type ManualValues = Record<string, string>;

export interface MissingPrice {
  id: string;
  app: string;
  seats: number;
  renewsOn: string | null;
  billingCycle: 'monthly' | 'yearly';
}

export interface PriceEntry {
  id: string;
  pricePerSeat: number;
  billingCycle: 'monthly' | 'yearly';
}

export interface CatalogueApp {
  name: string;
  vendor: string;
  category: string;
}

export interface Person {
  email: string;
  name: string;
  department: string | null;
  role: string | null;
}

export type CheckState = 'ok' | 'warn' | 'error';
export interface ManualCheck {
  key: string;
  label: string;
  state: CheckState;
  note: string;
}

export interface Duplicate {
  id: string;
  /** "Miro Business is already listed (from Corporate cards, 118 seats, renews 28 Feb 2027)." */
  summary: string;
  /** Names the thing, for the toast after "Update the existing one". */
  name: string;
}

export interface ManualCheckResult {
  checks: ManualCheck[];
  duplicate: Duplicate | null;
  /** Facts the form cannot work out alone, e.g. how many seats a leaver still holds. */
  facts: { seatsHeld?: number };
}

export type DuplicateChoice = 'update' | 'separate';

export const getMissingPrices = () =>
  api<{ items: MissingPrice[] }>('/subscriptions/missing-prices');

/** Rows left without a price are simply not sent, so they stay in the list. */
export const savePrices = (items: PriceEntry[]) =>
  api<{ saved: number }>('/subscriptions/prices', { method: 'PATCH', body: items });

export const searchCatalogue = (q: string, signal?: AbortSignal) =>
  api<{ items: CatalogueApp[] }>(`/catalogue/apps?q=${encodeURIComponent(q)}`, { signal });

/** 404 when nobody in this company has that email. */
export const lookupPerson = (email: string, signal?: AbortSignal) =>
  api<Person>(`/people/lookup?email=${encodeURIComponent(email)}`, { signal });

/** What the server sends for one check: { key, name, state OK|WARN|ERROR, note }. The mock's lower-case form is read too. */
interface RawCheck {
  key?: string;
  name?: string;
  label?: string;
  state: string;
  note: string;
}
interface RawCheckResult {
  checks: RawCheck[];
  duplicate?: Duplicate | null;
  facts?: { seatsHeld?: number };
  derived?: { seatsHeld?: number };
}

const toState = (s: string): CheckState => {
  const v = s.toLowerCase();
  return v === 'error' ? 'error' : v === 'warn' ? 'warn' : 'ok';
};

export async function checkManual(
  kind: ManualKind,
  values: ManualValues,
  signal?: AbortSignal,
): Promise<ManualCheckResult> {
  const res = await api<RawCheckResult>(`/manual/${kind}/check`, {
    method: 'POST',
    body: { fields: values },
    signal,
  });
  return {
    checks: res.checks.map((c) => ({
      key: c.key ?? (c.name ?? c.label ?? '').toLowerCase(),
      label: c.label ?? c.name ?? '',
      state: toState(c.state),
      note: c.note,
    })),
    duplicate: res.duplicate ?? null,
    facts: { seatsHeld: res.derived?.seatsHeld ?? res.facts?.seatsHeld },
  };
}

export interface SaveManualInput {
  kind: ManualKind;
  values: ManualValues;
  duplicate?: { id: string; choice: DuplicateChoice };
  /** The invoice, for kind "invoice". */
  file?: File | null;
}

export interface SavedManual {
  id: string;
  name: string;
}

/**
 * JSON { fields, duplicateAction }; with an invoice file it is multipart (the same JSON in "data", the file in "file").
 * 'Update the existing one' is the server's 'merge'. A 409 DUPLICATE_FOUND means a duplicate turned up after the check.
 */
export function saveManual({
  kind,
  values,
  duplicate,
  file,
}: SaveManualInput): Promise<SavedManual> {
  const payload = {
    fields: values,
    duplicateAction: duplicate ? (duplicate.choice === 'update' ? 'merge' : 'separate') : undefined,
  };
  if (file) {
    const body = new FormData();
    body.append('data', JSON.stringify(payload));
    body.append('file', file);
    return api<SavedManual>(`/manual/${kind}`, { method: 'POST', body });
  }
  return api<SavedManual>(`/manual/${kind}`, { method: 'POST', body: payload });
}
