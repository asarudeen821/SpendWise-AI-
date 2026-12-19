import type { ExtractJob, ExtractStage, ExtractStatus, FieldKey } from '@/api/contractReader';

/** The progress line while a file is read. */
export const STAGE_LABEL: Record<ExtractStage, string> = {
  UPLOADED: 'Uploading',
  READING_TEXT: 'Reading the text',
  OCR: 'Reading the scan',
  FINDING_TERMS: 'Finding the dates and prices',
  MATCHING: 'Matching it to your subscriptions',
  DONE: 'Done',
};

/** "Reading page 3 of 8…" when the pages are known, else the stage. */
export function progressText(job: Pick<ExtractJob, 'stage' | 'page' | 'pages'>): string {
  if ((job.stage === 'READING_TEXT' || job.stage === 'OCR') && job.page && job.pages) {
    return `Reading page ${Math.min(job.page, job.pages)} of ${job.pages}…`;
  }
  return `${STAGE_LABEL[job.stage ?? 'UPLOADED']}…`;
}

/** 0..100 for the progress bar: reading the pages fills most of it. */
export function progressValue(
  job: Pick<ExtractJob, 'status' | 'stage' | 'page' | 'pages'>,
): number {
  if (job.status === 'DONE') return 100;
  switch (job.stage) {
    case null:
    case 'UPLOADED':
      return 5;
    case 'READING_TEXT':
    case 'OCR':
      return job.page && job.pages
        ? 10 + Math.round((Math.min(job.page, job.pages) / job.pages) * 60)
        : 10;
    case 'FINDING_TERMS':
      return 80;
    case 'MATCHING':
      return 92;
    default:
      return 100;
  }
}

/** "Read recently" status pills. */
export const STATUS_LABEL: Record<ExtractStatus | 'SAVED', string> = {
  QUEUED: 'Reading',
  READING: 'Reading',
  DONE: 'Ready to check',
  FAILED: "Couldn't read",
  SAVED: 'Saved',
};

/** The fields on "What we found", in order, as the screen names them. */
export const FIELD_LABEL: Record<Exclude<FieldKey, 'currency'>, string> = {
  vendor: 'Vendor',
  app: 'App',
  startDate: 'Start date',
  endDate: 'End date',
  renewalDate: 'Renewal date',
  noticeDays: 'Notice period (days)',
  pricePerSeat: 'Price per seat (₹ a year)',
  seats: 'Seats',
  autoRenew: 'Renews automatically',
};
