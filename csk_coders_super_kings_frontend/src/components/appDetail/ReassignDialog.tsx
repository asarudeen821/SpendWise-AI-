import { useState } from 'react';
import type { Seat } from '@/api/subscriptionDetail';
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
import { useReassignSeat } from '@/hooks/useSubscriptionDetail';

interface Props {
  appId: string;
  seat: Seat | null;
  candidates: { id: string; name: string; team: string }[];
  onClose: () => void;
}

export function ReassignDialog({ appId, seat, candidates, onClose }: Props) {
  const [personId, setPersonId] = useState('');
  const reassign = useReassignSeat(appId);
  return (
    <Dialog open={seat !== null} onOpenChange={(o) => !o && !reassign.isPending && onClose()}>
      <DialogContent>
        <DialogTitle className="font-heading text-xl font-semibold">Reassign this seat</DialogTitle>
        <DialogDescription className="mt-1 text-muted-foreground">
          {seat?.person}'s seat will go to the person you choose.
        </DialogDescription>
        <div className="mt-4 grid gap-2">
          <Label htmlFor="reassign-to">Give the seat to</Label>
          <NativeSelect
            id="reassign-to"
            value={personId}
            onChange={(e) => setPersonId(e.target.value)}
          >
            <option value="">Choose a person</option>
            {candidates.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.team}
              </option>
            ))}
          </NativeSelect>
        </div>
        {reassign.isError && (
          <p
            role="alert"
            className="mt-4 rounded-control bg-danger-soft px-3 py-2.5 text-sm font-medium text-danger"
          >
            We couldn't reassign the seat. Try again.
          </p>
        )}
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <DialogClose asChild>
            <Button variant="outline" disabled={reassign.isPending}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            disabled={!personId || reassign.isPending}
            onClick={() => {
              if (!seat) return;
              const to = candidates.find((c) => c.id === personId);
              reassign.mutate(
                {
                  seatId: seat.id,
                  personId,
                  toName: to?.name ?? 'them',
                  previousPersonId: seat.personId,
                },
                {
                  onSuccess: () => {
                    setPersonId('');
                    onClose();
                  },
                },
              );
            }}
          >
            {reassign.isPending ? 'Saving…' : 'Reassign'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
