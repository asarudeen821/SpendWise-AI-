import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getVendor,
  getVendorBrief,
  getVendors,
  mergeVendor,
  refreshVendorBrief,
  updateVendor,
  type VendorUpdate,
} from '@/api/vendors';
import { useSession } from '@/hooks/useSession';

/* Every key includes the company id, so switching company never shows the last one's vendors. */
export const vendorKeys = {
  all: (companyId: string | null) => ['vendors', companyId] as const,
  list: (companyId: string | null, search: string) =>
    ['vendors', companyId, 'list', search] as const,
  detail: (companyId: string | null, id: string) => ['vendors', companyId, 'detail', id] as const,
  brief: (companyId: string | null, id: string) => ['vendors', companyId, 'brief', id] as const,
};

export function useVendorList(search: string) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: vendorKeys.list(companyId, search.trim().toLowerCase()),
    queryFn: () => getVendors(search),
    enabled: companyId !== null,
    // Keep the last results on screen while a new search loads.
    placeholderData: keepPreviousData,
  });
}

export function useVendorDetail(id: string | null) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: vendorKeys.detail(companyId, id ?? ''),
    queryFn: () => getVendor(id!),
    enabled: companyId !== null && id !== null,
  });
}

export function useVendorBrief(id: string | null) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: vendorKeys.brief(companyId, id ?? ''),
    queryFn: () => getVendorBrief(id!),
    enabled: companyId !== null && id !== null,
    staleTime: 60 * 60 * 1000, // the server caches it for a day
    retry: 1,
  });
}

export function useRefreshVendorBrief(id: string) {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => refreshVendorBrief(id),
    onSuccess: (brief) => qc.setQueryData(vendorKeys.brief(companyId, id), brief),
  });
}

export function useUpdateVendor(id: string) {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: VendorUpdate) => updateVendor(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: vendorKeys.detail(companyId, id) }),
  });
}

export function useMergeVendor(id: string) {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (intoVendorId: string) => mergeVendor(id, intoVendorId),
    onSuccess: (result) => {
      // The merged vendor is gone: drop it rather than refetch a 404.
      qc.removeQueries({ queryKey: vendorKeys.detail(companyId, id) });
      qc.removeQueries({ queryKey: vendorKeys.brief(companyId, id) });
      void qc.invalidateQueries({ queryKey: ['vendors', companyId, 'list'] });
      void qc.invalidateQueries({ queryKey: vendorKeys.detail(companyId, result.vendor.id) });
      void qc.invalidateQueries({ queryKey: vendorKeys.brief(companyId, result.vendor.id) });
      void qc.invalidateQueries({ queryKey: ['dashboard'] }); // vendor count in the sidebar
    },
  });
}
