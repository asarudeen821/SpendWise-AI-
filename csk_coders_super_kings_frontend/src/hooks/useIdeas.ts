import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  dismissIdea,
  getIdeas,
  restoreIdea,
  sendIdeasForApproval,
  type Idea,
  type IdeaType,
} from '@/api/recommendations';
import { useSession } from '@/hooks/useSession';
import { paths } from '@/lib/paths';
import { toastLink } from '@/lib/toastLink';

export const ideaKeys = {
  all: (companyId: string | null) => ['ideas', companyId] as const,
  list: (companyId: string | null, type: IdeaType | undefined) =>
    ['ideas', companyId, type ?? 'all'] as const,
};

export function useIdeas(type: IdeaType | undefined) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: ideaKeys.list(companyId, type),
    queryFn: () => getIdeas(type),
    enabled: companyId !== null,
  });
}

/** "Not now" hides the idea; Undo brings it back. It stays hidden after a refresh. */
export function useDismissIdea() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: ideaKeys.all(companyId) });
  const restore = useMutation({
    mutationFn: restoreIdea,
    onSuccess: () => {
      refresh();
      toast.success('Idea is back');
    },
    onError: () => toast.error("We couldn't bring that back. Try again."),
  });
  return useMutation({
    mutationFn: (idea: Idea) => dismissIdea(idea.id),
    onSuccess: (_, idea) => {
      refresh();
      toast.success('Idea hidden', {
        action: { label: 'Undo', onClick: () => restore.mutate(idea.id) },
      });
    },
    onError: () => toast.error("We couldn't hide that idea. Try again."),
  });
}

/** Creates one approval per idea and says who each went to, with a link to Approvals. */
export function useSendIdeas(slug: string) {
  const { companyId } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (ideas: Idea[]) => sendIdeasForApproval(ideas.map((i) => i.id)),
    onSuccess: ({ approvals }) => {
      void qc.invalidateQueries({ queryKey: ideaKeys.all(companyId) });
      const names = [...new Set(approvals.map((a) => a.ownerName))];
      const to =
        names.length === 1
          ? names[0]
          : `${names[0]} and ${names.length - 1} ${names.length === 2 ? 'other' : 'others'}`;
      toast.success(`Sent to ${to} for approval`, {
        description: toastLink(navigate, paths.companyPage(slug, 'approvals'), 'See approvals'),
      });
    },
    onError: () => toast.error("We couldn't send that for approval. Try again."),
  });
}
