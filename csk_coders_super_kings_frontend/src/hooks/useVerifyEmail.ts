import { useCallback } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ApiError } from '@/api/api';
import { AUTH_ERROR, resendEmailCode, verifyEmail } from '@/api/auth';
import { paths } from '@/lib/paths';
import { session } from '@/lib/session';

/** invalid = wrong code; expired/locked = the sign-up must be sent again from step 2. */
export type EmailCodeError = 'invalid' | 'expired' | 'locked' | 'network';

/**
 * Checks the emailed code. Success → the account and company now exist: sign in,
 * then go to /onboarding.
 */
export function useVerifyEmail(signupId: string) {
  const navigate = useNavigate();
  const verifyMutation = useMutation({ mutationFn: verifyEmail });
  const resendMutation = useMutation({ mutationFn: resendEmailCode });

  const verify = useCallback(
    async (code: string): Promise<EmailCodeError | null> => {
      try {
        const res = await verifyMutation.mutateAsync({ signupId, code });
        session.signIn(res);
        const company = res.memberships[0]?.name;
        toast.success(company ? `Your account for ${company} is ready` : 'Your account is ready');
        navigate(paths.onboarding, { replace: true });
        return null;
      } catch (err) {
        return toEmailCodeError(err);
      }
    },
    [navigate, signupId, verifyMutation],
  );

  /** Resolves to the new wait in seconds, or an error kind. */
  const resend = useCallback(async (): Promise<number | EmailCodeError> => {
    try {
      const res = await resendMutation.mutateAsync({ signupId });
      return res.resendAfterSec;
    } catch (err) {
      return toEmailCodeError(err);
    }
  }, [resendMutation, signupId]);

  return {
    verify,
    resend,
    isVerifying: verifyMutation.isPending,
    isResending: resendMutation.isPending,
  };
}

function toEmailCodeError(err: unknown): EmailCodeError {
  if (!(err instanceof ApiError) || err.status >= 500) return 'network';
  if (err.status === 410 || err.code === AUTH_ERROR.SIGNUP_EXPIRED) return 'expired';
  if (err.status === 429 || err.code === AUTH_ERROR.TOO_MANY_ATTEMPTS) return 'locked';
  return 'invalid';
}
