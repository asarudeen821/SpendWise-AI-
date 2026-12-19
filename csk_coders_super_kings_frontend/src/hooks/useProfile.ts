import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { ApiError } from '@/api/api';
import { meKeys } from '@/api/me';
import {
  changePassword,
  connectProvider,
  disableTwoStep,
  disconnectProvider,
  enableTwoStep,
  getProfile,
  getSessions,
  leaveCompany,
  newBackupCodes,
  profileKeys,
  setInitialsAvatar,
  signOutDevice,
  signOutOtherDevices,
  startTwoStepSetup,
  updateProfile,
  uploadPhoto,
  type Avatar,
  type Profile,
  type SignedInDevice,
  type SignInProvider,
} from '@/api/profile';
import { session } from '@/lib/session';

/** How often the devices list is checked while the page is open. */
const SESSIONS_POLL_MS = 60_000;

/** Profile, kept fresh: refetched when the tab regains focus (another tab or device may have changed it). */
export function useProfile() {
  return useQuery({
    queryKey: profileKeys.profile,
    queryFn: getProfile,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });
}

/**
 * Devices signed in, a page at a time (this device first). Polled, so a device signed in or out
 * elsewhere shows up without a reload; a refetch reloads every page already shown.
 */
export function useSessions() {
  return useInfiniteQuery({
    queryKey: profileKeys.sessions,
    queryFn: ({ pageParam }) => getSessions(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    select: (data) => data.pages.flatMap((p) => p.items),
    staleTime: 10_000,
    refetchOnWindowFocus: true,
    refetchInterval: SESSIONS_POLL_MS,
    refetchIntervalInBackground: false,
  });
}

/** Writes a change into the cached profile and the session (top bar). */
function useProfileCache() {
  const queryClient = useQueryClient();
  const set = (profile: Profile) => {
    queryClient.setQueryData(profileKeys.profile, profile);
    session.updateUser({ name: profile.name, email: profile.email, avatar: profile.avatar });
  };
  const patch = (changes: Partial<Profile>) => {
    const current = queryClient.getQueryData<Profile>(profileKeys.profile);
    if (current) set({ ...current, ...changes });
  };
  const setAvatar = (avatar: Avatar) => {
    patch({ avatar });
    session.updateUser({ avatar });
  };
  const refetch = () => queryClient.invalidateQueries({ queryKey: profileKeys.profile });
  return { queryClient, set, patch, setAvatar, refetch };
}

export function useUpdateProfile() {
  const cache = useProfileCache();
  return useMutation({ mutationFn: updateProfile, onSuccess: (p) => cache.set(p) });
}

export function useUploadPhoto() {
  const cache = useProfileCache();
  return useMutation({
    mutationFn: uploadPhoto,
    onSuccess: ({ avatar }) => cache.setAvatar(avatar),
  });
}

export function useSetInitials() {
  const cache = useProfileCache();
  return useMutation({
    mutationFn: setInitialsAvatar,
    onSuccess: ({ avatar }) => cache.setAvatar(avatar),
  });
}

export function useChangePassword() {
  const cache = useProfileCache();
  return useMutation({
    mutationFn: changePassword,
    onSuccess: () => {
      cache.patch({ hasPassword: true });
      // Every other device was signed out by the server
      void cache.queryClient.invalidateQueries({ queryKey: profileKeys.sessions });
    },
  });
}

export function useStartTwoStep() {
  return useMutation({ mutationFn: startTwoStepSetup });
}

export function useEnableTwoStep() {
  const cache = useProfileCache();
  return useMutation({
    mutationFn: enableTwoStep,
    onSuccess: () => cache.patch({ twoFactorOn: true }),
  });
}

export function useDisableTwoStep() {
  const cache = useProfileCache();
  return useMutation({
    mutationFn: disableTwoStep,
    onSuccess: () => cache.patch({ twoFactorOn: false }),
  });
}

export function useNewBackupCodes() {
  return useMutation({ mutationFn: newBackupCodes });
}

export function useConnectProvider() {
  return useMutation({ mutationFn: (provider: SignInProvider) => connectProvider(provider) });
}

export function useDisconnectProvider() {
  const cache = useProfileCache();
  return useMutation({
    mutationFn: (provider: SignInProvider) => disconnectProvider(provider),
    onSuccess: (_void, provider) => {
      const current = cache.queryClient.getQueryData<Profile>(profileKeys.profile);
      if (current) {
        cache.patch({ providers: current.providers.filter((p) => p.provider !== provider) });
      }
    },
    onError: () => void cache.refetch(),
  });
}

type SessionPages = InfiniteData<
  { items: SignedInDevice[]; nextCursor: string | null },
  string | null
>;

/** Removes a signed-out device from whichever page holds it. */
const dropDevice = (id: string) => (data: SessionPages | undefined) =>
  data && {
    ...data,
    pages: data.pages.map((p) => ({ ...p, items: p.items.filter((d) => d.id !== id) })),
  };

export function useSignOutDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (device: SignedInDevice) => signOutDevice(device.id),
    onSuccess: (_void, device) => {
      queryClient.setQueryData<SessionPages>(profileKeys.sessions, dropDevice(device.id));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: profileKeys.sessions }),
  });
}

export function useSignOutOtherDevices() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: signOutOtherDevices,
    onSettled: () => queryClient.invalidateQueries({ queryKey: profileKeys.sessions }),
  });
}

export function useLeaveCompany() {
  const cache = useProfileCache();
  return useMutation({
    mutationFn: (companyId: string) => leaveCompany(companyId),
    onSuccess: (_void, companyId) => {
      const current = cache.queryClient.getQueryData<Profile>(profileKeys.profile);
      if (current) {
        cache.patch({ companies: current.companies.filter((c) => c.companyId !== companyId) });
      }
      session.removeMembership(companyId);
      void cache.queryClient.invalidateQueries({ queryKey: meKeys.memberships });
    },
    onError: (error, companyId) => {
      // Someone else stopped being an owner meanwhile: show the block on that company
      if (error instanceof ApiError && error.code === 'LAST_OWNER') {
        const current = cache.queryClient.getQueryData<Profile>(profileKeys.profile);
        if (current) {
          cache.patch({
            companies: current.companies.map((c) =>
              c.companyId === companyId ? { ...c, isLastOwner: true } : c,
            ),
          });
        }
      } else if (error instanceof ApiError && error.status === 404) {
        void cache.refetch();
      }
    },
  });
}

/** A plain-English message for a failed request. */
export function profileErrorText(error: unknown, fallback = 'Something went wrong. Try again.') {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status >= 500) return fallback;
    const field = error.fields && Object.values(error.fields)[0];
    return field ?? error.message ?? fallback;
  }
  return fallback;
}
