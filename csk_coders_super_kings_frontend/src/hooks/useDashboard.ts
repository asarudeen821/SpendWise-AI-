import { useQuery } from '@tanstack/react-query';
import { getDashboardSummary, getNextSteps, getNotifications } from '@/api/dashboard';
import { useSession } from '@/hooks/useSession';

/*
 * Every key includes the company id, so switching company fetches that company's
 * numbers instead of showing the last one's.
 */
export const dashboardKeys = {
  summary: (companyId: string | null) => ['dashboard', 'summary', companyId] as const,
  nextSteps: (companyId: string | null) => ['dashboard', 'next-steps', companyId] as const,
  notifications: (companyId: string | null) => ['notifications', companyId] as const,
};

export function useDashboardSummary() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: dashboardKeys.summary(companyId),
    queryFn: () => getDashboardSummary(companyId),
    enabled: companyId !== null,
  });
}

export function useNextSteps() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: dashboardKeys.nextSteps(companyId),
    queryFn: () => getNextSteps(companyId),
    enabled: companyId !== null,
  });
}

export function useNotifications() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: dashboardKeys.notifications(companyId),
    queryFn: () => getNotifications(5, companyId),
    enabled: companyId !== null,
    // Poll every minute, but only while the tab is on screen
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
}
