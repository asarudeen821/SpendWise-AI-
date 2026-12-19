import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { bulkChangeOwner, type Subscription, type SubscriptionOptions } from '@/api/subscriptions';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { useSession } from '@/hooks/useSession';
import { subscriptionKeys } from '@/hooks/useSubscriptions';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  apps: Subscription[];
  options: SubscriptionOptions | undefined;
  onDone: () => void;
}

/** Change owner for the ticked apps. The toast has Undo, which puts each app back with its old owner. */
export function ChangeOwnerDialog({ open, onOpenChange, apps, options, onDone }: Props) {
  const { companyId } = useSession();
  const queryClient = useQueryClient();
  const [ownerId, setOwnerId] = useState('');
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: subscriptionKeys.all(companyId) });

  const undo = useMutation({
    mutationFn: async (previous: Subscription[]) => {
      const groups = new Map<string, string[]>();
      previous.forEach((a) => {
        if (a.owner) groups.set(a.owner.id, [...(groups.get(a.owner.id) ?? []), a.id]);
      });
      await Promise.all([...groups].map(([owner, ids]) => bulkChangeOwner(ids, owner)));
    },
    onSuccess: () => {
      refresh();
      toast.success('Owners put back');
    },
    onError: () => toast.error("We couldn't undo that. Try again."),
  });

  const change = useMutation({
    mutationFn: () =>
      bulkChangeOwner(
        apps.map((a) => a.id),
        ownerId,
      ),
    onSuccess: ({ updated }) => {
      const name = options?.owners.find((o) => o.id === ownerId)?.name ?? 'the new owner';
      const previous = apps;
      refresh();
      toast.success(`${updated} ${updated === 1 ? 'app' : 'apps'} now owned by ${name}`, {
        action: { label: 'Undo', onClick: () => undo.mutate(previous) },
      });
      setOwnerId('');
      onDone();
      onOpenChange(false);
    },
    onError: () => toast.error("We couldn't change the owner. Try again."),
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !change.isPending && onOpenChange(next)}>
      <DialogContent>
        <DialogTitle className="font-heading text-xl font-semibold">Change owner</DialogTitle>
        <DialogDescription className="mt-1 text-muted-foreground">
          {apps.length} {apps.length === 1 ? 'app' : 'apps'} will move to the person you choose.
        </DialogDescription>
        <div className="mt-4 grid gap-2">
          <Label htmlFor="new-owner">New owner</Label>
          <NativeSelect id="new-owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            <option value="">Choose an owner</option>
            {options?.owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        {change.isError && (
          <p
            role="alert"
            className="mt-4 rounded-control bg-danger-soft px-3 py-2.5 text-sm font-medium text-danger"
          >
            We couldn't change the owner. Try again.
          </p>
        )}
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <DialogClose asChild>
            <Button variant="outline" disabled={change.isPending}>
              Cancel
            </Button>
          </DialogClose>
          <Button disabled={!ownerId || change.isPending} onClick={() => change.mutate()}>
            {change.isPending ? 'Saving…' : 'Change owner'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
