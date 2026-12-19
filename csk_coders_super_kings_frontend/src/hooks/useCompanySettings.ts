import { useEffect, useState } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { ApiError } from '@/api/api';
import type { Role } from '@/api/auth';
import { getMemberships, meKeys, type CompanyMembership } from '@/api/me';
import {
  companyKeys,
  getCompanySettings,
  updateCompanySettings,
  type CompanySettings,
} from '@/api/merchant';
import {
  changeMemberRole,
  createDepartment,
  deleteDepartment,
  getApprovalChain,
  getAuditLog,
  getDepartments,
  getMembers,
  getNotificationPolicy,
  removeCompany,
  removeMember,
  resendInvite,
  saveApprovalChain,
  saveNotificationPolicy,
  settingsKeys,
  updateDepartment,
  type ApprovalChain,
  type AuditType,
  type DepartmentInput,
  type Member,
  type MemberRole,
  type NotificationPolicy,
} from '@/api/settings';
import { sendInvites, type Invite } from '@/api/invites';
import { toast } from 'sonner';
import { ROLE_LABEL } from '@/lib/roles';
import { session } from '@/lib/session';

/** Lists other people change too (members, audit log) are checked this often while open. */
const POLL_MS = 30_000;

const live = {
  staleTime: 10_000,
  refetchOnWindowFocus: true,
  refetchInterval: POLL_MS,
  refetchIntervalInBackground: false,
} as const;

/** Every change is recorded in the audit log, so an open log shows it straight away. */
const refreshAudit = (queryClient: QueryClient, companyId: string) =>
  queryClient.invalidateQueries({ queryKey: settingsKeys.audit(companyId) });

// ---- General --------------------------------------------------------------------------------

export function useGeneralSettings(companyId: string) {
  return useQuery({
    queryKey: companyKeys.settings(companyId),
    queryFn: getCompanySettings,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });
}

export function useSaveGeneral(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateCompanySettings,
    onSuccess: (settings) => {
      queryClient.setQueryData<CompanySettings>(companyKeys.settings(companyId), settings);
      // The sidebar card and the company list show the new name at once (the cached list first,
      // so useLiveAccess never puts the old name back)
      queryClient.setQueryData<CompanyMembership[]>(meKeys.memberships, (old) =>
        old?.map((m) => (m.companyId === companyId ? { ...m, name: settings.name } : m)),
      );
      session.updateMembership(companyId, { name: settings.name });
      void queryClient.invalidateQueries({ queryKey: meKeys.memberships });
      void refreshAudit(queryClient, companyId);
    },
  });
}

// ---- Members --------------------------------------------------------------------------------

export function useMembers(companyId: string, enabled = true) {
  return useQuery({
    queryKey: settingsKeys.members(companyId),
    queryFn: getMembers,
    select: (data) => data.items,
    enabled,
    ...live,
  });
}

/** Writes one changed member into the cached list. */
const putMember = (queryClient: QueryClient, companyId: string, member: Member) =>
  queryClient.setQueryData<{ items: Member[] }>(settingsKeys.members(companyId), (old) =>
    old ? { items: old.items.map((m) => (m.id === member.id ? member : m)) } : old,
  );

/** After a refusal (someone else changed the list meanwhile), show the list as it is now. */
const refetchMembersOn = (queryClient: QueryClient, companyId: string) => (error: unknown) => {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    void queryClient.invalidateQueries({ queryKey: settingsKeys.members(companyId) });
  }
};

export function useChangeRole(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ member, role }: { member: Member; role: MemberRole }) =>
      changeMemberRole(member.id, role),
    onSuccess: (member) => {
      putMember(queryClient, companyId, member);
      void refreshAudit(queryClient, companyId);
    },
    onError: refetchMembersOn(queryClient, companyId),
  });
}

export function useRemoveMember(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (member: Member) => removeMember(member.id),
    onSuccess: (_void, member) => {
      queryClient.setQueryData<{ items: Member[] }>(settingsKeys.members(companyId), (old) =>
        old ? { items: old.items.filter((m) => m.id !== member.id) } : old,
      );
      // Their department may have lost its head
      void queryClient.invalidateQueries({ queryKey: settingsKeys.departments(companyId) });
      void refreshAudit(queryClient, companyId);
    },
    onError: refetchMembersOn(queryClient, companyId),
  });
}

export function useResendInvite(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (member: Member) => resendInvite(member.id),
    onSuccess: (member) => {
      putMember(queryClient, companyId, member);
      void refreshAudit(queryClient, companyId);
    },
    onError: refetchMembersOn(queryClient, companyId),
  });
}

export function useInvitePeople(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invites: Invite[]) => sendInvites(invites),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: settingsKeys.members(companyId) });
      void refreshAudit(queryClient, companyId);
    },
  });
}

// ---- Departments ----------------------------------------------------------------------------

export function useDepartments(companyId: string) {
  return useQuery({
    queryKey: settingsKeys.departments(companyId),
    queryFn: getDepartments,
    select: (data) => data.items,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });
}

function useDepartmentMutation<V, R>(companyId: string, fn: (vars: V) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: settingsKeys.departments(companyId) });
      void refreshAudit(queryClient, companyId);
    },
  });
}

export const useCreateDepartment = (companyId: string) =>
  useDepartmentMutation(companyId, (body: DepartmentInput) => createDepartment(body));

export const useUpdateDepartment = (companyId: string) =>
  useDepartmentMutation(companyId, ({ id, body }: { id: string; body: DepartmentInput }) =>
    updateDepartment(id, body),
  );

export const useDeleteDepartment = (companyId: string) =>
  useDepartmentMutation(companyId, (id: string) => deleteDepartment(id));

// ---- Switch-style settings (saved on every change, in order) ---------------------------------

/**
 * A setting saved as soon as it changes: shown at once, rolled back if the save fails.
 * Saves run one after another (scope), so quick changes can't arrive out of order.
 */
function useInstantSetting<T>(
  key: readonly unknown[],
  companyId: string,
  save: (v: T) => Promise<T>,
) {
  const queryClient = useQueryClient();
  const scope = JSON.stringify(key);
  return useMutation({
    mutationFn: save,
    scope: { id: scope },
    onMutate: async (next: T) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<T>(key);
      queryClient.setQueryData<T>(key, next);
      return { previous };
    },
    onError: (_error, _next, context) => {
      if (context?.previous !== undefined) queryClient.setQueryData<T>(key, context.previous);
    },
    onSuccess: () => void refreshAudit(queryClient, companyId),
    onSettled: () => {
      // Only the last save in a burst refetches (this one still counts as running), so the
      // switches don't flicker back to an in-between state
      if (queryClient.isMutating({ predicate: (m) => m.options.scope?.id === scope }) <= 1) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });
}

export function useApprovalChain(companyId: string) {
  return useQuery({
    queryKey: settingsKeys.approvalChain(companyId),
    queryFn: getApprovalChain,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });
}

export const useSaveApprovalChain = (companyId: string) =>
  useInstantSetting<ApprovalChain>(
    settingsKeys.approvalChain(companyId),
    companyId,
    saveApprovalChain,
  );

export function useNotificationSettings(companyId: string) {
  return useQuery({
    queryKey: settingsKeys.notifications(companyId),
    queryFn: getNotificationPolicy,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });
}

export const useSaveNotifications = (companyId: string) =>
  useInstantSetting<NotificationPolicy>(
    settingsKeys.notifications(companyId),
    companyId,
    saveNotificationPolicy,
  );

// ---- Audit log ------------------------------------------------------------------------------

export function useAuditLog(companyId: string, type: AuditType | null) {
  return useInfiniteQuery({
    queryKey: settingsKeys.auditOf(companyId, type),
    queryFn: ({ pageParam }) => getAuditLog(type, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    select: (data) => data.pages.flatMap((p) => p.items),
    ...live,
  });
}

// ---- Danger zone ----------------------------------------------------------------------------

export function useRemoveCompany() {
  return useMutation({ mutationFn: (confirmName: string) => removeCompany(confirmName) });
}

// ---- Your access, kept current -----------------------------------------------------------------

/** How often your companies and roles are re-read while Settings is open. */
const ACCESS_POLL_MS = 60_000;

/**
 * Keeps your role (and which companies you're in) in step with the server while Settings is open:
 * another owner may change your role or remove the company. Re-read every minute, on returning to
 * the tab, and straight away when the server refuses a settings request (403). The page then shows
 * only what the new role may do; a company you lost sends you to your list.
 */
export function useLiveAccess(company: { companyId: string; name: string; role: Role }) {
  const queryClient = useQueryClient();
  // Only answers fetched after the page opened count: an older cached list may be out of date
  const [openedAt] = useState(() => Date.now());
  const memberships = useQuery({
    queryKey: meKeys.memberships,
    queryFn: getMemberships,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: ACCESS_POLL_MS,
    refetchIntervalInBackground: false,
  });
  const { data, dataUpdatedAt } = memberships;
  const { companyId, name, role } = company;

  useEffect(() => {
    if (!data || dataUpdatedAt < openedAt) return;
    const now = data.find((m) => m.companyId === companyId);
    if (!now) {
      toast.info(`You no longer have access to ${name}`);
    } else if (now.role !== role) {
      toast.info(`Your role in ${now.name} is now ${ROLE_LABEL[now.role]}`);
    }
    // Safe to re-run: once the session holds this list, nothing differs and nothing is shown
    session.setMemberships(data);
  }, [data, dataUpdatedAt, openedAt, companyId, name, role]);

  useEffect(() => {
    const recheck = (error: unknown) => {
      if (error instanceof ApiError && error.status === 403) {
        void queryClient.invalidateQueries({ queryKey: meKeys.memberships });
      }
    };
    const stopQueries = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error') recheck(event.action.error);
    });
    const stopMutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error') recheck(event.action.error);
    });
    return () => {
      stopQueries();
      stopMutations();
    };
  }, [queryClient]);
}

/** The server's own words for a refusal; a friendly fallback for anything else. */
export function settingsErrorText(error: unknown, fallback = 'Something went wrong. Try again.') {
  if (error instanceof ApiError && error.status > 0 && error.status < 500) {
    const field = error.fields && Object.values(error.fields)[0];
    return field ?? error.message ?? fallback;
  }
  return fallback;
}
