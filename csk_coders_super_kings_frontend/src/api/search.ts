import { api } from './api';

/** What GET /api/search?q= sends: up to 8 of each, from the signed-in company only. */
export interface SearchResults {
  /** Subscriptions by app name. The id is the subscription's, which the app page (/applications/:id) takes. */
  apps: { id: string; name: string; yearlyCost: number; yearlyCostFormatted: string }[];
  vendors: { id: string; name: string }[];
  people: { id: string; name: string; team: string | null }[];
  contracts: { id: string; title: string; vendor: string }[];
}

/** The server takes 2 to 80 characters. */
export const SEARCH_MIN = 2;
export const SEARCH_MAX = 80;

export const searchCompany = (q: string) =>
  api<SearchResults>(`/search?q=${encodeURIComponent(q)}`);
