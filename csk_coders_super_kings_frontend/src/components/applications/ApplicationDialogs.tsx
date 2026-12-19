import { zodResolver } from '@hookform/resolvers/zod';
import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { ApiError } from '@/api/api';
import type { Application, ApplicationOptions } from '@/api/applications';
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
import {
  useApproveApplication,
  useAskOwner,
  useCreateApplication,
  useFlagApplication,
} from '@/hooks/useApplications';
import { formatDate } from '@/lib/formatDate';
import { formatLakhShort } from '@/lib/formatINR';
import {
  addApplicationSchema,
  approveSchema,
  askOwnerSchema,
  blockSchema,
  toNumber,
  type AddApplicationValues,
  type ApproveValues,
  type AskOwnerValues,
  type BlockValues,
} from '@/lib/validation/applications';

export function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`${id}-error`} className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** What the server said, in its own words when it gave some. */
export function ServerError({ error, fallback }: { error: unknown; fallback: string }) {
  if (!error) return null;
  const message = error instanceof ApiError && error.status < 500 ? error.message : fallback;
  return (
    <p
      role="alert"
      className="mt-4 rounded-control bg-danger-soft px-3 py-2.5 text-sm font-medium text-danger"
    >
      {message}
    </p>
  );
}

export function Footer({
  pending,
  submit,
  pendingLabel,
}: {
  pending: boolean;
  submit: string;
  pendingLabel: string;
}) {
  return (
    <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
      <DialogClose asChild>
        <Button type="button" variant="outline" disabled={pending}>
          Cancel
        </Button>
      </DialogClose>
      <Button type="submit" disabled={pending}>
        {pending ? pendingLabel : submit}
      </Button>
    </div>
  );
}

type OwnerSelectProps = {
  id: string;
  options: ApplicationOptions | undefined;
  invalid: boolean;
} & ComponentPropsWithoutRef<'select'>;

/** A company member to own or review an app. Forwards the ref so react-hook-form can read it. */
const OwnerSelect = forwardRef<HTMLSelectElement, OwnerSelectProps>(function OwnerSelect(
  { id, options, invalid, ...rest },
  ref,
) {
  return (
    <NativeSelect
      ref={ref}
      id={id}
      aria-invalid={invalid}
      aria-describedby={invalid ? `${id}-error` : undefined}
      {...rest}
    >
      <option value="">{options ? 'Choose a person' : 'Loading people…'}</option>
      {options?.owners.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </NativeSelect>
  );
});

interface DialogProps {
  app: Application | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: ApplicationOptions | undefined;
}

// ---------------------------------------------------------------------------------------------
// Approve
// ---------------------------------------------------------------------------------------------

function ApproveForm({
  app,
  options,
  onDone,
}: {
  app: Application;
  options: ApplicationOptions | undefined;
  onDone: () => void;
}) {
  const approve = useApproveApplication();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ApproveValues>({
    resolver: zodResolver(approveSchema),
    defaultValues: {
      ownerUserId: app.owner?.id ?? '',
      plan: '',
      seats: app.users > 0 ? String(app.users) : '',
      yearlyCost: app.yearlySpend.value > 0 ? String(app.yearlySpend.value) : '',
    },
  });
  const submit = handleSubmit((v) =>
    approve.mutate(
      {
        id: app.id,
        input: {
          ownerUserId: v.ownerUserId,
          plan: v.plan || undefined,
          seats: toNumber(v.seats),
          yearlyCost: toNumber(v.yearlyCost),
        },
      },
      { onSuccess: onDone },
    ),
  );
  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <DialogTitle className="font-heading text-xl font-semibold">Approve {app.name}</DialogTitle>
      <DialogDescription className="mt-1 text-muted-foreground">
        {app.name} moves to Subscriptions with the owner you choose. They decide on seats and
        renewals from now on.
      </DialogDescription>
      <div className="mt-5 grid gap-4">
        <Field id="approve-owner" label="Owner" error={errors.ownerUserId?.message}>
          <OwnerSelect
            id="approve-owner"
            options={options}
            invalid={!!errors.ownerUserId}
            {...register('ownerUserId')}
          />
        </Field>
        <Field id="approve-plan" label="Plan (optional)" error={errors.plan?.message}>
          <Input id="approve-plan" placeholder="e.g. Business" {...register('plan')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="approve-seats"
            label="Seats"
            error={errors.seats?.message}
            hint={`${app.users.toLocaleString('en-IN')} people use it now`}
          >
            <Input
              id="approve-seats"
              inputMode="numeric"
              aria-invalid={!!errors.seats}
              {...register('seats')}
            />
          </Field>
          <Field id="approve-cost" label="Yearly cost (₹)" error={errors.yearlyCost?.message}>
            <Input
              id="approve-cost"
              inputMode="decimal"
              aria-invalid={!!errors.yearlyCost}
              {...register('yearlyCost')}
            />
          </Field>
        </div>
      </div>
      <ServerError error={approve.error} fallback="We couldn't approve it. Try again." />
      <Footer pending={approve.isPending} submit="Approve" pendingLabel="Approving…" />
    </form>
  );
}

export function ApproveDialog({ app, open, onOpenChange, options }: DialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {app && (
          <ApproveForm
            key={app.id}
            app={app}
            options={options}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------
// Block or replace
// ---------------------------------------------------------------------------------------------

function BlockForm({
  app,
  options,
  onDone,
  replace,
}: {
  app: Application;
  options: ApplicationOptions | undefined;
  onDone: () => void;
  replace: boolean;
}) {
  const flag = useFlagApplication();
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<BlockValues>({
    resolver: zodResolver(blockSchema),
    defaultValues: {
      action: replace && app.alternative ? 'REPLACE' : 'BLOCK',
      alternativeAppId: app.alternative?.id ?? '',
      note: '',
    },
  });
  const action = watch('action');
  const altId = watch('alternativeAppId');
  const alternativeName =
    options?.alternatives.find((a) => a.id === altId)?.name ?? app.alternative?.name;
  const submit = handleSubmit((v) =>
    flag.mutate(
      {
        id: app.id,
        input: {
          action: v.action,
          alternativeAppId: v.action === 'REPLACE' ? v.alternativeAppId : undefined,
          note: v.note || undefined,
        },
        alternativeName: v.action === 'REPLACE' ? alternativeName : undefined,
      },
      { onSuccess: onDone },
    ),
  );
  const people = app.users;
  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <DialogTitle className="font-heading text-xl font-semibold">
        Block or replace {app.name}
      </DialogTitle>
      <DialogDescription className="mt-1 text-muted-foreground">
        Tell the people who use it to stop, or to move their work to an app the company already pays
        for.
      </DialogDescription>
      <fieldset className="mt-5 grid gap-2">
        <legend className="mb-1 text-sm font-medium">What should happen?</legend>
        {(
          [
            ['REPLACE', 'Replace it with an approved app'],
            ['BLOCK', 'Block it'],
          ] as const
        ).map(([value, label]) => (
          <label
            key={value}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control border border-border px-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
          >
            <input
              type="radio"
              value={value}
              className="size-4 accent-primary"
              {...register('action')}
            />
            <span className="text-sm">{label}</span>
          </label>
        ))}
      </fieldset>
      {action === 'REPLACE' && (
        <div className="mt-4">
          <Field
            id="block-alternative"
            label="Move people to"
            error={errors.alternativeAppId?.message}
          >
            <NativeSelect
              id="block-alternative"
              aria-invalid={!!errors.alternativeAppId}
              {...register('alternativeAppId')}
            >
              <option value="">{options ? 'Choose an approved app' : 'Loading apps…'}</option>
              {app.alternative && !options && (
                <option value={app.alternative.id}>{app.alternative.name}</option>
              )}
              {options?.alternatives.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
      )}
      <div className="mt-4">
        <Field id="block-note" label="Note to them (optional)" error={errors.note?.message}>
          <Textarea
            id="block-note"
            rows={2}
            placeholder="e.g. Your pages are being moved by IT this week."
            {...register('note')}
          />
        </Field>
      </div>
      <ul className="mt-4 grid gap-1 rounded-control bg-background px-3 py-2.5 text-sm">
        <li>
          We'll tell the {people.toLocaleString('en-IN')} {people === 1 ? 'person' : 'people'} who
          use {app.name}.
        </li>
        {action === 'REPLACE' && app.yearlySpend.value > 0 && (
          <li>A savings idea of {formatLakhShort(app.yearlySpend.value)} will be added.</li>
        )}
      </ul>
      <ServerError error={flag.error} fallback="We couldn't save that. Try again." />
      <Footer
        pending={flag.isPending}
        submit={
          action === 'REPLACE'
            ? `Move people${alternativeName ? ` to ${alternativeName}` : ''}`
            : `Block ${app.name}`
        }
        pendingLabel="Saving…"
      />
    </form>
  );
}

export function BlockOrReplaceDialog({
  app,
  open,
  onOpenChange,
  options,
  replace = false,
}: DialogProps & { replace?: boolean }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {app && (
          <BlockForm
            key={`${app.id}-${replace}`}
            app={app}
            options={options}
            replace={replace}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------
// Ask an owner
// ---------------------------------------------------------------------------------------------

function AskOwnerForm({
  app,
  options,
  onDone,
}: {
  app: Application;
  options: ApplicationOptions | undefined;
  onDone: () => void;
}) {
  const ask = useAskOwner();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<AskOwnerValues>({
    resolver: zodResolver(askOwnerSchema),
    defaultValues: { ownerUserId: '', note: '' },
  });
  const submit = handleSubmit((v) =>
    ask.mutate(
      { id: app.id, ownerUserId: v.ownerUserId, note: v.note || undefined },
      { onSuccess: onDone },
    ),
  );
  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <DialogTitle className="font-heading text-xl font-semibold">
        Ask an owner about {app.name}
      </DialogTitle>
      <DialogDescription className="mt-1 text-muted-foreground">
        They get a notification and decide whether the company should approve it.
      </DialogDescription>
      <div className="mt-5 grid gap-4">
        <Field id="ask-owner" label="Who should decide?" error={errors.ownerUserId?.message}>
          <OwnerSelect
            id="ask-owner"
            options={options}
            invalid={!!errors.ownerUserId}
            {...register('ownerUserId')}
          />
        </Field>
        <Field id="ask-note" label="Note (optional)" error={errors.note?.message}>
          <Textarea
            id="ask-note"
            rows={2}
            placeholder="e.g. The writing team uses it every day."
            {...register('note')}
          />
        </Field>
      </div>
      <ServerError error={ask.error} fallback="We couldn't send that. Try again." />
      <Footer pending={ask.isPending} submit="Ask them" pendingLabel="Sending…" />
    </form>
  );
}

export function AskOwnerDialog({ app, open, onOpenChange, options }: DialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {app && (
          <AskOwnerForm
            key={app.id}
            app={app}
            options={options}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------
// Decide (an app someone asked to approve)
// ---------------------------------------------------------------------------------------------

export function DecideDialog({
  app,
  open,
  onOpenChange,
  onChoose,
}: Omit<DialogProps, 'options'> & { onChoose: (choice: 'approve' | 'block') => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {app && (
          <>
            <DialogTitle className="font-heading text-xl font-semibold">
              Decide on {app.name}
            </DialogTitle>
            <DialogDescription className="mt-1 text-muted-foreground">
              {app.requestedBy ?? app.owner?.name ?? 'Someone'} asked for {app.name} to be approved
              {app.reviewRequestedAt ? ` on ${formatDate(app.reviewRequestedAt.slice(0, 10))}` : ''}
              . {app.users.toLocaleString('en-IN')} {app.users === 1 ? 'person uses' : 'people use'}{' '}
              it
              {app.yearlySpend.value > 0
                ? `, ${formatLakhShort(app.yearlySpend.value)} a year`
                : ''}
              .
            </DialogDescription>
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => onChoose('block')}>
                Block or replace
              </Button>
              <Button onClick={() => onChoose('approve')}>Approve</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------
// Add an app
// ---------------------------------------------------------------------------------------------

function AddForm({
  options,
  onDone,
}: {
  options: ApplicationOptions | undefined;
  onDone: () => void;
}) {
  const create = useCreateApplication();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<AddApplicationValues>({
    resolver: zodResolver(addApplicationSchema),
    defaultValues: { name: '', category: '', ownerUserId: '', plan: '', seats: '', yearlyCost: '' },
  });
  const submit = handleSubmit((v) =>
    create.mutate(
      {
        name: v.name,
        category: v.category || undefined,
        ownerUserId: v.ownerUserId,
        plan: v.plan || undefined,
        seats: toNumber(v.seats),
        yearlyCost: toNumber(v.yearlyCost),
      },
      { onSuccess: onDone },
    ),
  );
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex h-full flex-col">
      <DialogTitle className="font-heading text-xl font-semibold">Add an app</DialogTitle>
      <DialogDescription className="mt-1 text-muted-foreground">
        An app the company already buys that isn't in the list. It's added as approved, with its
        subscription.
      </DialogDescription>
      <div className="mt-5 grid gap-4">
        <Field id="add-name" label="App name" error={errors.name?.message}>
          <Input id="add-name" aria-invalid={!!errors.name} {...register('name')} />
        </Field>
        <Field id="add-category" label="Category (optional)" error={errors.category?.message}>
          <Input id="add-category" placeholder="e.g. Design" {...register('category')} />
        </Field>
        <Field id="add-owner" label="Owner" error={errors.ownerUserId?.message}>
          <OwnerSelect
            id="add-owner"
            options={options}
            invalid={!!errors.ownerUserId}
            {...register('ownerUserId')}
          />
        </Field>
        <Field id="add-plan" label="Plan (optional)" error={errors.plan?.message}>
          <Input id="add-plan" placeholder="e.g. Business" {...register('plan')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="add-seats" label="Seats (optional)" error={errors.seats?.message}>
            <Input
              id="add-seats"
              inputMode="numeric"
              aria-invalid={!!errors.seats}
              {...register('seats')}
            />
          </Field>
          <Field id="add-cost" label="Yearly cost (₹, optional)" error={errors.yearlyCost?.message}>
            <Input
              id="add-cost"
              inputMode="decimal"
              aria-invalid={!!errors.yearlyCost}
              {...register('yearlyCost')}
            />
          </Field>
        </div>
      </div>
      <ServerError error={create.error} fallback="We couldn't add the app. Try again." />
      <Footer pending={create.isPending} submit="Add app" pendingLabel="Adding…" />
    </form>
  );
}

export function AddApplicationDialog({ open, onOpenChange, options }: Omit<DialogProps, 'app'>) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent placement="right" className="overflow-y-auto">
        {open && <AddForm options={options} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}
