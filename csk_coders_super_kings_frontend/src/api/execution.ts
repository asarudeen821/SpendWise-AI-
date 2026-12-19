import { api } from './api';

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'DONE' | 'VERIFIED' | 'FAILED';
/** API = the vendor's API makes the change, MANUAL = a person does, MIXED = some of each. */
export type TaskMode = 'API' | 'MANUAL' | 'MIXED';
/** The chips: open = to do and in progress, waiting = waiting to verify, realised = verified. */
export type TaskFilter = 'open' | 'waiting' | 'realised' | 'failed';
export type EvidenceKind = 'INVOICE' | 'CREDIT_NOTE' | 'SCREENSHOT';

export interface ExecutionTask {
  id: string;
  /** "EXE-311" */
  code: string;
  number: number;
  title: string;
  /** The approval it came from, shown as "From APR-1028". */
  approval: { id: string; number: number; code: string } | null;
  mode: TaskMode;
  connector: string | null;
  /** The words under API / Manual in "Done by". */
  doneBy: { mode: TaskMode; detail: string };
  assignee: { id: string; name: string } | null;
  status: TaskStatus;
  /** Rupees a year the change is worth. */
  amount: number;
  amountFormatted: string;
  realisedAmount: number | null;
  realisedAmountFormatted: string | null;
  createdAt: string;
  doneAt: string | null;
  verifiedAt: string | null;
}

export interface ExecutionCounts {
  all: number;
  open: number;
  waiting: number;
  realised: number;
  failed: number;
}

export interface ExecutionList {
  items: ExecutionTask[];
  nextCursor: string | null;
  counts: ExecutionCounts;
}

export interface TaskStep {
  key: 'created' | 'act' | 'verify';
  label: string;
  state: 'done' | 'current' | 'failed' | 'todo';
  at: string | null;
  by: string | null;
  note: string | null;
}

export interface TaskEvidence {
  id: string;
  kind: EvidenceKind;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  amount: number | null;
  uploadedAt: string;
  /** A link that works for 10 minutes. */
  url: string;
}

export interface TaskDetail extends ExecutionTask {
  steps: TaskStep[];
  checks: { vendorCountOk: boolean | null; inventoryOk: boolean | null };
  /** The vendor's error in plain words, on a failed task. */
  error: { code: string | null; message: string } | null;
  attempts: number;
  evidence: TaskEvidence[];
  /** "Failed tasks never count towards savings." on a failed task. */
  notice: string | null;
}

export interface StageValue {
  count: number;
  amount: number;
  amountFormatted: string;
}

/** Each stage is part of the one before it. */
export interface SavingsStages {
  identified: StageValue;
  approved: StageValue;
  avoided: StageValue;
  realised: StageValue;
}

export interface VerifyResult {
  task: TaskDetail;
  stages: SavingsStages;
  realised: { amount: number; amountFormatted: string };
  /** e.g. "₹90,000 a year now counts as realised. In total ₹5.7 L is realised." */
  message: string;
}

export interface Assignee {
  /** The user's id. */
  id: string;
  name: string;
  email: string;
  role: string;
}

const base = (id: string) => `/execution/tasks/${encodeURIComponent(id)}`;

/** Everything fits on one page here (up to 100 tasks). */
export const getExecutionTasks = (filter?: TaskFilter) =>
  api<ExecutionList>(`/execution/tasks?limit=100${filter ? `&status=${filter}` : ''}`);

export const getExecutionTask = (id: string) => api<TaskDetail>(base(id));

export const getSavingsStages = () => api<SavingsStages>('/savings/stages');

/** To do → in progress. The person it is given to, or an owner or admin. */
export const startTask = (id: string) =>
  api<TaskDetail>(`${base(id)}/start`, { method: 'POST', body: {} });

/** The change is made; the task now waits to be verified. */
export const finishTask = (id: string) =>
  api<TaskDetail>(`${base(id)}/done`, { method: 'POST', body: {} });

/** Failed → to do again, for tasks the vendor API runs. */
export const retryTask = (id: string) =>
  api<TaskDetail>(`${base(id)}/retry`, { method: 'POST', body: {} });

/** Hands the task to a person (a user id). */
export const makeTaskManual = (id: string, assigneeUserId: string) =>
  api<TaskDetail>(`${base(id)}/make-manual`, { method: 'POST', body: { assigneeUserId } });

/** An invoice, credit note or screenshot (PDF, PNG or JPG, up to 10 MB). */
export const attachEvidence = (
  id: string,
  input: { kind: EvidenceKind; file: File; amount?: number },
) => {
  const form = new FormData();
  form.append('kind', input.kind);
  if (input.amount !== undefined) form.append('amount', String(input.amount));
  form.append('file', input.file);
  return api<TaskDetail>(`${base(id)}/evidence`, { method: 'POST', body: form });
};

/** Needs both checks ticked and proof attached; only then does the saving count as realised. */
export const verifyTask = (id: string) =>
  api<VerifyResult>(`${base(id)}/verify`, {
    method: 'POST',
    body: { vendorCountOk: true, inventoryOk: true },
  });

/** The people a task can be given to. */
export const getAssignees = () => api<{ items: Assignee[] }>('/execution/assignees');
