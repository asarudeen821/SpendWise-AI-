import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ApplicationStatus, ApplicationsQuery, FoundBy } from '@/api/applications';

const STATUSES: ApplicationStatus[] = ['APPROVED', 'NOT_APPROVED', 'UNDER_REVIEW', 'BLOCKED'];
const FOUND: FoundBy[] = ['SSO', 'CARD', 'PROCUREMENT', 'BROWSER'];

type Patch = Partial<Record<'status' | 'foundBy' | 'q', string | undefined>>;

/** The list's filters live in the URL (?status=NOT_APPROVED&foundBy=SSO&q=), so links and Back keep them. */
export function useApplicationParams() {
  const [params, setParams] = useSearchParams();

  const query = useMemo((): ApplicationsQuery => {
    const status = params.get('status') as ApplicationStatus | null;
    const foundBy = params.get('foundBy') as FoundBy | null;
    return {
      status: status && STATUSES.includes(status) ? status : undefined,
      foundBy: foundBy && FOUND.includes(foundBy) ? foundBy : undefined,
      q: params.get('q')?.trim() || undefined,
    };
  }, [params]);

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

  const clear = useCallback(() => setParams({}, { replace: true }), [setParams]);
  const filtered = Boolean(query.status || query.foundBy || query.q);
  return { query, update, clear, filtered };
}
