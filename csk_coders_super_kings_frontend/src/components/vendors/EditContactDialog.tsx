import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import type { VendorDetail, VendorUpdate } from '@/api/vendors';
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
import { useUpdateVendor } from '@/hooks/useVendors';
import { failureText } from './vendorFormat';

const optional = (schema: z.ZodString) => z.union([z.literal(''), schema]);

const schema = z
  .object({
    name: z.string().trim().max(120, 'Keep the name under 120 characters'),
    email: optional(z.string().trim().email('Enter a valid email')),
    phone: optional(
      z
        .string()
        .trim()
        .regex(/^[+()\d\s-]{6,30}$/, 'Enter a valid phone number'),
    ),
    notes: z.string().trim().max(2000, 'Keep notes under 2,000 characters'),
  })
  .refine((v) => v.name !== '' || (v.email === '' && v.phone === ''), {
    path: ['name'],
    message: 'Add a name for this contact',
  });
type Values = z.infer<typeof schema>;

const toValues = (v: VendorDetail): Values => ({
  name: v.accountManager?.name ?? '',
  email: v.accountManager?.email ?? '',
  phone: v.accountManager?.phone ?? '',
  notes: v.notes ?? '',
});

const toUpdate = (v: Values): VendorUpdate => ({
  accountManager: v.name ? { name: v.name, email: v.email || null, phone: v.phone || null } : null,
  notes: v.notes || null,
});

interface Props {
  vendor: VendorDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Account manager and notes. Saving shows a toast with Undo. */
export function EditContactDialog({ vendor, open, onOpenChange }: Props) {
  const update = useUpdateVendor(vendor.id);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(vendor) });

  useEffect(() => {
    if (open) reset(toValues(vendor));
  }, [open, vendor, reset]);

  const onSubmit = handleSubmit((values) => {
    const before = toUpdate(toValues(vendor));
    update.mutate(toUpdate(values), {
      onSuccess: () => {
        onOpenChange(false);
        toast.success(`Contact saved for ${vendor.name}`, {
          action: {
            label: 'Undo',
            onClick: () =>
              update.mutate(before, {
                onSuccess: () => toast.success('Change undone'),
                onError: (e) => toast.error(failureText(e)),
              }),
          },
        });
      },
      onError: (e) => toast.error(failureText(e, "We couldn't save the contact. Try again.")),
    });
  });

  const field = (id: keyof Values, label: string, input: ReactNode) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`vendor-${id}`}>{label}</Label>
      {input}
      {errors[id] && (
        <p id={`vendor-${id}-error`} className="text-xs text-danger">
          {errors[id]?.message}
        </p>
      )}
    </div>
  );
  const aria = (id: keyof Values) => ({
    id: `vendor-${id}`,
    'aria-invalid': errors[id] ? true : undefined,
    'aria-describedby': errors[id] ? `vendor-${id}-error` : undefined,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogTitle className="font-heading text-lg font-semibold">
          Contact at {vendor.name}
        </DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          Who you talk to about renewals and pricing.
        </DialogDescription>
        <form onSubmit={(e) => void onSubmit(e)} className="mt-4 grid gap-4" noValidate>
          {field(
            'name',
            'Account manager',
            <Input {...aria('name')} autoComplete="off" {...register('name')} />,
          )}
          {field(
            'email',
            'Email',
            <Input {...aria('email')} type="email" autoComplete="off" {...register('email')} />,
          )}
          {field(
            'phone',
            'Phone',
            <Input {...aria('phone')} type="tel" autoComplete="off" {...register('phone')} />,
          )}
          {field(
            'notes',
            'Notes',
            <textarea
              {...aria('notes')}
              rows={3}
              className="w-full rounded-control border border-input bg-card px-3 py-2 text-base focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 aria-[invalid=true]:border-danger sm:text-sm"
              {...register('notes')}
            />,
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? 'Saving…' : 'Save contact'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
