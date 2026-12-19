import type { OnboardingStep } from '@/lib/onboardingOptions';
import { api } from './api';

/** Where the company's data came from: a connected system beats a file, a file beats the sample. */
export type OnboardingDataSource = 'SAMPLE' | 'IMPORT' | 'INTEGRATION';

export type SetupChecklistKey = 'company' | 'data' | 'team' | 'approvers' | 'first-idea';

/** One line of Overview's "Getting started", worked out by the server from the company's own rows. */
export interface SetupChecklistItem {
  key: SetupChecklistKey;
  label: string;
  done: boolean;
  /** A page inside the company, e.g. "settings?tab=approvals" (the app adds /m/<slug>/). */
  href: string;
}

/** Where a company is in setup. The server keeps it, so a refresh resumes. */
export interface OnboardingProgress {
  /** Furthest step reached. */
  currentStep: OnboardingStep;
  /** Steps finished or skipped. */
  completed: OnboardingStep[];
  finishedAt: string | null;
  dataSource: OnboardingDataSource | null;
  invitesSent: number;
  checklist: SetupChecklistItem[];
}

/** Step 4, "Here's what we found": headline numbers for the data brought in so far. */
export interface OnboardingResults {
  appsChecked: number;
  seatsChecked: number;
  yearlySavingsInr: number;
  yearlySpendInr: number;
  changeCount: number;
  unusedSeats: { count: number; savingsInr: number };
  overlaps: { count: number; savingsInr: number };
  leavers: { count: number; savingsInr: number };
}

export const onboardingKeys = {
  progress: (companyId: string) => ['onboarding', companyId] as const,
  results: (companyId: string) => ['onboarding-results', companyId] as const,
};

export const getOnboardingResults = () => api<OnboardingResults>('/onboarding/results');

export const getOnboarding = (init: { headers?: Record<string, string> } = {}) =>
  api<OnboardingProgress>('/onboarding', init);

export const saveOnboarding = (body: Pick<OnboardingProgress, 'currentStep' | 'completed'>) =>
  api<OnboardingProgress>('/onboarding', { method: 'PATCH', body });

/** "Skip for now": ends setup where it is. Overview's checklist then shows what is left. */
export const skipOnboarding = () =>
  api<OnboardingProgress>('/onboarding/skip', { method: 'POST', body: {} });

export const completeOnboarding = () =>
  api<OnboardingProgress>('/onboarding/complete', { method: 'POST' });
