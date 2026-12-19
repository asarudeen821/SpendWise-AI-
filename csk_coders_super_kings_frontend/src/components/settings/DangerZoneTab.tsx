import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ApiError } from '@/api/api';
import { meKeys, type CompanyMembership } from '@/api/me';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { settingsErrorText, useRemoveCompany } from '@/hooks/useCompanySettings';
import { formatDate } from '@/lib/formatDate';
import { paths } from '@/lib/paths';
import { session } from '@/lib/session';

/** How long a removed company can still be brought back. */
export const RESTORE_DAYS = 30;

interface DangerZoneTabProps {
  companyId: string;
  companyName: string;
}

/** Remove company: only after typing its name. It can be restored for 30 days. */
export function DangerZoneTab({ companyId, companyName }: DangerZoneTabProps) {
  const [open, setOpen] = useState(false);
  const remove = useRemoveCompany();

  return (
    <Card className="border-danger/40 p-5 sm:p-6">
      <section aria-labelledby="danger-heading">
        <h2 id="danger-heading" className="font-heading text-lg font-semibold text-danger">
          Danger zone
        </h2>
        <div className="mt-4 flex flex-col gap-4 rounded-control border border-danger/30 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="font-semibold">Remove company</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Everyone loses access to {companyName} straight away. You can restore it within{' '}
              {RESTORE_DAYS} days; after that its apps, spend and audit log are deleted for good.
            </p>
          </div>
          <Button
            type="button"
            variant="danger"
            className="shrink-0"
            onClick={() => {
              remove.reset();
              setOpen(true);
            }}
          >
            Remove company
          </Button>
        </div>
      </section>

      <Dialog open={open} onOpenChange={(next) => !remove.isPending && setOpen(next)}>
        <DialogContent>
          <DialogTitle className="flex items-center gap-2 font-heading text-xl font-semibold">
            <AlertTriangle className="size-5 text-danger" aria-hidden="true" />
            Remove {companyName}?
          </DialogTitle>
          <DialogDescription className="mt-2 text-sm text-muted-foreground">
            Everyone in {companyName} loses access straight away, and pending approvals stop. You
            can restore the company within {RESTORE_DAYS} days by contacting support.
          </DialogDescription>
          {open && <RemoveForm companyId={companyId} companyName={companyName} remove={remove} />}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function RemoveForm({
  companyId,
  companyName,
  remove,
}: DangerZoneTabProps & { remove: ReturnType<typeof useRemoveCompany> }) {
  const [typed, setTyped] = useState('');
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const matches = typed.trim() === companyName.trim();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!matches || remove.isPending) return;
    remove.mutate(typed.trim(), {
      onSuccess: ({ restoreUntil }) => {
        // Leave the company's pages first, then forget it
        navigate(paths.companies, { replace: true });
        queryClient.setQueryData<CompanyMembership[]>(meKeys.memberships, (old) =>
          old?.filter((m) => m.companyId !== companyId),
        );
        session.removeMembership(companyId);
        queryClient.removeQueries({ queryKey: ['settings', companyId] });
        void queryClient.invalidateQueries({ queryKey: meKeys.memberships });
        toast.success(`${companyName} is removed`, {
          description: `You can restore it until ${formatDate(restoreUntil)} by contacting support.`,
          duration: 10_000,
        });
      },
    });
  };

  const wrongName = remove.error instanceof ApiError && remove.error.code === 'NAME_MISMATCH';

  return (
    <form noValidate onSubmit={submit} className="mt-5 grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="remove-confirm">
          Type <span className="font-semibold">{companyName}</span> to confirm
        </Label>
        <Input
          id="remove-confirm"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={wrongName ? true : undefined}
          aria-describedby="remove-confirm-hint"
        />
        <p id="remove-confirm-hint" className="text-xs text-muted-foreground" aria-live="polite">
          {matches ? 'Name matches.' : 'The Remove button turns on when the name matches exactly.'}
        </p>
      </div>
      {remove.isError && (
        <p role="alert" className="text-sm font-medium text-danger">
          {settingsErrorText(remove.error, "We couldn't remove the company. Try again.")}
        </p>
      )}
      <div className="mt-2 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={remove.isPending}>
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" variant="danger" disabled={!matches || remove.isPending}>
          {remove.isPending ? 'Removing…' : 'Remove company'}
        </Button>
      </div>
    </form>
  );
}
