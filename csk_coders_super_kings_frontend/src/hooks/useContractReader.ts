import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import {
  getExtractFile,
  getExtractJob,
  getRecentReads,
  saveFromJob,
  startExtract,
  startSample,
  type ExtractJob,
  type SaveFromJob,
} from '@/api/contractReader';
import { listSubscriptions, type Subscription } from '@/api/subscriptions';
import { contractKeys } from '@/hooks/useContracts';
import { useSession } from '@/hooks/useSession';

/** How often a reading is asked about while it runs. */
export const POLL_MS = 1500;

/* Every key includes the company id, so switching company never shows the last one's readings. */
export const readerKeys = {
  all: (companyId: string | null) => ['contract-reader', companyId] as const,
  recent: (companyId: string | null) => ['contract-reader', companyId, 'recent'] as const,
  job: (companyId: string | null, jobId: string) =>
    ['contract-reader', companyId, 'job', jobId] as const,
  file: (companyId: string | null, jobId: string) =>
    ['contract-reader', companyId, 'file', jobId] as const,
};

const finished = (job: ExtractJob | undefined) =>
  job?.status === 'DONE' || job?.status === 'FAILED';

/** One reading, asked about every 1.5 s until it is done or failed. Stops when `jobId` is null (Cancel). */
export function useExtractJob(jobId: string | null) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: readerKeys.job(companyId, jobId ?? ''),
    queryFn: () => getExtractJob(jobId!),
    enabled: companyId !== null && jobId !== null,
    refetchInterval: (q) => (finished(q.state.data) || q.state.error ? false : POLL_MS),
    refetchIntervalInBackground: false,
    retry: false,
  });
}

export function useRecentReads() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: readerKeys.recent(companyId),
    queryFn: () => getRecentReads(5),
    enabled: companyId !== null,
  });
}

function useInvalidateRecent() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: readerKeys.recent(companyId) });
}

export function useStartExtract() {
  const invalidate = useInvalidateRecent();
  return useMutation({ mutationFn: (file: File) => startExtract(file), onSuccess: invalidate });
}

export function useStartSample() {
  const invalidate = useInvalidateRecent();
  return useMutation({ mutationFn: () => startSample(), onSuccess: invalidate });
}

/** The uploaded file as an object URL for the preview; revoked when the preview goes away. */
export function useExtractFileUrl(jobId: string | null) {
  const { companyId } = useSession();
  const blob = useQuery({
    queryKey: readerKeys.file(companyId, jobId ?? ''),
    queryFn: () => getExtractFile(jobId!),
    enabled: companyId !== null && jobId !== null,
    staleTime: Infinity,
    retry: false,
  });
  const url = useMemo(
    () =>
      blob.data && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(blob.data)
        : null,
    [blob.data],
  );
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  return { ...blob, url };
}

/** Save the checked fields as a contract. Contracts, the dashboard, renewals and subscriptions all change. */
export function useSaveFromJob() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveFromJob) => saveFromJob(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: readerKeys.all(companyId) });
      void qc.invalidateQueries({ queryKey: contractKeys.all(companyId) });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['renewals'] });
      void qc.invalidateQueries({ queryKey: ['subscriptions', companyId] });
    },
  });
}

/** Every live subscription, by name, for the "App" picker (pages of 100, as the list allows). */
export function useReaderSubscriptions() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: ['subscriptions', companyId, 'reader-picker'],
    queryFn: async (): Promise<Subscription[]> => {
      const all: Subscription[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < 20; i += 1) {
        const res = await listSubscriptions({ sort: 'name' }, cursor, undefined, 100);
        all.push(...res.items);
        if (!res.nextCursor) break;
        cursor = res.nextCursor;
      }
      return all.filter((s) => s.status === 'active');
    },
    enabled: companyId !== null,
    staleTime: 5 * 60_000,
  });
}
