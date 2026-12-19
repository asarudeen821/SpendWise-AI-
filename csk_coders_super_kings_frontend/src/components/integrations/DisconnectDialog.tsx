import { Loader2, Unplug } from 'lucide-react';
import { useRef } from 'react';
import type { Integration } from '@/api/integrations';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { useDisconnect } from '@/hooks/useIntegrations';

interface Props {
  /** The system to disconnect; null keeps the dialog closed. */
  item: Integration | null;
  onClose: () => void;
}

/**
 * "Disconnect <System>?" The server deletes the saved sign-in and switches the system off;
 * what it already brought in stays. The hook refreshes the page and shows the toast.
 */
export function DisconnectDialog({ item, onClose }: Props) {
  const disconnect = useDisconnect();
  const pending = disconnect.isPending;
  // Keep the name on screen while the dialog closes
  const last = useRef<Integration | null>(item);
  if (item) last.current = item;
  const name = last.current?.name ?? '';

  const confirm = () => {
    if (!item || pending) return;
    // On an error the hook shows a toast and the dialog stays open, so the person can try again
    disconnect.mutate(item, { onSuccess: onClose });
  };

  return (
    <Dialog
      open={item !== null}
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle className="flex items-center gap-2 font-heading text-xl font-semibold">
          <Unplug className="size-5 text-danger" aria-hidden="true" />
          Disconnect {name}?
        </DialogTitle>
        <DialogDescription className="mt-2 text-sm text-muted-foreground">
          SpendWise stops reading {name}. Data already imported stays.
        </DialogDescription>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={pending}>
              Cancel
            </Button>
          </DialogClose>
          <Button type="button" variant="danger" disabled={pending} onClick={confirm}>
            {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {pending ? 'Disconnecting…' : 'Disconnect'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
