/**
 * A staff member viewing one company read-only (from the staff console's "View read-only").
 * The token lives in memory only: it is never written to storage, so a reload ends the view.
 * api.ts sends it (and this company's id) instead of the normal session while a view is open.
 */
export interface StaffView {
  token: string;
  companyId: string;
  slug: string;
  name: string;
  /** ISO time; the view ends on its own then. */
  expiresAt: string;
}

let current: StaffView | null = null;
const listeners = new Set<() => void>();

function set(next: StaffView | null) {
  current = next;
  listeners.forEach((listener) => listener());
}

export const staffView = {
  get: (): StaffView | null => current,
  start: (view: StaffView) => set(view),
  /** Drops the token. */
  end: () => {
    if (current) set(null);
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

/** True while staff are viewing a company read-only. The role checks in lib/roles.ts read it too. */
export const isReadOnlyView = () => current !== null;
