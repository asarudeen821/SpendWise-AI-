import { useCallback, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '@/api/api';
import { AUTH_ERROR, verify2fa } from '@/api/auth';
import { loginPath, type LoginLocationState } from '@/lib/paths';
import { clearPendingChallenge } from '@/lib/pendingChallenge';
import { landingPath } from '@/lib/postLoginPath';
import { session } from '@/lib/session';
import { toVerifyRequest, type VerifyValues } from '@/lib/validation/verify';

export type VerifyError = 'invalidCode' | 'invalidBackup' | 'locked' | 'network';

/**
 * Sends the code. Success → same routing as Sign in.
 * Expired challenge → back to /login with a notice. Other failures → an error kind for the form.
 */
export function useVerify2fa(challengeId: string, next: string | null) {
  const navigate = useNavigate();
  const [error, setError] = useState<VerifyError | null>(null);
  const mutation = useMutation({ mutationFn: verify2fa });

  const verify = useCallback(
    async (values: VerifyValues): Promise<VerifyError | 'expired' | null> => {
      setError(null);
      try {
        const res = await mutation.mutateAsync(toVerifyRequest(values, challengeId));
        session.signIn(res);
        clearPendingChallenge();
        navigate(landingPath(res.memberships, next), { replace: true });
        return null;
      } catch (err) {
        if (
          err instanceof ApiError &&
          (err.status === 410 || err.code === AUTH_ERROR.CHALLENGE_EXPIRED)
        ) {
          clearPendingChallenge();
          const state: LoginLocationState = { notice: 'expired' };
          navigate(loginPath(next), { replace: true, state });
          return 'expired';
        }
        const kind = toVerifyError(err, values.mode);
        setError(kind);
        return kind;
      }
    },
    [challengeId, mutation, navigate, next],
  );

  const clearError = useCallback(() => setError(null), []);

  return { verify, isPending: mutation.isPending, error, clearError };
}

function toVerifyError(err: unknown, mode: VerifyValues['mode']): VerifyError {
  if (!(err instanceof ApiError) || err.status >= 500) return 'network';
  if (err.status === 429 || err.code === AUTH_ERROR.TOO_MANY_ATTEMPTS) return 'locked';
  return mode === 'app' ? 'invalidCode' : 'invalidBackup';
}
