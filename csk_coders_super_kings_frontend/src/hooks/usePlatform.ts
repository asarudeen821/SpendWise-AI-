import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  listPlatformCompanies,
  pauseCompany,
  resumeCompany,
  viewCompanyReadOnly,
  type PlatformCompany,
  type PlatformCompanyStatus,
} from '@/api/platform';
import { staffView } from '@/lib/staffView';

/**
 * Staff console data. These lists span every company on SpendWise, so unlike the company screens
 * their query keys have no company id: they belong to the signed-in staff member, not to a company.
 */
export const platformKeys = {
  all: ['platform'] as const,
  companies: (search: string, status: PlatformCompanyStatus | null) =>
    ['platform', 'companies', { search, status }] as const,
};

const PAGE_SIZE = 20;
/** Sent when Undo resumes a company that was paused a moment ago (the API needs 10+ characters). */
export const UNDO_PAUSE_REASON = 'Undone right after pausing';

export function usePlatformCompanies(search: string, status: PlatformCompanyStatus | null) {
  return useInfiniteQuery({
    queryKey: platformKeys.companies(search, status),
    queryFn: ({ pageParam }) =>
      listPlatformCompanies({
        search: search || undefined,
        status: status ?? undefined,
        cursor: pageParam ?? undefined,
        limit: PAGE_SIZE,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

function useResume() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ company, reason }: { company: PlatformCompany; reason: string }) =>
      resumeCompany(company.id, reason),
    onSuccess: (_data, { company }) => {
      void queryClient.invalidateQueries({ queryKey: platformKeys.all });
      toast.success(`${company.name} is active again`);
    },
  });
}

export const useResumeCompany = useResume;

/** Pause, with Undo in the toast (resumes it straight away). */
export function usePauseCompany() {
  const queryClient = useQueryClient();
  const resume = useResume();
  return useMutation({
    mutationFn: ({ company, reason }: { company: PlatformCompany; reason: string }) =>
      pauseCompany(company.id, reason),
    onSuccess: (_data, { company }) => {
      void queryClient.invalidateQueries({ queryKey: platformKeys.all });
      toast.success(`${company.name} is paused. Its people can't sign in to it.`, {
        action: {
          label: 'Undo',
          onClick: () =>
            resume.mutate(
              { company, reason: UNDO_PAUSE_REASON },
              { onError: () => toast.error("We couldn't undo that. Try again.") },
            ),
        },
      });
    },
  });
}

/** Opens a 30-minute read-only view of one company. The token is kept in memory only. */
export function useViewReadOnly() {
  return useMutation({
    mutationFn: (company: PlatformCompany) => viewCompanyReadOnly(company.id),
    onSuccess: (result, company) => {
      staffView.start({
        token: result.token,
        companyId: company.id,
        slug: result.slug,
        name: company.name,
        expiresAt: result.expiresAt,
      });
    },
    onError: () => toast.error("We couldn't open that company. Try again."),
  });
}
