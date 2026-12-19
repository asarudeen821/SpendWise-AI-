import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  approve,
  getApproval,
  getApprovals,
  reject,
  requestChanges,
  resubmit,
  type ApprovalGroup,
} from '@/api/approvals';
import { useSession } from '@/hooks/useSession';

export const approvalKeys = {
  all: (c: string | null) => ['approvals', c] as const,
  list: (c: string | null, group: ApprovalGroup | undefined) =>
    ['approvals', c, 'list', group ?? 'all'] as const,
  one: (c: string | null, id: string) => ['approvals', c, 'one', id] as const,
};

export function useApprovalList(group?: ApprovalGroup) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: approvalKeys.list(companyId, group),
    queryFn: () => getApprovals(group),
    enabled: companyId !== null,
  });
}

export function useApproval(id: string | null) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: approvalKeys.one(companyId, id ?? ''),
    queryFn: () => getApproval(id ?? ''),
    enabled: companyId !== null && id !== null,
  });
}

export type DecisionKind = 'approve' | 'request-changes' | 'reject' | 'resubmit';

/** One decision. The list counts and the open approval refresh straight after, no reload. */
export function useDecision(id: string) {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, text }: { kind: DecisionKind; text: string }) => {
      switch (kind) {
        case 'approve':
          return approve(id, text || undefined);
        case 'request-changes':
          return requestChanges(id, text);
        case 'reject':
          return reject(id, text);
        case 'resubmit':
          return resubmit(id, text || undefined);
      }
    },
    onSuccess: ({ message }) => {
      void qc.invalidateQueries({ queryKey: approvalKeys.all(companyId) });
      toast.success(message);
    },
    onError: () => toast.error("We couldn't save that decision. Try again."),
  });
}
