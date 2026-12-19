import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { PAUSE_REASON_MAX, PAUSE_REASON_MIN, type PlatformCompany } from '@/api/platform';
import { Field, Footer, ServerError } from '@/components/applications/ApplicationDialogs';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { usePauseCompany, useResumeCompany } from '@/hooks/usePlatform';

export type StatusChange = { company: PlatformCompany; action: 'pause' | 'resume' };

const reasonSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(PAUSE_REASON_MIN, `Give a reason of at least ${PAUSE_REASON_MIN} characters`)
    .max(PAUSE_REASON_MAX, `Keep the reason under ${PAUSE_REASON_MAX} characters`),
});
type ReasonValues = z.infer<typeof reasonSchema>;

function ReasonForm({ change, onDone }: { change: StatusChange; onDone: () => void }) {
  const pause = usePauseCompany();
  const resume = useResumeCompany();
  const mutation = change.action === 'pause' ? pause : resume;
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<ReasonValues>({ resolver: zodResolver(reasonSchema), defaultValues: { reason: '' } });
  const length = watch('reason').trim().length;

  const submit = handleSubmit(({ reason }) =>
    mutation.mutate({ company: change.company, reason }, { onSuccess: onDone }),
  );
  const pausing = change.action === 'pause';

  return (
    <form onSubmit={submit} noValidate className="mt-4">
      <Field
        id="status-reason"
        label="Reason"
        error={errors.reason?.message}
        hint={
          pausing
            ? "The company's owners see this reason."
            : 'Saved with the change and sent to the owners.'
        }
      >
        <Textarea
          id="status-reason"
          rows={4}
          maxLength={PAUSE_REASON_MAX}
          aria-invalid={Boolean(errors.reason)}
          aria-describedby={errors.reason ? 'status-reason-error' : 'status-reason-count'}
          {...register('reason')}
        />
      </Field>
      <p id="status-reason-count" className="mt-1 text-right text-xs text-[#6B5F60] tabular-nums">
        {length}/{PAUSE_REASON_MAX}
      </p>
      <ServerError error={mutation.error} fallback="We couldn't save that. Try again." />
      <Footer
        pending={mutation.isPending}
        submit={pausing ? 'Pause company' : 'Resume company'}
        pendingLabel={pausing ? 'Pausing…' : 'Resuming…'}
      />
    </form>
  );
}

/** Pause or resume a company; both need a reason (10 to 500 characters). */
export function PauseDialog({
  change,
  onClose,
}: {
  change: StatusChange | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={change !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {change && (
          <>
            <DialogTitle className="font-heading text-lg font-semibold">
              {change.action === 'pause'
                ? `Pause ${change.company.name}?`
                : `Resume ${change.company.name}?`}
            </DialogTitle>
            <DialogDescription className="mt-1 text-sm text-[#6B5F60]">
              {change.action === 'pause'
                ? "Its people can't open the company until you resume it. We'll tell its owners why."
                : 'Its people can open the company again straight away.'}
            </DialogDescription>
            <ReasonForm
              key={`${change.company.id}-${change.action}`}
              change={change}
              onDone={onClose}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
