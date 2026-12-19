import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  approveApplication,
  askOwner,
  createApplication,
  flagApplication,
  getApplicationOptions,
  getApplications,
  undoApplicationDecision,
  type ApplicationsQuery,
  type ApproveInput,
  type FlagInput,
  type NewApplication,
} from '@/api/applications';
import { useSession } from '@/hooks/useSession';

/** Keys include the company id, so switching company never shows the last one's apps. */
export const applicationKeys = {
  all: (companyId: string | null) => ['applications', companyId] as const,
  list: (companyId: string | null, q: ApplicationsQuery) =>
    ['applications', companyId, 'list', q] as const,
  options: (companyId: string | null) => ['applications', companyId, 'options'] as const,
};

/** Pages of apps, largest yearly spend first; "Show more" loads the next page. */
export function useApplications(query: ApplicationsQuery) {
  const { companyId } = useSession();
  return useInfiniteQuery({
    queryKey: applicationKeys.list(companyId, query),
    queryFn: ({ pageParam }) => getApplications(query, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // Changing a chip or the search keeps the current rows on screen until the new ones arrive
    // (never across companies: another company's apps must not flash up)
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[1] === companyId ? keepPreviousData(prev) : undefined,
    enabled: companyId !== null,
  });
}

export function useApplicationOptions(enabled = true) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: applicationKeys.options(companyId),
    queryFn: getApplicationOptions,
    enabled: enabled && companyId !== null,
    staleTime: 60_000,
  });
}

/** A decision changes this list, Subscriptions, savings ideas, the sidebar counts and the dashboard. */
function useRefresh() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return () => {
    for (const key of [
      applicationKeys.all(companyId),
      ['subscriptions', companyId],
      ['ideas', companyId],
      ['nav', companyId],
      ['dashboard'],
    ]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  };
}

/** Undo the last decision on an app (offered in the toast). */
function useUndo() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (id: string) => undoApplicationDecision(id),
    onSuccess: ({ application }) => {
      refresh();
      toast.success(`${application.name} is back as it was`);
    },
    onError: () => toast.error("We couldn't undo that. Try again."),
  });
}

export function useApproveApplication() {
  const refresh = useRefresh();
  const undo = useUndo();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: ApproveInput }) =>
      approveApplication(id, input),
    onSuccess: ({ application, owner }) => {
      refresh();
      toast.success(
        `${application.name} approved. It's now in Subscriptions, owned by ${owner}${owner.endsWith('.') ? '' : '.'}`,
        {
          action: { label: 'Undo', onClick: () => undo.mutate(application.id) },
        },
      );
    },
  });
}

export function useFlagApplication() {
  const refresh = useRefresh();
  const undo = useUndo();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: FlagInput; alternativeName?: string }) =>
      flagApplication(id, input),
    onSuccess: ({ application, notified, saving }, { alternativeName }) => {
      refresh();
      const told = `${notified.toLocaleString('en-IN')} ${notified === 1 ? 'person was' : 'people were'} told`;
      const message = alternativeName
        ? `Moving ${application.name} to ${alternativeName}. ${told}${saving ? ' and a savings idea was added' : ''}.`
        : `${application.name} blocked. ${told}${saving ? ' and a savings idea was added' : ''}.`;
      toast.success(message, {
        action: { label: 'Undo', onClick: () => undo.mutate(application.id) },
      });
    },
  });
}

export function useAskOwner() {
  const refresh = useRefresh();
  const undo = useUndo();
  return useMutation({
    mutationFn: ({ id, ownerUserId, note }: { id: string; ownerUserId: string; note?: string }) =>
      askOwner(id, { ownerUserId, note }),
    onSuccess: ({ application, owner }) => {
      refresh();
      toast.success(`Asked ${owner} to review ${application.name}.`, {
        action: { label: 'Undo', onClick: () => undo.mutate(application.id) },
      });
    },
  });
}

export function useCreateApplication() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (input: NewApplication) => createApplication(input),
    onSuccess: ({ application }) => {
      refresh();
      toast.success(`${application.name} was added`);
    },
  });
}
