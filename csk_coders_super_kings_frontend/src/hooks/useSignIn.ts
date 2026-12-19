import { useCallback, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/api/api';
import { AUTH_ERROR, login } from '@/api/auth';
import { savePendingChallenge } from '@/lib/pendingChallenge';
import { postLoginPath } from '@/lib/postLoginPath';
import { session } from '@/lib/session';
import type { SignInValues } from '@/lib/validation/signIn';

export type SignInError = 'mismatch' | 'locked' | 'network';

/** After this many wrong passwords the lockout message shows, even if the server didn't say so. */
export const MAX_FAILED_ATTEMPTS = 5;

/**
 * Sign-in request, error mapping and redirect. The form only handles fields.
 * Resolves to the error kind, or null when the user is on their way.
 */
export function useSignIn() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [error, setError] = useState<SignInError | null>(null);
  const failedAttempts = useRef(0);
  const mutation = useMutation({ mutationFn: login });

  const signIn = useCallback(
    async (values: SignInValues): Promise<SignInError | null> => {
      setError(null);
      try {
        const res = await mutation.mutateAsync(values);
        const next = searchParams.get('next');
        if (res.requires2fa) {
          // /verify needs the email to show "for dev@consultant.app"
          savePendingChallenge({ challengeId: res.challengeId, email: values.email, next });
        } else {
          session.signIn(res);
        }
        navigate(postLoginPath(res, next), { replace: true });
        return null;
      } catch (err) {
        const kind = toSignInError(err, failedAttempts);
        setError(kind);
        return kind;
      }
    },
    [mutation, navigate, searchParams],
  );

  const clearError = useCallback(() => setError(null), []);

  return { signIn, isPending: mutation.isPending, error, setError, clearError };
}

function toSignInError(err: unknown, failedAttempts: { current: number }): SignInError {
  if (!(err instanceof ApiError) || err.status >= 500) return 'network';

  if (err.status === 429 || err.code === AUTH_ERROR.TOO_MANY_ATTEMPTS) {
    failedAttempts.current = MAX_FAILED_ATTEMPTS;
    return 'locked';
  }

  failedAttempts.current += 1;
  return failedAttempts.current >= MAX_FAILED_ATTEMPTS ? 'locked' : 'mismatch';
}
