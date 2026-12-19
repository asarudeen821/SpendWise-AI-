import { api } from './api';
import type { Money } from './vendors';

/** One status per contract; the backend decides it (approval, missing document, decide now, active). */
export type ContractStatus = 'DECIDE_NOW' | 'IN_APPROVAL' | 'DOCUMENT_MISSING' | 'ACTIVE';

/** The chips and figures filter by these (GET /api/contracts?filter=). */
export type ContractFilter =
  'notice30' | 'autoRenew' | 'missingDocument' | 'decideNow' | 'inApproval';

export interface ContractListItem {
  id: string;
  /** Contract name or PO number, e.g. "PO-2025-0611" or "Online order". */
  reference: string | null;
  app: { id: string; name: string } | null;
  vendor: { id: string; name: string };
  appName: string | null;
  vendorName: string;
  /** Date only, e.g. "2027-01-03". */
  startDate: string;
  endDate: string;
  renewalDate: string;
  noticeDays: number;
  /** Last day to change: the end date minus the notice period. */
  noticeDate: string;
  /** 0 = today, 1 = tomorrow, negative once it has passed. */
  daysToNotice: number;
  value: Money;
  valuePerYear: Money;
  autoRenew: boolean;
  hasDocument: boolean;
  document: { fileName: string } | null;
  status: ContractStatus;
  extractedBy: 'AI' | 'MANUAL';
  reviewClause: string | null;
}

export interface ContractCounts {
  all: number;
  notice30: number;
  autoRenew: number;
  missingDocument: number;
  decideNow: number;
  inApproval: number;
}

export interface ContractSummary {
  contracts: number;
  valuePerYear: Money;
  noticeIn30Days: number;
  decideNow: number;
  autoRenew: number;
  missingDocument: number;
}

export interface ContractListResponse {
  items: ContractListItem[];
  nextCursor: string | null;
  /** Contracts matching the filter and search. */
  total: number;
  /** Whole company, whatever the filter or search. */
  counts: ContractCounts;
  summary: ContractSummary;
}

export interface NewContract {
  vendorId: string;
  appId?: string | null;
  reference?: string | null;
  startDate: string;
  endDate: string;
  noticeDays: number;
  value: number;
  autoRenew: boolean;
}

export interface ContractFileLink {
  /** A 10-minute link, e.g. "/api/contract-files/<token>". */
  url: string;
  expiresAt: string;
  fileName: string;
}

export const CONTRACTS_PAGE_SIZE = 100;

export function getContracts(params: {
  filter: ContractFilter | null;
  q: string;
  cursor?: string | null;
}) {
  const qs = new URLSearchParams({ limit: String(CONTRACTS_PAGE_SIZE) });
  if (params.filter) qs.set('filter', params.filter);
  if (params.q.trim()) qs.set('q', params.q.trim());
  if (params.cursor) qs.set('cursor', params.cursor);
  return api<ContractListResponse>(`/contracts?${qs.toString()}`);
}

export const createContract = (body: NewContract) =>
  api<ContractListItem>('/contracts', { method: 'POST', body });

/** Upload the signed PDF for a contract (a missing document, or a newer copy). */
export function uploadContractFile(id: string, file: File) {
  const form = new FormData();
  form.append('file', file);
  return api<ContractListItem>(`/contracts/${encodeURIComponent(id)}/file`, {
    method: 'POST',
    body: form,
  });
}

/** A short-lived link to the document. GET /contracts/:id/file redirects; ?as=json hands the link back. */
export const getContractFileLink = (id: string) =>
  api<ContractFileLink>(`/contracts/${encodeURIComponent(id)}/file?as=json`);
