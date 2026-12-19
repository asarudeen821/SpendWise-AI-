import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { logout, logoutAllDevices } from '@/api/auth';
import { session } from '@/lib/session';
import { signedOutPath, type SignedOutReason } from '@/lib/signedOut';

/**
 * Ends the session on the server, clears local state and cached data, then shows
 * /signed-out. "all" signs out every device; "expired" is used by the idle timer.
 */
export function useEndSession() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  return useCallback(
    async (reason: SignedOutReason, next?: string | null) => {
      try {
        await (reason === 'all' ? logoutAllDevices() : logout());
      } catch {
        /* still sign out locally if the server can't be reached */
      }
      session.clear();
      queryClient.clear();
      navigate(signedOutPath(reason, next), { replace: true });
    },
    [navigate, queryClient],
  );
}

/** Sign out of this device. */
export function useSignOut() {
  const end = useEndSession();
  return useCallback(() => end('manual'), [end]);
}

/** Sign out of every device. */
export function useSignOutEverywhere() {
  const end = useEndSession();
  return useCallback(() => end('all'), [end]);
}
