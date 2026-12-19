import { useState } from 'react';
import type { SubscriptionDetail, SubscriptionPatch } from '@/api/subscriptionDetail';
import {
  departmentIdOf,
  type SubscriptionOptions,
  type SubscriptionStatus,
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
import { useUpdateSubscription } from '@/hooks/useSubscriptionDetail';
import { formatDate } from '@/lib/formatDate';

const STATUS_WORD: Record<SubscriptionStatus, NonNullable<SubscriptionPatch['status']>> = {
  active: 'ACTIVE',
  cancelling: 'CANCELLING',
  cancelled: 'CANCELLED',
};
export const STATUS_LABEL: Record<SubscriptionStatus, string> = {
  active: 'Active',
  cancelling: 'Cancelling',
  cancelled: 'Cancelled',
};

interface Props {
  app: SubscriptionDetail;
  options: SubscriptionOptions | undefined;
  /** An app owner may change only the renewal date; everyone who can edit may change all four. */
  all: boolean;
}

/** Owner, department, renewal date and status, each saved as soon as it changes, with a toast and Undo. */
export function DetailEdits({ app, options, all }: Props) {
  const update = useUpdateSubscription(app.id);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const locked = app.status === 'cancelled' || update.isPending;

  const changeOwner = (ownerId: string) => {
    const name = options?.owners.find((o) => o.id === ownerId)?.name ?? 'nobody';
    update.mutate({
      patch: { ownerUserId: ownerId || null },
      previous: { ownerUserId: app.owner?.id ?? null },
      message: ownerId ? `${app.name} is now owned by ${name}` : `${app.name} has no owner now`,
    });
  };
  const changeDepartment = (name: string) =>
    update.mutate({
      patch: { departmentId: departmentIdOf(name) },
      previous: { departmentId: departmentIdOf(app.department) },
      message: `${app.name} moved to ${name}`,
    });
  const changeRenewal = (iso: string) => {
    if (!iso || iso === app.renewsOn) return;
    update.mutate({
      patch: { renewalDate: iso },
      previous: { renewalDate: app.renewsOn },
      message: `Renewal date is now ${formatDate(iso)}`,
    });
  };
  const changeStatus = (next: SubscriptionStatus) => {
    if (next === app.status) return;
    if (next === 'cancelled') {
      setConfirmCancel(true);
      return;
    }
    update.mutate({
      patch: { status: STATUS_WORD[next] },
      previous: { status: STATUS_WORD[app.status] },
      message: `${app.name} is now ${STATUS_LABEL[next].toLowerCase()}`,
    });
  };

  return (
    <section aria-label="Edit details" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {all && (
        <div className="grid gap-1.5">
          <Label htmlFor="edit-owner">Owner</Label>
          <NativeSelect
            id="edit-owner"
            value={app.owner?.id ?? ''}
            disabled={locked}
            onChange={(e) => changeOwner(e.target.value)}
          >
            <option value="">Not set</option>
            {options?.owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      {all && (
        <div className="grid gap-1.5">
          <Label htmlFor="edit-department">Department</Label>
          <NativeSelect
            id="edit-department"
            value={app.department}
            disabled={locked}
            onChange={(e) => changeDepartment(e.target.value)}
          >
            {options?.departments.includes(app.department) ? null : (
              <option value={app.department}>{app.department || 'Not set'}</option>
            )}
            {options?.departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="edit-renewal">Renewal date</Label>
        <Input
          id="edit-renewal"
          type="date"
          value={app.renewsOn ?? ''}
          disabled={locked}
          onChange={(e) => changeRenewal(e.target.value)}
        />
      </div>
      {all && (
        <div className="grid gap-1.5">
          <Label htmlFor="edit-status">Status</Label>
          <NativeSelect
            id="edit-status"
            value={app.status}
            disabled={locked}
            onChange={(e) => changeStatus(e.target.value as SubscriptionStatus)}
          >
            {(Object.keys(STATUS_LABEL) as SubscriptionStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}

      <Dialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <DialogContent>
          <DialogTitle>Mark {app.name} as cancelled?</DialogTitle>
          <DialogDescription>
            A cancelled subscription can no longer be changed, so this cannot be undone. Choose
            Cancelling if the contract is still running out.
          </DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline">Keep it</Button>
            </DialogClose>
            <Button
              variant="danger"
              disabled={update.isPending}
              onClick={() => {
                update.mutate(
                  { patch: { status: 'CANCELLED' }, message: `${app.name} is now cancelled` },
                  { onSuccess: () => setConfirmCancel(false) },
                );
              }}
            >
              Mark as cancelled
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
