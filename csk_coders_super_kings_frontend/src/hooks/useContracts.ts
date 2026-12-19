import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import {
  createContract,
  getContracts,
  uploadContractFile,
  type ContractFilter,
  type NewContract,
} from '@/api/contracts';
import { useSession } from '@/hooks/useSession';

/* Every key includes the company id, so switching company never shows the last one's contracts. */
export const contractKeys = {
  all: (companyId: string | null) => ['contracts', companyId] as const,
  list: (companyId: string | null, filter: ContractFilter | null, q: string) =>
    ['contracts', companyId, 'list', filter ?? 'all', q] as const,
};

export function useContractList(filter: ContractFilter | null, q: string) {
  const { companyId } = useSession();
  const search = q.trim().toLowerCase();
  return useInfiniteQuery({
    queryKey: contractKeys.list(companyId, filter, search),
    queryFn: ({ pageParam }) => getContracts({ filter, q: search, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: companyId !== null,
    // Keep the last results on screen while a new filter or search loads.
    placeholderData: keepPreviousData,
  });
}

function useInvalidateContracts() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: contractKeys.all(companyId) });
    void qc.invalidateQueries({ queryKey: ['dashboard'] }); // the sidebar's contract count
  };
}

export function useCreateContract() {
  const invalidate = useInvalidateContracts();
  return useMutation({
    mutationFn: (body: NewContract) => createContract(body),
    onSuccess: invalidate,
  });
}

export function useUploadContractFile() {
  const invalidate = useInvalidateContracts();
  return useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => uploadContractFile(id, file),
    onSuccess: invalidate,
  });
}
