import { useSyncExternalStore } from 'react';
import { session, type SessionState } from '@/lib/session';

/** Current session; re-renders when it changes. */
export function useSession(): SessionState {
  return useSyncExternalStore(session.subscribe, session.get, session.get);
}
