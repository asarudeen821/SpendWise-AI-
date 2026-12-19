import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  completeOnboarding,
  getOnboarding,
  onboardingKeys,
  saveOnboarding,
  skipOnboarding,
  type OnboardingProgress,
} from '@/api/onboarding';
import type { OnboardingStep } from '@/lib/onboardingOptions';

/**
 * A company's setup progress. The server keeps it, so a refresh or another day resumes
 * on the right step. `enabled` waits until X-Merchant-Id is the company being set up.
 */
export function useOnboarding(companyId: string, enabled: boolean) {
  const queryClient = useQueryClient();
  const key = onboardingKeys.progress(companyId);
  const progress = useQuery({ queryKey: key, queryFn: () => getOnboarding(), enabled });

  const save = useMutation({
    mutationFn: saveOnboarding,
    onError: () =>
      toast.error("We couldn't save your progress. Your answers are kept; try again shortly."),
  });

  /** Marks a step finished (or skipped) and returns the step to open next. */
  function finishStep(step: OnboardingStep): OnboardingStep {
    const current = queryClient.getQueryData<OnboardingProgress>(key);
    const nextStep = Math.min(4, step + 1) as OnboardingStep;
    const next: OnboardingProgress = {
      dataSource: null,
      invitesSent: 0,
      checklist: [],
      ...current,
      finishedAt: current?.finishedAt ?? null,
      completed: [...new Set([...(current?.completed ?? []), step])].sort((a, b) => a - b),
      currentStep: Math.max(current?.currentStep ?? 1, nextStep) as OnboardingStep,
    };
    queryClient.setQueryData(key, next);
    save.mutate({ currentStep: next.currentStep, completed: next.completed });
    return nextStep;
  }

  const complete = useMutation({ mutationFn: completeOnboarding });
  /** "Skip for now": the server finishes setup where it is. */
  const skip = useMutation({ mutationFn: skipOnboarding });

  return { progress, finishStep, complete, skip };
}
