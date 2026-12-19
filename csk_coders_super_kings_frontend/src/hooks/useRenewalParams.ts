import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { RenewalStatusFilter, RenewalWindow, RenewalsQuery } from '@/api/renewals';

export const RENEWAL_WINDOWS: RenewalWindow[] = ['30', '60', '90', 'all'];
export const RENEWAL_STATUS_FILTERS: RenewalStatusFilter[] = ['needs_decision', 'being_approved'];
export const DEFAULT_WINDOW: RenewalWindow = '60';
const KEY = /^[\w-]{1,64}$/;

type Patch = Partial<Record<'window' | 'status' | 'app' | 'vendor', string | undefined>>;

/**
 * The screen's state lives in the URL (?window=90&status=needs_decision), so links and Back keep it.
 * ?app=<id> (notifications, the dashboard) and ?vendor=<name> (Overview) pick out one row.
 */
export function useRenewalParams() {
  const [params, setParams] = useSearchParams();

  const query = useMemo((): RenewalsQuery => {
    const window = params.get('window') as RenewalWindow | null;
    const status = params.get('status') as RenewalStatusFilter | null;
    return {
      window: window && RENEWAL_WINDOWS.includes(window) ? window : DEFAULT_WINDOW,
      status: status && RENEWAL_STATUS_FILTERS.includes(status) ? status : undefined,
    };
  }, [params]);

  const rawApp = params.get('app');
  const rawVendor = params.get('vendor');
  const focus = {
    app: rawApp && KEY.test(rawApp) ? rawApp : null,
    vendor: rawVendor && KEY.test(rawVendor) ? rawVendor.toLowerCase() : null,
  };

  const update = useCallback(
    (patch: Patch) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  return { query, focus, update };
}
