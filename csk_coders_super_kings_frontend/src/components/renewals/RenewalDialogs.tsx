import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { ApiError } from '@/api/api';
import type { DecisionInput, RenewalChoice, RenewalItem } from '@/api/renewals';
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
import { Textarea } from '@/components/ui/textarea';
import { formatDate, formatDayMonth } from '@/lib/formatDate';
import { formatINR, formatLakhShort } from '@/lib/formatINR';
import { paths } from '@/lib/paths';
import { cn } from '@/lib/utils';
import { decidedText } from './RenewalList';

const NOTE_MAX = 500;

/** "Renews 3 Jan 2027 · notice date tomorrow, 4 Dec · ₹2.7 L a year · 37% of seats used" */
export function summaryLine(item: RenewalItem): string {
  const day = formatDayMonth(item.noticeDate);
  const notice = item.noticePassed
    ? `notice date passed on ${day}`
    : item.daysToNotice === 0
      ? `notice date today, ${day}`
      : item.daysToNotice === 1
        ? `notice date tomorrow, ${day}`
        : `notice date ${day} (in ${item.daysToNotice} days)`;
  return [
    `Renews ${formatDate(item.renewalDate)}`,
    notice,
    `${formatLakhShort(item.yearlyCost.value)} a year`,
    item.usePct === null ? null : `${item.usePct}% of seats used`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Which choice the dialog starts on: what we suggest, or Renew once the notice date has passed. */
function defaultChoice(item: RenewalItem): RenewalChoice {
  if (item.noticePassed) return 'RENEW';
  if (item.suggestion.choice === 'CANCEL') return 'CANCEL';
  if (item.suggestion.choice === 'RENEW') return 'RENEW';
  return 'CHANGE';
}

function schemaFor(item: RenewalItem) {
  const needSeats = item.suggestion.choice === 'RENEW_FEWER';
  return z
    .object({
      choice: z.enum(['RENEW', 'CHANGE', 'CANCEL']),
      seats: z.string(),
      note: z.string().max(NOTE_MAX, `Use at most ${NOTE_MAX} characters`),
    })
    .superRefine((v, ctx) => {
      if (v.choice !== 'CHANGE') return;
      const raw = v.seats.trim();
      if (raw === '') {
        if (needSeats)
          ctx.addIssue({
            code: 'custom',
            path: ['seats'],
            message: 'Choose how many seats to keep',
          });
        return;
      }
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1) {
        ctx.addIssue({
          code: 'custom',
          path: ['seats'],
          message: 'Use a whole number of 1 or more',
        });
      } else if (item.kind === 'APP' && n > item.seatsPaid) {
        ctx.addIssue({
          code: 'custom',
          path: ['seats'],
          message: `${item.app} has ${item.seatsPaid.toLocaleString('en-IN')} seats; choose that many or fewer`,
        });
      }
    });
}
type Values = z.infer<ReturnType<typeof schemaFor>>;

function ServerError({ error }: { error: unknown }) {
  if (!error) return null;
  const message =
    error instanceof ApiError && error.status < 500
      ? error.message
      : "We couldn't save that. Try again.";
  return (
    <p
      role="alert"
      className="mt-4 rounded-control bg-danger-soft px-3 py-2.5 text-sm font-medium text-danger"
    >
      {message}
    </p>
  );
}

function DecideForm({
  item,
  pending,
  error,
  onSubmit,
}: {
  item: RenewalItem;
  pending: boolean;
  error: unknown;
  onSubmit: (input: DecisionInput) => void;
}) {
  const schema = useMemo(() => schemaFor(item), [item]);
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      choice: defaultChoice(item),
      seats: item.suggestion.seats ? String(item.suggestion.seats) : '',
      note: '',
    },
  });
  const choice = useWatch({ control, name: 'choice' });
  const seatsRaw = useWatch({ control, name: 'seats' });
  const note = useWatch({ control, name: 'note' });

  const seats = Number(seatsRaw);
  const perSeat = item.seatsPaid > 0 ? item.yearlyCost.value / item.seatsPaid : 0;
  const changeSaving =
    seatsRaw.trim() !== '' && Number.isInteger(seats) && seats >= 1 && seats < item.seatsPaid
      ? Math.round((item.seatsPaid - seats) * perSeat)
      : null;

  const options: { value: RenewalChoice; label: string; hint: string }[] = item.noticePassed
    ? [{ value: 'RENEW', label: 'Renew as is', hint: 'Record that you’re happy for it to renew.' }]
    : [
        {
          value: 'RENEW',
          label: 'Renew as is',
          hint: 'Same plan and seats. Nothing goes for approval.',
        },
        {
          value: 'CHANGE',
          label: 'Change',
          hint:
            item.kind === 'APP'
              ? 'Fewer seats or a better price. Goes for approval.'
              : 'Ask for a better price. Goes for approval.',
        },
        {
          value: 'CANCEL',
          label: 'Cancel',
          hint: `Stop it at renewal. Saves ${formatINR(item.yearlyCost.value)} a year. Goes for approval.`,
        },
      ];

  const submitLabel =
    choice === 'RENEW'
      ? 'Renew as is'
      : choice === 'CHANGE'
        ? 'Send change for approval'
        : 'Send cancel for approval';

  const submit = handleSubmit((v) =>
    onSubmit({
      choice: v.choice,
      seats: v.choice === 'CHANGE' && v.seats.trim() !== '' ? Number(v.seats) : undefined,
      note: v.note.trim() || undefined,
    }),
  );

  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <DialogTitle className="font-heading text-xl font-semibold">Decide on {item.app}</DialogTitle>
      <DialogDescription className="mt-1 text-muted-foreground">
        {summaryLine(item)}
      </DialogDescription>

      {item.noticePassed ? (
        <p className="mt-4 rounded-control bg-warning-soft px-3 py-2.5 text-sm">
          The notice date has passed, so it renews automatically. You can record that you’re happy
          to renew.
        </p>
      ) : (
        <div className="mt-4 rounded-control border border-border bg-background px-3 py-2.5 text-sm">
          <p className="font-semibold">
            Suggested: {item.suggestion.label}
            {item.suggestion.seats ? ` (${item.suggestion.seats.toLocaleString('en-IN')})` : ''}
            {item.suggestion.yearlySaving.value > 0
              ? `: saves ${item.suggestion.yearlySaving.formatted} a year`
              : ''}
          </p>
          <p className="mt-0.5 text-muted-foreground">{item.suggestion.reason}</p>
        </div>
      )}

      <fieldset className="mt-5 grid gap-2">
        <legend className="mb-2 text-sm font-semibold">What should happen?</legend>
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              'flex cursor-pointer items-start gap-3 rounded-control border p-3 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2',
              choice === o.value ? 'border-primary bg-primary/5' : 'border-border',
            )}
          >
            <input
              type="radio"
              value={o.value}
              className="mt-1 size-4 accent-[var(--primary)]"
              {...register('choice')}
            />
            <span>
              <span className="block font-medium">{o.label}</span>
              <span className="block text-sm text-muted-foreground">{o.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {choice === 'CHANGE' && item.kind === 'APP' && (
        <div className="mt-4 grid gap-2">
          <Label htmlFor="renewal-seats">Seats to keep</Label>
          <Input
            id="renewal-seats"
            inputMode="numeric"
            aria-invalid={!!errors.seats}
            aria-describedby="renewal-seats-help"
            {...register('seats')}
          />
          <p
            id="renewal-seats-help"
            className={cn(
              'text-xs',
              errors.seats ? 'font-medium text-danger' : 'text-muted-foreground',
            )}
          >
            {errors.seats?.message ??
              (changeSaving !== null
                ? `Of ${item.seatsPaid.toLocaleString('en-IN')} paid · saves ${formatINR(changeSaving)} a year`
                : `Of ${item.seatsPaid.toLocaleString('en-IN')} paid. Leave as is to ask for a better price instead.`)}
          </p>
        </div>
      )}

      <div className="mt-4 grid gap-2">
        <Label htmlFor="renewal-note">Note (optional)</Label>
        <Textarea
          id="renewal-note"
          rows={3}
          maxLength={NOTE_MAX}
          aria-invalid={!!errors.note}
          aria-describedby="renewal-note-count"
          {...register('note')}
        />
        <p
          id="renewal-note-count"
          className={cn(
            'text-xs',
            errors.note ? 'font-medium text-danger' : 'text-muted-foreground',
          )}
        >
          {errors.note?.message ?? `${note.length}/${NOTE_MAX}`}
        </p>
      </div>

      <ServerError error={error} />
      <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={pending}>
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : submitLabel}
        </Button>
      </div>
    </form>
  );
}

/** Decide on a renewal: Renew as is, Change (fewer seats or a better price) or Cancel. */
export function DecideDialog({
  item,
  open,
  onOpenChange,
  pending,
  error,
  onSubmit,
}: {
  item: RenewalItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  error: unknown;
  onSubmit: (input: DecisionInput) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] max-w-[520px] overflow-y-auto">
        {item && (
          <DecideForm
            key={item.id}
            item={item}
            pending={pending}
            error={error}
            onSubmit={onSubmit}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** A renewal's details: what was decided and by whom, or why it renews on its own. */
export function ViewDialog({
  item,
  slug,
  open,
  onOpenChange,
}: {
  item: RenewalItem | null;
  slug: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[480px]">
        {item && (
          <>
            <DialogTitle className="font-heading text-xl font-semibold">{item.app}</DialogTitle>
            <DialogDescription className="mt-1 text-muted-foreground">
              {summaryLine(item)}
            </DialogDescription>
            <dl className="mt-5 grid gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">Status</dt>
                <dd className="font-medium">{item.statusLabel}</dd>
              </div>
              {item.decision && (
                <div>
                  <dt className="text-muted-foreground">Decision</dt>
                  <dd className="font-medium">{decidedText(item)}</dd>
                </div>
              )}
              {item.decision?.note && (
                <div>
                  <dt className="text-muted-foreground">Note</dt>
                  <dd className="whitespace-pre-line">{item.decision.note}</dd>
                </div>
              )}
              {!item.decision && (
                <div>
                  <dt className="text-muted-foreground">Suggested</dt>
                  <dd>
                    <span className="font-medium">{item.suggestion.label}</span> ·{' '}
                    {item.suggestion.reason}
                  </dd>
                </div>
              )}
              {item.owner && (
                <div>
                  <dt className="text-muted-foreground">Owner</dt>
                  <dd>{item.owner.name}</dd>
                </div>
              )}
            </dl>
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              {item.approval && (
                <Button asChild variant="outline">
                  <Link
                    to={paths.companyPage(
                      slug,
                      `approvals?id=${encodeURIComponent(item.approval.ref)}`,
                    )}
                  >
                    See {item.approval.ref}
                  </Link>
                </Button>
              )}
              <DialogClose asChild>
                <Button type="button">Close</Button>
              </DialogClose>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
