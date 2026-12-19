import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  commitUpload,
  connectIntegration,
  disconnectIntegration,
  getDataChecks,
  getIntegrations,
  previewImport,
  syncIntegration,
  type Integration,
} from '@/api/integrations';
import { dashboardKeys } from '@/hooks/useDashboard';
import { useSession } from '@/hooks/useSession';
import { errorMessage } from '@/lib/errorMessage';
import type { TemplateKind } from '@/lib/onboardingOptions';

export const integrationKeys = {
  list: (c: string | null) => ['integrations', c, 'list'] as const,
  checks: (c: string | null) => ['integrations', c, 'checks'] as const,
  nav: (c: string | null) => ['nav', c, 'counts'] as const,
};

export function useIntegrations() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: integrationKeys.list(companyId),
    queryFn: getIntegrations,
    enabled: companyId !== null,
  });
}

export function useDataChecks() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: integrationKeys.checks(companyId),
    queryFn: getDataChecks,
    enabled: companyId !== null,
  });
}

/** Everything that changes what the page and the sidebar badge show. */
function useRefresh() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: integrationKeys.list(companyId) }),
      qc.invalidateQueries({ queryKey: integrationKeys.checks(companyId) }),
      qc.invalidateQueries({ queryKey: integrationKeys.nav(companyId) }),
    ]);
}

export function useConnect() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (item: Integration) => connectIntegration(item.key),
    onSuccess: async (result, item) => {
      if (result.redirectUrl) {
        window.location.assign(result.redirectUrl);
        return;
      }
      await refresh();
      toast.success(`${item.name} is connected`);
    },
    onError: (e, item) =>
      toast.error(errorMessage(e, `We could not connect ${item.name}. Try again.`)),
  });
}

export function useSync() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (item: Integration) => syncIntegration(item.key),
    onSuccess: async (result, item) => {
      await refresh();
      // A failed sync is not an error response: the system comes back as "Needs attention"
      if (result.status === 'attention')
        toast.error(result.issue ?? `${item.name} needs attention`);
      else toast.success(`${item.name} is up to date`);
    },
    onError: (e, item) =>
      toast.error(errorMessage(e, `We could not sync ${item.name}. Try again.`)),
  });
}

export function useDisconnect() {
  const refresh = useRefresh();
  const { companyId } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (item: Integration) => disconnectIntegration(item.key),
    onSuccess: async (_r, item) => {
      await refresh();
      // The server clears the dashboard too: its numbers and "Connect usage data" step may change
      void qc.invalidateQueries({ queryKey: dashboardKeys.summary(companyId) });
      void qc.invalidateQueries({ queryKey: dashboardKeys.nextSteps(companyId) });
      toast.success(`${item.name} is disconnected`);
    },
    onError: (e, item) =>
      toast.error(errorMessage(e, `We could not disconnect ${item.name}. Try again.`)),
  });
}

export function usePreviewUpload() {
  return useMutation({
    mutationFn: (v: { kind: TemplateKind; file: File; source?: string }) =>
      previewImport(v.kind, v.file, v.source),
  });
}

export function useCommitUpload() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (importId: string) => commitUpload(importId),
    onSuccess: async () => {
      await refresh();
    },
  });
}
