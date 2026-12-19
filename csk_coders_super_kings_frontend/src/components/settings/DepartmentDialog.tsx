import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import type { Department, DepartmentInput, Member } from '@/api/settings';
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
import { settingsErrorText } from '@/hooks/useCompanySettings';
import { ApiError } from '@/api/api';
import {
  departmentSchema,
  type DepartmentFormInput,
  type DepartmentFormValues,
} from '@/lib/validation/settings';

interface DepartmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null adds a new department. */
  editing: Department | null;
  departments: readonly Department[];
  /** People who can head a department (active members). */
  heads: readonly Member[];
  busy: boolean;
  /** Resolves when saved; a refusal comes back as an error to show in the form. */
  onSave: (input: DepartmentInput) => Promise<unknown>;
}

/** Add or edit a department: name, cost centre and head. People and spend come from your data. */
export function DepartmentDialog({ open, onOpenChange, busy, ...rest }: DepartmentDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent>
        <DialogTitle className="font-heading text-xl font-semibold">
          {rest.editing ? `Edit ${rest.editing.name}` : 'Add department'}
        </DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          People and yearly spend are worked out from your people and subscriptions.
        </DialogDescription>
        {open && <DepartmentForm {...rest} busy={busy} />}
      </DialogContent>
    </Dialog>
  );
}

function DepartmentForm({
  editing,
  departments,
  heads,
  busy,
  onSave,
}: Omit<DepartmentDialogProps, 'open' | 'onOpenChange'>) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<DepartmentFormInput, unknown, DepartmentFormValues>({
    resolver: zodResolver(departmentSchema(departments, editing?.id ?? null)),
    defaultValues: {
      name: editing?.name ?? '',
      costCentre: editing?.costCentre ?? '',
      headId: editing?.headId ?? '',
    },
  });

  const submit = (v: DepartmentFormValues) =>
    onSave({ name: v.name, costCentre: v.costCentre, headId: v.headId || null }).catch(
      (error: unknown) => {
        // The server's per-field message (e.g. a name added by someone else meanwhile) goes on that field
        const fields = error instanceof ApiError ? error.fields : undefined;
        const known = (['name', 'costCentre', 'headId'] as const).filter((k) => fields?.[k]);
        if (fields && known.length > 0) {
          known.forEach((k) => setError(k, { message: fields[k] }, { shouldFocus: true }));
        } else {
          setError('root', {
            message: settingsErrorText(error, "We couldn't save the department. Try again."),
          });
        }
      },
    );

  // The current head stays in the list even if they've since left the company
  const headOptions: { id: string; label: string }[] = heads.map((h) => ({
    id: h.id,
    label: h.name ?? h.email,
  }));
  if (editing?.headId && !heads.some((h) => h.id === editing.headId)) {
    headOptions.push({ id: editing.headId, label: editing.headName ?? 'Former head' });
  }

  const err = (key: 'name' | 'costCentre' | 'headId') =>
    errors[key] ? (
      <p id={`dept-${key}-error`} className="text-sm font-medium text-danger">
        {errors[key]?.message}
      </p>
    ) : null;

  return (
    <form noValidate onSubmit={handleSubmit(submit)} className="mt-5 grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="dept-name">Department</Label>
        <Input
          id="dept-name"
          maxLength={60}
          placeholder="e.g. Engineering"
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? 'dept-name-error' : undefined}
          {...register('name')}
        />
        {err('name')}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="dept-costCentre">Cost centre</Label>
        <Input
          id="dept-costCentre"
          maxLength={20}
          placeholder="e.g. CC-1001"
          autoCapitalize="characters"
          spellCheck={false}
          className="uppercase"
          aria-invalid={errors.costCentre ? true : undefined}
          aria-describedby={['dept-cc-hint', errors.costCentre && 'dept-costCentre-error']
            .filter(Boolean)
            .join(' ')}
          {...register('costCentre')}
        />
        <p id="dept-cc-hint" className="text-xs text-muted-foreground">
          The code finance uses for this department.
        </p>
        {err('costCentre')}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="dept-headId">Head</Label>
        <NativeSelect
          id="dept-headId"
          aria-invalid={errors.headId ? true : undefined}
          aria-describedby={errors.headId ? 'dept-headId-error' : undefined}
          {...register('headId')}
        >
          <option value="">No head yet</option>
          {headOptions.map((h) => (
            <option key={h.id} value={h.id}>
              {h.label}
            </option>
          ))}
        </NativeSelect>
        {err('headId')}
      </div>

      {errors.root && (
        <p role="alert" className="text-sm font-medium text-danger">
          {errors.root.message}
        </p>
      )}

      <div className="mt-2 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={busy}>
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : editing ? 'Save changes' : 'Add department'}
        </Button>
      </div>
    </form>
  );
}
