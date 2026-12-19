import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/api';
import {
  checkManual,
  getMissingPrices,
  lookupPerson,
  savePrices,
  saveManual,
  searchCatalogue,
  type ManualKind,
  type ManualValues,
  type PriceEntry,
} from '@/api/manual';
import { useSession } from '@/hooks/useSession';

const keys = {
  prices: (c: string | null) => ['manual', c, 'missing-prices'] as const,
  check: (c: string | null, kind: ManualKind, values: ManualValues) =>
    ['manual', c, 'check', kind, values] as const,
  catalogue: (c: string | null, q: string) => ['manual', c, 'catalogue', q] as const,
  person: (c: string | null, email: string) => ['manual', c, 'person', email] as const,
};

export function useMissingPrices() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: keys.prices(companyId),
    queryFn: getMissingPrices,
    enabled: companyId !== null,
    retry: false,
  });
}

/** Everything a new entry can change: lists, the dashboard numbers, the data checks and the missing-prices panel. */
function useRefresh() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.prices(companyId) }),
      qc.invalidateQueries({ queryKey: ['subscriptions', companyId] }),
      qc.invalidateQueries({ queryKey: ['integrations', companyId] }),
      qc.invalidateQueries({ queryKey: ['dashboard'] }),
      qc.invalidateQueries({ queryKey: ['nav', companyId] }),
    ]);
}

export function useSavePrices() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (items: PriceEntry[]) => savePrices(items),
    onSuccess: () => refresh(),
  });
}

export function useSaveManual() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: saveManual, onSuccess: () => refresh() });
}

/** The live "Checks before saving" list. Keeps the old answer on screen while the new one loads. */
export function useManualCheck(kind: ManualKind, values: ManualValues, enabled: boolean) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: keys.check(companyId, kind, values),
    queryFn: ({ signal }) => checkManual(kind, values, signal),
    enabled: enabled && companyId !== null,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 0,
  });
}

export function useCatalogue(q: string) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: keys.catalogue(companyId, q),
    queryFn: ({ signal }) => searchCatalogue(q, signal),
    enabled: companyId !== null && q.trim().length >= 2,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "Meera Iyer · Design · App owner". null when nobody has this email. */
export function usePerson(email: string) {
  const { companyId } = useSession();
  const clean = email.trim().toLowerCase();
  return useQuery({
    queryKey: keys.person(companyId, clean),
    queryFn: async ({ signal }) => {
      try {
        return await lookupPerson(clean, signal);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    enabled: companyId !== null && EMAIL.test(clean),
    staleTime: 5 * 60_000,
    retry: false,
  });
}
