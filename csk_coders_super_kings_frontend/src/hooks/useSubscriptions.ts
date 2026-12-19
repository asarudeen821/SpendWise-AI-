import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  getSubscriptionOptions,
  listSubscriptions,
  type SubscriptionQuery,
} from '@/api/subscriptions';
import { useSession } from '@/hooks/useSession';

/** Keys include the company id, so switching company never shows the last one's apps. */
export const subscriptionKeys = {
  all: (companyId: string | null) => ['subscriptions', companyId] as const,
  list: (companyId: string | null, q: SubscriptionQuery) =>
    ['subscriptions', companyId, 'list', q] as const,
  options: (companyId: string | null) => ['subscriptions', companyId, 'options'] as const,
};

/** Pages of apps for the filters; the page asks for the next one when you scroll to the end. */
export function useSubscriptions(query: SubscriptionQuery) {
  const { companyId } = useSession();
  return useInfiniteQuery({
    queryKey: subscriptionKeys.list(companyId, query),
    queryFn: ({ pageParam, signal }) => listSubscriptions(query, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: companyId !== null,
  });
}

export function useSubscriptionOptions() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: subscriptionKeys.options(companyId),
    queryFn: getSubscriptionOptions,
    enabled: companyId !== null,
    staleTime: 5 * 60_000,
  });
}
