import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  getActivity,
  getContracts,
  getSeats,
  getSubscription,
  getUsage,
  reassignSeat,
  sendForApproval,
  updateSubscription,
  withdrawApproval,
  type SubscriptionPatch,
  type SeatFilter,
} from '@/api/subscriptionDetail';
import { useSession } from '@/hooks/useSession';
import { subscriptionKeys } from '@/hooks/useSubscriptions';

/** Every key carries the company id, so switching company never shows the last one's app. */
export const detailKeys = {
  app: (c: string | null, id: string) => ['subscription', c, id] as const,
  usage: (c: string | null, id: string) => ['subscription', c, id, 'usage'] as const,
  seats: (c: string | null, id: string, f: SeatFilter) =>
    ['subscription', c, id, 'seats', f] as const,
  contract: (c: string | null, id: string) => ['subscription', c, id, 'contract'] as const,
  activity: (c: string | null, id: string) => ['subscription', c, id, 'activity'] as const,
};

/** The usage chart shows a year. */
export const USAGE_MONTHS = 12;

export function useAppDetail(id: string) {
  const { companyId } = useSession();
  const on = companyId !== null;
  return {
    app: useQuery({
      queryKey: detailKeys.app(companyId, id),
      queryFn: () => getSubscription(id),
      enabled: on,
      retry: (n, e) => !(e instanceof Error && 'status' in e && e.status === 404) && n < 1,
    }),
    usage: useQuery({
      queryKey: detailKeys.usage(companyId, id),
      queryFn: () => getUsage(id, USAGE_MONTHS),
      enabled: on,
    }),
    contract: useQuery({
      queryKey: detailKeys.contract(companyId, id),
      queryFn: async () => (await getContracts(id)).items[0] ?? null,
      enabled: on,
    }),
    activity: useQuery({
      queryKey: detailKeys.activity(companyId, id),
      queryFn: async () => (await getActivity(id)).items,
      enabled: on,
    }),
  };
}

export function useSeats(id: string, filter: SeatFilter) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: detailKeys.seats(companyId, id, filter),
    queryFn: () => getSeats(id, filter),
    enabled: companyId !== null,
  });
}

/** Send the suggestion for approval. The toast's Undo withdraws it again. */
export function useSendForApproval(id: string) {
  const { companyId } = useSession();
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: detailKeys.app(companyId, id) });
  const withdraw = useMutation({
    mutationFn: () => withdrawApproval(id),
    onSuccess: () => {
      refresh();
      toast.success('Request withdrawn');
    },
    onError: () => toast.error("We couldn't withdraw that. Try again."),
  });
  return useMutation({
    mutationFn: () => sendForApproval(id),
    onSuccess: () => {
      refresh();
      toast.success('Sent for approval', {
        action: { label: 'Undo', onClick: () => withdraw.mutate() },
      });
    },
    onError: () => toast.error("We couldn't send that. Try again."),
  });
}

/** Give a seat to someone else. Undo gives it back to the person who had it. */
export function useReassignSeat(id: string) {
  const { companyId } = useSession();
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: detailKeys.app(companyId, id) });
  const undo = useMutation({
    mutationFn: (v: { seatId: string; personId: string }) => reassignSeat(id, v.seatId, v.personId),
    onSuccess: () => {
      refresh();
      toast.success('Seat given back');
    },
    onError: () => toast.error("We couldn't undo that. Try again."),
  });
  return useMutation({
    mutationFn: (v: {
      seatId: string;
      personId: string;
      toName: string;
      previousPersonId: string;
    }) => reassignSeat(id, v.seatId, v.personId),
    onSuccess: (_, v) => {
      refresh();
      toast.success(`Seat given to ${v.toName}`, {
        action: {
          label: 'Undo',
          onClick: () => undo.mutate({ seatId: v.seatId, personId: v.previousPersonId }),
        },
      });
    },
  });
}

/**
 * One change from the header (owner, department, renewal date or status). The toast has Undo, which sends the old value back.
 * `previous` is what to send to undo it; leave it out when it cannot be undone (a cancelled subscription is final).
 */
export function useUpdateSubscription(id: string) {
  const { companyId } = useSession();
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: detailKeys.app(companyId, id) });
    void qc.invalidateQueries({ queryKey: subscriptionKeys.all(companyId) });
  };
  const undo = useMutation({
    mutationFn: (patch: SubscriptionPatch) => updateSubscription(id, patch),
    onSuccess: () => {
      refresh();
      toast.success('Change undone');
    },
    onError: () => toast.error("We couldn't undo that. Try again."),
  });
  return useMutation({
    mutationFn: (v: { patch: SubscriptionPatch; previous?: SubscriptionPatch; message: string }) =>
      updateSubscription(id, v.patch),
    onSuccess: (_, v) => {
      refresh();
      toast.success(
        v.message,
        v.previous
          ? {
              action: {
                label: 'Undo',
                onClick: () => undo.mutate(v.previous as SubscriptionPatch),
              },
            }
          : undefined,
      );
    },
    onError: () => toast.error("We couldn't save that change. Try again."),
  });
}
