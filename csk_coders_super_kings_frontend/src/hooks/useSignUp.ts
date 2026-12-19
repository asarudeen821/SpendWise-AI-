import { useCallback } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ApiError } from '@/api/api';
import { AUTH_ERROR, signUp, type SignUpRequest, type SignUpResponse } from '@/api/auth';

export type SignUpError = 'emailTaken' | 'network';

export type SignUpResult = { ok: true; data: SignUpResponse } | { ok: false; error: SignUpError };

/** "Create account": asks the server to email the 6-digit code. */
export function useSignUp() {
  const mutation = useMutation({ mutationFn: signUp });

  const submit = useCallback(
    async (body: SignUpRequest): Promise<SignUpResult> => {
      try {
        return { ok: true, data: await mutation.mutateAsync(body) };
      } catch (err) {
        const taken =
          err instanceof ApiError &&
          (err.status === 409 ||
            err.code === AUTH_ERROR.EMAIL_TAKEN ||
            err.code === AUTH_ERROR.ACCOUNT_EXISTS);
        return { ok: false, error: taken ? 'emailTaken' : 'network' };
      }
    },
    [mutation],
  );

  return { submit, isPending: mutation.isPending };
}
