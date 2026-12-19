import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ApiError } from '@/api/api';
import {
  decideRenewal,
  getAllRenewalsIcs,
  getRenewalIcs,
  getRenewals,
  icsFileName,
  undoRenewalDecision,
  type DecisionInput,
  type RenewalItem,
  type RenewalWindow,
  type RenewalsQuery,
} from '@/api/renewals';
import { useSession } from '@/hooks/useSession';
import { downloadFile } from '@/lib/csv';
import { paths } from '@/lib/paths';

/* Every key includes the company id, so switching company never shows the last one's renewals. */
export const renewalKeys = {
  all: (companyId: string | null) => ['renewals', companyId] as const,
  list: (companyId: string | null, q: RenewalsQuery) =>
    ['renewals', companyId, 'list', q.window, q.status ?? 'all'] as const,
};

/** The list (100 a page). Keeps the last rows on screen while another chip loads, within the same company. */
export function useRenewals(q: RenewalsQuery) {
  const { companyId } = useSession();
  return useInfiniteQuery({
    queryKey: renewalKeys.list(companyId, q),
    queryFn: ({ pageParam }) => getRenewals(q, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: companyId !== null,
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[1] === companyId ? keepPreviousData(prev) : undefined,
  });
}

function useRefresh() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return () => {
    for (const key of [
      renewalKeys.all(companyId),
      ['ideas', companyId],
      ['approvals', companyId],
      ['nav', companyId],
      ['dashboard'],
    ]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  };
}

/**
 * Decide a renewal. Renew as is is recorded; Change and Cancel become a savings idea sent for approval.
 * The toast offers Undo (within 10 minutes, before anyone decides) and, for an approval, See progress.
 */
export function useDecideRenewal(slug: string) {
  const refresh = useRefresh();
  const navigate = useNavigate();
  const undo = useMutation({
    mutationFn: (id: string) => undoRenewalDecision(id),
    onSuccess: (out) => {
      refresh();
      toast.success(`Taken back. ${out.item.app} needs a decision again.`);
    },
    onError: (e) => {
      refresh();
      toast.error(
        e instanceof ApiError && e.status === 409 ? e.message : "We couldn't undo that. Try again.",
      );
    },
  });

  return useMutation({
    mutationFn: ({ item, input }: { item: RenewalItem; input: DecisionInput }) =>
      decideRenewal(item.id, input),
    onSuccess: (out, { item }) => {
      refresh();
      const undoAction = { label: 'Undo', onClick: () => undo.mutate(item.id) };
      if (!out.approval) {
        toast.success(`${item.app} will renew as is.`, { action: undoAction });
        return;
      }
      const saves = out.idea ? ` · saves ${out.idea.yearlySaving.formatted} a year` : '';
      const ref = out.approval.ref;
      toast.success(`Sent for approval as ${ref}${saves}`, {
        action: undoAction,
        cancel: {
          label: 'See progress',
          onClick: () =>
            navigate(paths.companyPage(slug, `approvals?id=${encodeURIComponent(ref)}`)),
        },
      });
    },
    onError: (e) => {
      refresh();
      if (e instanceof ApiError && (e.status === 409 || e.status === 422 || e.status === 403)) {
        toast.error(e.message);
      }
      // Other errors show inside the dialog
    },
  });
}

const DOWNLOADED = 'Added to your downloads: open it to add to your calendar.';

/** Download a notice date (or every one in the window) as an .ics file. */
export function useDownloadIcs() {
  return useMutation({
    mutationFn: async (
      target: { kind: 'one'; item: RenewalItem } | { kind: 'all'; window: RenewalWindow },
    ) => {
      if (target.kind === 'one') {
        downloadFile(
          icsFileName(target.item.app),
          await getRenewalIcs(target.item.id),
          'text/calendar;charset=utf-8',
        );
      } else {
        const name = `renewal-notice-dates-${target.window === 'all' ? 'all' : `${target.window}-days`}.ics`;
        downloadFile(name, await getAllRenewalsIcs(target.window), 'text/calendar;charset=utf-8');
      }
    },
    onSuccess: () => toast.success(DOWNLOADED),
    onError: (e) =>
      toast.error(
        e instanceof ApiError && e.status === 422
          ? e.message
          : "We couldn't make the calendar file. Try again.",
      ),
  });
}
