import { useMutation } from '@tanstack/react-query';
import { ApiError } from '@/api/api';
import { AUTH_ERROR, forgotPassword, resetPassword } from '@/api/auth';

export type ResetFailure = 'expired' | 'network';

export type SendOutcome = 'sent' | 'limited' | 'network';

/** "Send reset link". The server always says OK, so only too many requests (429) and a network failure are errors. */
export function useSendResetLink() {
  const mutation = useMutation({ mutationFn: forgotPassword });
  const send = async (email: string): Promise<SendOutcome> => {
    try {
      await mutation.mutateAsync({ email });
      return 'sent';
    } catch (err) {
      return err instanceof ApiError && err.status === 429 ? 'limited' : 'network';
    }
  };
  return { send, isPending: mutation.isPending };
}

/** "Save new password". A bad or old link is its own outcome so the page can go back to step 1. */
export function useSaveNewPassword(token: string) {
  const mutation = useMutation({ mutationFn: resetPassword });
  const save = async (password: string): Promise<ResetFailure | null> => {
    try {
      await mutation.mutateAsync({ token, password });
      return null;
    } catch (err) {
      const gone =
        err instanceof ApiError &&
        (err.code === AUTH_ERROR.RESET_TOKEN_INVALID ||
          err.code === AUTH_ERROR.RESET_LINK_INVALID ||
          err.status === 410);
      return gone ? 'expired' : 'network';
    }
  };
  return { save, isPending: mutation.isPending };
}
