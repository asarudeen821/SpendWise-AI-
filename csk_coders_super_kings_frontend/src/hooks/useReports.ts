import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiError } from '@/api/api';
import {
  createScheduledReport,
  downloadPilotPdf,
  getAlerts,
  getAnomalies,
  getPilotReport,
  getScheduledReports,
  runReport,
  setAlertEnabled,
  setAnomalyStatus,
  type AlertList,
  type AlertRule,
  type Anomaly,
  type AnomalyList,
  type AnomalyStatus,
  type NewScheduledReport,
  type ScheduledReport,
  type ScheduledReportList,
} from '@/api/reports';
import { formatDate } from '@/lib/formatDate';
import { useSession } from '@/hooks/useSession';

/** Every key includes the company id, so switching company never shows the last one's reports. */
export const reportKeys = {
  all: (companyId: string | null) => ['reports', companyId] as const,
  pilot: (companyId: string | null) => ['reports', companyId, 'pilot'] as const,
  anomalies: (companyId: string | null) => ['reports', companyId, 'anomalies'] as const,
  alerts: (companyId: string | null) => ['reports', companyId, 'alerts'] as const,
  scheduled: (companyId: string | null) => ['reports', companyId, 'scheduled'] as const,
};

/** New findings and changes made by colleagues show up without a reload. */
const LIVE = { refetchInterval: 60_000, refetchOnWindowFocus: true } as const;

/** The server's own words for a refusal (no permission, bad input), else ours. */
const reason = (err: unknown, fallback: string) =>
  err instanceof ApiError && (err.status === 400 || err.status === 403 || err.status === 422)
    ? err.message
    : fallback;

export function usePilotReport() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: reportKeys.pilot(companyId),
    queryFn: getPilotReport,
    enabled: companyId !== null,
  });
}

export function useAnomalies() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: reportKeys.anomalies(companyId),
    queryFn: getAnomalies,
    enabled: companyId !== null,
    ...LIVE,
  });
}

export function useAlerts() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: reportKeys.alerts(companyId),
    queryFn: getAlerts,
    enabled: companyId !== null,
    ...LIVE,
  });
}

export function useScheduledReports() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: reportKeys.scheduled(companyId),
    queryFn: getScheduledReports,
    enabled: companyId !== null,
    ...LIVE,
  });
}

/** "Download as PDF" for the pilot results. */
export function useDownloadPilot() {
  return useMutation({
    mutationFn: downloadPilotPdf,
    onSuccess: () => toast.success('Pilot results downloaded'),
    onError: (err) => toast.error(reason(err, "We couldn't make the PDF. Try again.")),
  });
}

/** Marks a finding as checked (or open again, for Undo). The row changes as soon as the server agrees. */
export function useSetAnomalyStatus() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  const key = reportKeys.anomalies(companyId);

  const put = (updated: Anomaly) =>
    qc.setQueryData<AnomalyList>(key, (old) => {
      if (!old) return old;
      const items = old.items.map((a) => (a.id === updated.id ? updated : a));
      const checked = items.filter((a) => a.status === 'CHECKED').length;
      return { ...old, items, counts: { open: items.length - checked, checked } };
    });

  const undo = useMutation({
    mutationFn: (anomaly: Anomaly) => setAnomalyStatus(anomaly.id, 'OPEN'),
    onSuccess: (updated) => {
      put(updated);
      toast.success(`${updated.app.name} is back on the list`);
    },
    onError: (err) => toast.error(reason(err, "We couldn't undo that. Try again.")),
  });

  return useMutation<Anomaly, unknown, { anomaly: Anomaly; status: AnomalyStatus }>({
    mutationFn: ({ anomaly, status }) => setAnomalyStatus(anomaly.id, status),
    onSuccess: (updated) => {
      put(updated);
      if (updated.status === 'CHECKED') {
        toast.success(`Marked as checked: ${updated.app.name}`, {
          action: { label: 'Undo', onClick: () => undo.mutate(updated) },
        });
      }
    },
    onError: (err) => {
      void qc.invalidateQueries({ queryKey: key }); // someone else may have acted
      toast.error(reason(err, "We couldn't mark that as checked. Try again."));
    },
  });
}

/** Turns an alert on or off. The switch moves at once and goes back if the server says no. */
export function useToggleAlert() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  const key = reportKeys.alerts(companyId);

  const set = (alertKey: string, enabled: boolean) =>
    qc.setQueryData<AlertList>(key, (old) =>
      old
        ? {
            ...old,
            items: old.items.map((a) => (a.key === alertKey ? { ...a, enabled, on: enabled } : a)),
          }
        : old,
    );

  const mutation = useMutation<
    AlertRule,
    unknown,
    { alert: AlertRule; enabled: boolean; isUndo?: boolean },
    { previous: AlertList | undefined }
  >({
    mutationFn: ({ alert, enabled }) => setAlertEnabled(alert.key, enabled),
    onMutate: async ({ alert, enabled }) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<AlertList>(key);
      set(alert.key, enabled);
      return { previous };
    },
    onSuccess: (updated, { alert, isUndo }) => {
      set(updated.key, updated.enabled);
      if (isUndo) return;
      toast.success(`${updated.name}: ${updated.enabled ? 'on' : 'off'}`, {
        action: {
          label: 'Undo',
          onClick: () => mutation.mutate({ alert, enabled: !updated.enabled, isUndo: true }),
        },
      });
    },
    onError: (err, _vars, context) => {
      if (context?.previous) qc.setQueryData(key, context.previous);
      toast.error(reason(err, "We couldn't change that alert. Try again."));
    },
  });
  return mutation;
}

/** "Create report" in the New report dialog. */
export function useCreateReport() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  const key = reportKeys.scheduled(companyId);
  return useMutation<ScheduledReport, unknown, NewScheduledReport>({
    mutationFn: createScheduledReport,
    onSuccess: (created) => {
      qc.setQueryData<ScheduledReportList>(key, (old) =>
        old ? { ...old, items: [...old.items, created] } : old,
      );
      void qc.invalidateQueries({ queryKey: key });
      toast.success(`${created.name} created`, {
        description: created.nextRunAt
          ? `The first one goes out on ${formatDate(created.nextRunAt)}.`
          : undefined,
      });
    },
  });
}

/** "Get it now". */
export function useRunReport() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (report: ScheduledReport) => runReport(report.id),
    onSuccess: (run) => {
      void qc.invalidateQueries({ queryKey: reportKeys.scheduled(companyId) });
      toast.success(run.message);
    },
    onError: (err) => toast.error(reason(err, "We couldn't send that report. Try again.")),
  });
}
