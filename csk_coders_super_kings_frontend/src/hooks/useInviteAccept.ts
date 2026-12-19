import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { logout } from '@/api/auth';
import {
  acceptInvite,
  getInvite,
  type AcceptInviteBody,
  type AcceptInviteResult,
} from '@/api/inviteAccept';
import { meKeys } from '@/api/me';
import { paths } from '@/lib/paths';
import { session, setLastCompanySlug } from '@/lib/session';

/** Public link: there is no company yet, so the key is the token alone. */
export const inviteKeys = {
  preview: (token: string) => ['invite', token] as const,
};

/** The invite the emailed link points to. 4xx answers are final (the query client never retries them). */
export function useInvite(token: string) {
  return useQuery({
    queryKey: inviteKeys.preview(token),
    queryFn: () => getInvite(token),
  });
}

/**
 * Join the company. A new account is signed in straight away; an existing one gets
 * its company list refreshed. Either way: the company's Overview and a welcome toast.
 */
export function useAcceptInvite(token: string) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  return useMutation({
    mutationFn: (body: AcceptInviteBody) => acceptInvite(token, body),
    onSuccess: (res: AcceptInviteResult) => {
      if (res.kind === 'signedIn') {
        session.signIn(res.session);
      } else {
        session.setMemberships(res.memberships);
        void queryClient.invalidateQueries({ queryKey: meKeys.memberships });
      }
      queryClient.removeQueries({ queryKey: inviteKeys.preview(token) });
      setLastCompanySlug(res.company.slug);
      toast.success(`Welcome to ${res.company.name}`);
      navigate(paths.overview(res.company.slug), { replace: true });
    },
  });
}

/**
 * "Sign out and use that account": end this session but stay on the invite,
 * which then offers the right form for the invited email.
 */
export function useSignOutForInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      try {
        await logout();
      } catch {
        /* still sign out here if the server can't be reached */
      }
    },
    onSettled: () => {
      session.clear();
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'invite' });
    },
  });
}
