import { useParams } from 'react-router-dom';
import { ApiError } from '@/api/api';
import { INVITE_ERROR, type InvitePreview } from '@/api/inviteAccept';
import { AuthShell } from '@/components/auth/AuthShell';
import { InlineError } from '@/components/common/InlineError';
import { InviteHeader } from '@/components/invite/InviteHeader';
import { InviteProblem, type InviteProblemKind } from '@/components/invite/InviteProblem';
import { JoinButton } from '@/components/invite/JoinButton';
import { NewAccountForm } from '@/components/invite/NewAccountForm';
import { SignInToAccept } from '@/components/invite/SignInToAccept';
import { Skeleton } from '@/components/ui/skeleton';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useAcceptInvite, useInvite, useSignOutForInvite } from '@/hooks/useInviteAccept';
import { useSession } from '@/hooks/useSession';
import { paths } from '@/lib/paths';

/**
 * /invite/:token (public). Shows who invited you to which company and as what, then one of:
 * create an account (signed out, new email), sign in to accept (signed out, known email),
 * or a single Join button (signed in as the invited email).
 */
export default function Invite() {
  useDocumentTitle('Join your team');
  const { token = '' } = useParams();
  const { status, user } = useSession();
  const invite = useInvite(token);
  const accept = useAcceptInvite(token);
  const signOut = useSignOutForInvite();
  const returnTo = paths.invitePath(token);

  if (status === 'checking' || invite.isPending) {
    return (
      <AuthShell>
        <InviteSkeleton />
      </AuthShell>
    );
  }

  if (invite.isError) {
    const problem = problemFromError(invite.error, null);
    return (
      <AuthShell>
        {problem ? (
          <InviteProblem problem={problem} />
        ) : (
          <InlineError
            message="We couldn't load this invitation."
            onRetry={() => void invite.refetch()}
          />
        )}
      </AuthShell>
    );
  }

  const data = invite.data;
  const signedIn = status === 'signedIn' && user !== null;
  const wrongAccount = signedIn && user.email.trim().toLowerCase() !== data.email.toLowerCase();
  const problem: InviteProblemKind | null =
    problemFromStatus(data) ??
    problemFromError(accept.error, data) ??
    (wrongAccount ? { kind: 'wrongAccount', email: data.email } : null);

  if (problem) {
    return (
      <AuthShell>
        {problem.kind === 'wrongAccount' && (
          <div className="mb-6">
            <InviteHeader invite={data} />
          </div>
        )}
        <InviteProblem
          problem={problem}
          signingOut={signOut.isPending}
          onSignOut={() => signOut.mutate(undefined, { onSettled: () => accept.reset() })}
        />
      </AuthShell>
    );
  }

  const needsSignIn =
    !signedIn &&
    (data.hasAccount ||
      (accept.error instanceof ApiError && accept.error.code === INVITE_ERROR.SIGN_IN_REQUIRED));

  return (
    <AuthShell>
      <InviteHeader invite={data} />
      <div className="mt-6">
        {signedIn ? (
          <JoinButton
            email={user.email}
            companyName={data.companyName}
            pending={accept.isPending}
            error={accept.error}
            onJoin={() => accept.mutate({})}
          />
        ) : needsSignIn ? (
          <SignInToAccept email={data.email} returnTo={returnTo} />
        ) : (
          <NewAccountForm
            email={data.email}
            companyName={data.companyName}
            returnTo={returnTo}
            pending={accept.isPending}
            error={accept.error}
            onSubmit={(body) => accept.mutate(body)}
          />
        )}
      </div>
      <p className="mt-6 text-center text-xs text-muted-foreground">
        Not you? You can ignore this email.
      </p>
    </AuthShell>
  );
}

function problemFromStatus(invite: InvitePreview): InviteProblemKind | null {
  if (invite.status === 'EXPIRED' || invite.status === 'REVOKED') {
    return { kind: 'expired', inviterName: invite.inviterName };
  }
  if (invite.status === 'ACCEPTED') return { kind: 'used' };
  return null;
}

/** Errors that replace the form with a card. Anything else is shown inline by the form. */
function problemFromError(error: unknown, invite: InvitePreview | null): InviteProblemKind | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 429) return { kind: 'rateLimited' };
  if (error.code === INVITE_ERROR.EXPIRED) {
    return { kind: 'expired', inviterName: invite?.inviterName ?? 'whoever invited you' };
  }
  if (error.code === INVITE_ERROR.USED) return { kind: 'used' };
  if (error.status === 403 && error.code === INVITE_ERROR.WRONG_ACCOUNT) {
    return { kind: 'wrongAccount', email: invite?.email ?? 'another email' };
  }
  if (error.status === 404) return { kind: 'notFound' };
  // A malformed token fails validation before the lookup: same as an unknown one
  if (!invite && error.status === 400) return { kind: 'notFound' };
  return null;
}

function InviteSkeleton() {
  return (
    <div className="grid justify-items-center gap-3" data-testid="invite-skeleton">
      <span className="sr-only" role="status">
        Loading your invitation
      </span>
      <Skeleton className="size-14 rounded-[14px]" />
      <Skeleton className="h-6 w-4/5" />
      <Skeleton className="h-4 w-3/5" />
      <Skeleton className="mt-4 h-11 w-full" />
      <Skeleton className="h-11 w-full" />
    </div>
  );
}
