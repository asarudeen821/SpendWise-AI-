import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { UsagePeriod, UsageQuery } from '@/api/usage';

export const USAGE_PERIODS: UsagePeriod[] = ['30d', '90d', '6m', '12m'];
export const DEFAULT_PERIOD: UsagePeriod = '6m';
const ID = /^[\w-]{1,64}$/;

type Patch = Partial<Record<'period' | 'dept' | 'app', string | undefined>>;

/** The screen's filters live in the URL (?period=12m&dept=…&app=zoom), so links and Back keep them. */
export function useUsageParams() {
  const [params, setParams] = useSearchParams();

  const query = useMemo((): UsageQuery => {
    const period = params.get('period') as UsagePeriod | null;
    const dept = params.get('dept');
    const app = params.get('app')?.trim().slice(0, 100);
    return {
      period: period && USAGE_PERIODS.includes(period) ? period : DEFAULT_PERIOD,
      dept: dept && ID.test(dept) ? dept : undefined,
      app: app || undefined,
    };
  }, [params]);

  const update = useCallback(
    (patch: Patch) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
          if (next.get('period') === DEFAULT_PERIOD) next.delete('period');
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  /** Show every team and app again (the period stays). */
  const clearFilters = useCallback(() => update({ dept: undefined, app: undefined }), [update]);
  const filtered = Boolean(query.dept || query.app);
  return { query, update, clearFilters, filtered };
}
