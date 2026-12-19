import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { staffView, type StaffView } from '@/lib/staffView';

/**
 * The staff read-only view of the company on screen, or null. AppLayout provides it; pages use
 * useReadOnly() to hide actions that have no role check (the role checks in lib/roles.ts read the
 * same store, so they hide theirs too).
 */
const ReadOnlyContext = createContext<StaffView | null>(null);

export function ReadOnlyProvider({
  view,
  children,
}: {
  view: StaffView | null;
  children: ReactNode;
}) {
  return <ReadOnlyContext.Provider value={view}>{children}</ReadOnlyContext.Provider>;
}

/** True while staff view this company read-only: hide every action. */
export const useReadOnly = () => useContext(ReadOnlyContext) !== null;

/** The open read-only view, re-rendering when it starts or ends. */
export function useStaffView(): StaffView | null {
  return useSyncExternalStore(staffView.subscribe, staffView.get, staffView.get);
}
