import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { ApiError } from '@/api/api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { useCreateReport } from '@/hooks/useReports';
import { newReportSchema, splitEmails, type NewReportValues } from '@/lib/validation/reports';
import { cn } from '@/lib/utils';
import { cronOf, REPORT_FORMATS, REPORT_FREQUENCIES, REPORT_WHATS, suggestedName } from './labels';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Filled in as the first person to send it to. */
  defaultEmail?: string;
}

const DEFAULTS = (email?: string): NewReportValues => ({
  name: suggestedName('SPEND_SUMMARY', 'MONTHLY'),
  what: 'SPEND_SUMMARY',
  frequency: 'MONTHLY',
  recipients: email ?? '',
  format: 'PDF',
});

/** "+ New report": name, what, how often, send to, format → "Create report". */
export function NewReportDialog({ open, onOpenChange, defaultEmail }: Props) {
  const create = useCreateReport();
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    setError,
    control,
    formState: { errors, dirtyFields },
  } = useForm<NewReportValues>({
    resolver: zodResolver(newReportSchema),
    defaultValues: DEFAULTS(defaultEmail),
  });

  // The name follows "What" and "How often" until the person types their own (typing marks it dirty;
  // setValue below does not, and reset() on open clears it)
  const what = useWatch({ control, name: 'what' });
  const frequency = useWatch({ control, name: 'frequency' });
  const nameEdited = dirtyFields.name === true;
  useEffect(() => {
    if (!nameEdited && what && frequency) setValue('name', suggestedName(what, frequency));
  }, [nameEdited, what, frequency, setValue]);

  // A fresh form each time it opens
  useEffect(() => {
    if (open) {
      reset(DEFAULTS(defaultEmail));
      create.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the dialog opens
  }, [open]);

  const submit = handleSubmit((v) =>
    create.mutate(
      // Exactly the five fields the server's strict validator takes
      {
        name: v.name.trim(),
        what: v.what,
        cron: cronOf(v.frequency),
        recipients: splitEmails(v.recipients),
        format: v.format,
      },
      { onSuccess: () => onOpenChange(false) },
    ),
  );

  // A 400 names the field: show it under that field
  useEffect(() => {
    const fields = create.error instanceof ApiError ? create.error.fields : undefined;
    if (!fields) return;
    if (fields.name) setError('name', { message: fields.name });
    if (fields.recipients) setError('recipients', { message: fields.recipients });
  }, [create.error, setError]);

  const serverError =
    create.error instanceof ApiError && create.error.status < 500
      ? create.error.message
      : create.error
        ? "We couldn't create the report. Try again."
        : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[480px]">
        <form onSubmit={(e) => void submit(e)} noValidate>
          <DialogTitle className="font-heading text-xl font-semibold">New report</DialogTitle>
          <DialogDescription className="mt-1 text-muted-foreground">
            SpendWise makes it and emails it for you, on the schedule you choose.
          </DialogDescription>

          <div className="mt-5 grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="report-what">What</Label>
              <NativeSelect
                id="report-what"
                aria-invalid={!!errors.what}
                aria-describedby={errors.what ? 'report-what-error' : undefined}
                {...register('what')}
              >
                {REPORT_WHATS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </NativeSelect>
              {errors.what && (
                <p id="report-what-error" className="text-xs font-medium text-danger">
                  {errors.what.message}
                </p>
              )}
            </div>

            <div className="grid gap-2">
              <Label htmlFor="report-frequency">How often</Label>
              <NativeSelect
                id="report-frequency"
                aria-invalid={!!errors.frequency}
                aria-describedby={errors.frequency ? 'report-frequency-error' : undefined}
                {...register('frequency')}
              >
                {REPORT_FREQUENCIES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </NativeSelect>
              {errors.frequency && (
                <p id="report-frequency-error" className="text-xs font-medium text-danger">
                  {errors.frequency.message}
                </p>
              )}
            </div>

            <div className="grid gap-2">
              <Label htmlFor="report-name">Name</Label>
              <Input
                id="report-name"
                maxLength={120}
                className="h-10"
                aria-invalid={!!errors.name}
                aria-describedby={errors.name ? 'report-name-error' : undefined}
                {...register('name')}
              />
              {errors.name && (
                <p id="report-name-error" className="text-xs font-medium text-danger">
                  {errors.name.message}
                </p>
              )}
            </div>

            <div className="grid gap-2">
              <Label htmlFor="report-recipients">Send to</Label>
              <Textarea
                id="report-recipients"
                rows={2}
                placeholder="finance@acme.example, cfo@acme.example"
                aria-invalid={!!errors.recipients}
                aria-describedby={
                  errors.recipients ? 'report-recipients-error' : 'report-recipients-hint'
                }
                {...register('recipients')}
              />
              {errors.recipients ? (
                <p id="report-recipients-error" className="text-xs font-medium text-danger">
                  {errors.recipients.message}
                </p>
              ) : (
                <p id="report-recipients-hint" className="text-xs text-muted-foreground">
                  Email addresses, separated by commas.
                </p>
              )}
            </div>

            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-semibold">Format</legend>
              <div className="flex flex-wrap gap-2">
                {REPORT_FORMATS.map((f) => (
                  <label
                    key={f.value}
                    className={cn(
                      'inline-flex h-10 cursor-pointer items-center gap-2 rounded-control border border-input px-3 text-sm font-medium',
                      'has-[:checked]:border-primary has-[:checked]:bg-[#faf6f5] has-[:checked]:text-[#5a3a3a]',
                      'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                    )}
                  >
                    <input
                      type="radio"
                      value={f.value}
                      className="size-4 accent-[#6e4848]"
                      {...register('format')}
                    />
                    {f.label}
                  </label>
                ))}
              </div>
              {errors.format && (
                <p className="text-xs font-medium text-danger">{errors.format.message}</p>
              )}
            </fieldset>
          </div>

          {serverError && (
            <p
              role="alert"
              className="mt-4 rounded-control bg-danger-soft px-3 py-2.5 text-sm font-medium text-danger"
            >
              {serverError}
            </p>
          )}

          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? 'Creating…' : 'Create report'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
