import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ApiError } from '@/api/api';
import {
  getPeople,
  getPerson,
  ideasFromPerson,
  undoFromPerson,
  type PeopleQuery,
} from '@/api/people';
import { useSession } from '@/hooks/useSession';
import { formatINR } from '@/lib/formatINR';
import { paths } from '@/lib/paths';

/* Every key includes the company id, so switching company never shows the last one's people. */
export const peopleKeys = {
  all: (companyId: string | null) => ['people', companyId] as const,
  list: (companyId: string | null, q: PeopleQuery) =>
    ['people', companyId, 'list', q.filter ?? 'all', (q.search ?? '').toLowerCase()] as const,
  one: (companyId: string | null, id: string) => ['people', companyId, 'one', id] as const,
};

/** The list, a page of 25 at a time ("Show more"). Keeps the last rows on screen while a new filter loads. */
export function usePeople(q: PeopleQuery) {
  const { companyId } = useSession();
  return useInfiniteQuery({
    queryKey: peopleKeys.list(companyId, q),
    queryFn: ({ pageParam }) => getPeople(q, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: companyId !== null,
    placeholderData: (prev, prevQuery) =>
      // Only within the same company
      prevQuery?.queryKey[1] === companyId ? keepPreviousData(prev) : undefined,
  });
}

export function usePerson(id: string | null) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: peopleKeys.one(companyId, id ?? ''),
    queryFn: () => getPerson(id!),
    enabled: companyId !== null && id !== null,
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });
}

function useRefresh() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return () => {
    for (const key of [
      peopleKeys.all(companyId),
      ['ideas', companyId],
      ['approvals', companyId],
      ['nav', companyId],
      ['dashboard'],
    ]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  };
}

const seats = (n: number) => `${n.toLocaleString('en-IN')} ${n === 1 ? 'seat' : 'seats'}`;

/**
 * Send some of a person's seats for approval (one savings idea per seat). The toast offers Undo
 * (within 10 minutes, before anyone decides) and a link to Approvals.
 */
export function useSendFromPerson(slug: string) {
  const refresh = useRefresh();
  const navigate = useNavigate();
  const undo = useMutation({
    mutationFn: ({ personId, approvalIds }: { personId: string; approvalIds: string[] }) =>
      undoFromPerson(personId, approvalIds),
    onSuccess: () => {
      refresh();
      toast.success('Taken back. Nothing was sent.');
    },
    onError: (e) =>
      toast.error(
        e instanceof ApiError && e.status === 409
          ? 'Someone has already decided, so it can’t be taken back here.'
          : "We couldn't undo that. Try again.",
      ),
  });

  return useMutation({
    mutationFn: ({
      personId,
      subscriptionIds,
    }: {
      personId: string;
      subscriptionIds: string[];
      name: string;
    }) => ideasFromPerson(personId, subscriptionIds),
    onSuccess: (out, { personId, name }) => {
      refresh();
      const skipped = out.skipped.length
        ? ` ${seats(out.skipped.length)} already in approval.`
        : '';
      toast.success(
        `Sent ${seats(out.ideas.length)} of ${name} for approval · ${formatINR(out.total.value)} a year.${skipped}`,
        {
          action: {
            label: 'Undo',
            onClick: () => undo.mutate({ personId, approvalIds: out.approvals.map((a) => a.id) }),
          },
          cancel: {
            label: 'See approvals',
            onClick: () => navigate(paths.companyPage(slug, 'approvals')),
          },
        },
      );
    },
    onError: (e) => {
      refresh();
      if (e instanceof ApiError && e.status === 409)
        toast.error('Those seats are already in approval.');
      else if (e instanceof ApiError && e.status === 422) toast.error(e.message);
      else toast.error("We couldn't send that. Try again.");
    },
  });
}
