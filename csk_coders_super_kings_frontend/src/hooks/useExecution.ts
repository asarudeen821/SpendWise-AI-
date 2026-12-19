import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiError } from '@/api/api';
import {
  attachEvidence,
  finishTask,
  getAssignees,
  getExecutionTask,
  getExecutionTasks,
  getSavingsStages,
  makeTaskManual,
  retryTask,
  startTask,
  verifyTask,
  type EvidenceKind,
  type ExecutionTask,
  type TaskFilter,
} from '@/api/execution';
import { navKeys } from '@/api/nav';
import { dashboardKeys } from '@/hooks/useDashboard';
import { useSession } from '@/hooks/useSession';

/** Every key includes the company id, so switching company never shows the last one's tasks. */
export const executionKeys = {
  all: (companyId: string | null) => ['execution', companyId] as const,
  list: (companyId: string | null, filter: TaskFilter | undefined) =>
    ['execution', companyId, 'list', filter ?? 'all'] as const,
  task: (companyId: string | null, id: string | null) =>
    ['execution', companyId, 'task', id] as const,
  stages: (companyId: string | null) => ['execution', companyId, 'stages'] as const,
  assignees: (companyId: string | null) => ['execution', companyId, 'assignees'] as const,
};

export function useExecutionTasks(filter: TaskFilter | undefined) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: executionKeys.list(companyId, filter),
    queryFn: () => getExecutionTasks(filter),
    enabled: companyId !== null,
  });
}

export function useExecutionTask(id: string | null) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: executionKeys.task(companyId, id),
    queryFn: () => getExecutionTask(id!),
    enabled: companyId !== null && id !== null,
  });
}

/** The four tiles: identified, approved, avoided, realised. */
export function useSavingsStages() {
  const { companyId } = useSession();
  return useQuery({
    queryKey: executionKeys.stages(companyId),
    queryFn: getSavingsStages,
    enabled: companyId !== null,
  });
}

/** The people a task can be given to; only asked for when someone opens "Give it to a person". */
export function useAssignees(enabled: boolean) {
  const { companyId } = useSession();
  return useQuery({
    queryKey: executionKeys.assignees(companyId),
    queryFn: getAssignees,
    enabled: companyId !== null && enabled,
    staleTime: 60_000,
  });
}

const reason = (err: unknown, fallback: string) =>
  err instanceof ApiError && (err.status === 422 || err.status === 403 || err.status === 400)
    ? err.message
    : fallback;

/** After any change: the list, the panel, the four tiles, the Overview card and the sidebar count. */
function useRefresh() {
  const { companyId } = useSession();
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: executionKeys.all(companyId) });
    void qc.invalidateQueries({ queryKey: dashboardKeys.summary(companyId) });
    void qc.invalidateQueries({ queryKey: navKeys.counts(companyId) });
  };
}

/** One mutation per task action, each with its own words for the toast. */
function useTaskAction(
  run: (task: ExecutionTask) => Promise<unknown>,
  done: (task: ExecutionTask) => string,
  failure: string,
  options: { description?: () => string } = {},
) {
  const refresh = useRefresh();
  return useMutation<unknown, unknown, ExecutionTask>({
    mutationFn: run,
    onSuccess: (_result, task) => {
      refresh();
      toast.success(done(task), { description: options.description?.() });
    },
    onError: (err) => {
      refresh(); // the numbers on screen may be old (someone else acted)
      toast.error(reason(err, failure));
    },
  });
}

export const useStartTask = () =>
  useTaskAction(
    (t) => startTask(t.id),
    (t) => `Started ${t.code}`,
    "We couldn't start that task. Try again.",
  );

export const useFinishTask = () =>
  useTaskAction(
    (t) => finishTask(t.id),
    (t) => `${t.code} is marked done`,
    "We couldn't mark that task done. Try again.",
    { description: () => 'Now check it and attach proof, so it counts as realised.' },
  );

export const useRetryTask = () =>
  useTaskAction(
    (t) => retryTask(t.id),
    (t) => `Trying ${t.code} again`,
    "We couldn't try that again. Try later.",
    { description: () => 'We will let you know if it fails again.' },
  );

/** Gives a failed task to a person. */
export function useMakeManual() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({
      task,
      userId,
    }: {
      task: ExecutionTask;
      userId: string;
      name: string;
      /** 'Do it myself': the signed-in person takes it. */
      self?: boolean;
    }) => makeTaskManual(task.id, userId),
    onSuccess: (_result, { task, name, self }) => {
      refresh();
      if (self) {
        toast.success(`${task.code} is now with you`, {
          description: 'Make the change, attach the proof, then mark it as realised.',
        });
        return;
      }
      toast.success(`${task.code} is now with ${name}`, {
        description: 'They were told. It counts as realised only after it is checked.',
      });
    },
    onError: (err) => {
      refresh();
      toast.error(reason(err, "We couldn't give that task to a person. Try again."));
    },
  });
}

export function useAttachEvidence() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ task, kind, file }: { task: ExecutionTask; kind: EvidenceKind; file: File }) =>
      attachEvidence(task.id, { kind, file }),
    onSuccess: (_result, { file }) => {
      refresh();
      toast.success('Proof attached', { description: file.name });
    },
    onError: (err) => toast.error(reason(err, "We couldn't attach that file. Try again.")),
  });
}

/** "Mark as realised": the toast says how much now counts. */
export function useVerifyTask() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (task: ExecutionTask) => verifyTask(task.id),
    onSuccess: (result) => {
      refresh();
      toast.success(result.message);
    },
    onError: (err) => {
      refresh();
      toast.error(reason(err, "We couldn't mark that as realised. Try again."));
    },
  });
}
