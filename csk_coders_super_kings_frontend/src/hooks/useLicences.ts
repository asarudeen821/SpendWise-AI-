import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  createReduceIdea,
  getLicencePool,
  reassignSeats,
  type LicenceFilter,
  type LicencePoolItem,
} from '@/api/licences';
import { ApiError } from '@/api/api';
import { dashboardKeys } from '@/hooks/useDashboard';
import { ideaKeys } from '@/hooks/useIdeas';
import { useSession } from '@/hooks/useSession';
import { paths } from '@/lib/paths';
import { toastLink } from '@/lib/toastLink';

/** Every key includes the company id, so switching company never shows the last one's seats. */
export const licenceKeys = {
  all: (companyId: string | null) => ['licences', companyId] as const,
  pool: (companyId: string | null, filter: LicenceFilter | undefined) =>
    ['licences', companyId, 'pool', filter ?? 'all'] as const,
};

export function useLicencePool(filter: LicenceFilter | undefined) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: licenceKeys.pool(companyId, filter),
    queryFn: () => getLicencePool(filter),
    enabled: companyId !== null,
  });
}

const seats = (n: number) => `${n} ${n === 1 ? 'seat' : 'seats'}`;
const reason = (err: unknown, fallback: string) =>
  err instanceof ApiError && err.status === 422 ? err.message : fallback;

/** Why adding a reduce idea failed, in the words shown under that app's button. */
export const reduceErrorText = (err: unknown) =>
  err instanceof ApiError && [400, 403, 404, 422].includes(err.status)
    ? err.message
    : "We couldn't add that idea. Try again.";

/** "Give N seats to people waiting": reuses free or unused seats, buys nothing. */
export function useReassignSeats() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ item, count }: { item: LicencePoolItem; count: number }) =>
      reassignSeats(item.id, count),
    onSuccess: (result, { item }) => {
      void qc.invalidateQueries({ queryKey: licenceKeys.all(companyId) });
      void qc.invalidateQueries({ queryKey: dashboardKeys.summary(companyId) });
      toast.success(`Gave ${seats(result.given)} of ${item.name} to people waiting`, {
        description:
          result.reclaimed > 0
            ? `${seats(result.reclaimed)} nobody was using were taken back. Nothing new was bought.`
            : 'Nothing new was bought.',
      });
    },
    onError: (err) => {
      // The numbers on screen may be old (someone else acted), so refresh them
      void qc.invalidateQueries({ queryKey: licenceKeys.all(companyId) });
      toast.error(reason(err, "We couldn't give those seats. Try again."));
    },
  });
}

/** "Reduce by N unassigned seats": adds an idea to Savings ideas; nothing is cancelled yet. */
export function useReduceSeats(slug: string) {
  const { companyId } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: ({ item, count }: { item: LicencePoolItem; count: number }) =>
      createReduceIdea(item.id, count),
    onSuccess: (idea, { item, count }) => {
      void qc.invalidateQueries({ queryKey: ideaKeys.all(companyId) });
      void qc.invalidateQueries({ queryKey: dashboardKeys.summary(companyId) });
      const to = paths.companyPage(slug, `savings-ideas?idea=${encodeURIComponent(idea.id)}`);
      toast.success(`Idea added: reduce ${item.name} by ${seats(count)}`, {
        description: toastLink(navigate, to, 'See the new idea'),
      });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 409) {
        toast.message('That idea is already in Savings ideas');
        return;
      }
      // Shown under the app's button (see reduceErrorText); the numbers may be old, so refresh them
      void qc.invalidateQueries({ queryKey: licenceKeys.all(companyId) });
    },
  });
}
