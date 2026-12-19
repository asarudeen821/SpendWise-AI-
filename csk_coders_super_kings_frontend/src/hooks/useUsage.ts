import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  getUsageApps,
  getUsageByTeam,
  getUsageSummary,
  getUsageTrend,
  type UsageOrder,
  type UsageQuery,
} from '@/api/usage';
import { useSession } from '@/hooks/useSession';

/** Keys include the company id, so switching company never shows the last one's numbers. */
export const usageKeys = {
  all: (companyId: string | null) => ['usage', companyId] as const,
  of: (companyId: string | null, kind: string, q: object) => ['usage', companyId, kind, q] as const,
};

function useUsageQuery<T>(kind: string, q: object, fetcher: () => Promise<T>) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: usageKeys.of(companyId, kind, q),
    queryFn: fetcher,
    // A new period or filter keeps the current numbers on screen until the new ones arrive
    // (never across companies: another company's numbers must not flash up)
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[1] === companyId ? keepPreviousData(prev) : undefined,
    enabled: companyId !== null,
    staleTime: 60_000,
  });
}

export const useUsageSummary = (q: UsageQuery) =>
  useUsageQuery('summary', q, () => getUsageSummary(q));

export const useUsageTrend = (q: UsageQuery) => useUsageQuery('trend', q, () => getUsageTrend(q));

/** Every team, whatever team is chosen, so the bars and the "All teams" list stay whole. */
export function useUsageByTeam(q: UsageQuery) {
  const all: UsageQuery = { period: q.period, app: q.app };
  return useUsageQuery('by-team', all, () => getUsageByTeam(all));
}

export const useUsageApps = (q: UsageQuery, order: UsageOrder, limit: number) =>
  useUsageQuery(`apps-${order}-${limit}`, q, () => getUsageApps(q, order, limit));
