import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import {
  createSubscription,
  type NewSubscription,
  type SubscriptionOptions,
} from '@/api/subscriptions';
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
import { useSession } from '@/hooks/useSession';
import { subscriptionKeys } from '@/hooks/useSubscriptions';
import { MAX_CONTRACT_BYTES, newAppSchema, type NewAppValues } from '@/lib/validation/newApp';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: SubscriptionOptions | undefined;
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** "+ Add an app": a side sheet with the form. */
export function AddAppSheet({ open, onOpenChange, options }: Props) {
  const { companyId } = useSession();
  const queryClient = useQueryClient();
  const [contract, setContract] = useState<File | null>(null);
  const [contractError, setContractError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<NewAppValues>({
    resolver: zodResolver(newAppSchema),
    defaultValues: {
      name: '',
      vendor: '',
      plan: '',
      seatsPaid: '',
      price: '',
      billingCycle: 'yearly',
      renewsOn: '',
      ownerId: '',
      department: '',
    },
  });

  const create = useMutation({
    mutationFn: ({ values, file }: { values: NewSubscription; file: File | null }) =>
      createSubscription(values, file),
    onSuccess: (app) => {
      void queryClient.invalidateQueries({ queryKey: subscriptionKeys.all(companyId) });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast.success(`${app.name} was added`);
      reset();
      setContract(null);
      onOpenChange(false);
    },
  });

  const onFile = (file: File | undefined) => {
    setContractError(null);
    if (!file) return setContract(null);
    if (file.size > MAX_CONTRACT_BYTES) {
      setContract(null);
      return setContractError('That file is over 10 MB. Choose a smaller one.');
    }
    setContract(file);
  };

  const onSubmit = (v: NewAppValues) =>
    create.mutate({
      values: { ...v, seatsPaid: Number(v.seatsPaid), price: Number(v.price) },
      file: contract,
    });

  const err = (key: keyof NewAppValues) => errors[key]?.message;
  const invalid = (key: keyof NewAppValues) => (errors[key] ? true : undefined);

  return (
    <Dialog open={open} onOpenChange={(next) => !create.isPending && onOpenChange(next)}>
      <DialogContent placement="right" className="p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <DialogTitle className="font-heading text-xl font-semibold">Add an app</DialogTitle>
            <DialogDescription className="mt-1 text-muted-foreground">
              Tell us what you pay for. Usage appears after the next sync.
            </DialogDescription>
          </div>
          <DialogClose
            aria-label="Close"
            className="rounded-sm p-1 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-5" aria-hidden="true" />
          </DialogClose>
        </div>

        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="mt-5 grid gap-4"
          aria-busy={create.isPending}
        >
          <Field id="app-name" label="App" error={err('name')}>
            <Input
              id="app-name"
              placeholder="e.g. Slack"
              aria-invalid={invalid('name')}
              aria-describedby={err('name') ? 'app-name-error' : undefined}
              {...register('name')}
            />
          </Field>
          <Field id="app-vendor" label="Vendor" error={err('vendor')}>
            <Input
              id="app-vendor"
              placeholder="e.g. Salesforce"
              aria-invalid={invalid('vendor')}
              aria-describedby={err('vendor') ? 'app-vendor-error' : undefined}
              {...register('vendor')}
            />
          </Field>
          <Field id="app-plan" label="Plan" error={err('plan')}>
            <Input
              id="app-plan"
              placeholder="e.g. Business"
              aria-invalid={invalid('plan')}
              aria-describedby={err('plan') ? 'app-plan-error' : undefined}
              {...register('plan')}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="app-seats" label="Seats you pay for" error={err('seatsPaid')}>
              <Input
                id="app-seats"
                inputMode="numeric"
                aria-invalid={invalid('seatsPaid')}
                aria-describedby={err('seatsPaid') ? 'app-seats-error' : undefined}
                {...register('seatsPaid')}
              />
            </Field>
            <Field id="app-price" label="Price (₹)" error={err('price')}>
              <Input
                id="app-price"
                inputMode="decimal"
                aria-invalid={invalid('price')}
                aria-describedby={err('price') ? 'app-price-error' : undefined}
                {...register('price')}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="app-cycle" label="Billing cycle">
              <NativeSelect id="app-cycle" {...register('billingCycle')}>
                <option value="yearly">Yearly</option>
                <option value="monthly">Monthly</option>
              </NativeSelect>
            </Field>
            <Field id="app-renews" label="Renewal date" error={err('renewsOn')}>
              <Input
                id="app-renews"
                type="date"
                aria-invalid={invalid('renewsOn')}
                aria-describedby={err('renewsOn') ? 'app-renews-error' : undefined}
                {...register('renewsOn')}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="app-owner" label="Owner" error={err('ownerId')}>
              <NativeSelect
                id="app-owner"
                aria-invalid={invalid('ownerId')}
                aria-describedby={err('ownerId') ? 'app-owner-error' : undefined}
                {...register('ownerId')}
              >
                <option value="">Choose an owner</option>
                {options?.owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="app-dept" label="Department" error={err('department')}>
              <NativeSelect
                id="app-dept"
                aria-invalid={invalid('department')}
                aria-describedby={err('department') ? 'app-dept-error' : undefined}
                {...register('department')}
              >
                <option value="">Choose a department</option>
                {options?.departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <Field id="app-contract" label="Contract (optional)" error={contractError ?? undefined}>
            <input
              id="app-contract"
              type="file"
              accept=".pdf,.doc,.docx"
              onChange={(e) => onFile(e.target.files?.[0])}
              aria-describedby={contractError ? 'app-contract-error' : 'app-contract-hint'}
              className="block w-full text-sm file:mr-3 file:h-10 file:cursor-pointer file:rounded-control file:border file:border-border file:bg-card file:px-3 file:text-sm file:font-medium hover:file:bg-background"
            />
            <p id="app-contract-hint" className="text-xs text-muted-foreground">
              PDF or Word, up to 10 MB.{contract && ` Selected: ${contract.name}`}
            </p>
          </Field>

          {create.isError && (
            <p
              role="alert"
              className="rounded-control bg-danger-soft px-3 py-2.5 text-sm font-medium text-danger"
            >
              We couldn't add the app. Check your connection and try again.
            </p>
          )}

          <div className="mt-1 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={create.isPending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? (
                <>
                  <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  Adding…
                </>
              ) : (
                'Add app'
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
