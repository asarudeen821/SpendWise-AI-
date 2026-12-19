import type { Membership, User } from '@/api/auth';

/**
 * The signed-in session, kept in memory.
 * api.ts reads the token from here outside React; components use useSession().
 * The access token is never written to localStorage. The refresh token is an
 * httpOnly cookie owned by the server.
 */
export type SessionStatus = 'checking' | 'signedIn' | 'signedOut';

export interface SessionState {
  status: SessionStatus;
  accessToken: string | null;
  user: User | null;
  memberships: Membership[];
  /** Company the user is working in, sent as X-Merchant-Id. */
  companyId: string | null;
}

export interface SignedInPayload {
  accessToken: string;
  user: User;
  memberships: Membership[];
}

const LAST_COMPANY_KEY = 'spendwise.lastCompanySlug';

const initialState: SessionState = {
  status: 'checking',
  accessToken: null,
  user: null,
  memberships: [],
  companyId: null,
};

let state: SessionState = initialState;
const listeners = new Set<() => void>();

function setState(next: SessionState) {
  state = next;
  listeners.forEach((listener) => listener());
}

export const session = {
  get: (): SessionState => state,
  getAccessToken: () => state.accessToken,
  getCompanyId: () => state.companyId,

  signIn({ accessToken, user, memberships }: SignedInPayload) {
    setState({ ...state, status: 'signedIn', accessToken, user, memberships });
  },

  setCompany(companyId: string | null) {
    if (state.companyId !== companyId) setState({ ...state, companyId });
  },

  /** After Your profile saves a change, so the top bar shows the new name and picture at once. */
  updateUser(patch: Partial<User>) {
    if (!state.user) return;
    const changed = (Object.keys(patch) as (keyof User)[]).some(
      (key) => JSON.stringify(state.user?.[key]) !== JSON.stringify(patch[key]),
    );
    if (changed) setState({ ...state, user: { ...state.user, ...patch } });
  },

  /** After Company settings renames a company or changes its logo: the sidebar shows it at once. */
  updateMembership(companyId: string, patch: Partial<Pick<Membership, 'name' | 'logoUrl'>>) {
    const current = state.memberships.find((m) => m.companyId === companyId);
    if (!current) return;
    const changed = (Object.keys(patch) as (keyof typeof patch)[]).some(
      (key) => current[key] !== patch[key],
    );
    if (!changed) return;
    setState({
      ...state,
      memberships: state.memberships.map((m) =>
        m.companyId === companyId ? { ...m, ...patch } : m,
      ),
    });
  },

  /**
   * The server's current list of companies and roles (someone may have changed your role, removed
   * you, or removed a company). Pages re-check what you may do; a company that is gone is dropped.
   */
  setMemberships(next: Membership[]) {
    const list = next.map(({ companyId, slug, name, role, logoUrl }) => ({
      companyId,
      slug,
      name,
      role,
      ...(logoUrl ? { logoUrl } : {}),
    }));
    if (JSON.stringify(list) === JSON.stringify(state.memberships)) return;
    setState({
      ...state,
      memberships: list,
      companyId: list.some((m) => m.companyId === state.companyId) ? state.companyId : null,
    });
  },

  /** After leaving a company: drop it from the switcher, and stop sending its id. */
  removeMembership(companyId: string) {
    setState({
      ...state,
      memberships: state.memberships.filter((m) => m.companyId !== companyId),
      companyId: state.companyId === companyId ? null : state.companyId,
    });
  },

  clear() {
    setState({ ...initialState, status: 'signedOut' });
  },

  /** Back to the start-up state. Tests only. */
  reset() {
    setState(initialState);
  },

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export function getLastCompanySlug(): string | null {
  try {
    return localStorage.getItem(LAST_COMPANY_KEY);
  } catch {
    return null;
  }
}

export function setLastCompanySlug(slug: string): void {
  try {
    localStorage.setItem(LAST_COMPANY_KEY, slug);
  } catch {
    /* storage unavailable: the user just won't be returned to this company */
  }
}
