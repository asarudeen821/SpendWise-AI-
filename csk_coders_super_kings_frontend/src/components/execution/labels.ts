import type {
  ExecutionCounts,
  ExecutionTask,
  TaskFilter,
  TaskMode,
  TaskStatus,
  TaskStep,
} from '@/api/execution';
import { formatDayMonth } from '@/lib/formatDate';

export const STATUS_LABEL: Record<TaskStatus, string> = {
  TODO: 'To do',
  IN_PROGRESS: 'In progress',
  DONE: 'Waiting to verify',
  VERIFIED: 'Realised',
  FAILED: 'Failed',
};

/** Pill colours, in the same tints as the design board. */
export const STATUS_TONE: Record<TaskStatus, string> = {
  TODO: 'bg-slate-100 text-slate-700',
  IN_PROGRESS: 'bg-indigo-50 text-indigo-700',
  DONE: 'bg-amber-50 text-amber-700',
  VERIFIED: 'bg-emerald-50 text-emerald-700',
  FAILED: 'bg-rose-50 text-rose-700',
};

export const MODE_LABEL: Record<TaskMode, string> = {
  API: 'API',
  MANUAL: 'Manual',
  MIXED: 'API + manual',
};

/** The chips under the four tiles, in order. */
export const CHIPS: {
  value: TaskFilter | undefined;
  label: string;
  count: (c: ExecutionCounts) => number;
}[] = [
  { value: undefined, label: 'All', count: (c) => c.all },
  { value: 'open', label: 'To do and in progress', count: (c) => c.open },
  { value: 'waiting', label: 'Waiting to verify', count: (c) => c.waiting },
  { value: 'realised', label: 'Realised', count: (c) => c.realised },
  { value: 'failed', label: 'Failed', count: (c) => c.failed },
];

/** ?status= in the URL (the Overview links with "realised"). */
export function readFilter(raw: string | null): TaskFilter | undefined {
  return raw === 'open' || raw === 'waiting' || raw === 'realised' || raw === 'failed'
    ? raw
    : undefined;
}

/** The one action on each row. */
export type RowAction = 'Start' | 'See steps' | 'Verify' | 'View proof' | 'Fix';

export function rowAction(task: ExecutionTask, canStart: boolean): RowAction {
  switch (task.status) {
    case 'TODO':
      return canStart ? 'Start' : 'See steps';
    case 'IN_PROGRESS':
      return 'See steps';
    case 'DONE':
      return 'Verify';
    case 'VERIFIED':
      return 'View proof';
    default:
      return 'Fix';
  }
}

const time = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** "today, 10:40" for today, "1 Dec" for any other day. */
export function whenLabel(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toDateString() === now.toDateString()
    ? `today, ${time.format(date)}`
    : formatDayMonth(date);
}

/** The small line under each step's name. */
export function stepLine(step: TaskStep, task: ExecutionTask): string {
  const when = whenLabel(step.at);
  switch (step.key) {
    case 'created':
      return when;
    case 'act':
      if (step.state === 'done') {
        if (task.mode === 'API')
          return `Done by ${step.by ?? 'the vendor API'}${when ? `, ${when}` : ''}`;
        return `${step.by ?? 'Someone'} marked done${when ? ` ${when}` : ''}`;
      }
      return [step.note, step.state === 'current' && when ? `since ${when}` : '']
        .filter(Boolean)
        .join(' ');
    default:
      return step.note ?? '';
  }
}

/** What a task saves a year, as shown in the Saving column (a verified task shows what was realised). */
export const savingOf = (task: ExecutionTask) =>
  task.status === 'VERIFIED'
    ? (task.realisedAmountFormatted ?? task.amountFormatted)
    : task.amountFormatted;

export const KIND_LABEL = {
  INVOICE: 'Invoice',
  CREDIT_NOTE: 'Credit note',
  SCREENSHOT: 'Vendor screenshot',
} as const;
