import type { ContractFilter, ContractStatus } from '@/api/contracts';
import { formatDate, formatDayMonth } from '@/lib/formatDate';
import { formatINR } from '@/lib/formatINR';

const LAKH = 1_00_000;
const CRORE = 1_00_00_000;

/**
 * Value a year as on the board: lakhs with one decimal ("₹2.7 L", "₹42.0 L"), crores with two
 * ("₹2.61 Cr"), small amounts in full ("₹45,000").
 */
export function formatContractValue(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= CRORE) return `${sign}₹${(abs / CRORE).toFixed(2)} Cr`;
  if (abs >= LAKH) return `${sign}₹${(abs / LAKH).toFixed(1)} L`;
  return formatINR(amount);
}

/** Within this many days, the last day to change is shown in the danger colour. */
export const URGENT_DAYS = 14;
/** The window for "Last day to change in 30 days". */
export const NOTICE_WINDOW_DAYS = 30;

export interface NoticeText {
  text: string;
  /** For screen readers: the date in full. */
  label: string;
  tone: 'danger' | 'normal';
}

/**
 * "Tomorrow, 4 Dec", "Today, 4 Dec", "15 Dec · in 12 days", "30 Nov · passed", or the full date
 * ("29 Jan 2027") once it is more than 30 days away.
 */
export function noticeText(noticeDate: string, daysToNotice: number): NoticeText {
  const full = formatDate(noticeDate);
  const short = formatDayMonth(noticeDate);
  if (daysToNotice < 0)
    return { text: `${short} · passed`, label: `${full}, already passed`, tone: 'danger' };
  if (daysToNotice === 0)
    return { text: `Today, ${short}`, label: `Today, ${full}`, tone: 'danger' };
  if (daysToNotice === 1)
    return { text: `Tomorrow, ${short}`, label: `Tomorrow, ${full}`, tone: 'danger' };
  if (daysToNotice <= NOTICE_WINDOW_DAYS) {
    return {
      text: `${short} · in ${daysToNotice} days`,
      label: `${full}, in ${daysToNotice} days`,
      tone: daysToNotice <= URGENT_DAYS ? 'danger' : 'normal',
    };
  }
  return { text: full, label: full, tone: 'normal' };
}

export const STATUS_LABEL: Record<ContractStatus, string> = {
  DECIDE_NOW: 'Decide now',
  IN_APPROVAL: 'Change in approval',
  DOCUMENT_MISSING: 'Document missing',
  ACTIVE: 'Active',
};

export const STATUS_TONE: Record<ContractStatus, string> = {
  DECIDE_NOW: 'border-danger/20 bg-danger-soft text-danger',
  IN_APPROVAL: 'border-warning/20 bg-warning-soft text-warning',
  DOCUMENT_MISSING: 'border-warning/20 bg-warning-soft text-warning',
  ACTIVE: 'border-success/20 bg-success/10 text-success',
};

/** What each filter is called on screen (chips and figures). */
export const FILTER_LABEL: Record<ContractFilter, string> = {
  decideNow: 'Decide now',
  inApproval: 'Change in approval',
  missingDocument: 'Document missing',
  notice30: 'Last day to change in 30 days',
  autoRenew: 'Auto-renews',
};

const FILTERS: readonly ContractFilter[] = [
  'notice30',
  'autoRenew',
  'missingDocument',
  'decideNow',
  'inApproval',
];
export const isContractFilter = (v: string | null): v is ContractFilter =>
  v !== null && (FILTERS as readonly string[]).includes(v);

/** "DocuSign · PO-2025-0611": the line under the contract's name. */
export const contractSubtitle = (vendor: string, reference: string | null) =>
  reference ? `${vendor} · ${reference}` : vendor;

/** A failed request's message in plain words. */
export const failureText = (err: unknown, fallback = 'Something went wrong. Please try again.') =>
  err instanceof Error && err.message ? err.message : fallback;

/** Same limit as the API. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

/** A PDF of at most 20 MB, or the reason it can't be used. */
export function checkPdf(file: File): string | null {
  const looksPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!looksPdf) return 'Choose a PDF file';
  if (file.size > MAX_FILE_BYTES) return 'The document must be 20 MB or smaller';
  return null;
}

/** Read a contract with AI takes these (the API checks the bytes; this only spares a wasted upload). */
const READABLE: Record<string, readonly string[]> = {
  pdf: ['application/pdf'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  png: ['image/png'],
  jpg: ['image/jpeg'],
  jpeg: ['image/jpeg'],
};
export const READABLE_ACCEPT = '.pdf,.docx,.png,.jpg,.jpeg';

/** A PDF, Word file, PNG or JPG of at most 20 MB, or the reason it can't be read. */
export function checkContractFile(file: File): string | null {
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  const byName = ext in READABLE;
  const byType = Object.values(READABLE).some((types) => types.includes(file.type));
  if (!byName && !byType) return 'Choose a PDF, Word file (.docx), PNG or JPG';
  if (file.size > MAX_FILE_BYTES)
    return 'This file is over 20 MB. Save a smaller copy and try again.';
  return null;
}
